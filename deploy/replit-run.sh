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
trap 'kill "$KS_PID" 2>/dev/null || true' EXIT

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

# Optional OpenTelemetry collector sidecar (Phase 6 observability).
# The Reserved VM runs every process from this one script, so the
# collector — when wanted — runs here as a third internal process,
# exactly as the key service does. It is strictly opt-in: only when the
# operator points ALETHEIA_OTEL_COLLECTOR_BIN at a collector binary
# (otelcol-contrib; not part of the app image) AND no external OTLP
# endpoint is already configured. With it absent, telemetry stays off
# (the SDK initializes only when OTEL_EXPORTER_OTLP_ENDPOINT is set)
# and startup behaviour is unchanged. Traces/metrics are operational,
# disposable data — they land in $ALETHEIA_OTEL_DIR on the deployment
# filesystem and are never evidence records.
OTEL_PID=""
if [ -n "${ALETHEIA_OTEL_COLLECTOR_BIN:-}" ] && [ -x "${ALETHEIA_OTEL_COLLECTOR_BIN}" ] && [ -z "${OTEL_EXPORTER_OTLP_ENDPOINT:-}" ]; then
  OTEL_DIR="${ALETHEIA_OTEL_DIR:-./.aletheia-otel}"
  mkdir -p "$OTEL_DIR"
  sed "s#/var/lib/otel#${OTEL_DIR}#g" deploy/otel/collector.yaml > "$OTEL_DIR/collector.yaml"
  "$ALETHEIA_OTEL_COLLECTOR_BIN" --config "$OTEL_DIR/collector.yaml" \
    > "$OTEL_DIR/collector.log" 2>&1 &
  OTEL_PID=$!
  trap 'kill "$KS_PID" 2>/dev/null || true; [ -n "$OTEL_PID" ] && kill "$OTEL_PID" 2>/dev/null || true' EXIT
  export OTEL_EXPORTER_OTLP_ENDPOINT="http://127.0.0.1:4318"
  export OTEL_EXPORTER_OTLP_PROTOCOL="http/protobuf"
  echo "replit-run: OTEL collector sidecar started (pid $OTEL_PID), traces+metrics -> $OTEL_DIR"
fi

# F4 (v23 Phase 1): the demo routes signing through the key service above.
# NODE_ENV=production activates the production guard: startup fails if any
# signer is file-backed. No file signer is configured here.
export NODE_ENV="${NODE_ENV:-production}"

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
