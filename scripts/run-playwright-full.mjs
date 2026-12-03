// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Full Playwright suite as shipped (v23 Phase 8, F15, ADR 048).
//
// CI previously ran only the Chromium workflow e2e (test-e2e job) and the
// ten client-coverage scripts (coverage-client job). This runner executes
// EVERY script under tests/e2e/ — including the licensing vertical slice
// and the WebKit CSP probes — plus the workflow script under WebKit and
// Firefox via ALETHEIA_E2E_BROWSER. Requires a prior `npm run build` and
// `npx playwright install --with-deps chromium webkit firefox`; the
// Postgres-backed scripts need ALETHEIA_E2E_POSTGRES_URL (see
// tests/e2e/e2e-server.mjs). Exit code is non-zero if any script fails.
//
// Run: node scripts/run-playwright-full.mjs

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const steps = [
  // Every shipped e2e script, Chromium (the scripts' default browser).
  ["workflow (chromium)", "tests/e2e/workflow.e2e.mjs", {}],
  ["client-coverage", "tests/e2e/v21-client-coverage.e2e.mjs", {}],
  ["client-matter", "tests/e2e/v21-client-matter.e2e.mjs", {}],
  ["client-admin", "tests/e2e/v21-client-admin.e2e.mjs", {}],
  ["licensing vertical slice", "tests/e2e/licensing-vertical-slice.e2e.mjs", {}],
  ["demo login box", "tests/e2e/demo-login-box.e2e.mjs", {}],
  ["client gap", "tests/e2e/v22-client-gap.e2e.mjs", {}],
  ["client gap 2", "tests/e2e/v22-client-gap2.e2e.mjs", {}],
  ["client gap 3", "tests/e2e/v22-client-gap3.e2e.mjs", {}],
  ["client gap 4", "tests/e2e/v22-client-gap4.e2e.mjs", {}],
  ["client gap 5", "tests/e2e/v22-client-gap5.e2e.mjs", {}],
  ["probe security", "tests/e2e/v22-probe-security.e2e.mjs", {}],
  // The workflow under the other shipped browser projects.
  ["workflow (webkit)", "tests/e2e/workflow.e2e.mjs", { ALETHEIA_E2E_BROWSER: "webkit" }],
  ["workflow (firefox)", "tests/e2e/workflow.e2e.mjs", { ALETHEIA_E2E_BROWSER: "firefox" }],
  ["workflow webkit debug", "tests/e2e/workflow.webkit.debug.e2e.mjs", {}],
  // WebKit CSP probes (diagnostics shipped in tests/e2e/; run as shipped).
  ["webkit CSP probe", "tests/e2e/webkit-csp-probe.mjs", {}],
  ["webkit CSP hook probe", "tests/e2e/webkit-csp-hook-probe.mjs", {}],
  ["webkit CSP screenshot", "tests/e2e/webkit-csp-screenshot-test.mjs", {}],
];

let failures = 0;
for (const [label, script, extraEnv] of steps) {
  console.log(`\n[playwright-full] === ${label}: ${script}`);
  const result = spawnSync(process.execPath, [join(root, script)], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    failures += 1;
    console.log(`[playwright-full] FAIL (${result.status}): ${label}`);
  } else {
    console.log(`[playwright-full] PASS: ${label}`);
  }
}
console.log(`\n[playwright-full] ${steps.length - failures}/${steps.length} steps passed`);
process.exit(failures === 0 ? 0 : 1);
