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
import type { AppContext } from "../../src/server/context.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { revocationListDigest, signRevocationList } from "../../src/server/crypto/revocation.js";
import { preparedNotice, startTestEnv, type TestEnv } from "../helpers/harness.js";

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

test("N2: publications draw event keys from the gate trust set, not only the store (key-service shape)", async () => {
  // In a key-service deployment the store binds NO file event keystore
  // (app.ts): the signing key lives behind the Postgres gate. Before the
  // fix, buildEvidencePackageV2 read only store.eventKeys, so the v2
  // embedded keyset omitted the very key that signed the package's system
  // chain (live-demo defect N2, 2026-12-24). This test simulates that
  // shape on the file-mode harness: a real second keystore stands in for
  // a historical event key known ONLY through the gate's trust set, and
  // both publications — GET /api/keys/trusted and the export's embedded
  // keyset — must carry it alongside the live event key.
  const env = await startTestEnv();
  const histDir = mkdtempSync(join(tmpdir(), "aletheia-hist-keys-"));
  try {
    const { matterId } = await preparedNotice(env);
    const ctx = env.app.context;
    const histMeta = KeyStore.initialize(histDir, null, env.clock.now().toISOString()).store.list()[0];
    assert.ok(histMeta, "historical keystore must yield a key");
    const liveEventKeys = ctx.store.eventKeys?.list() ?? [];
    assert.ok(liveEventKeys.length > 0, "test env must have a matter-event keystore");
    ctx.pgGate = {
      pg: null,
      keys: {
        releaseSigner: ctx.releaseSigner,
        eventKeys: ctx.store.eventKeys as never,
        eventTrust: { list: () => [...liveEventKeys, histMeta] },
      },
      contentKek: null,
    } as unknown as AppContext["pgGate"];
    try {
      const auditor = await env.as("auditor");
      const trusted = (await auditor.get("/api/keys/trusted")).body as { keys: { keyId: string }[] };
      assert.ok(
        trusted.keys.some((k) => k.keyId === histMeta.keyId),
        "published /api/keys/trusted must include the gate-trust historical event key",
      );
      const res = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
      assert.equal(res.status, 200, res.text);
      const embedded = (res.body.embeddedKeyset as { keys: { keyId: string }[] }).keys;
      assert.ok(
        embedded.some((k) => k.keyId === histMeta.keyId),
        "the v2 embedded keyset must include the gate-trust historical event key",
      );
      for (const k of liveEventKeys) {
        assert.ok(embedded.some((x) => x.keyId === k.keyId), `the v2 embedded keyset must include the live event key ${k.keyId}`);
      }
    } finally {
      delete ctx.pgGate;
    }
  } finally {
    await env.close();
    rmSync(histDir, { recursive: true, force: true });
  }
});
