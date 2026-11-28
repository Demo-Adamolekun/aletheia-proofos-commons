#!/usr/bin/env bash
# Reproduce every verification result reported in docs/CLAIMS_AND_EVIDENCE.md.
# Writes the raw outputs to evidence/. Requires: Node.js >= 22.13, Python 3, and (for the browser
# test) Playwright's Chromium (npx playwright install chromium).
#
# Optional: ALETHEIA_SECOND_NODE=/path/to/another/node also runs the test suite and the runtime smoke
# test on that Node.js version (the recorded evidence used Node.js 24.22.3 as the second version).
# ALETHEIA_SKIP_MUTATION=1 skips the mutation check, which takes about 20 minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p evidence
FLAGS=(--disable-warning=ExperimentalWarning)
TESTS="dist/tests/**/*.test.js"

echo "== environment"
{
  echo "date:    $(date -u +%FT%TZ)"
  echo "node:    $(node --version)"
  echo "python:  $(python3 --version 2>&1)"
  echo "system:  $(uname -srm)"
} | tee evidence/environment.txt

echo "== build (strict TypeScript type-check, compile, bundle)"
node scripts/build.mjs 2>&1 | tee evidence/build.txt

echo "== unit and integration tests (real HTTP server, real database, real keys), with coverage"
node "${FLAGS[@]}" --test --test-concurrency=1 --test-timeout=180000 --test-reporter=spec \
  --experimental-test-coverage --test-coverage-include='dist/src/**' --test-coverage-include='dist/core/**' \
  "$TESTS" 2>&1 | tee evidence/test-run.txt
{
  echo "# Line, branch and function coverage of the server and core code (compiled JavaScript in dist/)"
  echo "# under the full test suite. Extracted from evidence/test-run.txt. The React client is exercised by"
  echo "# the browser test (evidence/e2e-run.txt), which does not measure coverage."
  sed -n '/start of coverage report/,/end of coverage report/p' evidence/test-run.txt | sed 's/^ℹ //'
} > evidence/coverage.txt

echo "== independent Python verifier tests"
python3 -I verifier/python/test_aletheia_verify.py 2>&1 | tee evidence/python-tests.txt

echo "== browser end-to-end workflow (Chromium via Playwright)"
node "${FLAGS[@]}" tests/e2e/workflow.e2e.mjs 2>&1 | tee evidence/e2e-run.txt

echo "== runtime layout smoke test (the Dockerfile's runtime file set, no node_modules, production settings)"
node scripts/runtime-smoke.mjs --out evidence/runtime-smoke.txt

if [ -z "${ALETHEIA_SKIP_MUTATION:-}" ]; then
  echo "== mutation check (do the tests catch deliberately broken controls?)"
  node scripts/mutation-check.mjs --out evidence/mutation-report.md 2>&1 | tee evidence/mutation-run.txt
else
  echo "== mutation check skipped (ALETHEIA_SKIP_MUTATION is set); evidence/mutation-report.md is from an earlier run"
fi

if [ -n "${ALETHEIA_SECOND_NODE:-}" ]; then
  version="$("$ALETHEIA_SECOND_NODE" --version)"
  major="$(echo "$version" | sed -E 's/^v([0-9]+).*/\1/')"
  out="evidence/node${major}-run.txt"
  echo "== test suite and runtime smoke test on Node.js ${version}"
  {
    echo "# Test suite and runtime smoke test on Node.js ${version} (dist/ built by $(node --version))"
    "$ALETHEIA_SECOND_NODE" "${FLAGS[@]}" --test --test-concurrency=1 --test-timeout=180000 --test-reporter=spec "$TESTS" 2>&1 \
      | grep -E '^ℹ (tests|suites|pass|fail|cancelled|skipped|todo) |✖'
    "$ALETHEIA_SECOND_NODE" scripts/runtime-smoke.mjs
  } 2>&1 | tee "$out"
  grep -q '^ℹ fail 0$' "$out" && grep -q 'RUNTIME LAYOUT SMOKE TEST PASSED' "$out"
fi

echo "All verification steps passed. Outputs are in evidence/."
