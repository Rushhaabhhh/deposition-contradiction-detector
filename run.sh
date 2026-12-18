#!/usr/bin/env bash
set -euo pipefail

# Single fail-safe launcher for Deposition Contradiction Detector.
# Works from any directory:
#   1. Detects node (>= 20.9) & npm (loading nvm / Volta / Homebrew paths if present)
#   2. Auto-installs Node 22 LTS + npm in user-space (via nvm/brew) if missing or outdated
#   3. Installs npm dependencies if missing or out of date
#   4. Builds the Next.js production bundle if missing or source changed
#   5. Picks a free port starting at PORT (default 3000) and starts Next.js

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Load common Node/npm PATH locations for non-interactive shells
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
[ -d "$HOME/.volta/bin" ] && export PATH="$HOME/.volta/bin:$PATH"
[ -d "/opt/homebrew/bin" ] && export PATH="/opt/homebrew/bin:$PATH"
[ -d "/usr/local/bin" ] && export PATH="/usr/local/bin:$PATH"

has_valid_node_and_npm() {
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 || return 1
  local major minor
  major="$(node -p "process.versions.node.split('.')[0]")"
  minor="$(node -p "process.versions.node.split('.')[1]")"
  [ "$major" -gt 20 ] || { [ "$major" -eq 20 ] && [ "$minor" -ge 9 ]; }
}

install_node_and_npm() {
  echo "→ Node.js (>= 20.9) and npm not found. Installing Node.js 22 LTS..."

  # 1. Existing nvm
  if command -v nvm >/dev/null 2>&1; then
    nvm install 22 && nvm use 22
    return 0
  fi

  # 2. Homebrew on macOS
  if command -v brew >/dev/null 2>&1; then
    brew install node@22
    export PATH="$(brew --prefix node@22)/bin:$PATH"
    return 0
  fi

  # 3. User-space nvm install (no sudo required; works on Linux & macOS)
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
  elif command -v wget >/dev/null 2>&1; then
    wget -qO- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
  else
    echo "✖ Neither curl nor wget is available to install Node.js automatically."
    echo "  Please install Node.js >= 20.9 from https://nodejs.org and re-run ./run.sh"
    exit 1
  fi

  # shellcheck disable=SC1091
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
  nvm install 22 && nvm use 22
}

if ! has_valid_node_and_npm; then
  install_node_and_npm
  if ! has_valid_node_and_npm; then
    echo "✖ Failed to set up Node.js (>= 20.9) and npm. Please install from https://nodejs.org."
    exit 1
  fi
fi

echo "✓ Using Node $(node -v) and npm $(npm -v)"

# Install dependencies if node_modules/next is missing or lockfile changed
if [ ! -x "node_modules/.bin/next" ] || { [ -f "package-lock.json" ] && [ -f "node_modules/.package-lock.json" ] && [ "package-lock.json" -nt "node_modules/.package-lock.json" ]; }; then
  echo "→ Installing dependencies..."
  if [ -f "package-lock.json" ]; then
    npm ci --no-audit --no-fund
  else
    npm install --no-audit --no-fund
  fi
fi

# Build production bundle if missing or source/config files changed
NEEDS_BUILD=0
if [ ! -f ".next/BUILD_ID" ]; then
  NEEDS_BUILD=1
elif [ -n "$(find src package.json next.config.ts postcss.config.mjs -type f -newer .next/BUILD_ID 2>/dev/null | head -n 1)" ]; then
  NEEDS_BUILD=1
fi

if [ "$NEEDS_BUILD" -eq 1 ]; then
  echo "→ Building production bundle..."
  npm run build
fi

# Find a free port starting at PORT (default 3000)
PORT="${PORT:-3000}"
MAX_PORT=$((PORT + 50))
while ! node -e "const net=require('net');const s=net.createServer();s.once('error',()=>process.exit(1));s.once('listening',()=>s.close(()=>process.exit(0)));s.listen(${PORT});" >/dev/null 2>&1; do
  PORT=$((PORT + 1))
  if [ "$PORT" -gt "$MAX_PORT" ]; then
    echo "✖ Could not find a free port up to ${MAX_PORT}."
    exit 1
  fi
done

echo ""
echo "⚖️  Deposition Contradiction Detector"
echo "   URL: http://localhost:${PORT}"
echo "   6 bundled cases work immediately offline in Sample Mode."
echo "   For live custom transcripts: click 'API Key' in the app or set a key in .env.local."
echo ""

exec ./node_modules/.bin/next start -p "${PORT}"
