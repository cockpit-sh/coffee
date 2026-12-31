#!/usr/bin/env bash
# Upgrade all installed Cockpit tools (Coffee, CTC) to their latest GitHub releases.
# Usage: curl -fsSL https://cockpitdev.surge.sh/upgrade.sh | bash
set -euo pipefail
for tool in coffee ctc; do
  if command -v "$tool" >/dev/null 2>&1; then
    echo ""
    echo "  ☕ Upgrading $tool..."
    "$tool" upgrade "$@"
  else
    echo "  · $tool not installed — skipping"
  fi
done
