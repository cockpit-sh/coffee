# Cockpit Terminal Companion (CTC) — PowerShell installer & upgrader
# Install: irm https://cockpitdev.surge.sh/install.ps1 | iex
# Upgrade: irm https://cockpitdev.surge.sh/install.ps1 | iex -ArgumentList '-Upgrade'
param([switch]$Upgrade)
$ErrorActionPreference = "Stop"

$tool = "ctc"
$repo = "cockpit-sh/ctc"
$label = if ($Upgrade) { "upgrader" } else { "installer" }
$action = if ($Upgrade) { "Upgraded" } else { "Installed" }

Write-Host ""
Write-Host "  ☕ Cockpit Terminal Companion (CTC) — $label" -ForegroundColor Yellow
Write-Host ""

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "  ✗ Node.js (v18+) is required but not found." -ForegroundColor Red
  Write-Host "    Install it from https://nodejs.org and re-run this installer."
  exit 1
}
$verRaw = (& node -v) -replace '^v',''
$verMajor = [int]($verRaw.Split('.')[0])
if ($verMajor -lt 18) {
  Write-Host "  ✗ Node.js v18+ is required (found v$verRaw)." -ForegroundColor Red
  Write-Host "    Please upgrade: https://nodejs.org"
  exit 1
}
Write-Host "  ✓ Node v$verRaw found" -ForegroundColor Green

$installDir = Join-Path $env:USERPROFILE ".cockpit\bin"
$scriptPath = Join-Path $installDir "$tool.js"
$cmdPath = Join-Path $installDir "$tool.cmd"
$ps1Path = Join-Path $installDir "$tool.ps1"
New-Item -ItemType Directory -Force -Path $installDir | Out-Null

$releaseBase = "https://github.com/$repo/releases/latest/download"
$fallbackBase = "https://cockpitdev.surge.sh"
$tmp = Join-Path $env:TEMP "cockpit-$tool-$([guid]::NewGuid().ToString('N')).js"

Write-Host "  → Downloading $tool from GitHub Releases..."
$downloaded = $false
try {
  Invoke-WebRequest -Uri "$releaseBase/$tool.js" -OutFile $tmp -UseBasicParsing -TimeoutSec 60
  $downloaded = $true
} catch {
  Write-Host "  → GitHub Releases unavailable; trying $fallbackBase..."
  try {
    Invoke-WebRequest -Uri "$fallbackBase/$tool.js" -OutFile $tmp -UseBasicParsing -TimeoutSec 60
    $downloaded = $true
  } catch {}
}
if (-not $downloaded -or -not (Test-Path $tmp) -or (Get-Item $tmp).Length -eq 0) {
  Write-Host "  ✗ Download failed." -ForegroundColor Red
  exit 1
}

# Verify checksum when available
try {
  $sums = (Invoke-WebRequest -Uri "$releaseBase/SHA256SUMS" -UseBasicParsing -TimeoutSec 20).Content
  $line = $sums -split "`n" | Where-Object { $_ -match "\s$tool\.js$" } | Select-Object -First 1
  if ($line) {
    $expect = ($line -split '\s+')[0].ToLower()
    $actual = (Get-FileHash -Path $tmp -Algorithm SHA256).Hash.ToLower()
    if ($actual -ne $expect) { throw "Checksum mismatch" }
    Write-Host "  ✓ Checksum verified" -ForegroundColor Green
  }
} catch {
  if ($_.Exception.Message -eq "Checksum mismatch") { Write-Host "  ✗ Checksum mismatch — aborting." -ForegroundColor Red; exit 1 }
}

Copy-Item -Path $tmp -Destination $scriptPath -Force
Remove-Item $tmp -Force -ErrorAction SilentlyContinue

@"
@echo off
node "%~dp0$tool.js" %*
"@ | Set-Content -Path $cmdPath -Encoding ASCII

@"
#!/usr/bin/env pwsh
node (Join-Path `$PSScriptRoot "$tool.js") @args
"@ | Set-Content -Path $ps1Path -Encoding UTF8

$markDir = Join-Path $env:USERPROFILE ".config\cockpit"
New-Item -ItemType Directory -Force -Path $markDir | Out-Null
"method=ps1" | Set-Content -Path (Join-Path $markDir "$tool.install") -Encoding ASCII

$installedVer = (& node $scriptPath --version 2>$null)
Write-Host "  ✓ $action to $installDir $installedVer" -ForegroundColor Green

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$installDir*") {
  [Environment]::SetEnvironmentVariable("Path", "$userPath;$installDir", "User")
  $env:Path = "$env:Path;$installDir"
  Write-Host "  ✓ Added $installDir to your user PATH" -ForegroundColor Green
  Write-Host "    Restart your terminal for PATH changes to take effect everywhere."
} else {
  Write-Host "  ✓ $installDir is already in PATH" -ForegroundColor Green
}

Write-Host ""
Write-Host "  ☕ Done! Run '$tool' to start your day." -ForegroundColor Yellow
Write-Host "     Upgrade anytime with: $tool upgrade"
Write-Host ""
