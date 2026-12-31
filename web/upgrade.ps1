# Upgrade all installed Cockpit tools (Coffee, CTC) to their latest GitHub releases.
# Usage: irm https://cockpitdev.surge.sh/upgrade.ps1 | iex
param([switch]$Check)
$ErrorActionPreference = "Stop"
foreach ($tool in @('coffee', 'ctc')) {
  $cmd = Get-Command $tool -ErrorAction SilentlyContinue
  if ($cmd) {
    Write-Host ""
    Write-Host "  ☕ Upgrading $tool..." -ForegroundColor Yellow
    if ($Check) { & $tool upgrade --check } else { & $tool upgrade }
  } else {
    Write-Host "  · $tool not installed — skipping" -ForegroundColor DarkGray
  }
}
