// Mobile conformance harness v1, wired into the unit suite: executes
// mobile/conformance/run-conformance.mjs as a child process and asserts
// a fully green run. The harness executes the pinned corpus (18 items,
// SHA-256-verified on every run) against the shared verification core
// twice — platform WebCrypto and the production mobile provider
// (mobile/src/crypto/subtle-provider.mjs, injected through
// core/subtle.js) — and requires claim-for-claim agreement between the
// two modes, with the corpus manifest's expected record, and with the
// pinned precomputed explorer outputs, including the flagship
// fail-closed matrix.
//
// This test is what runs the harness in CI (Production CI, Unit tests
// job): the provider's libraries (@noble/hashes, @noble/curves,
// jsrsasign) are root devDependencies so module resolution from
// mobile/src/crypto/ finds them in the root install. A dedicated
// path-filtered workflow for mobile/ + core/ is prepared in
// mobile/conformance/README.md; until it is installed, this test is
// the CI gate and a conformance disagreement fails the unit suite.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Repo root, found by walking up to package.json (works from src/ and dist/). */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

test("mobile conformance harness: pinned corpus agrees claim-for-claim across provider modes", async () => {
  const root = findRoot();
  const harness = join(root, "mobile", "conformance", "run-conformance.mjs");
  const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    execFile(process.execPath, [harness, "--json"], { cwd: root, maxBuffer: 16 * 1024 * 1024 }, (err, so, se) => {
      if (err) reject(Object.assign(err, { stdout: so, stderr: se }));
      else resolve({ stdout: so, stderr: se });
    });
  }).catch((e: Error & { stdout?: string; stderr?: string }) => {
    assert.fail(`conformance harness failed to run green: ${e.message}\nstdout tail: ${(e.stdout ?? "").slice(-3000)}\nstderr tail: ${(e.stderr ?? "").slice(-1000)}`);
  });
  const parsed = JSON.parse(stdout) as { failures: number; results: { ok: boolean }[] };
  assert.equal(parsed.failures, 0, `conformance failures: ${JSON.stringify(parsed.results.filter((r) => !r.ok))}`);
  assert.ok(parsed.results.length >= 18, "harness reported fewer cases than the pinned corpus has items");
  void stderr;
});
