// Client-coverage runner: collect V8 JS coverage from the fourteen coverage
// e2e scripts and convert it to the web/src branch summary with the >=80%
// gate. This is the single command the CI client-coverage job runs.
//
// Usage (from the repo root, after a coverage build):
//   npm run build:coverage   # non-minified bundle + sourcemap in dist/
//   npm run coverage:client  # this script
//
// Prerequisites, checked up front:
// - dist/web/assets/app.js.map exists (the coverage build). Without it the
//   converter cannot map V8 ranges back to web/src and fails with ENOENT.
// - ALETHEIA_E2E_POSTGRES_URL points at a Postgres the e2e server can use
//   (the e2e server drops/recreates schema public; in CI the job's roles
//   bootstrap step creates the roles first). The scripts inherit this
//   process's environment, so set it before invoking this runner.
// - Playwright Chromium installed (npx playwright install chromium).
//
// The first ten scripts are the set used for the 2026-11-28 local 87.0%
// measurement (evidence/v22/coverage/gap10-summary.json):
//   workflow, client-coverage, client-matter, client-admin, licensing
//   slice, gap, gap2, gap3, gap4, gap5.
// Package 2 added an eleventh, "portfolio" (v23-client-portfolio), which
// drives the Portfolio board and the matter Readiness tab; without it the
// new pages would sit outside the measured set. The guided demo
// (Slice A) added a twelfth, "guide" (guided-journey), which drives the
// #/guide journey shell and Segments 1–3; the same reasoning applies.
// Section 10 added a thirteenth, "compliance" (v24-client-compliance),
// which drives the Compliance Workspace page (import, detection, failures
// queue, sealed report, evaluation, measurement); without it the page
// would sit outside the measured set. The enrolment landing page added
// a fourteenth, "enrol" (enrol.e2e), which drives the #/enrol page
// (no-token notice, invalid/expired token errors, successful enrolment
// and sign-in); without it the page would sit outside the measured set.
// Each writes its raw V8 ranges to coverage-client/<name>.json (explicit
// ALETHEIA_E2E_JS_COVERAGE_OUT per script — the scripts' built-in defaults
// are scattered across evidence/v20, evidence/v21 and evidence/v22, so
// relying on them would silently mix stale outputs). The converter then
// merges the fourteen and writes coverage-client/client-coverage-branch-summary.json.
// Its exit code IS the gate: 0 iff web/src branch >= 80%.
// coverage-client/ is gitignored scratch output, not evidence; CI uploads
// it as an artifact. No test is added or altered here and no coverage is
// excluded: the gate measures the same scripts reviewers already ran.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(root, "coverage-client");

const SCRIPTS = [
  ["workflow", "tests/e2e/workflow.e2e.mjs"],
  ["client-coverage", "tests/e2e/v21-client-coverage.e2e.mjs"],
  ["client-matter", "tests/e2e/v21-client-matter.e2e.mjs"],
  ["client-admin", "tests/e2e/v21-client-admin.e2e.mjs"],
  ["licensing", "tests/e2e/licensing-vertical-slice.e2e.mjs"],
  ["gap", "tests/e2e/v22-client-gap.e2e.mjs"],
  ["gap2", "tests/e2e/v22-client-gap2.e2e.mjs"],
  ["gap3", "tests/e2e/v22-client-gap3.e2e.mjs"],
  ["gap4", "tests/e2e/v22-client-gap4.e2e.mjs"],
  ["gap5", "tests/e2e/v22-client-gap5.e2e.mjs"],
  ["portfolio", "tests/e2e/v23-client-portfolio.e2e.mjs"],
  ["guide", "tests/e2e/guided-journey.e2e.mjs"],
  ["compliance", "tests/e2e/v24-client-compliance.e2e.mjs"],
  ["enrol", "tests/e2e/enrol.e2e.mjs"],
];

if (!existsSync(join(root, "dist", "web", "assets", "app.js.map"))) {
  throw new Error(
    "[coverage:client] FAILED: dist/web/assets/app.js.map is missing — run 'npm run build:coverage' first (the production build has no sourcemap, by design).",
  );
}
if (!process.env.ALETHEIA_E2E_POSTGRES_URL) {
  throw new Error(
    "[coverage:client] FAILED: ALETHEIA_E2E_POSTGRES_URL is not set — the e2e scripts need a Postgres URL (see the CI job's roles bootstrap, or tests/e2e/e2e-server.mjs).",
  );
}
mkdirSync(OUT_DIR, { recursive: true });

const outputs = [];
for (const [name, script] of SCRIPTS) {
  const out = join(OUT_DIR, `client-js-coverage-${name}.json`);
  console.log(`[coverage:client] ${name}: node ${script}`);
  try {
    execFileSync(process.execPath, [join(root, script)], {
      stdio: "inherit",
      cwd: root,
      env: {
        ...process.env,
        ALETHEIA_E2E_JS_COVERAGE: "1",
        ALETHEIA_E2E_BROWSER: "chromium",
        ALETHEIA_E2E_JS_COVERAGE_OUT: out,
      },
    });
  } catch (err) {
    throw new Error(`[coverage:client] FAILED: ${script} exited non-zero (see output above). No coverage summary was produced.`, { cause: err });
  }
  if (!existsSync(out)) throw new Error(`[coverage:client] FAILED: ${script} exited 0 but wrote no coverage file at ${out}.`);
  outputs.push(out);
}

console.log("[coverage:client] converting twelve V8 outputs (branch gate: web/src >= 80%)");
try {
  execFileSync(
    process.execPath,
    [
      join(root, "scripts", "convert-client-coverage-branch.mjs"),
      ...outputs.map((o) => o.replace(`${root}/`, "")),
      "--out",
      "coverage-client/client-coverage-branch-summary.json",
    ],
    { stdio: "inherit", cwd: root },
  );
} catch (err) {
  throw new Error(
    "[coverage:client] FAILED: web/src branch coverage is below 80% (see converter output above) — the gate did not pass.",
    { cause: err },
  );
}
console.log("[coverage:client] done: coverage-client/client-coverage-branch-summary.json");
