<#
.SYNOPSIS
  Run / build aplikasi mobile Bookinaja untuk STAGING atau PRODUCTION.

.DESCRIPTION
  Membungkus perbedaan environment (API_BASE_URL, LINK_HOST) jadi satu tempat,
  supaya build staging tak pernah salah nunjuk ke prod (atau sebaliknya).

  Environment:
    staging -> API https://dev-api.bookinaja.com/api/v1 , link dev.bookinaja.com
    prod    -> API https://bookinaja.com/api/v1         , link bookinaja.com

  Action:
    run  -> flutter run (debug, device tersambung / emulator)
    apk  -> build APK release (bagi manual / uji di HP)
    aab  -> build App Bundle release (unggah ke Google Play)
    ios  -> build iOS release (butuh macOS; no-codesign untuk cek compile)

.EXAMPLE
  ./scripts/app.ps1 run staging
  ./scripts/app.ps1 apk staging
  ./scripts/app.ps1 aab prod
#>
param(
  [Parameter(Mandatory = $true)][ValidateSet('run', 'apk', 'aab', 'ios')] [string]$Action,
  [Parameter(Mandatory = $true)][ValidateSet('staging', 'prod')]         [string]$Env
)

$ErrorActionPreference = 'Stop'
# Jalankan dari root proyek Flutter (folder yang memuat pubspec.yaml).
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

# Lokasi flutter: PATH dulu, fallback ke D:\src\flutter\bin (PowerShell 5.1-safe).
$flutterCmd = Get-Command flutter -ErrorAction SilentlyContinue
if ($flutterCmd) { $flutter = $flutterCmd.Source } else { $flutter = 'D:\src\flutter\bin\flutter.bat' }
if (-not (Test-Path $flutter)) { throw "flutter tidak ditemukan (PATH / D:\src\flutter\bin)." }

# --- Konfigurasi per-environment (satu-satunya sumber kebenaran) --------------
if ($Env -eq 'staging') {
  $apiBase  = 'https://dev-api.bookinaja.com/api/v1'
  $linkHost = 'dev.bookinaja.com'
} else {
  $apiBase  = 'https://bookinaja.com/api/v1'
  $linkHost = 'bookinaja.com'
}

$defines = @(
  "--dart-define=API_BASE_URL=$apiBase",
  "--dart-define=LINK_HOST=$linkHost"
)

Write-Host "== Bookinaja mobile ==" -ForegroundColor Cyan
Write-Host "  action : $Action"
Write-Host "  env    : $Env"
Write-Host "  api    : $apiBase"
Write-Host "  link   : $linkHost`n"

switch ($Action) {
  'run' { & $flutter run @defines }
  'apk' { & $flutter build apk --release @defines }
  'aab' { & $flutter build appbundle --release @defines }
  'ios' { & $flutter build ios --release --no-codesign @defines }
}
if ($LASTEXITCODE -ne 0) { throw "flutter $Action gagal (exit $LASTEXITCODE)." }

if ($Action -eq 'apk')  { Write-Host "`nAPK: build/app/outputs/flutter-apk/app-release.apk" -ForegroundColor Green }
if ($Action -eq 'aab')  { Write-Host "`nAAB: build/app/outputs/bundle/release/app-release.aab" -ForegroundColor Green }
