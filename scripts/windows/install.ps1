# 윈도우 노트북을 STOCK 서버로 만들기. 설명: docs/WINDOWS-SERVER.md
# 관리자 PowerShell에서:
#   irm https://raw.githubusercontent.com/smartkevin0405-PRIME/STOCK/main/scripts/windows/install.ps1 -OutFile $env:TEMP\stock-install.ps1; powershell -ExecutionPolicy Bypass -File $env:TEMP\stock-install.ps1
# 다시 실행해도 괜찮아요 (계좌 데이터·비밀번호는 그대로 두고 프로그램만 새로)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Repo = if ($env:STOCK_REPO) { $env:STOCK_REPO } else { 'smartkevin0405-PRIME/STOCK' }
$Branch = if ($env:STOCK_BRANCH) { $env:STOCK_BRANCH } else { 'main' }
$Raw = "https://raw.githubusercontent.com/$Repo/$Branch/scripts/windows"
$Root = if ($env:STOCK_HOME) { $env:STOCK_HOME } else { 'C:\StockServer' }
$EnvFile = Join-Path $Root '.env'
$Port = 8787
$TaskName = 'STOCK Server'
$NodeExe = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$Tailscale = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'

function Say([string]$msg) { Write-Host ''; Write-Host "▶ $msg" -ForegroundColor Green }
function Fail([string]$msg) { Write-Host ''; Write-Host "[오류] $msg" -ForegroundColor Red; Read-Host '엔터를 누르면 닫혀요' | Out-Null; exit 1 }

try {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Fail "관리자 권한으로 실행해주세요: 시작 버튼 우클릭 → 'Windows PowerShell(관리자)' 또는 '터미널(관리자)'"
  }
  if (-not [Environment]::Is64BitOperatingSystem) { Fail '64비트 윈도우가 필요해요' }
  if (-not (Get-Command tar.exe -ErrorAction SilentlyContinue)) { Fail '윈도우 10 1803 이상이 필요해요 (설정 → 업데이트로 최신으로)' }

  # ── 1. Node.js ──
  Say '1/7 Node.js 확인'
  function Test-NodeOk {
    if (-not (Test-Path -LiteralPath $NodeExe)) { return $false }
    # node:sqlite가 플래그 없이 되는 버전: 22.13 이상
    try { $v = [version]((& $NodeExe -v).Trim().TrimStart('v')) } catch { return $false }
    return ($v -ge [version]'22.13.0')
  }
  if (Test-NodeOk) {
    Write-Host "이미 있어요: $(& $NodeExe -v)"
  } else {
    $lts = (Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts } | Select-Object -First 1
    $ver = $lts.version
    $msi = Join-Path $env:TEMP "node-$ver-x64.msi"
    Write-Host "Node.js $ver 받는 중 (1~2분)"
    Invoke-WebRequest -Uri "https://nodejs.org/dist/$ver/node-$ver-x64.msi" -OutFile $msi -UseBasicParsing
    $p = Start-Process msiexec.exe -ArgumentList @('/i', "`"$msi`"", '/qn', '/norestart') -Wait -PassThru
    if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { Fail "Node.js 설치 실패 (코드 $($p.ExitCode))" }
    Remove-Item -LiteralPath $msi -Force -ErrorAction SilentlyContinue
    if (-not (Test-NodeOk)) { Fail 'Node.js 설치 후에도 실행이 안 돼요' }
    Write-Host "설치했어요: $(& $NodeExe -v)"
  }

  # ── 2. Tailscale ──
  Say '2/7 Tailscale 확인 (밖에서 https로 접속하게 해주는 무료 프로그램)'
  if (Test-Path -LiteralPath $Tailscale) {
    Write-Host '이미 있어요'
  } else {
    $installed = $false
    if (Get-Command winget.exe -ErrorAction SilentlyContinue) {
      & winget.exe install --id tailscale.tailscale -e --silent --accept-package-agreements --accept-source-agreements
      $installed = Test-Path -LiteralPath $Tailscale
    }
    if (-not $installed) {
      try {
        $tsMsi = Join-Path $env:TEMP 'tailscale-setup.msi'
        Invoke-WebRequest -Uri 'https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi' -OutFile $tsMsi -UseBasicParsing
        Start-Process msiexec.exe -ArgumentList @('/i', "`"$tsMsi`"", '/qn', '/norestart') -Wait | Out-Null
        Remove-Item -LiteralPath $tsMsi -Force -ErrorAction SilentlyContinue
        $installed = Test-Path -LiteralPath $Tailscale
      } catch { }
    }
    if (-not $installed) {
      Write-Host '[주의] 자동 설치가 안 됐어요. https://tailscale.com/download 에서 Windows용을 설치한 뒤 이 스크립트를 다시 실행해주세요' -ForegroundColor Yellow
    }
  }

  # ── 3. 서버 파일 ──
  Say "3/7 서버 받기 ($Root)"
  New-Item -ItemType Directory -Path $Root, (Join-Path $Root 'data') -Force | Out-Null
  foreach ($f in 'stock.ps1', 'run.ps1') {
    Invoke-WebRequest -Uri "$Raw/$f" -OutFile (Join-Path $Root $f) -UseBasicParsing
  }
  $utf8 = New-Object Text.UTF8Encoding($false)
  # stock 명령어 (어느 터미널에서나)
  [IO.File]::WriteAllText((Join-Path $Root 'stock.cmd'), "@powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%~dp0stock.ps1`" %*`r`n", $utf8)
  # node 실행 + 로그 이어 쓰기 (run.ps1이 반복 실행)
  $nodeRun = "@`"$NodeExe`" --env-file=`"$Root\.env`" `"$Root\app\server.mjs`" >> `"$Root\server.log`" 2>&1`r`n"
  [IO.File]::WriteAllText((Join-Path $Root 'node-run.cmd'), $nodeRun, $utf8)
  # PATH에 추가 → 새 터미널에서 stock 으로 실행
  $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  if (($machinePath -split ';') -notcontains $Root) {
    [Environment]::SetEnvironmentVariable('Path', "$machinePath;$Root", 'Machine')
  }
  $env:Path = "$env:Path;$Root"
  # 예전 설치가 돌고 있으면 끄고 새로 받기
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { & (Join-Path $Root 'stock.ps1') stop }
  & (Join-Path $Root 'stock.ps1') update
  if ($LASTEXITCODE -ne 0) { Fail '서버를 받지 못했어요' }

  # ── 4. 설정 ──
  Say '4/7 설정'
  $hasPassword = (Test-Path -LiteralPath $EnvFile) -and (Select-String -LiteralPath $EnvFile -Pattern '^APP_PASSWORD=.' -Quiet)
  if ($hasPassword) {
    Write-Host "기존 설정을 그대로 써요 ($EnvFile). 비밀번호 바꾸기: stock passwd"
  } else {
    Write-Host '앱에 들어갈 때 쓸 로그인 비밀번호를 정해주세요. 인터넷에 열리니 길고 어렵게!'
    while ($true) {
      $s1 = Read-Host '비밀번호 (8자 이상, 화면에 안 보여요)' -AsSecureString
      $s2 = Read-Host '한 번 더' -AsSecureString
      $p1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s1))
      $p2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s2))
      if ($p1.Length -lt 8) { Write-Host '8자 이상으로 해주세요'; continue }
      if ($p1.Contains("'")) { Write-Host "작은따옴표(')는 빼주세요"; continue }
      if ($p1 -ne $p2) { Write-Host '두 번 입력이 달라요'; continue }
      break
    }
    $rootSlash = $Root -replace '\\', '/'
    $envText = @"
# STOCK 노트북 서버 설정 (바꾼 뒤 관리자 터미널에서 stock restart)
APP_PASSWORD='$p1'
# 이 노트북 안에서만 열고, 밖에서는 Tailscale Funnel(https)로만 들어와요
HOST=127.0.0.1
PORT=$Port
TRUST_PROXY=1
MARKET_DATA=live
DATA_DIR=$rootSlash/data
WEB_DIR=$rootSlash/app/web
NODE_ENV=production
# 요청마다 남는 로그 줄이기
LOG_LEVEL=warn
# 웹 푸시 연락처 (선택): VAPID_SUBJECT=mailto:내메일@example.com
# 앱 푸시(Firebase, 선택): FIREBASE_SERVICE_ACCOUNT=$rootSlash/data/firebase.json
"@
    [IO.File]::WriteAllText($EnvFile, ($envText -replace "`r?`n", "`r`n") + "`r`n", $utf8)
    $p1 = $null; $p2 = $null
  }
  # 비밀번호·서명 키가 든 파일은 관리자·SYSTEM만 읽게 (SID라서 한글 윈도우에서도 동작)
  & icacls.exe $EnvFile /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F' | Out-Null
  & icacls.exe (Join-Path $Root 'data') /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null

  # ── 5. 꺼지지 않게 ──
  Say '5/7 절전·덮개·재부팅 설정 (전원 연결 상태 기준)'
  & powercfg.exe /change standby-timeout-ac 0
  & powercfg.exe /change hibernate-timeout-ac 0
  & powercfg.exe /change monitor-timeout-ac 5
  # 덮개를 닫아도 아무것도 안 함 (전원 연결 시)
  & powercfg.exe /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
  & powercfg.exe /setactive SCHEME_CURRENT
  Write-Host '전원 연결 시: 절전 안 함, 덮개 닫아도 계속 켜짐, 화면만 5분 뒤 꺼짐'
  # 윈도우 업데이트 재부팅은 02:00~08:00에만 (사용 시간 08:00~02:00, 최대 18시간)
  $wu = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
  if (-not (Test-Path $wu)) { New-Item -Path $wu -Force | Out-Null }
  foreach ($kv in @(@('ActiveHoursStart', 8), @('ActiveHoursEnd', 2), @('UserChoiceActiveHoursStart', 8), @('UserChoiceActiveHoursEnd', 2), @('SmartActiveHoursState', 0))) {
    New-ItemProperty -Path $wu -Name $kv[0] -Value $kv[1] -PropertyType DWord -Force | Out-Null
  }
  Write-Host '윈도우 업데이트 재부팅: 새벽 2시~8시에만 (한국장 시간엔 안 함)'

  # ── 6. 자동 시작 ──
  Say '6/7 부팅하면 자동으로 서버 켜기 (작업 스케줄러, 로그인 안 해도 켜짐)'
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Root\run.ps1`"" -WorkingDirectory $Root
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  # 실행 시간 제한 없음(기본 3일이면 꺼져요), 배터리여도 계속
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'STOCK 모의투자 서버 (C:\StockServer). docs/WINDOWS-SERVER.md' -Force | Out-Null
  & (Join-Path $Root 'stock.ps1') start

  # ── 7. https 주소 ──
  Say '7/7 밖에서 접속할 https 주소 만들기 (Tailscale Funnel)'
  if (Test-Path -LiteralPath $Tailscale) {
    & (Join-Path $Root 'stock.ps1') https
  } else {
    Write-Host '[주의] Tailscale이 없어서 건너뛰어요. 설치 후 관리자 터미널에서: stock https' -ForegroundColor Yellow
  }

  Write-Host ''
  Write-Host '────────────────────────────────────────'
  Write-Host '설치 끝!'
  Write-Host ''
  Write-Host '남은 일 (docs/WINDOWS-SERVER.md 4~5단계):'
  Write-Host ' 1. 노트북을 충전기에 꽂아두기 (Samsung Settings → 배터리 수명 연장 켜기 권장)'
  Write-Host ' 2. 내 폰 STOCK 앱 → 서버 주소에 위의 https://... 주소 → 비밀번호 입력'
  Write-Host ''
  Write-Host '자주 쓰는 명령어 (새 관리자 터미널에서): stock status / stock log / stock update / stock backup'
  Write-Host '────────────────────────────────────────'
  Read-Host '엔터를 누르면 닫혀요' | Out-Null
} catch {
  Fail $_.Exception.Message
}
