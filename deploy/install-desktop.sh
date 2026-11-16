#!/usr/bin/env bash
set -euo pipefail

# Install Eve Manager .desktop entry for a local AppImage or dev electron launch.
# Usage:
#   ./deploy/install-desktop.sh /path/to/Eve\ Manager-0.1.0.AppImage
#   ./deploy/install-desktop.sh --dev   # launcher runs npm run electron:dev from repo root

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons"
DESKTOP_FILE="$DESKTOP_DIR/eve-manager.desktop"

MODE="appimage"
EXEC_PATH=""

if [[ "${1:-}" == "--dev" ]]; then
  MODE="dev"
elif [[ -n "${1:-}" ]]; then
  EXEC_PATH="$(readlink -f "$1")"
else
  echo "Usage: $0 /path/to/Eve Manager.AppImage  OR  $0 --dev"
  exit 1
fi

mkdir -p "$DESKTOP_DIR" "$ICON_DIR"

if [[ "$MODE" == "dev" ]]; then
  EXEC="env EVE_MANAGER_MODE=local bash -lc 'cd \"$ROOT\" && npm run electron:dev'"
  COMMENT="Eve Manager (development)"
else
  chmod +x "$EXEC_PATH" 2>/dev/null || true
  EXEC="\"$EXEC_PATH\""
  COMMENT="Eve Manager"
fi

cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Eve Manager
Comment=$COMMENT
Exec=$EXEC
Icon=utilities-terminal
Terminal=false
Categories=Game;Utility;
StartupWMClass=Eve Manager
EOF

chmod +x "$DESKTOP_FILE"
update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true

echo "Installed $DESKTOP_FILE"
echo "It should appear in your application menu; pin or copy to desktop from there."