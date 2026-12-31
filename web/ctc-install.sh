#!/usr/bin/env bash
# Cockpit Terminal Companion (CTC) — installer & upgrader for macOS & Linux
# Install:  curl -fsSL https://cockpitdev.surge.sh/install.sh | bash
# Upgrade:  curl -fsSL https://cockpitdev.surge.sh/install.sh | bash -s -- --upgrade
set -euo pipefail

RELEASE_BASE="https://github.com/cockpit-sh/ctc/releases/latest/download"
FALLBACK_BASE="https://cockpitdev.surge.sh"
INSTALL_DIR="${CTC_INSTALL_DIR:-/usr/local/bin}"
FALLBACK_DIR="$HOME/.local/bin"
SCRIPT_NAME="ctc"
UPGRADE=0
for a in "$@"; do
  case "$a" in
    --upgrade|-u) UPGRADE=1 ;;
  esac
done

if [ "$UPGRADE" = "1" ]; then LABEL="upgrader"; ACTION="Upgraded"; else LABEL="installer"; ACTION="Installed"; fi

echo ""
echo "  ☕ Cockpit Terminal Companion (CTC) — $LABEL"
echo ""

# Check Node
if ! command -v node >/dev/null 2>&1; then
  echo "  ✗ Node.js (v18+) is required but not found."
  echo "    Install it from https://nodejs.org and re-run this installer."
  exit 1
fi
NODE_VER=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VER" -lt 18 ]; then
  echo "  ✗ Node.js v18+ is required (found $(node -v))."
  echo "    Please upgrade: https://nodejs.org"
  exit 1
fi
echo "  ✓ Node $(node -v) found"

# Pick install dir
TARGET="$INSTALL_DIR"
if [ ! -w "$INSTALL_DIR" ]; then
  if command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
    SUDO="sudo"
  elif [ -t 0 ]; then
    echo "  → Installing to $INSTALL_DIR requires sudo."
    SUDO="sudo"
  else
    TARGET="$FALLBACK_DIR"
    SUDO=""
    mkdir -p "$TARGET"
    echo "  → No write access to $INSTALL_DIR; using $TARGET"
  fi
else
  SUDO=""
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

echo "  → Downloading $SCRIPT_NAME from GitHub Releases..."
if ! curl -fsSL "$RELEASE_BASE/$SCRIPT_NAME.js" -o "$TMP/$SCRIPT_NAME.js"; then
  echo "  → GitHub Releases unavailable; trying $FALLBACK_BASE..."
  curl -fsSL "$FALLBACK_BASE/$SCRIPT_NAME.js" -o "$TMP/$SCRIPT_NAME.js"
fi

if [ ! -s "$TMP/$SCRIPT_NAME.js" ]; then
  echo "  ✗ Download failed."
  exit 1
fi

# Verify checksum when available
if curl -fsSL "$RELEASE_BASE/SHA256SUMS" -o "$TMP/SHA256SUMS" 2>/dev/null; then
  EXPECT=$(awk -v f="$SCRIPT_NAME.js" '$2 == f { print $1 }' "$TMP/SHA256SUMS" | head -n1 || true)
  if [ -n "$EXPECT" ]; then
    if command -v sha256sum >/dev/null 2>&1; then
      ACTUAL=$(sha256sum "$TMP/$SCRIPT_NAME.js" | awk '{print $1}')
    elif command -v shasum >/dev/null 2>&1; then
      ACTUAL=$(shasum -a 256 "$TMP/$SCRIPT_NAME.js" | awk '{print $1}')
    else
      ACTUAL=""
    fi
    if [ -n "$ACTUAL" ] && [ "$ACTUAL" != "$EXPECT" ]; then
      echo "  ✗ Checksum mismatch — aborting."
      exit 1
    fi
    [ -n "$ACTUAL" ] && echo "  ✓ Checksum verified"
  fi
fi

# Install atomically
if [ "${SUDO:-}" = "sudo" ] && [ "$TARGET" = "$INSTALL_DIR" ]; then
  sudo mkdir -p "$TARGET"
  sudo cp "$TMP/$SCRIPT_NAME.js" "$TARGET/$SCRIPT_NAME.new"
  sudo chmod 755 "$TARGET/$SCRIPT_NAME.new"
  sudo mv -f "$TARGET/$SCRIPT_NAME.new" "$TARGET/$SCRIPT_NAME"
else
  mkdir -p "$TARGET"
  cp "$TMP/$SCRIPT_NAME.js" "$TARGET/$SCRIPT_NAME.new"
  chmod 755 "$TARGET/$SCRIPT_NAME.new"
  mv -f "$TARGET/$SCRIPT_NAME.new" "$TARGET/$SCRIPT_NAME"
fi

# Record install method for `coffee upgrade`
MARK_DIR="$HOME/.config/cockpit"
mkdir -p "$MARK_DIR"
printf 'method=shell\n' > "$MARK_DIR/$SCRIPT_NAME.install"

INSTALLED_VER=$(node "$TARGET/$SCRIPT_NAME" --version 2>/dev/null || true)
echo "  ✓ $ACTION to $TARGET/$SCRIPT_NAME ${INSTALLED_VER}"

case ":$PATH:" in
  *":$TARGET:"*) ;;
  *)
    echo ""
    echo "  ! $TARGET is not in your PATH."
    if [ -n "${ZSH_VERSION:-}" ] || [ "$(basename "${SHELL:-}")" = "zsh" ]; then
      echo "    Add this to ~/.zshrc:"
    else
      echo "    Add this to ~/.bashrc:"
    fi
    echo "      export PATH=\"$TARGET:\$PATH\""
    ;;
esac

echo ""
echo "  ☕ Done! Run 'ctc' for first-time setup."
echo "     Upgrade anytime with: ctc upgrade"
echo ""
