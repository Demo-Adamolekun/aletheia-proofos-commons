#!/usr/bin/env bash
# Replit Reserved VM entry point — Aletheia ProofOS Commons v22 demo.
# Starts the SoftHSM key service, exports the KEY_SERVICE_* values it
# prints, then serves the app (npm run start = cli.js serve) in the
# foreground. See docs/DEMO_DEPLOYMENT.md and this pack's README.md §1.
set -euo pipefail

KS_DIR="${ALETHEIA_KS_DIR:-./.aletheia-keyservice}"
mkdir -p "$KS_DIR"
rm -f "$KS_DIR/ks.out"

KEY_SERVICE_HOST=127.0.0.1 \
  node deploy/demo-key-service.mjs "$KS_DIR" \
  > "$KS_DIR/ks.out" 2> "$KS_DIR/ks.log" &
KS_PID=$!
SCIENCE_DIR="${ALETHEIA_SCIENCE_DIR:-./.aletheia-science}"
cleanup() {
  kill "$KS_PID" 2>/dev/null || true
  if [ -f "$SCIENCE_DIR/science.pid" ]; then
    kill "$(cat "$SCIENCE_DIR/science.pid" 2>/dev/null)" 2>/dev/null || true
  fi
}
trap cleanup EXIT

for _ in $(seq 1 60); do
  grep -q '^KEY_SERVICE_URL=' "$KS_DIR/ks.out" 2>/dev/null && break
  sleep 1
done
if ! grep -q '^KEY_SERVICE_URL=' "$KS_DIR/ks.out" 2>/dev/null; then
  # Observability only: if the key service never published its URL, dump
  # its captured stdout/stderr into this script's stderr (the deployment
  # log stream) before failing, so the startup failure is diagnosable.
  echo "replit-run: key service did not publish KEY_SERVICE_URL within 60s" >&2
  echo "----- $KS_DIR/ks.out -----" >&2
  cat "$KS_DIR/ks.out" >&2 2>/dev/null || true
  echo "----- $KS_DIR/ks.log -----" >&2
  cat "$KS_DIR/ks.log" >&2 2>/dev/null || true
  exit 1
fi
grep '^KEY_SERVICE_' "$KS_DIR/ks.out" \
  | sed 's/host\.docker\.internal/127.0.0.1/' > "$KS_DIR/ks.env"
set -a; . "$KS_DIR/ks.env"; set +a

# F4 (v23 Phase 1): the demo routes signing through the key service above.
# NODE_ENV=production activates the production guard: startup fails if any
# signer is file-backed. No file signer is configured here.
export NODE_ENV="${NODE_ENV:-production}"

# Advisor Science Service (Phase 3): a second sibling process inside
# this same Reserved VM, started by deploy/demo-science-service.sh —
# bound to 127.0.0.1 only (the deployment exposes a single external
# port, the app's), authenticated with a per-deployment bearer token
# the launcher generates into the science work dir, exactly the key
# service's posture one process over. The launcher prints
# ADVISOR_SCIENCE_URL / ADVISOR_SCIENCE_TOKEN lines, which are sourced
# into the app's environment below.
#
# A cold first boot installs the Python scientific stack into a venv
# (minutes). The wait is therefore generous but bounded — and bounded
# matters: if the service never becomes healthy, the demo still boots
# WITHOUT it. That is the honest degraded state, not a failure to hide:
# the advisor's science tools then answer their typed not_configured /
# unreachable results rather than invented numbers, and the science log
# tail is dumped into this deployment log so the cause is diagnosable.
mkdir -p "$SCIENCE_DIR"
rm -f "$SCIENCE_DIR/science.out"
bash deploy/demo-science-service.sh "$SCIENCE_DIR" \
  > "$SCIENCE_DIR/science.out" 2> "$SCIENCE_DIR/science.launch.log" &
SCIENCE_LAUNCH_PID=$!
SCIENCE_READY=0
for _ in $(seq 1 600); do
  if grep -q '^ADVISOR_SCIENCE_URL=' "$SCIENCE_DIR/science.out" 2>/dev/null; then
    SCIENCE_READY=1
    break
  fi
  if ! kill -0 "$SCIENCE_LAUNCH_PID" 2>/dev/null; then
    break # the launcher exited (failed) — stop waiting
  fi
  sleep 1
done
if [ "$SCIENCE_READY" = "1" ]; then
  grep '^ADVISOR_SCIENCE_' "$SCIENCE_DIR/science.out" > "$SCIENCE_DIR/science.env"
  set -a; . "$SCIENCE_DIR/science.env"; set +a
  echo "replit-run: advisor science service configured ($ADVISOR_SCIENCE_URL)"
else
  echo "replit-run: WARNING — advisor science service did not become ready;" >&2
  echo "replit-run: the demo will boot without it and the advisor's science" >&2
  echo "replit-run: tools will report themselves unavailable (not configured /" >&2
  echo "replit-run: unreachable) rather than fabricate results." >&2
  echo "----- $SCIENCE_DIR/science.launch.log -----" >&2
  cat "$SCIENCE_DIR/science.launch.log" >&2 2>/dev/null || true
  echo "----- $SCIENCE_DIR/science.log (tail) -----" >&2
  tail -n 50 "$SCIENCE_DIR/science.log" >&2 2>/dev/null || true
fi

# Migrations are applied by the migrator role, never the app role
# (ALETHEIA_PG_AUTO_MIGRATE=0 is the documented deployment posture), and
# nothing else in this deployment applies them: without this step, a
# republish that ships new migrations serves against a lagging schema —
# the app starts, health passes, and requests fail one by one on the
# first query that touches a missing table (the RFC-077 outage: every
# matter detail 500'd while the matter list kept working). Apply pending
# migrations now, before the app starts; db:migrate prefers
# ALETHEIA_POSTGRES_MIGRATOR_URL and falls back to ALETHEIA_POSTGRES_URL /
# DATABASE_URL. A failed migration stops the boot (set -e) instead of
# serving broken, and the app's own startup check names any migration
# still missing if this step could not run.
if [ "${ALETHEIA_PG_AUTO_MIGRATE:-1}" = "0" ] && { [ -n "${ALETHEIA_POSTGRES_MIGRATOR_URL:-}" ] || [ -n "${ALETHEIA_POSTGRES_URL:-}" ] || [ -n "${DATABASE_URL:-}" ]; }; then
  echo "replit-run: applying pending Postgres migrations (npm run db:migrate)"
  npm run db:migrate
fi

npm run start
