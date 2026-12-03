// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// v23 Phase 3 (F7/F8) attack tests. Written as attacks first:
//  F7 (a) a revoked key whose only "proof" is its own self-asserted
//         signedAt before compromisedAfter → INVALID (self-assertion
//         is not proof);
//  F7 (b) a revoked key with a pinned TSA token from before
//         compromisedAfter → "valid before compromise", naming the TSA;
//  F7 (c) a revoked key included in a checkpoint from before
//         compromisedAfter → "valid before compromise", naming the
//         checkpoint; a proof dated after compromisedAfter → invalid;
//  F7 (d) a revocation statement not signed by the root (tampered
//         compromisedAfter) → the statement is rejected outright.
//  F8 (e) renewal: a renewed package verifies, the original bytes are
//         provably unchanged, and nothing in the original was re-signed;
//         a tampered original fails renewal verification.
//  F8 (f) the v3 DRAFT schema carries an algorithm identifier on every
//         hash and signature field.
// Postgres parts: none. Root keys here are TEST-ONLY, generated at test
// time (TestRootSigner); no real root key exists yet.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../../core/canonical.js";
import { loadRevocationStatement, loadTrustedKeys, revocationOutcome, verifyPackage, verifyRenewal } from "../../core/verify-core.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { TestRootSigner } from "../../src/server/crypto/keyset.js";
import { signRootRevocationStatement, verifyRootRevocationStatement } from "../../src/server/crypto/revocation.js";
import { signPayload } from "../../src/server/crypto/signing.js";
import { FileKeyStoreAsyncSigner, FileKeyStoreSigner } from "../../src/server/crypto/signer.js";
import { startTestTsaServer, TsaClient } from "../../src/server/crypto/tsa.js";
import { upgradeToV2 } from "../../src/server/proofspine/export-v2.js";
import { createRenewalRecord, appendRenewalLayer } from "../../src/server/proofspine/renewal.js";

const NOW = "2026-12-01T00:00:00.000Z";
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { try { readFileSync(join(dir, "package.json")); return dir; } catch { dir = dirname(dir); } }
  throw new Error("repo root not found");
}
function tempKeyStore() {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-phase3-"));
  return KeyStore.initialize(join(dir, "keys"), null, NOW).store;
}

test("F7 server: root-signed revocation statement carries compromisedAfter + reason; tampering and wrong pin fail", () => {
  const root = new TestRootSigner();
  const stmt = signRootRevocationStatement(root, {
    issuer: "TEST-ONLY", issuedAt: "2026-06-15T00:00:00.000Z",
    entries: [{ keyId: "ed25519:abc", compromisedAfter: "2026-06-01T00:00:00.000Z", revokedAt: "2026-06-15T00:00:00.000Z", reason: "TEST-ONLY compromise" }],
  });
  assert.equal(stmt.entries[0]!.compromisedAfter, "2026-06-01T00:00:00.000Z");
  assert.equal(stmt.entries[0]!.reason, "TEST-ONLY compromise");
  assert.deepEqual(verifyRootRevocationStatement(stmt, stmt.rootFingerprint), { valid: true, reason: "OK" });
  assert.equal(verifyRootRevocationStatement(stmt, "00".repeat(32)).valid, false);
  const tampered = structuredClone(stmt);
  tampered.entries[0]!.compromisedAfter = "2027-01-01T00:00:00.000Z";
  assert.equal(verifyRootRevocationStatement(tampered).valid, false);
});

test("F7 vectors: both outcomes machinery — all three outcomes from the shared conformance vectors", async () => {
  const rootDir = findRoot();
  const vectors = JSON.parse(readFileSync(join(rootDir, "docs", "spec", "vectors", "f7-revocation-outcomes.json"), "utf8"));
  const { keys, problems } = await loadTrustedKeys(vectors.trustedKeys);
  assert.deepEqual(problems, []);
  for (const c of vectors.cases) {
    const loaded = await loadRevocationStatement(c.revocationStatement, vectors.rootFingerprint);
    if (c.expected.outcome === "statement-invalid") {
      assert.ok(loaded.problems.length > 0, `${c.name}: tampered statement must be rejected`);
      continue;
    }
    assert.deepEqual(loaded.problems, [], c.name);
    const res = await revocationOutcome(c.envelope, keys, loaded.entries, c.proofs);
    assert.equal(res.outcome, c.expected.outcome, `${c.name}: got ${res.outcome}/${res.reason}`);
    assert.equal(res.reason, c.expected.reason, c.name);
    if (c.expected.proofIncludes) assert.ok((res.proof ?? "").includes(c.expected.proofIncludes), `${c.name}: proof must name ${c.expected.proofIncludes}, got ${res.proof}`);
  }
});

test("F7 package: revoked manifest key with a pinned TSA token from before compromisedAfter verifies as valid-before-compromise; unpinned token does not", async () => {
  const rootDir = findRoot();
  const fixture = JSON.parse(readFileSync(join(rootDir, "evidence", "v19", "conformance", "v2-001.json"), "utf8"));
  const trusted = JSON.parse(readFileSync(join(rootDir, "evidence", "v19", "conformance", "trusted-keys.json"), "utf8"));
  const ks = tempKeyStore();
  trusted.keys.push(...ks.list());
  const tsa = await startTestTsaServer();
  try {
    const client = new TsaClient({ url: tsa.url, tsaPublicKeyB64u: tsa.tsaPublicKeyB64u });
    const v2 = await upgradeToV2(fixture, { releaseSigner: new FileKeyStoreAsyncSigner(ks), nowIso: NOW, tsaClients: [client] });
    assert.ok(v2.timestamp, "expected a JSON TSA timestamp on the manifest");
    const root = new TestRootSigner();
    const stmt = signRootRevocationStatement(root, {
      issuer: "TEST-ONLY", issuedAt: "2026-12-02T00:00:00.000Z",
      entries: [{ keyId: ks.activeKeyId, compromisedAfter: "2027-06-01T00:00:00.000Z", revokedAt: "2026-12-02T00:00:00.000Z", reason: "TEST-ONLY compromise" }],
    });
    const okReport = await verifyPackage(structuredClone(v2), { trustedKeys: trusted, revocationStatement: stmt, rootFingerprint: stmt.rootFingerprint, pinnedTsaPublicKeys: [tsa.tsaPublicKeyB64u] });
    const outcomes = (okReport.summary as { revocationOutcomes?: { outcome: string; proof?: string }[] }).revocationOutcomes ?? [];
    assert.ok(outcomes.some((o) => o.outcome === "valid-before-compromise" && (o.proof ?? "").includes("TSA")), JSON.stringify(outcomes));
    assert.equal(okReport.valid, true, JSON.stringify(okReport.checks.filter((c) => !c.ok)));
    // Attack: same package, but the TSA key is NOT pinned out of band —
    // the token's self-asserted key must not serve as proof.
    const badReport = await verifyPackage(structuredClone(v2), { trustedKeys: trusted, revocationStatement: stmt, rootFingerprint: stmt.rootFingerprint });
    assert.equal(badReport.valid, false);
    assert.ok(badReport.checks.some((c) => !c.ok && /KEY_REVOKED/.test(c.message)), JSON.stringify(badReport.checks.filter((c) => !c.ok)));
  } finally {
    await tsa.close();
  }
});

test("F8 renewal: renewed package verifies, original bytes unchanged, nothing re-signed; tampered original fails", async () => {
  const ks = tempKeyStore();
  const envelope = signPayload(ks, { schema: "aletheia.release-gate-evaluation/v1", evaluationId: "gev_f8" } as never, NOW);
  const pkg = {
    format: "aletheia.evidence-package/v1", notice: "SYNTHETIC DEMONSTRATION DATA. Verify with a trusted copy of the institution's public keys, not the embedded keyset.",
    manifest: signPayload(ks, { schema: "aletheia.verification-manifest/v1", manifestId: "man_f8" } as never, NOW),
    records: {
      matterCreation: [], recommendations: [], actionRevisions: [], approvals: [], approvalRevocations: [],
      consents: [], consentRevocations: [], redactionReviews: [], policyVersions: [],
      evaluations: [envelope], exportReceipts: [], replayVerifications: [], ledgerRecords: [], events: [],
    },
    contents: {}, embeddedKeyset: { keys: [] },
  };
  const originalBytes = `${JSON.stringify(pkg, null, 2)}\n`;
  const originalHash = createHash("sha256").update(originalBytes).digest("hex");
  const signaturesBefore = JSON.stringify(pkg.manifest.signature) + JSON.stringify(envelope.signature);
  const tsa = await startTestTsaServer();
  try {
    const client = new TsaClient({ url: tsa.url, tsaPublicKeyB64u: tsa.tsaPublicKeyB64u });
    // Timestamp renewal, then hash-tree renewal (RFC 4998 §1.2/§5):
    // each appends a layer; neither touches the original.
    let record = await createRenewalRecord(originalBytes, { tsaClient: client, nowIso: "2026-12-01T01:00:00.000Z", kind: "timestamp-renewal" });
    record = await appendRenewalLayer(record, originalBytes, { tsaClient: client, nowIso: "2026-12-01T02:00:00.000Z", kind: "hash-tree-renewal", newHashAlg: "SHA-384" });
    assert.equal(record.layers.length, 2);
    assert.equal(record.layers[1]!.kind, "hash-tree-renewal");
    assert.equal(record.layers[1]!.newCanonicalHash?.alg, "SHA-384");
    // Original provably unchanged: same bytes, same hash, same signatures.
    assert.equal(createHash("sha256").update(originalBytes).digest("hex"), originalHash);
    assert.equal(record.originalPackageHash.value, originalHash);
    assert.equal(record.originalPackageHash.alg, "SHA-256");
    assert.equal(JSON.stringify(pkg.manifest.signature) + JSON.stringify(envelope.signature), signaturesBefore);
    // The renewed evidence verifies in the standalone verifier core.
    const parsed = JSON.parse(originalBytes);
    const res = await verifyRenewal(parsed, record, { pinnedTsaPublicKeys: [tsa.tsaPublicKeyB64u] });
    assert.equal(res.ok, true, JSON.stringify(res.checks));
    // The original package itself still verifies exactly as before.
    const trusted = { format: "aletheia.trusted-keys/v1", keys: ks.list() };
    const pkgReport = await verifyPackage(parsed, { trustedKeys: trusted, renewals: [record], pinnedTsaPublicKeys: [tsa.tsaPublicKeyB64u] });
    assert.ok(pkgReport.checks.some((c) => c.id === "renewal" && c.ok), JSON.stringify(pkgReport.checks.filter((c) => c.id === "renewal")));
    // Attack: alter one byte of the archived package → renewal fails.
    const tamperedBytes = originalBytes.replace("gev_f8", "gev_f9");
    const tampered = JSON.parse(tamperedBytes);
    const bad = await verifyRenewal(tampered, record, { pinnedTsaPublicKeys: [tsa.tsaPublicKeyB64u] });
    assert.equal(bad.ok, false);
    // Attack: unpinned TSA key → renewal proof does not count.
    const unpinned = await verifyRenewal(parsed, record, {});
    assert.equal(unpinned.ok, false);
  } finally {
    await tsa.close();
  }
});

test("F8 v3 DRAFT schema: every hash and signature field carries an algorithm identifier", () => {
  const rootDir = findRoot();
  const draft = JSON.parse(readFileSync(join(rootDir, "docs", "spec", "v3-draft-schema.json"), "utf8"));
  assert.ok(String(draft.status).includes("SUPERSEDED"), "F9 (Phase 4) froze v3: the draft must be marked superseded");
  assert.equal(draft.formatVersion, 3);
  const example = draft.examplePackage;
  const walk = (v: unknown, path: string): void => {
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    if (v && typeof v === "object") {
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (/[Hh]ash$/.test(k)) {
          assert.ok(val && typeof val === "object" && typeof (val as { alg?: unknown }).alg === "string" && typeof (val as { value?: unknown }).value === "string", `${path}.${k} must be {alg, value}`);
        }
        if (k === "signature") {
          assert.ok(val && typeof val === "object" && typeof (val as { alg?: unknown }).alg === "string", `${path}.signature must carry alg`);
        }
        walk(val, `${path}.${k}`);
      }
    }
  };
  walk(example, "examplePackage");
  assert.ok(canonicalize(example).length > 0);
  // The ML-DSA design note exists and is design-only.
  const note = readFileSync(join(rootDir, "docs", "ML_DSA_DESIGN_NOTE.md"), "utf8");
  assert.match(note, /FIPS 204/);
  assert.match(note, /ML-DSA-65/);
  assert.match(note, /[Dd]esign only/);
});
