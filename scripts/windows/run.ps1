# STOCK 서버를 켜두는 반복 실행기. 작업 스케줄러("STOCK Server")가 부팅 때 SYSTEM 권한으로 실행해요
# 서버가 꺼지면 5초 뒤 다시 켜요. 설명: docs/WINDOWS-SERVER.md
$ErrorActionPreference = 'Continue'
$Root = $PSScriptRoot
$Log = Join-Path $Root 'server.log'
$NodeRun = Join-Path $Root 'node-run.cmd'

function Write-Log([string]$msg) {
  # ASCII로만 남겨서 인코딩이 섞이지 않게
  Add-Content -LiteralPath $Log -Value "[stock] $msg $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
}

while ($true) {
  # 로그가 5MB 넘으면 하나만 남기고 정리
  if ((Test-Path -LiteralPath $Log) -and ((Get-Item -LiteralPath $Log).Length -gt 5MB)) {
    Move-Item -LiteralPath $Log -Destination "$Log.1" -Force
  }
  Write-Log 'server start'
  # node-run.cmd: node 실행 + 로그 이어 쓰기 (경로 따옴표를 cmd가 처리하게)
  & cmd.exe /d /c $NodeRun
  Write-Log "server exited (code $LASTEXITCODE), restart in 5s"
  Start-Sleep -Seconds 5
}
