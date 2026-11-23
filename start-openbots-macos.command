#!/bin/sh
set -u

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
cd "$ROOT" || exit 1

[ "$(uname -s)" = "Darwin" ] || {
  printf '%s\n' "This launcher is for macOS. On other platforms run: bun run dev:desktop"
  exit 1
}

find_executable() {
  for candidate in "$@"; do
    [ -n "$candidate" ] || continue
    [ -x "$candidate" ] || continue
    printf '%s\n' "$candidate"
    return 0
  done
  return 1
}

BUN=$(find_executable "$(command -v bun 2>/dev/null || true)" "$HOME/.bun/bin/bun" /opt/homebrew/bin/bun /usr/local/bin/bun) || {
  printf '%s\n' "" "OpenBots Desktop Launcher" "" "ERROR: Bun was not found." "" "Install Bun:" "" "  curl -fsSL https://bun.sh/install | bash" "" "Then open a new terminal and run this launcher again."
  exit 1
}

# Finder starts scripts with a minimal PATH, so include the usual Node.js install
# locations but never source shell configuration files.
node_candidates() {
  printf '%s\n' "$(command -v node 2>/dev/null || true)"
  # Homebrew installs a versioned formula under `opt/` without linking it as `node`, so a machine
  # that only has `node@22` would otherwise look like it has no Node at all.
  printf '%s\n' \
    /opt/homebrew/opt/node@22/bin/node \
    /usr/local/opt/node@22/bin/node \
    /opt/homebrew/bin/node \
    /usr/local/bin/node \
    "$HOME/.volta/bin/node" \
    "$HOME/.local/share/fnm/aliases/default/bin/node"
  printf '%s\n' "$HOME"/.nvm/versions/node/*/bin/node
  printf '%s\n' "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node
}

candidates=$(mktemp "${TMPDIR:-/tmp}/openbots-node.XXXXXX") || exit 1
node_candidates > "$candidates"

NODE=""
while IFS= read -r candidate; do
  [ -x "$candidate" ] || continue
  if "$BUN" "$ROOT/packages/desktop/scripts/check-runtime.ts" --node "$candidate" >/dev/null 2>&1; then
    NODE=$candidate
    break
  fi
done < "$candidates"
rm -f "$candidates"

if [ -z "$NODE" ]; then
  printf '%s\n' "OpenBots Desktop Launcher" ""
  "$BUN" "$ROOT/packages/desktop/scripts/check-runtime.ts" || true
  exit 1
fi

# Bun launches Electron and Vite as child processes; they must find the same Node.js.
PATH="$(dirname "$NODE"):$(dirname "$BUN"):$PATH"
export PATH

if ! "$BUN" "$ROOT/packages/desktop/scripts/check-runtime.ts" >/dev/null 2>&1; then
  printf '%s\n' "OpenBots Desktop Launcher" ""
  "$BUN" "$ROOT/packages/desktop/scripts/check-runtime.ts" || true
  exit 1
fi

if [ ! -d "$ROOT/node_modules" ] || [ ! -e "$ROOT/packages/desktop/node_modules/electron" ] || [ ! -e "$ROOT/packages/desktop/node_modules/electron-vite" ]; then
  printf '%s\n' "" "OpenBots dependencies are not installed." "" "Run:" "" "  bun install" "" "Then run this launcher again."
  exit 1
fi

printf '%s\n' \
  "========================================" \
  "        OpenBots Desktop Launcher" \
  "========================================" \
  ""

printf 'Platform       : %s\n' "macOS $(uname -m)"
printf 'Node.js        : %s\n' "$("$NODE" --version)"
printf 'Bun            : %s\n' "$("$BUN" --version)"
printf 'Project        : %s\n' "$ROOT"
printf 'Runtime Check  : PASSED\n'
printf 'Dependencies   : READY\n'
printf '\nStarting OpenBots Desktop...\n\n'
printf 'Running: bun run dev:desktop\n\n'

exec "$BUN" run dev:desktop
