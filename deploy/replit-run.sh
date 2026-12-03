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

# F4 (v23 Phase 1): the demo routes signing through the key service above.
# NODE_ENV=production activates the production guard: startup fails if any
# signer is file-backed. No file signer is configured here.
export NODE_ENV="${NODE_ENV:-production}"

npm run start
