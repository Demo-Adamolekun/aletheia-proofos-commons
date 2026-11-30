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
grep '^KEY_SERVICE_' "$KS_DIR/ks.out" \
  | sed 's/host\.docker\.internal/127.0.0.1/' > "$KS_DIR/ks.env"
set -a; . "$KS_DIR/ks.env"; set +a

npm run start
