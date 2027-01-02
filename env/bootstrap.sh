#!/usr/bin/env bash
# bootstrap.sh — set up and check a fresh workspace against env/manifest.json.
#
# Usage:
#   env/bootstrap.sh [WORKSPACE_DIR]
#
# WORKSPACE_DIR defaults to the repository root (the parent of this script's
# env/ directory).
#
# What it does:
#   1. Pins the Nix channel in .replit: if the [nix] section or its channel
#      line is missing, it adds channel = "<manifest channel>". If .replit
#      pins a DIFFERENT channel, it refuses to overwrite it and fails —
#      resolve that by hand, it is exactly the drift this manifest exists
#      to catch.
#   2. Reports, by NAME only, which required secrets/settings from the
#      manifest are not set in this environment (values are never printed).
#      Set them in the workspace secret store (Replit Secrets) — never in
#      the repository.
#   3. Runs env/drift-check.sh and exits with its status.
#
# It does not install packages or run migrations; the final output lists
# those next steps.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="${1:-$SCRIPT_DIR/..}"
ROOT="$(cd "$ROOT" 2>/dev/null && pwd)" || { echo "bootstrap: workspace directory not found: ${1:-$ROOT}" >&2; exit 2; }
MANIFEST="$SCRIPT_DIR/manifest.json"
[ -f "$MANIFEST" ] || { echo "bootstrap: manifest not found: $MANIFEST" >&2; exit 2; }
command -v python3 >/dev/null 2>&1 || { echo "bootstrap: python3 is required (it is a pinned package in the manifest) but was not found on PATH" >&2; exit 2; }

CHANNEL="$(python3 - "$MANIFEST" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as fh:
    print(json.load(fh)["nix"]["channel"])
PYEOF
)"

echo "bootstrap: workspace $ROOT"
echo "bootstrap: manifest channel is $CHANNEL"

# --- 1. pin the Nix channel in .replit -------------------------------------
REPLIT_FILE="$ROOT/.replit"
if [ ! -f "$REPLIT_FILE" ]; then
  echo "bootstrap: $REPLIT_FILE is missing — this does not look like a Replit workspace checkout; skipping the channel pin (drift-check will fail on it)" >&2
else
  python3 - "$REPLIT_FILE" "$CHANNEL" <<'PYEOF'
import re, sys
path, want = sys.argv[1], sys.argv[2]
with open(path) as fh:
    text = fh.read()
section = re.search(r"(?ms)^\[nix\][^\[]*", text)
if section:
    chan = re.search(r'channel\s*=\s*"([^"]*)"', section.group(0))
    if chan:
        if chan.group(1) == want:
            print(f"bootstrap: .replit already pins channel = \"{want}\"")
            sys.exit(0)
        print(f"bootstrap: .replit pins channel = \"{chan.group(1)}\" but the manifest requires \"{want}\" — refusing to overwrite; fix .replit by hand", file=sys.stderr)
        sys.exit(1)
    # [nix] exists without a channel line: insert one directly under it.
    text = text[:section.start()] + section.group(0).rstrip("\n") + f"\nchannel = \"{want}\"\n" + text[section.end():]
else:
    if not text.endswith("\n"):
        text += "\n"
    text += f"\n[nix]\nchannel = \"{want}\"\n"
with open(path, "w") as fh:
    fh.write(text)
print(f"bootstrap: pinned .replit [nix] channel = \"{want}\"")
PYEOF
  [ $? -eq 0 ] || exit 1
fi

# --- 2. required secrets/settings, by name only -----------------------------
MISSING=0
while IFS= read -r name; do
  [ -n "$name" ] || continue
  echo "bootstrap: MISSING secret $name — set it in the workspace secret store (Replit Secrets); never commit it"
  MISSING=1
done <<EOF
$(python3 - "$MANIFEST" <<'PYEOF'
import json, os, sys
with open(sys.argv[1]) as fh:
    data = json.load(fh)
groups = {}
for entry in data.get("requiredSecrets", []):
    if "requiredValue" in entry:
        continue
    group = entry.get("anyOfGroup")
    if group:
        groups.setdefault(group, []).append(entry["name"])
    elif not os.environ.get(entry["name"]):
        print(entry["name"])
for group, names in groups.items():
    if not any(os.environ.get(n) for n in names):
        print(" or ".join(names) + f" (anyOfGroup {group}: at least one must be set)")
PYEOF
)
EOF
while IFS= read -r line; do
  [ -n "$line" ] || continue
  name="${line%%=*}"; want="${line#*=}"
  if [ "${!name:-}" != "$want" ]; then
    echo "bootstrap: MISSING setting $name=$want — set it in the workspace environment"
    MISSING=1
  fi
done <<EOF
$(python3 - "$MANIFEST" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as fh:
    data = json.load(fh)
for entry in data.get("requiredSecrets", []) + data.get("requiredSettings", []):
    if "requiredValue" in entry:
        print(f"{entry['name']}={entry['requiredValue']}")
PYEOF
)
EOF
[ "$MISSING" -eq 0 ] && echo "bootstrap: all manifest-required secret names are present (values not inspected)"

# --- 3. drift check ----------------------------------------------------------
echo "bootstrap: running drift check…"
"$SCRIPT_DIR/drift-check.sh" "$ROOT"
STATUS=$?
if [ "$STATUS" -eq 0 ]; then
  cat <<EOF
bootstrap: workspace matches the manifest. Next steps for a fresh workspace:
  npm ci --no-audit --no-fund --include=dev
  npm run build
  npm run db:migrate   # as the migrator role, before first serve
EOF
else
  echo "bootstrap: drift check failed (see DRIFT lines above); fix those differences and re-run" >&2
fi
exit "$STATUS"
