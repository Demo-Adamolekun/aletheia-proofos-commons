#!/usr/bin/env bash
# Demo launcher for the Advisor Science Service in the Replit Reserved
# VM deployment (Phase 3) — the science sibling of
# deploy/demo-key-service.mjs, following the same posture:
#
# - a separate process inside the same deployment, bound to localhost
#   only (127.0.0.1, fixed internal port): the deployment exposes a
#   single external port (the app's), and the science service is never
#   reachable from outside the VM;
# - a per-deployment bearer token generated once into
#   <work-dir>/auth-token (mode 0600) and reused on later starts, which
#   the service requires on every /v1/ route (ADVISOR_SCIENCE_TOKEN)
#   and the app presents on every call — one generated secret shared by
#   exactly two processes, mirroring KEY_SERVICE_TOKEN;
# - on success it prints the two lines the caller copies into the app's
#   environment:
#       ADVISOR_SCIENCE_URL=http://127.0.0.1:<port>
#       ADVISOR_SCIENCE_TOKEN=<token>
#   and writes the uvicorn PID to <work-dir>/science.pid so the caller
#   can stop the process on exit.
#
# The Python environment is prepared by
# deploy/prepare-science-service.sh (venv + requirements install,
# stamp-skipped when warm). Logs go to <work-dir>/science.log.
#
# Usage: bash deploy/demo-science-service.sh <work-dir>
# Env:   ADVISOR_SCIENCE_PORT (default 8091), ADVISOR_SCIENCE_HOST
#        (default 127.0.0.1 — do not widen: see above).
set -euo pipefail

WORK_DIR="${1:?usage: demo-science-service.sh <work-dir>}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVICE_DIR="$REPO_ROOT/services/advisor-science"
HOST="${ADVISOR_SCIENCE_HOST:-127.0.0.1}"
PORT="${ADVISOR_SCIENCE_PORT:-8091}"
LOG="$WORK_DIR/science.log"
PID_FILE="$WORK_DIR/science.pid"
TOKEN_FILE="$WORK_DIR/auth-token"

mkdir -p "$WORK_DIR"

bash "$REPO_ROOT/deploy/prepare-science-service.sh" "$WORK_DIR"

# Which environment layout did prepare produce? ("<hash> venv|target";
# the stamp has no trailing newline, so read reports failure after a
# successful read — validate the value instead of trusting the status)
LAYOUT="venv"
if [ -f "$WORK_DIR/requirements.sha256" ]; then
  _stamp_hash=""
  read -r _stamp_hash LAYOUT < "$WORK_DIR/requirements.sha256" || true
  [ "$LAYOUT" = "target" ] || LAYOUT="venv"
fi

# Per-deployment bearer token: generated once, persisted 0600, reused
# on restart so the app's environment keeps working across restarts.
if [ -f "$TOKEN_FILE" ]; then
  TOKEN="$(cat "$TOKEN_FILE")"
else
  TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  (umask 077; printf '%s' "$TOKEN" > "$TOKEN_FILE")
fi

# A previous instance from an earlier boot of this script may still be
# running (the work dir survives restarts on the Reserved VM); stop it
# before binding the port again.
if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    kill "$OLD_PID" 2>/dev/null || true
    sleep 1
  fi
  rm -f "$PID_FILE"
fi

echo "science-service: starting uvicorn on $HOST:$PORT (layout: $LAYOUT, log: $LOG)" >&2
(
  cd "$SERVICE_DIR"
  if [ "$LAYOUT" = "target" ]; then
    PYTHONPATH="$WORK_DIR/pylibs" ADVISOR_SCIENCE_TOKEN="$TOKEN" nohup python3 -m uvicorn app.main:app \
      --host "$HOST" --port "$PORT" --workers 1 \
      >> "$LOG" 2>&1 &
  else
    ADVISOR_SCIENCE_TOKEN="$TOKEN" nohup "$WORK_DIR/venv/bin/uvicorn" app.main:app \
      --host "$HOST" --port "$PORT" --workers 1 \
      >> "$LOG" 2>&1 &
  fi
  echo $! > "$PID_FILE"
)

# Readiness: /health is unauthenticated by design (it exposes only the
# service name and version) precisely so this probe — and the run
# script's monitoring — can poll it without holding the token.
for _ in $(seq 1 60); do
  if python3 - "$HOST" "$PORT" <<'PYEOF' 2>/dev/null
import sys, urllib.request
host, port = sys.argv[1], sys.argv[2]
try:
    with urllib.request.urlopen(f"http://{host}:{port}/health", timeout=2) as res:
        sys.exit(0 if res.status == 200 else 1)
except Exception:
    sys.exit(1)
PYEOF
  then
    printf 'ADVISOR_SCIENCE_URL=http://%s:%s\nADVISOR_SCIENCE_TOKEN=%s\n' "$HOST" "$PORT" "$TOKEN"
    echo "science-service: healthy on $HOST:$PORT (pid $(cat "$PID_FILE"))" >&2
    exit 0
  fi
  sleep 1
done

echo "science-service: did not become healthy within 60s; last log lines:" >&2
tail -n 50 "$LOG" >&2 2>/dev/null || true
exit 1
