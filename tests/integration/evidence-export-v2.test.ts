// P1-2 (transformation audit): the HTTP evidence-package endpoint must serve
// the v2 format, with the institution's CURRENT signed revocation list
// embedded and bound into the signed manifest via revocationListHash (D1).
// Before the fix the route served buildEvidencePackageAsync (v1) and the v2
// builder had no caller in src/ — so no real export carried the binding.
//
// This test goes through the ACTUAL HTTP route (not the builder):
//   1. export a package; assert format/schema are v2 and the manifest's
//      revocationListHash equals the digest of the embedded list;
//   2. the unmodified package verifies in the JS verifier (core/verify-core);
//   3. swap the embedded list for a DIFFERENT validly-signed list and assert
//      BOTH independent verifiers (JS core and the Python verifier, run as a
//      separate process) reject it with the "revocation.binding" error;
//   4. revoke a key in the keystore and re-export: the new package embeds a
//      list containing that key, still bound by its manifest hash — proving
//      the route passes the current list, not a static empty one.
//
// Trusted keys come from the PUBLISHED source only — GET /api/keys/trusted
// (P1-2 completion: the published set now covers the matter-event keystore
// too, whose key signs the system-chain attestations in a v2 package).
// Hand-merging store.eventKeys here (the old convention) would mask a
// publisher that forgot the event keys, which is exactly the downstream
// UNTRUSTED_OR_UNKNOWN_KEY failure this test guards against.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { revocationListDigest, signRevocationList } from "../../src/server/crypto/revocation.js";
import { PASSWORD, preparedNotice, startTestEnv, type TestEnv } from "../helpers/harness.js";

const PY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-export-v2-"));
let counter = 0;

function pyVerify(pkg: unknown, trusted: unknown): { valid: boolean; errors: { id: string; message: string }[] } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  const keysPath = join(scratch, `keys-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(trusted));
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--json", "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string; message: string }[] };
  assert.equal(res.status, report.valid ? 0 : 1, "exit status reflects validity");
  return { valid: report.valid, errors: report.checks.filter((c) => c.severity === "error") };
}

/** Trusted keys from the published HTTP source ONLY — no hand-merge. */
async function trustedKeysForV2(env: TestEnv) {
  const auditor = await env.as("auditor");
  const trusted = (await auditor.get("/api/keys/trusted")).body;
  // The published set must itself contain every matter-event key: that is
  // the P1-2 completion contract under test.
  const eventKeyIds = (env.app.context.store.eventKeys?.list() ?? []).map((k) => k.keyId);
  assert.ok(eventKeyIds.length > 0, "test env must have a matter-event keystore");
  for (const id of eventKeyIds) {
    assert.ok(
      trusted.keys.some((x: { keyId: string }) => x.keyId === id),
      `published /api/keys/trusted must include the matter-event key ${id}`,
    );
  }
  return trusted;
}

test("P1-2: HTTP evidence export serves v2 with the current revocation list bound into the manifest", async () => {
  const env = await startTestEnv();
  try {
    const { matterId } = await preparedNotice(env);
    // Trusted keys first: each login invalidates the user's previous session
    // (single-session), so the export client must be created after the
    // helper's own auditor login.
    const trusted = await trustedKeysForV2(env);
    const auditor = await env.as("auditor");

    // 1. Export through the HTTP route: format must be v2, bound list present.
    const res = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(res.status, 200, res.text);
    const pkg = res.body;
    assert.equal(pkg.format, "aletheia.evidence-package/v2");
    assert.equal(pkg.manifest.payload.schema, "aletheia.verification-manifest/v2");
    assert.equal(pkg.manifest.payload.formatVersion, 2);
    assert.ok(pkg.revocationList, "v2 export must embed the signed revocation list");
    assert.deepEqual(pkg.revocationList.entries, [], "no keys revoked yet: the current list is empty");
    assert.equal(
      pkg.manifest.payload.revocationListHash,
      revocationListDigest(pkg.revocationList),
      "manifest revocationListHash must equal the digest of the embedded signed revocation list",
    );

    // 2. The unmodified export verifies in the JS independent verifier.
    const good = await verifyPackage(structuredClone(pkg), { trustedKeys: trusted });
    assert.equal(good.valid, true, good.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));

    // 3. Swap the embedded list for a different, validly-signed list (signed
    // by the same trusted active key, so only the binding can catch it).
    const swapped = structuredClone(pkg);
    swapped.revocationList = signRevocationList(env.app.context.keystore, {
      issuer: env.app.context.config.institutionName,
      issuedAt: env.clock.now().toISOString(),
      entries: [{ keyId: "ed25519:00000000000000000000000000000000", revokedAt: env.clock.now().toISOString(), reason: "swapped-in list" }],
    });
    assert.notEqual(revocationListDigest(swapped.revocationList), pkg.manifest.payload.revocationListHash);

    const jsBad = await verifyPackage(structuredClone(swapped), { trustedKeys: trusted });
    assert.equal(jsBad.valid, false, "JS verifier must reject a swapped revocation list");
    assert.ok(
      jsBad.checks.some((c) => c.severity === "error" && c.id === "revocation.binding"),
      `JS verifier must report the binding error, got: ${jsBad.checks.map((c) => `${c.severity}:${c.id}`).join(", ")}`,
    );

    const pyBad = pyVerify(swapped, trusted);
    assert.equal(pyBad.valid, false, "Python verifier must reject a swapped revocation list");
    assert.ok(
      pyBad.errors.some((c) => c.id === "revocation.binding"),
      `Python verifier must report the binding error, got: ${pyBad.errors.map((c) => c.id).join(", ")}`,
    );

    // Sanity: the unmodified export also verifies in the Python verifier.
    const pyGood = pyVerify(pkg, trusted);
    assert.equal(pyGood.valid, true, pyGood.errors.map((c) => `${c.id}: ${c.message}`).join("\n"));

    // 4. Revoke a key, re-export: the embedded list is the CURRENT list.
    const ctx = env.app.context;
    const retired = ctx.keystore.rotate(env.clock.now().toISOString()).retiredKeyId as string;
    ctx.keystore.revoke(retired, "P1-2 test compromise", env.clock.now().toISOString());
    const res2 = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(res2.status, 200, res2.text);
    const pkg2 = res2.body;
    assert.equal(pkg2.format, "aletheia.evidence-package/v2");
    assert.deepEqual(pkg2.revocationList.entries.map((e: { keyId: string }) => e.keyId), [retired]);
    assert.equal(pkg2.manifest.payload.revocationListHash, revocationListDigest(pkg2.revocationList));
  } finally {
    await env.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("RFC-066 regression: the v2 manifest lists correlation identifiers carried by included system-chain events", async () => {
  // The v2 package includes the whole system chain. A system event can carry
  // an edge-origin correlation identifier no matter event shares — e.g.
  // user.password_changed, appended when the auditor whose account an admin
  // set up chooses their own password (the browser e2e flow). The v1
  // manifest's correlationIds span the matter chain only, so before the fix
  // the verifier's correlation check errored on exactly such a package
  // ("an included event carries correlation identifier ..., which the
  // manifest does not list") and the in-browser verification could never
  // show "Valid: 0 problems". The v2 upgrade now extends the signed list
  // with every identifier the included system events carry.
  const env = await startTestEnv();
  try {
    const { matterId } = await preparedNotice(env);
    const caseworker2 = await env.as("caseworker2");
    const changed = await caseworker2.post("/api/auth/password", { currentPassword: PASSWORD, newPassword: "new-password-12345" });
    assert.equal(changed.status, 200, changed.text);

    const trusted = await trustedKeysForV2(env);
    const auditor = await env.as("auditor");
    const res = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(res.status, 200, res.text);
    const pkg = res.body;

    // Precondition: the package really does span a system-only identifier —
    // without one, this test would prove nothing.
    const matterCarried = new Set(
      (pkg.records.events as { payload?: { correlation?: { correlationId?: string } } }[])
        .map((e) => e.payload?.correlation?.correlationId)
        .filter((x): x is string => typeof x === "string"),
    );
    const systemOnly = (pkg.systemChain.events as { payload?: { correlation?: { correlationId?: string } } }[])
      .map((e) => e.payload?.correlation?.correlationId)
      .filter((x): x is string => typeof x === "string" && !matterCarried.has(x));
    assert.ok(systemOnly.length >= 1, "expected at least one system-only correlation identifier in the package");
    for (const id of systemOnly) {
      assert.ok(
        (pkg.manifest.payload.correlationIds as string[]).includes(id),
        `the signed v2 manifest must list the system-carried identifier ${id}`,
      );
    }

    const report = await verifyPackage(structuredClone(pkg), { trustedKeys: trusted });
    assert.equal(
      report.valid,
      true,
      report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"),
    );
  } finally {
    await env.close();
  }
});
