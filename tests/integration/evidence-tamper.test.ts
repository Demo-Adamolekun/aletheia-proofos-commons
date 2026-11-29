// Cryptographic acceptance test (build prompt §4): an exported evidence package verifies offline in
// two independent verifiers, and every unauthorized modification makes both reject it.
// The verifiers run without the server, the database, the private key or environment variables:
// the Node verifier is imported as a pure module; the Python verifier runs as a separate process
// in isolated mode (python3 -I) with only the package file and the trusted-keys file.

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { verifyPackage } from "../../core/verify-core.js";
import { canonicalize } from "../../core/canonical.js";
import { packageRoot } from "../../src/server/app.js";
import { preparedNotice, startTestEnv, type TestEnv } from "../helpers/harness.js";

const PY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-tamper-"));
let counter = 0;

function pyVerify(pkg: unknown, trusted: unknown | null, extra: string[] = []): { valid: boolean; errors: string[] } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  const args = ["-I", PY, pkgPath, "--json", ...extra];
  if (trusted) {
    const keysPath = join(scratch, `keys-${counter}.json`);
    writeFileSync(keysPath, JSON.stringify(trusted));
    args.push("--trusted-keys", keysPath);
  }
  const res = spawnSync("python3", args, { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string; message: string }[] };
  assert.equal(res.status, report.valid ? 0 : 1, "exit status reflects validity");
  return { valid: report.valid, errors: report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`) };
}

async function nodeVerify(pkg: unknown, trusted: unknown | null, opts: { allowEmbeddedKeys?: boolean } = {}) {
  const report = await verifyPackage(pkg, { ...(trusted ? { trustedKeys: trusted } : {}), ...opts });
  return { valid: report.valid, errors: report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`) };
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

let env: TestEnv;
let pkg: any;
let hashesOnly: any;
let trusted: any;

// The shared fixture executes protected actions, so it runs in Postgres
// mode: the release gate is PG-only and returns 503 without it.
const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

before(async () => {
  // Without Postgres the describes below are skipped wholesale, so this
  // hook only provisions the fixture when PG_URL is set.
  if (!PG_URL) return;
  env = await startTestEnv({ postgresUrl: PG_URL });
  // A delivered client notice.
  const notice = await preparedNotice(env);
  await notice.cw.execute(notice.actionId);
  // A denied attempt on a second action (so the package contains DENY evidence too).
  const cw = notice.cw;
  const a2 = await cw.post(`/api/matters/${notice.matterId}/actions`, { type: "send_client_notice", title: "Second letter", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, content: "Second letter. SSN 123-45-6789.", recommendationId: null });
  await cw.post(`/api/actions/${a2.body.action.id}/submit`, { expectedRevision: 1 });
  const denied = await cw.execute(a2.body.action.id);
  assert.equal(denied.body.decision, "DENY");
  await cw.post(`/api/actions/${a2.body.action.id}/cancel`, { reason: "Contains an SSN; will redraft." });
  // A revoked consent.
  const consent = await cw.post(`/api/matters/${notice.matterId}/consents`, { subjectName: "Jordan Example", scope: ["submit_agency_filing"], recipient: null, method: "written", evidenceReference: "Form 7 (synthetic)" });
  await cw.post(`/api/consents/${consent.body.consent.id}/revoke`, { reason: "Client changed mind." });
  await env.app.tick();
  const auditor = await env.as("auditor");
  const evs = (await auditor.get(`/api/matters/${notice.matterId}/evaluations`)).body.evaluations;
  for (const ev of evs) await auditor.post(`/api/evaluations/${ev.payload.evaluationId}/replay`, {});
  const fin = await notice.rv.post(`/api/matters/${notice.matterId}/finalize`, { closingNote: "Complete." });
  assert.equal(fin.status, 201, fin.text);
  pkg = (await auditor.get(`/api/matters/${notice.matterId}/evidence-package?mode=full`)).body;
  hashesOnly = (await auditor.get(`/api/matters/${notice.matterId}/evidence-package?mode=hashes-only`)).body;
  trusted = (await auditor.get("/api/keys/trusted")).body;
  // P1-2 contract change: HTTP exports are now v2 and carry the system
  // chain, whose attestations are signed by the separate matter-event key.
  // Following tests/integration/system-events.test.ts, the verifier's
  // trusted-keys set must contain that key too (the /api/keys/trusted
  // endpoint publishes only the release keyset).
  for (const k of env.app.context.store.eventKeys?.list() ?? []) {
    if (!trusted.keys.some((x: { keyId: string }) => x.keyId === k.keyId)) trusted.keys.push(k);
  }
});

after(async () => {
  if (env !== undefined) await env.close();
  rmSync(scratch, { recursive: true, force: true });
});

describe("authentic packages", { skip: !PG_URL }, () => {
  test("the package contains every record type", () => {
    for (const c of ["approvals", "consents", "consentRevocations", "redactionReviews", "evaluations", "exportReceipts", "replayVerifications", "ledgerRecords", "events", "policyVersions"]) {
      assert.ok(pkg.records[c].length > 0, `${c} should be non-empty`);
    }
    assert.ok(pkg.records.evaluations.some((e: any) => e.payload.decision === "DENY"));
  });
  test("verifies in the Node verifier and in the independent Python verifier", async () => {
    const n = await nodeVerify(pkg, trusted);
    assert.equal(n.valid, true, n.errors.join("\n"));
    const p = pyVerify(pkg, trusted);
    assert.equal(p.valid, true, p.errors.join("\n"));
  });
  test("a hashes-only export (document bodies withheld) also verifies in both", async () => {
    assert.deepEqual(hashesOnly.contents, {});
    assert.equal((await nodeVerify(hashesOnly, trusted)).valid, true);
    assert.equal(pyVerify(hashesOnly, trusted).valid, true);
  });
  test("verification fails closed without trusted keys", async () => {
    assert.equal((await nodeVerify(pkg, null)).valid, false);
    assert.equal(pyVerify(pkg, null).valid, false);
  });
  test("verification by fingerprint pinning works and rejects a wrong fingerprint", () => {
    // P1-2: a v2 package is signed by two keys (release + matter-event), so
    // pinning must name both fingerprints; a single wrong pin still fails.
    const pinArgs = trusted.keys.flatMap((k: { fingerprint: string }) => ["--fingerprint", k.fingerprint]);
    assert.equal(pyVerify(pkg, null, pinArgs).valid, true);
    assert.equal(pyVerify(pkg, null, ["--fingerprint", "0".repeat(64)]).valid, false);
  });
});

// The eight modifications required by the build prompt, plus further attacks.
const MUTATIONS: [string, (p: any) => void][] = [
  ["1. approval identity", (p) => (p.records.approvals[0].reviewerId = "usr_00000000000000000000000000000000")],
  ["2. authorization decision", (p) => {
    const ev = p.records.evaluations.find((e: any) => e.payload.decision === "DENY");
    ev.payload.decision = "PERMIT";
    ev.payload.reasons = [];
  }],
  ["3. policy version", (p) => (p.records.policyVersions[0].definition.actionRules.send_client_notice.requiredApprovals = 2)],
  // Policy versions are attested in the system chain, not the matter chain, so a change to their
  // metadata is caught only by the signed manifest's per-item hash. This case keeps that check honest.
  ["3b. policy version metadata (who created it)", (p) => (p.records.policyVersions[0].createdBy = "usr_someone_else")],
  ["4. execution outcome", (p) => (p.records.exportReceipts[0].payload.outcome = "HALTED")],
  ["5. evidence content", (p) => {
    const h = Object.keys(p.contents)[0] as string;
    p.contents[h] = `${p.contents[h]} (edited after release)`;
  }],
  ["6. manifest", (p) => (p.manifest.payload.matterReference = "M-2026-999999")],
  ["7. signature", (p) => {
    const v = p.manifest.signature.value as string;
    p.manifest.signature.value = (v[0] === "A" ? "B" : "A") + v.slice(1);
  }],
  ["8. signing key identifier", (p) => (p.manifest.signature.keyId = `ed25519:${"0".repeat(32)}`)],
  ["signature algorithm label", (p) => (p.manifest.signature.alg = "HMAC-SHA256")],
  // P1-2: v2 is now the format the server legitimately exports, so the
  // tamper target is an unsupported format string (was: v1 -> v2).
  ["evidence format version", (p) => (p.format = "aletheia.evidence-package/v3")],
  ["remove an event from the chain", (p) => p.records.events.splice(3, 1)],
  ["reorder events", (p) => {
    const [a, b] = [p.records.events[2], p.records.events[3]];
    p.records.events[2] = b;
    p.records.events[3] = a;
  }],
  ["remove a denial (evaluation) from the package", (p) => {
    const idx = p.records.evaluations.findIndex((e: any) => e.payload.decision === "DENY");
    p.records.evaluations.splice(idx, 1);
  }],
  ["hide a consent revocation", (p) => p.records.consentRevocations.splice(0, 1)],
  ["change approval timestamp", (p) => (p.records.approvals[0].createdAt = "2026-01-01T00:00:00.000Z")],
  ["alter the sealed ledger record", (p) => (p.records.ledgerRecords[0].payload.closingNote = "Different note")],
  ["re-sign an altered evaluation with the right key ID but wrong key", (p) => {
    const ev = p.records.evaluations[0];
    ev.payload.reasons = ["FORGED"];
    const { privateKey } = generateKeyPairSync("ed25519");
    const msg = Buffer.from("aletheia-proofos/v1/signature\n" + canonicalize({ alg: "Ed25519", keyId: ev.signature.keyId, payload: ev.payload, signedAt: ev.signature.signedAt }));
    ev.signature.value = sign(null, msg, privateKey).toString("base64url");
  }],
];

describe("tampered packages are rejected by both verifiers", { skip: !PG_URL }, () => {
  for (const [name, mutate] of MUTATIONS) {
    test(name, async () => {
      const bad = clone(pkg);
      mutate(bad);
      const n = await nodeVerify(bad, trusted);
      const p = pyVerify(bad, trusted);
      assert.equal(n.valid, false, `Node verifier accepted: ${name}`);
      assert.equal(p.valid, false, `Python verifier accepted: ${name}`);
    });
  }
});

describe("internal consistency of validly signed packages", { skip: !PG_URL }, () => {
  test("a manifest signed by the real key but naming the wrong chain head is rejected (simulated server bug)", async () => {
    const { signPayload } = await import("../../src/server/crypto/signing.js");
    const bad = clone(pkg);
    const payload = { ...bad.manifest.payload, chainHead: { ...bad.manifest.payload.chainHead, seq: bad.manifest.payload.chainHead.seq - 1 } };
    bad.manifest = signPayload(env.app.context.keystore, payload, bad.manifest.signature.signedAt);
    const n = await nodeVerify(bad, trusted);
    assert.equal(n.valid, false);
    assert.ok(n.errors.some((e) => e.startsWith("chain.head")), n.errors.join("\n"));
    assert.equal(pyVerify(bad, trusted).valid, false);
  });
  test("a validly signed evaluation whose recorded decision does not follow from its inputs is rejected by replay", async () => {
    const { signPayload } = await import("../../src/server/crypto/signing.js");
    const { sha256Hex } = await import("../../core/verify-core.js");
    const bad = clone(pkg);
    const idx = bad.records.evaluations.findIndex((e: any) => e.payload.decision === "DENY");
    const ev = bad.records.evaluations[idx];
    // A buggy or malicious server signs a PERMIT for inputs that do not satisfy the policy.
    const forged = signPayload(env.app.context.keystore, { ...ev.payload, decision: "PERMIT", reasons: [] }, ev.signature.signedAt);
    bad.records.evaluations[idx] = forged;
    const entry = bad.manifest.payload.entries.find((e: any) => e.collection === "evaluations" && e.id === ev.payload.evaluationId);
    entry.sha256 = await sha256Hex(canonicalize(forged));
    bad.manifest = signPayload(env.app.context.keystore, bad.manifest.payload, bad.manifest.signature.signedAt);
    const n = await nodeVerify(bad, trusted);
    assert.equal(n.valid, false);
    assert.ok(n.errors.some((e) => e.includes("replay produced DENY")), n.errors.join("\n"));
    assert.equal(pyVerify(bad, trusted).valid, false);
  });
});

describe("key trust", { skip: !PG_URL }, () => {
  test("a complete forgery signed with an attacker's key passes ONLY if you trust the keys embedded in the package", async () => {
    // The attacker rewrites the manifest and re-signs it with their own key, then embeds that key.
    const forged = clone(pkg);
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const raw = Buffer.from(publicKey.export({ format: "jwk" }).x as string, "base64url");
    const fingerprint = createHash("sha256").update(raw).digest("hex");
    const keyId = `ed25519:${fingerprint.slice(0, 32)}`;
    const resign = (env: any) => {
      env.signature.keyId = keyId;
      const msg = Buffer.from("aletheia-proofos/v1/signature\n" + canonicalize({ alg: "Ed25519", keyId, payload: env.payload, signedAt: env.signature.signedAt }));
      env.signature.value = sign(null, msg, privateKey).toString("base64url");
    };
    forged.manifest.payload.institution = "Attacker Legal Services";
    for (const c of ["evaluations", "exportReceipts", "replayVerifications", "ledgerRecords"]) for (const e of forged.records[c]) resign(e);
    // Envelope hashes changed, so fix up the manifest entries the way a forger would.
    const { sha256Hex } = await import("../../core/verify-core.js");
    for (const entry of forged.manifest.payload.entries) {
      if (["evaluations", "exportReceipts", "replayVerifications", "ledgerRecords"].includes(entry.collection)) {
        const idField = ({ evaluations: "evaluationId", exportReceipts: "receiptId", replayVerifications: "replayId", ledgerRecords: "ledgerRecordId" } as Record<string, string>)[entry.collection]!;
        const item = forged.records[entry.collection].find((e: any) => e.payload[idField] === entry.id);
        entry.sha256 = await sha256Hex(canonicalize(item));
      }
    }
    resign(forged.manifest);
    forged.embeddedKeyset = { format: "aletheia.trusted-keys/v1", issuer: "attacker", generatedAt: forged.manifest.payload.generatedAt, keys: [{ keyId, alg: "Ed25519", publicKey: raw.toString("base64url"), fingerprint, status: "active", validFrom: "2000-01-01T00:00:00.000Z", validUntil: null, revokedAt: null, revocationReason: null }] };
    const withRealKeys = await nodeVerify(forged, trusted);
    assert.equal(withRealKeys.valid, false, "rejected against the institution's real keys");
    assert.equal(pyVerify(forged, trusted).valid, false);
    // Internally consistent apart from chain attestations (subject hashes of re-signed envelopes changed).
    const embedded = await verifyPackage(forged, { allowEmbeddedKeys: true });
    assert.equal(embedded.trust, "embedded-keys-UNTRUSTED");
    assert.ok(embedded.checks.some((c) => c.severity === "warning" && c.id === "trust"));
  });

  test("records signed before a key rotation still verify; a revoked key fails everything it signed", async () => {
    const env2 = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const n = await preparedNotice(env2);
      await n.cw.execute(n.actionId);
      const ks = env2.app.context.keystore;
      env2.clock.advanceSeconds(10);
      const rotation = ks.rotate(env2.clock.now().toISOString());
      await env2.app.tick(); // dispatch evaluation + receipt are signed by the new key
      const auditor = await env2.as("auditor");
      const p = (await auditor.get(`/api/matters/${n.matterId}/evidence-package?mode=full`)).body;
      const keysAfter = (await auditor.get("/api/keys/trusted")).body;
      // P1-2: v2 packages carry the system chain (matter-event key) — see
      // the note in the shared fixture above.
      for (const k of env2.app.context.store.eventKeys?.list() ?? []) {
        if (!keysAfter.keys.some((x: { keyId: string }) => x.keyId === k.keyId)) keysAfter.keys.push(k);
      }
      const usedKeys = new Set([...p.records.evaluations, ...p.records.exportReceipts].map((e: any) => e.signature.keyId));
      assert.equal(usedKeys.size, 2, "two keys appear: before and after rotation");
      assert.equal((await nodeVerify(p, keysAfter)).valid, true);
      assert.equal(pyVerify(p, keysAfter).valid, true);
      // A verifier that only trusts the new key cannot verify the older records.
      const onlyNew = { ...keysAfter, keys: keysAfter.keys.filter((k: any) => k.keyId === rotation.newKeyId) };
      assert.equal((await nodeVerify(p, onlyNew)).valid, false);
      // After the old key is declared compromised, nothing it signed is accepted.
      ks.revoke(rotation.retiredKeyId as string, "test compromise", env2.clock.now().toISOString());
      const keysRevoked = (await auditor.get("/api/keys/trusted")).body;
      for (const k of env2.app.context.store.eventKeys?.list() ?? []) {
        if (!keysRevoked.keys.some((x: { keyId: string }) => x.keyId === k.keyId)) keysRevoked.keys.push(k);
      }
      const nr = await nodeVerify(p, keysRevoked);
      assert.equal(nr.valid, false);
      assert.ok(nr.errors.some((e) => e.includes("KEY_REVOKED")));
      assert.equal(pyVerify(p, keysRevoked).valid, false);
    } finally {
      await env2.close();
    }
  });
});
