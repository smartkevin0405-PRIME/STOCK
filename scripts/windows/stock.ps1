# 윈도우 노트북에서 STOCK 서버 관리. 설명: docs/WINDOWS-SERVER.md
#   stock start | stop | restart | status | log | update | backup | passwd | https
# 켜기·끄기·업데이트 등은 관리자 터미널에서 실행해야 해요 (status·log는 아무 데서나)
param([string]$Command = '')

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Root = $PSScriptRoot
$App = Join-Path $Root 'app'
$Data = Join-Path $Root 'data'
$EnvFile = Join-Path $Root '.env'
$Log = Join-Path $Root 'server.log'
$TaskName = 'STOCK Server'
$Repo = if ($env:STOCK_REPO) { $env:STOCK_REPO } else { 'smartkevin0405-PRIME/STOCK' }
$BundleUrl = if ($env:STOCK_BUNDLE_URL) { $env:STOCK_BUNDLE_URL } else { "https://github.com/$Repo/releases/download/server-latest/stock-server.tar.gz" }
$Tailscale = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'

function Get-Port {
  if (Test-Path -LiteralPath $EnvFile) {
    $line = Get-Content -LiteralPath $EnvFile | Where-Object { $_ -match '^PORT=' } | Select-Object -First 1
    if ($line) { return ($line -replace '^PORT=', '').Trim() }
  }
  return '8787'
}

function Test-Admin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  return (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Assert-Admin {
  if (-not (Test-Admin)) {
    throw "관리자 권한이 필요해요. 시작 버튼 우클릭 → '터미널(관리자)' 또는 'Windows PowerShell(관리자)'에서 다시 실행해주세요"
  }
}

function Get-Health {
  try {
    return Invoke-RestMethod -Uri "http://127.0.0.1:$(Get-Port)/api/health" -TimeoutSec 5
  } catch {
    return $null
  }
}

# 작업 스케줄러가 멈춰도 남을 수 있는 node·반복 실행기를 정리
function Stop-StockProcesses {
  $appPath = $App.ToLower()
  $rootPath = $Root.ToLower()
  Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='powershell.exe' OR Name='pwsh.exe'" |
    Where-Object {
      $cl = "$($_.CommandLine)".ToLower()
      ($cl.Contains($appPath) -and $cl.Contains('server.mjs')) -or ($cl.Contains($rootPath) -and $cl.Contains('run.ps1'))
    } |
    ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null }
}

function Start-Stock {
  Assert-Admin
  if (-not (Test-Path -LiteralPath (Join-Path $App 'server.mjs'))) { throw '서버 파일이 없어요. stock update 먼저' }
  if (Get-Health) { Write-Host '이미 켜져 있어요 (stock status)'; return }
  Start-ScheduledTask -TaskName $TaskName
  Write-Host -NoNewline '켜는 중'
  for ($i = 0; $i -lt 60; $i++) {
    if (Get-Health) { Write-Host ''; Write-Host "[완료] 켜졌어요 (포트 $(Get-Port))"; return }
    Write-Host -NoNewline '.'
    Start-Sleep -Seconds 2
  }
  Write-Host ''
  Write-Host '[주의] 아직 응답이 없어요. 처음엔 종목 목록 받느라 오래 걸릴 수 있어요. stock log 로 확인'
}

function Stop-Stock {
  Assert-Admin
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
  Stop-StockProcesses
  Write-Host '껐어요'
}

function Get-HttpsUrl {
  if (-not (Test-Path -LiteralPath $Tailscale)) { return $null }
  try {
    $json = & $Tailscale status --json 2> $null | Out-String | ConvertFrom-Json
    $name = "$($json.Self.DNSName)".TrimEnd('.')
    if ($name) { return "https://$name" }
  } catch { }
  return $null
}

function Show-Status {
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  $h = Get-Health
  if ($h) { Write-Host '[켜짐] 켜져 있음' } else { Write-Host '[꺼짐] 꺼져 있음 (또는 켜는 중)' }
  if ($task) { Write-Host "자동 시작 작업: $($task.State)" } else { Write-Host '자동 시작 작업: 없음 (설치 스크립트를 다시 실행하세요)' }
  $ver = Join-Path $App 'VERSION'
  if (Test-Path -LiteralPath $ver) { Write-Host "버전: $((Get-Content -LiteralPath $ver -Raw).Trim())" }
  if ($h) { Write-Host "응답: $($h | ConvertTo-Json -Compress)" }
  if (Test-Path -LiteralPath $Data) {
    $size = (Get-ChildItem -LiteralPath $Data -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
    Write-Host ("데이터: {0} ({1:N1} MB)" -f $Data, ($size / 1MB))
  }
  $url = Get-HttpsUrl
  if ($url) { Write-Host "폰에서 접속할 주소: $url" } else { Write-Host '폰에서 접속할 주소: Tailscale 로그인 후 stock https' }
}

function Show-Log {
  if (-not (Test-Path -LiteralPath $Log)) { Write-Host '로그가 아직 없어요'; return }
  Write-Host '(빠져나오기: Ctrl+C. 서버는 계속 돌아요)'
  Get-Content -LiteralPath $Log -Tail 50 -Wait -Encoding UTF8
}

function Update-Stock {
  Assert-Admin
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("stock-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    Write-Host "새 버전 받는 중: $BundleUrl"
    $file = Join-Path $tmp 'stock-server.tar.gz'
    try {
      Invoke-WebRequest -Uri $BundleUrl -OutFile $file -UseBasicParsing
    } catch {
      throw '받지 못했어요. 인터넷 연결, 또는 GitHub Releases에 server-latest가 있는지 확인'
    }
    & tar.exe -xzf $file -C $tmp
    if ($LASTEXITCODE -ne 0) { throw '압축 풀기 실패' }
    $new = Join-Path $tmp 'stock-server'
    if (-not (Test-Path -LiteralPath (Join-Path $new 'server.mjs'))) { throw '파일이 이상해요' }
    $wasRunning = [bool](Get-Health)
    if ($wasRunning) { Stop-Stock }
    if (Test-Path -LiteralPath $App) { Remove-Item -LiteralPath $App -Recurse -Force }
    Move-Item -LiteralPath $new -Destination $App
    Write-Host "[완료] 받았어요: $((Get-Content -LiteralPath (Join-Path $App 'VERSION') -Raw).Trim())"
    # 계좌 데이터(data 폴더)는 그대로
    if ($wasRunning) { Start-Stock }
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

function Backup-Stock {
  Assert-Admin
  $desktop = [Environment]::GetFolderPath('Desktop')
  $dest = Join-Path $desktop ("stock-backup-" + (Get-Date -Format 'yyyy-MM-dd-HHmm'))
  $wasRunning = [bool](Get-Health)
  # DB가 깨지지 않게 잠깐 끄고 복사
  if ($wasRunning) { Stop-Stock }
  Copy-Item -LiteralPath $Data -Destination $dest -Recurse
  if ($wasRunning) { Start-Stock }
  Write-Host "[완료] 백업: 바탕화면 → $(Split-Path $dest -Leaf)"
}

function Read-NewPassword {
  while ($true) {
    $s1 = Read-Host '로그인 비밀번호 (8자 이상, 화면에 안 보여요)' -AsSecureString
    $s2 = Read-Host '한 번 더' -AsSecureString
    $p1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s1))
    $p2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s2))
    if ($p1.Length -lt 8) { Write-Host '8자 이상으로 해주세요'; continue }
    if ($p1.Contains("'")) { Write-Host "작은따옴표(')는 빼주세요"; continue }
    if ($p1 -ne $p2) { Write-Host '두 번 입력이 달라요'; continue }
    return $p1
  }
}

function Set-EnvValue([string]$key, [string]$line) {
  $lines = @()
  if (Test-Path -LiteralPath $EnvFile) { $lines = @(Get-Content -LiteralPath $EnvFile | Where-Object { $_ -notmatch "^$key=" }) }
  $lines += $line
  # BOM 없는 UTF-8로 (Node가 첫 줄을 잘못 읽지 않게)
  [IO.File]::WriteAllLines($EnvFile, [string[]]$lines, (New-Object Text.UTF8Encoding($false)))
}

function Set-Password {
  Assert-Admin
  $p = Read-NewPassword
  Set-EnvValue 'APP_PASSWORD' "APP_PASSWORD='$p'"
  Write-Host '바꿨어요. 예전 로그인은 모두 풀려서 앱에서 새 비밀번호로 다시 로그인해야 해요'
  if (Get-Health) { Stop-Stock; Start-Stock }
}

# Tailscale Funnel: 밖에서 https://이름.ts.net 으로 접속 (인증서 자동, 무료)
function Enable-Https {
  Assert-Admin
  if (-not (Test-Path -LiteralPath $Tailscale)) { throw 'Tailscale이 없어요. https://tailscale.com/download 에서 설치 후 다시' }
  & $Tailscale status *> $null
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Tailscale 로그인이 필요해요. 브라우저가 열리면(또는 나오는 주소를 열어) 로그인해주세요 (구글·마이크로소프트·GitHub 계정)'
    & $Tailscale up --unattended
    if ($LASTEXITCODE -ne 0) { throw 'Tailscale 로그인이 끝나지 않았어요. 로그인 후 stock https 다시' }
  }
  # 무인 실행: 아무도 로그인 안 한 상태(업데이트 재부팅 직후 등)에도 Tailscale 연결 유지
  & $Tailscale set --unattended *> $null
  if ($LASTEXITCODE -ne 0) {
    Write-Host '[주의] 무인 실행을 켜지 못했어요. 작업 표시줄 Tailscale 아이콘 → 설정 → Run unattended 를 직접 켜주세요' -ForegroundColor Yellow
  }
  Write-Host ''
  Write-Host 'https 주소를 켜요. "Funnel is not enabled" 와 함께 주소가 나오면 그 주소를 브라우저로 열어 허용(Enable)을 눌러주세요'
  & $Tailscale funnel --bg (Get-Port)
  $url = Get-HttpsUrl
  if ($url) {
    Write-Host ''
    Write-Host "[완료] 폰에서 접속할 주소: $url"
    Write-Host '   (처음 접속은 인증서 발급 때문에 1분쯤 걸릴 수 있어요)'
  }
}

try {
switch ($Command.ToLower()) {
  'start' { Start-Stock }
  'stop' { Stop-Stock }
  'restart' { Stop-Stock; Start-Stock }
  'status' { Show-Status }
  { $_ -in 'log', 'logs' } { Show-Log }
  'update' { Update-Stock }
  'backup' { Backup-Stock }
  { $_ -in 'passwd', 'password' } { Set-Password }
  'https' { Enable-Https }
  default {
    Write-Host @'
STOCK 노트북 서버 (관리자 터미널에서)
  stock start     켜기
  stock stop      끄기
  stock restart   다시 켜기
  stock status    상태·접속 주소 보기
  stock log       로그 보기
  stock update    새 버전 받기 (계좌 데이터는 그대로)
  stock backup    계좌 데이터를 바탕화면에 백업
  stock passwd    로그인 비밀번호 바꾸기
  stock https     https 접속 주소(Tailscale Funnel) 다시 켜기
'@
  }
}
} catch {
  Write-Host "[오류] $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
