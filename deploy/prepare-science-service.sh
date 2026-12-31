#!/usr/bin/env bash
# Prepare the Advisor Science Service's Python environment (Phase 3).
#
# Installs services/advisor-science/requirements.txt into an isolated
# environment under <work-dir>, in one of two layouts:
#
#   venv   — a virtualenv at <work-dir>/venv (preferred: the service
#            runs <work-dir>/venv/bin/uvicorn);
#   target — a `pip install --target` directory at <work-dir>/pylibs
#            (fallback for Pythons whose venv module is unavailable —
#            e.g. a system Python without its ensurepip/venv package,
#            which `python3 -m venv` refuses on Debian/Ubuntu without
#            python3-venv installed; the service then runs the system
#            python3 with PYTHONPATH=<work-dir>/pylibs).
#
# The launcher (deploy/demo-science-service.sh) reads which layout was
# produced from the stamp file and starts the service accordingly.
#
# Idempotent: the install is skipped when an environment already
# exists and the SHA-256 of requirements.txt matches the stamp
# recorded at the last successful install (<work-dir>/
# requirements.sha256, content "<hash> <layout>"), so warm restarts of
# the deployment cost one hash check, not a reinstall. A cold install —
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
PYLIBS="$WORK_DIR/pylibs"
STAMP="$WORK_DIR/requirements.sha256"

mkdir -p "$WORK_DIR"

# pip unpacks wheels under TMPDIR; deployment VMs (and CI sandboxes)
# often mount /tmp as a small tmpfs that the torch wheel alone would
# fill, so installs stage inside the work dir, on the same filesystem
# as the environment being built.
mkdir -p "$WORK_DIR/.tmp"
export TMPDIR="$WORK_DIR/.tmp"

REQ_HASH="$(sha256sum "$REQUIREMENTS" | awk '{print $1}')"
STAMPED_HASH=""
STAMPED_LAYOUT=""
if [ -f "$STAMP" ]; then
  read -r STAMPED_HASH STAMPED_LAYOUT < "$STAMP" || true
fi
if [ "$STAMPED_HASH" = "$REQ_HASH" ]; then
  if [ "$STAMPED_LAYOUT" = "venv" ] && [ -x "$VENV/bin/uvicorn" ]; then
    echo "science-service: environment already prepared (venv, requirements unchanged)" >&2
    exit 0
  fi
  if [ "$STAMPED_LAYOUT" = "target" ] && [ -d "$PYLIBS/uvicorn" ]; then
    echo "science-service: environment already prepared (target, requirements unchanged)" >&2
    exit 0
  fi
fi

# Preferred layout: a virtualenv.
if [ ! -x "$VENV/bin/uvicorn" ]; then
  rm -rf "$VENV"
  if python3 -m venv "$VENV" 2> "$WORK_DIR/venv-create.log"; then
    echo "science-service: installing requirements into the virtualenv (cold installs take minutes)" >&2
    "$VENV/bin/pip" install --disable-pip-version-check -r "$REQUIREMENTS" >&2
    printf '%s venv' "$REQ_HASH" > "$STAMP"
    echo "science-service: environment ready (venv)" >&2
    exit 0
  fi
  echo "science-service: python3 -m venv failed (see $WORK_DIR/venv-create.log); falling back to a pip --target layout" >&2
  rm -rf "$VENV"
fi

# Fallback layout: pip --target (needs a working pip for system python3).
if ! python3 -m pip --version > /dev/null 2>&1; then
  echo "science-service: ERROR — python3 -m venv is unavailable and python3 -m pip is not working;" >&2
  echo "science-service: the science service cannot be prepared on this Python. The deployment" >&2
  echo "science-service: will boot without it (see deploy/replit-run.sh)." >&2
  exit 1
fi
echo "science-service: installing requirements into $PYLIBS (cold installs take minutes)" >&2
rm -rf "$PYLIBS"
python3 -m pip install --disable-pip-version-check --target "$PYLIBS" -r "$REQUIREMENTS" >&2
printf '%s target' "$REQ_HASH" > "$STAMP"
echo "science-service: environment ready (target)" >&2
