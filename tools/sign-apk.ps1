<#
  APK를 이 노트북 안에서 서명합니다. 인터넷으로 아무것도 보내지 않아요.

  처음 한 번 (서명 키 만들기):  tools\sign-apk.cmd -Init
  서명:                        tools\sign-apk.cmd 앱-unsigned.apk
                               (APK를 sign-apk.cmd에 끌어다 놓거나, 더블클릭해서 골라도 돼요)

  결과는 원본 옆에 "이름-signed.apk"로 생깁니다. 설명: docs/APK.md
#>
[CmdletBinding(PositionalBinding = $false)]
param(
    [switch]$Init,
    [string]$KeysDir,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Apk
)

$ErrorActionPreference = 'Stop'
if (-not $KeysDir) { $KeysDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'keys' }
$KeysDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($KeysDir)

$KeyStore = Join-Path $KeysDir 'signing.p12'
$PasswordFile = Join-Path $KeysDir 'password.txt'
$Alias = 'stock'

function Find-JavaBin {
    $homes = @(
        $env:JAVA_HOME,
        "$env:ProgramFiles\Android\Android Studio\jbr",
        "$env:LOCALAPPDATA\Programs\Android Studio\jbr"
    )
    foreach ($dir in $homes) {
        if ($dir -and (Test-Path -LiteralPath (Join-Path $dir 'bin\java.exe'))) { return (Join-Path $dir 'bin') }
    }
    $java = Get-Command java.exe -ErrorAction SilentlyContinue
    if ($java) { return (Split-Path -Parent $java.Source) }
    throw 'Java를 찾지 못했어요. Android Studio를 설치하거나 JAVA_HOME을 설정해 주세요.'
}

function Find-BuildTools {
    foreach ($sdk in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:LOCALAPPDATA\Android\Sdk")) {
        if (-not $sdk -or -not (Test-Path -LiteralPath (Join-Path $sdk 'build-tools'))) { continue }
        $found = Get-ChildItem -LiteralPath (Join-Path $sdk 'build-tools') -Directory |
            Where-Object {
                $_.Name -match '^\d+\.\d+\.\d+$' -and
                (Test-Path -LiteralPath (Join-Path $_.FullName 'zipalign.exe')) -and
                (Test-Path -LiteralPath (Join-Path $_.FullName 'lib\apksigner.jar'))
            } |
            Sort-Object { [version]$_.Name } |
            Select-Object -Last 1
        if ($found) { return $found }
    }
    throw 'Android SDK build-tools를 찾지 못했어요. Android Studio의 SDK Manager에서 설치해 주세요.'
}

function New-SigningKey {
    if ((Test-Path -LiteralPath $KeyStore) -or (Test-Path -LiteralPath $PasswordFile)) {
        throw "이미 키가 있어서 덮어쓰지 않았어요: $KeysDir`n새 키로 바꾸면 폰에 깔린 앱을 지우고 다시 설치해야 해요."
    }
    $keytool = Join-Path (Find-JavaBin) 'keytool.exe'
    New-Item -ItemType Directory -Force -Path $KeysDir | Out-Null

    # keys 폴더는 내 Windows 계정(과 SYSTEM)만 접근
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    & icacls.exe $KeysDir /inheritance:r /grant:r "*${me}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'keys 폴더 접근 권한을 설정하지 못했어요.' }

    # 비밀번호는 무작위로 만들어 파일에만 저장 (화면·명령줄에 나오지 않음)
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $secret = [Convert]::ToBase64String($bytes) -replace '[+/=]', ''
    [IO.File]::WriteAllText($PasswordFile, "$secret`n", [Text.Encoding]::ASCII)
    $secret = $null

    & $keytool -genkeypair -keystore $KeyStore -storetype PKCS12 -alias $Alias `
        -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=STOCK' '-storepass:file' $PasswordFile
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $KeyStore)) {
        Remove-Item -LiteralPath $PasswordFile -Force -ErrorAction SilentlyContinue
        throw '키를 만들지 못했어요.'
    }
    Write-Host "서명 키를 만들었어요: $KeysDir"
    Write-Host '이 폴더를 잃으면 같은 서명으로 업데이트할 수 없어요. USB 같은 오프라인 저장소에 백업해 두세요.'
}

function Select-ApkFile {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = '서명할 APK 고르기'
    $dialog.Filter = 'APK (*.apk)|*.apk'
    $dialog.Multiselect = $true
    if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { return @() }
    return $dialog.FileNames
}

function Invoke-Signing([string]$Path) {
    $source = (Resolve-Path -LiteralPath $Path).ProviderPath
    if ([IO.Path]::GetExtension($source) -ne '.apk') { throw "APK 파일이 아니에요: $source" }

    $folder = Split-Path -Parent $source
    $name = [IO.Path]::GetFileNameWithoutExtension($source) -replace '-(unsigned|signed)$', ''
    $target = Join-Path $folder "$name-signed.apk"
    if ($target -eq $source) { $target = Join-Path $folder "$name-resigned.apk" }

    $javaBin = Find-JavaBin
    $java = Join-Path $javaBin 'java.exe'
    # 최신 Java의 경고 숨기기 (옛 Java는 모르는 옵션을 무시)
    $javaOptions = @('-XX:+IgnoreUnrecognizedVMOptions', '--enable-native-access=ALL-UNNAMED')
    $tools = Find-BuildTools
    $zipalign = Join-Path $tools.FullName 'zipalign.exe'
    $apksigner = Join-Path $tools.FullName 'lib\apksigner.jar'
    # 16KB 페이지 정렬 옵션은 build-tools 35부터
    if (([version]$tools.Name).Major -ge 35) { $align = @('-P', '16') } else { $align = @('-p') }

    # 파일 이름에 특수문자가 있어도 되게 임시 폴더에서 작업
    $work = Join-Path ([IO.Path]::GetTempPath()) ('sign-apk-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
    try {
        $in = Join-Path $work 'in.apk'
        $aligned = Join-Path $work 'aligned.apk'
        $out = Join-Path $work 'out.apk'
        Copy-Item -LiteralPath $source -Destination $in

        & $zipalign -f @align 4 $in $aligned
        if ($LASTEXITCODE -ne 0) { throw "APK를 정렬하지 못했어요. 파일이 깨졌을 수 있어요: $source" }

        & $java @javaOptions -jar $apksigner sign --ks $KeyStore --ks-key-alias $Alias --ks-pass "file:$PasswordFile" --out $out $aligned
        if ($LASTEXITCODE -ne 0) { throw "서명하지 못했어요: $source" }

        $certs = & $java @javaOptions -jar $apksigner verify --print-certs $out
        if ($LASTEXITCODE -ne 0) { throw "서명 확인에 실패했어요: $source" }

        Copy-Item -LiteralPath $out -Destination $target -Force
        Write-Host "서명 완료: $target"
        $certs | Where-Object { $_ -match 'certificate SHA-256' } | ForEach-Object { Write-Host "  $_" }
    }
    finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

try {
    if ($Init) {
        New-SigningKey
        exit 0
    }
    if (-not (Test-Path -LiteralPath $KeyStore) -or -not (Test-Path -LiteralPath $PasswordFile)) {
        throw "서명 키가 없어요: $KeysDir`n처음이면 'tools\sign-apk.cmd -Init', 백업이 있으면 keys 폴더를 되돌려 주세요."
    }
    if (-not $Apk) { $Apk = @(Select-ApkFile) }
    if (-not $Apk) { Write-Host '고른 파일이 없어요.'; exit 0 }
    foreach ($file in $Apk) { Invoke-Signing $file }
    exit 0
}
catch {
    Write-Host "오류: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
