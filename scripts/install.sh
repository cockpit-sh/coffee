#!/usr/bin/env bash
# Coffee by Cockpit — installer for macOS & Linux
# Usage: curl -fsSL https://cockpitdev.surge.sh/install.sh | bash
set -euo pipefail

REPO_RAW="https://cockpitdev.surge.sh"
INSTALL_DIR="${COFFEE_INSTALL_DIR:-/usr/local/bin}"
FALLBACK_DIR="$HOME/.local/bin"
SCRIPT_NAME="coffee"

echo ""
echo "  ☕ Coffee by Cockpit — installer"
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
  else
    # try with sudo prompt if interactive
    if [ -t 0 ]; then
      echo "  → Installing to $INSTALL_DIR requires sudo."
      SUDO="sudo"
    else
      TARGET="$FALLBACK_DIR"
      SUDO=""
      mkdir -p "$TARGET"
      echo "  → No write access to $INSTALL_DIR; using $TARGET"
    fi
  fi
else
  SUDO=""
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

echo "  → Downloading coffee..."
curl -fsSL "$REPO_RAW/coffee.js" -o "$TMP/coffee.js"

if [ ! -s "$TMP/coffee.js" ]; then
  echo "  ✗ Download failed."
  exit 1
fi

# Install
if [ "${SUDO:-}" = "sudo" ] && [ "$TARGET" = "$INSTALL_DIR" ]; then
  sudo mkdir -p "$TARGET"
  sudo mv "$TMP/coffee.js" "$TARGET/$SCRIPT_NAME"
  sudo chmod +x "$TARGET/$SCRIPT_NAME"
else
  mkdir -p "$TARGET"
  mv "$TMP/coffee.js" "$TARGET/$SCRIPT_NAME"
  chmod +x "$TARGET/$SCRIPT_NAME"
fi

echo "  ✓ Installed to $TARGET/$SCRIPT_NAME"

# PATH hint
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
echo "  ☕ Done! Run 'coffee' to start your day."
echo "     Tip: add 'coffee' to your shell profile to see it on every new tab."
echo ""
