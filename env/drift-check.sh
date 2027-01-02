#!/usr/bin/env bash
# drift-check.sh — compare a workspace against env/manifest.json and fail
# loudly on any difference.
#
# Usage:
#   env/drift-check.sh [WORKSPACE_DIR] [--check-secrets]
#
# WORKSPACE_DIR defaults to the repository root (the parent of this script's
# env/ directory). --check-secrets additionally verifies, by NAME only, that
# the secrets the manifest requires are present in the current environment
# (values are never printed); without it, secret presence is not checked,
# so the script is safe to run in CI.
#
# Exit status: 0 = workspace matches the manifest; 1 = drift found (every
# difference is named on its own DRIFT line); 2 = the check itself could
# not run (missing manifest, missing python3, missing workspace files).
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$SCRIPT_DIR/.."
CHECK_SECRETS=0
for arg in "$@"; do
  case "$arg" in
    --check-secrets) CHECK_SECRETS=1 ;;
    *) ROOT="$arg" ;;
  esac
done
ROOT="$(cd "$ROOT" 2>/dev/null && pwd)" || { echo "drift-check: workspace directory not found: $ROOT" >&2; exit 2; }
MANIFEST="$SCRIPT_DIR/manifest.json"
[ -f "$MANIFEST" ] || { echo "drift-check: manifest not found: $MANIFEST" >&2; exit 2; }
command -v python3 >/dev/null 2>&1 || { echo "drift-check: python3 is required (it is a pinned package in the manifest) but was not found on PATH" >&2; exit 2; }

# Read one manifest value: manifest_get <dotted.path> — arrays print one
# item per line.
manifest_get() {
  python3 - "$MANIFEST" "$1" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as fh:
    data = json.load(fh)
cur = data
for part in sys.argv[2].split("."):
    cur = cur[part]
if isinstance(cur, list):
    for item in cur:
        print(item["name"] if isinstance(item, dict) else item)
else:
    print(cur)
PYEOF
}

FAILURES=()
NOTES=()
drift() { FAILURES+=("$1"); }
note() { NOTES+=("$1"); }

CHANNEL="$(manifest_get nix.channel)"
NODE_MODULE="$(manifest_get runtimes.node.replitModule)"
NODE_MIN="$(manifest_get runtimes.node.requiredRange | sed 's/^>=//')"
PG_MAJOR="$(manifest_get runtimes.postgresql.requiredMajor)"
LATEST_MIGRATION="$(manifest_get database.latestMigration)"
MIGRATIONS_DIR="$(manifest_get database.migrationsDirectory)"

# --- .replit: [nix] channel pin -------------------------------------------
REPLIT_FILE="$ROOT/.replit"
if [ ! -f "$REPLIT_FILE" ]; then
  drift ".replit is missing (expected at $REPLIT_FILE)"
else
  FOUND_CHANNEL="$(awk '
    /^\[nix\]/ { in_nix = 1; next }
    /^\[/ { in_nix = 0 }
    in_nix && /^[[:space:]]*channel[[:space:]]*=/ {
      gsub(/.*=[[:space:]]*"/, ""); gsub(/".*/, ""); print; exit
    }' "$REPLIT_FILE")"
  if [ -z "$FOUND_CHANNEL" ]; then
    drift ".replit has no [nix] channel pin (manifest requires channel = \"$CHANNEL\") — an unpinned workspace floats to Replit's default channel"
  elif [ "$FOUND_CHANNEL" != "$CHANNEL" ]; then
    drift ".replit [nix] channel is \"$FOUND_CHANNEL\" (manifest requires \"$CHANNEL\")"
  fi
  if ! grep -q "\"$NODE_MODULE\"" "$REPLIT_FILE"; then
    drift ".replit modules does not include \"$NODE_MODULE\" (manifest requires it)"
  fi
fi

# --- replit.nix: pinned packages ------------------------------------------
NIX_FILE="$ROOT/replit.nix"
if [ ! -f "$NIX_FILE" ]; then
  drift "replit.nix is missing (expected at $NIX_FILE)"
else
  while IFS= read -r pkg; do
    [ -n "$pkg" ] || continue
    if ! grep -qF "$pkg" "$NIX_FILE"; then
      drift "replit.nix does not request $pkg (manifest pins it)"
    fi
  done <<EOF
$(manifest_get nix.packages)
EOF
fi

# --- package.json: node engine floor --------------------------------------
PKG_JSON="$ROOT/package.json"
if [ ! -f "$PKG_JSON" ]; then
  drift "package.json is missing (expected at $PKG_JSON)"
else
  ENGINE="$(python3 - "$PKG_JSON" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as fh:
    print(json.load(fh).get("engines", {}).get("node", ""))
PYEOF
)"
  case "$ENGINE" in
    *"$NODE_MIN"*) : ;;
    *) drift "package.json engines.node is \"$ENGINE\" (manifest requires a range including $NODE_MIN, from >=$NODE_MIN)" ;;
  esac
fi

# --- migrations: tail ------------------------------------------------------
if [ ! -d "$ROOT/$MIGRATIONS_DIR" ]; then
  drift "$MIGRATIONS_DIR/ is missing (expected at $ROOT/$MIGRATIONS_DIR)"
else
  ACTUAL_LATEST="$(ls "$ROOT/$MIGRATIONS_DIR" | grep -E '^[0-9]+_.*\.sql$' | sort | tail -n 1)"
  if [ "$ACTUAL_LATEST" != "$LATEST_MIGRATION" ]; then
    drift "latest migration in $MIGRATIONS_DIR is \"$ACTUAL_LATEST\" (manifest requires \"$LATEST_MIGRATION\")"
  fi
fi

# --- runtime versions (checked only when the tool is on PATH) -------------
if command -v node >/dev/null 2>&1; then
  NODE_VER="$(node --version | sed 's/^v//')"
  if ! python3 -c "
import sys
def parts(v): return [int(x) for x in v.split('-')[0].split('.')]
sys.exit(0 if parts('$NODE_VER') >= parts('$NODE_MIN') and parts('$NODE_VER')[0] == 22 else 1)
"; then
    drift "node on PATH is $NODE_VER (manifest requires >=$NODE_MIN on the Node 22 line; channel $CHANNEL resolves pkgs.nodejs_22 to $(manifest_get runtimes.node.versionInChannel))"
  fi
else
  note "node not on PATH — runtime version check skipped (file checks above still apply)"
fi

if command -v psql >/dev/null 2>&1; then
  PSQL_VER="$(psql --version | grep -oE '[0-9]+' | head -n 1)"
  if [ "$PSQL_VER" != "$PG_MAJOR" ]; then
    drift "psql on PATH is major version $PSQL_VER (manifest requires PostgreSQL $PG_MAJOR; channel $CHANNEL resolves pkgs.postgresql_16 to $(manifest_get runtimes.postgresql.versionInChannel))"
  fi
else
  note "psql not on PATH — runtime version check skipped (file checks above still apply)"
fi

# --- required secrets, by name only (opt-in) -------------------------------
if [ "$CHECK_SECRETS" -eq 1 ]; then
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    drift "required secret $name is not set in this environment (name only checked; set it in the workspace secret store)"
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
      drift "required setting $name is \"${!name:-<unset>}\" (manifest requires \"$want\")"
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
fi

# --- verdict ----------------------------------------------------------------
for n in "${NOTES[@]:-}"; do [ -n "$n" ] && echo "NOTE: $n"; done
if [ "${#FAILURES[@]}" -gt 0 ]; then
  echo "ENVIRONMENT DRIFT DETECTED in $ROOT — ${#FAILURES[@]} difference(s) from env/manifest.json:" >&2
  for f in "${FAILURES[@]}"; do echo "DRIFT: $f" >&2; done
  exit 1
fi
echo "OK: $ROOT matches env/manifest.json (nix channel $CHANNEL, node >=$NODE_MIN, PostgreSQL $PG_MAJOR, migration tail $LATEST_MIGRATION)"
exit 0
