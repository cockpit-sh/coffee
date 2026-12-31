# Coffee by Cockpit — PowerShell installer
# Usage: irm https://cockpitdev.surge.sh/install.ps1 | iex
$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  ☕ Coffee by Cockpit — installer" -ForegroundColor Yellow
Write-Host ""

# Check Node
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
$scriptPath = Join-Path $installDir "coffee.js"
$cmdPath = Join-Path $installDir "coffee.cmd"
$ps1Path = Join-Path $installDir "coffee.ps1"

New-Item -ItemType Directory -Force -Path $installDir | Out-Null

$baseUrl = "https://cockpitdev.surge.sh"
Write-Host "  → Downloading coffee..."
Invoke-WebRequest -Uri "$baseUrl/coffee.js" -OutFile $scriptPath -UseBasicParsing

# Create wrappers
@"
@echo off
node "%~dp0coffee.js" %*
"@ | Set-Content -Path $cmdPath -Encoding ASCII

@"
#!/usr/bin/env pwsh
node (Join-Path $PSScriptRoot "coffee.js") @args
"@ | Set-Content -Path $ps1Path -Encoding UTF8

Write-Host "  ✓ Installed to $installDir" -ForegroundColor Green

# Add to PATH (user)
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
Write-Host "  ☕ Done! Run 'coffee' to start your day." -ForegroundColor Yellow
Write-Host "     Tip: add 'coffee' to your PowerShell profile to see it on every new tab."
Write-Host "          (run: notepad `$PROFILE)" 
Write-Host ""
