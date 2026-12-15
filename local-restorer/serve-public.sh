#!/usr/bin/env bash
# Serve the restorer from this computer to the deployed Unfade app, for free.
#
#   local-restorer/serve-public.sh              # start everything, point production at it
#   local-restorer/serve-public.sh --no-deploy  # start the restorer and tunnel only
#
# What it does:
#   1. Starts the restorer (server.py) on 127.0.0.1:7860, unless one is already running.
#   2. Opens a Cloudflare quick tunnel to it (free, no account; new URL each run).
#   3. Sets SELFHOSTED_RESTORER_URL in Vercel Production to that URL and
#      redeploys production, so the app uses it.
#   4. Keeps the Mac awake and runs until Ctrl+C, which stops what it started.
#
# One-time setup:
#   - The venv:   cd local-restorer && uv venv --python 3.11 .venv &&
#                 uv pip install --python .venv/bin/python -r requirements.txt
#   - cloudflared on PATH (https://github.com/cloudflare/cloudflared/releases)
#   - The repo linked to the Vercel project (npx vercel link), and in Vercel
#     Production: RESTORATION_PROVIDER=selfhosted and SELFHOSTED_RESTORER_TOKEN
#     set to the contents of the token file below (this script creates it).
#
# The token never leaves this machine except through `vercel env`, and is never printed.
set -euo pipefail

PORT=7860
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
STATE_DIR="$HOME/.config/unfade"
TOKEN_FILE="$STATE_DIR/restorer-token"
LOG_DIR="$HOME/Library/Logs/unfade-restorer"
SITE="https://unfade.vercel.app"
DEPLOY=1
[ "${1:-}" = "--no-deploy" ] && DEPLOY=0

say() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { say "ERROR: $*" >&2; exit 1; }

command -v cloudflared >/dev/null || die "cloudflared is not on PATH."
[ -x "$HERE/.venv/bin/uvicorn" ] || die "No venv at $HERE/.venv (see one-time setup at the top of this script)."
mkdir -p "$STATE_DIR" "$LOG_DIR"
# Check the Vercel link before opening a tunnel: quick tunnels are rate-limited.
if [ "$DEPLOY" = 1 ] && [ ! -f "$REPO/.vercel/project.json" ]; then
  die "$REPO is not linked to the Vercel project. Run: cd $REPO && npx vercel link"
fi

if [ ! -s "$TOKEN_FILE" ]; then
  (umask 077 && openssl rand -hex 32 > "$TOKEN_FILE")
  say "Created a new restorer token in $TOKEN_FILE."
  say "Set it in Vercel once: tr -d '\\n' < $TOKEN_FILE | npx vercel env add SELFHOSTED_RESTORER_TOKEN production --sensitive"
fi

PIDS=""
cleanup() {
  [ -n "$PIDS" ] && kill $PIDS 2>/dev/null || true
  say "Stopped. Restorations on $SITE fail until this script runs again."
}
# Clean up once on any exit; Ctrl+C or a kill exits through it.
trap cleanup EXIT
trap 'exit 130' INT TERM

# 1. Restorer
if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
  say "A restorer is already running on port $PORT; using it."
else
  say "Starting the restorer (log: $LOG_DIR/restorer.log)..."
  (cd "$HERE" && RESTORER_TOKEN="$(cat "$TOKEN_FILE")" exec .venv/bin/uvicorn server:app \
    --host 127.0.0.1 --port "$PORT") >"$LOG_DIR/restorer.log" 2>&1 &
  PIDS="$PIDS $!"
  for _ in $(seq 1 60); do
    curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
    sleep 1
  done
  curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 || die "The restorer did not start; see $LOG_DIR/restorer.log."
fi

# 2. Tunnel
TUNNEL_LOG="$LOG_DIR/tunnel.log"
: >"$TUNNEL_LOG"
say "Opening a Cloudflare tunnel (log: $TUNNEL_LOG)..."
cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT" >"$TUNNEL_LOG" 2>&1 &
PIDS="$PIDS $!"
URL=""
for _ in $(seq 1 60); do
  URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -1 || true)"
  [ -n "$URL" ] && break
  sleep 1
done
[ -n "$URL" ] || die "No tunnel URL after 60s; see $TUNNEL_LOG."
# A new quick-tunnel hostname can take a little while to resolve.
for _ in $(seq 1 60); do
  curl -fsS "$URL/health" >/dev/null 2>&1 && break
  sleep 2
done
curl -fsS "$URL/health" >/dev/null 2>&1 || die "$URL does not answer; see $TUNNEL_LOG."
say "Restorer reachable at $URL"

# 3. Point production at it
if [ "$DEPLOY" = 1 ]; then
  cd "$REPO"
  say "Setting SELFHOSTED_RESTORER_URL in Vercel Production..."
  printf %s "$URL" | npx vercel env update SELFHOSTED_RESTORER_URL --environment production --yes \
    >"$LOG_DIR/env-update.log" 2>&1 \
    || die "Could not update SELFHOSTED_RESTORER_URL; see $LOG_DIR/env-update.log."
  say "Redeploying production (about 2 minutes)..."
  npx vercel redeploy "$SITE" --target production >"$LOG_DIR/redeploy.log" 2>&1 \
    || die "Redeploy failed; see $LOG_DIR/redeploy.log."
  say "Production is live and uses this computer for restorations."
else
  say "--no-deploy: Vercel was not changed."
fi

# 4. Stay up
say "Running. Keep this window open; Ctrl+C stops the restorer and tunnel."
if command -v caffeinate >/dev/null; then
  caffeinate -i -w $$ &
fi
# Exit (and clean up) if either process dies.
while :; do
  for pid in $PIDS; do
    kill -0 "$pid" 2>/dev/null || die "A process stopped unexpectedly; see the logs in $LOG_DIR."
  done
  sleep 5
done
