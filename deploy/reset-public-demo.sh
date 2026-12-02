#!/bin/sh
# SPDX-License-Identifier: MPL-2.0
# Scheduled reset for the PUBLIC DEMO sandbox only (v23 Phase 7, F14).
#
# The public sandbox keeps its published shared password by design, so
# it is for curiosity only: shared logins make separation of duties
# untestable there (the sign-in page says so). This script is the
# scheduled reset mechanism: it destroys the demo stack's data and
# re-seeds the four demo accounts and the same three synthetic matters,
# so anything a visitor did is wiped on the schedule.
#
# Scheduling: deploy/systemd/aletheia-demo-reset.timer (weekly) runs
# the matching .service, which sets ALETHEIA_DEMO_RESET_CONFIRM and
# calls this script. It can also be run by hand by an operator.
#
# DEMO ONLY. The guard below refuses to run unless the operator has
# explicitly confirmed this is the disposable public demo: the reset
# destroys the database volume.
set -eu

if [ "${ALETHEIA_DEMO_RESET_CONFIRM:-}" != "public-demo-only" ]; then
  echo "reset-public-demo: refusing to run. This destroys the demo database." >&2
  echo "Re-run with ALETHEIA_DEMO_RESET_CONFIRM=public-demo-only only on the disposable public demo deployment." >&2
  exit 1
fi

cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml"

echo "reset-public-demo: stopping the demo stack and removing its volumes (demo data is synthetic and disposable)…"
$COMPOSE down -v
$COMPOSE up -d --build
echo "reset-public-demo: re-initialising and re-seeding the demo…"
$COMPOSE run --rm aletheia init
$COMPOSE run --rm aletheia seed-demo
echo "reset-public-demo: done. The sandbox again holds only the seeded demo accounts and the 3 synthetic matters."
