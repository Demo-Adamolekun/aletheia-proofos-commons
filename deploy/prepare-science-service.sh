#!/usr/bin/env bash
# Prepare the Advisor Science Service's Python environment (Phase 3).
#
# Creates a virtualenv in <work-dir>/venv and installs
# services/advisor-science/requirements.txt into it. Idempotent: the
# install is skipped when the venv already exists and the SHA-256 of
# requirements.txt matches the stamp recorded at the last successful
# install (<work-dir>/requirements.sha256), so warm restarts of the
# deployment cost one hash check, not a reinstall. A cold install —
# first boot, or the first boot after a republish resets the
# deployment filesystem — downloads the full scientific stack
# (including the CPU-only torch wheel named in requirements.txt) and
# takes minutes; callers must budget for that (deploy/replit-run.sh
# does, and degrades honestly if the budget runs out).
#
# Usage: bash deploy/prepare-science-service.sh <work-dir>
# Progress goes to stderr; stdout stays clean for the caller's env
# capture.
set -euo pipefail

WORK_DIR="${1:?usage: prepare-science-service.sh <work-dir>}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVICE_DIR="$REPO_ROOT/services/advisor-science"
REQUIREMENTS="$SERVICE_DIR/requirements.txt"
VENV="$WORK_DIR/venv"
STAMP="$WORK_DIR/requirements.sha256"

mkdir -p "$WORK_DIR"

REQ_HASH="$(sha256sum "$REQUIREMENTS" | awk '{print $1}')"
if [ -x "$VENV/bin/uvicorn" ] && [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$REQ_HASH" ]; then
  echo "science-service: environment already prepared (requirements unchanged)" >&2
  exit 0
fi

if [ ! -x "$VENV/bin/python" ]; then
  echo "science-service: creating virtualenv in $VENV" >&2
  python3 -m venv "$VENV"
fi

echo "science-service: installing requirements (cold installs take minutes)" >&2
"$VENV/bin/pip" install --disable-pip-version-check -r "$REQUIREMENTS" >&2
printf '%s' "$REQ_HASH" > "$STAMP"
echo "science-service: environment ready" >&2
