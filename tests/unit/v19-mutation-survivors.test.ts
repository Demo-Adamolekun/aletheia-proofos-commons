// V19 coordinator integration tests — targeted at the 8 mutation survivors
// reported at 39/47 (83%) in evidence/v19/mutation-report.md.
//
// Each test below fails if the named control is removed:
//  - duplicated records in a package (verify-core itemHashes check)
//  - scanner accepting non-string input (redaction-scan TypeError) — the test asserts the
//    guard's exact message and a String-object input, so it distinguishes the intentional
//    guard from an incidental TypeError
//  - transparency inclusion proof skipped (verify-core §13a, v2 package)
//  - migration checkpoint note altered (verify-core §13d, v2 package) — isolated from the
//    signature via the re-signed v2-092 conformance vector, whose only failing check is the
//    note error
//  - server verifier accepting non-Ed25519 signatures (signing.ts)
//  - admin role combined with another role (users.ts checkRoleCombination)
// The remaining two survivors (halted-receipt code, closed-matter approval
// withdrawal) are covered by tests/integration/review-findings.test.ts §4/§12
// and tests/integration/v19-fault-injection.test.ts; they survived only
// because review-findings was RED at the mutation baseline (so excluded) and
// fault-injection was not in the mutation suite list — both fixed by the
// coordinator (fault-injection added to scripts/mutation-check.mjs).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyPackage } from "../../core/verify-core.js";
import { scanText } from "../../core/redaction-scan.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { signPayload, verifyEnvelope } from "../../src/server/crypto/signing.js";
import { checkRoleCombination } from "../../src/server/auth/users.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/, node and bun). */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const repoRoot = findRoot();
const syntheticPkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
const syntheticKeys = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-public-keys.json"), "utf8"));
const v2Pkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v19", "conformance", "v2-002.json"), "utf8"));
const v2CheckpointPkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v19", "conformance", "v2-020.json"), "utf8"));
// v2-092 is the conformance vector "checkpoint note changed": the note was altered and the
// checkpoint was then RE-SIGNED with the trusted key, so its signature is valid and its hash
// (which covers scope/legacyHead/legacyEventCount only, not the note) still matches.
const v2NoteChangedPkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v19", "conformance", "v2-092.json"), "utf8"));
const v2Keys = JSON.parse(readFileSync(join(repoRoot, "evidence", "v19", "conformance", "trusted-keys.json"), "utf8"));

test("mutation survivor: verifier rejects a duplicated record inside a collection", async () => {
  const dup = structuredClone(syntheticPkg);
  const firstCollection = Object.keys(dup.records).find((c) => Array.isArray(dup.records[c]) && dup.records[c].length > 0);
  assert.ok(firstCollection, "synthetic package has at least one non-empty collection");
  dup.records[firstCollection].push(structuredClone(dup.records[firstCollection][0]));
  const r = await verifyPackage(dup, { trustedKeys: syntheticKeys });
  assert.equal(r.valid, false);
  assert.ok(r.checks.some((c) => c.id === "manifest.coverage" && !c.ok && /more than once/.test(c.message)));
});

test("mutation survivor: scanner rejects non-string input instead of accepting it", () => {
  // Assert on the guard's exact message, not just the error type: without the
  // guard, a number/null/undefined still throws a TypeError incidentally (a
  // non-string has no string methods), so asserting only `TypeError` cannot
  // tell the intentional guard from the incidental throw. A String object has
  // string methods, so without the guard it would scan instead of throwing.
  for (const bad of [42, null, undefined] as const) {
    assert.throws(
      () => scanText(bad as unknown as string),
      (e: unknown) => e instanceof TypeError && e.message === "scanText expects a string",
    );
  }
  assert.throws(
    () => scanText(new String("4111 1111 1111 1111") as unknown as string),
    (e: unknown) => e instanceof TypeError && e.message === "scanText expects a string",
  );
  assert.deepEqual(scanText("no identifiers here"), []);
});

test("mutation survivor: v2 package verifies, but a tampered transparency inclusion proof fails", async () => {
  const ok = await verifyPackage(structuredClone(v2Pkg), { trustedKeys: v2Keys });
  assert.equal(ok.valid, true, JSON.stringify(ok.checks.filter((c) => !c.ok)));
  const bad = structuredClone(v2Pkg);
  assert.ok(Array.isArray(bad.transparencyLog.inclusionProof) && bad.transparencyLog.inclusionProof.length > 0);
  bad.transparencyLog.inclusionProof[0] = "0".repeat(64);
  const r = await verifyPackage(bad, { trustedKeys: v2Keys });
  assert.equal(r.valid, false);
  assert.ok(r.checks.some((c) => c.id === "transparency" && !c.ok));
});

test("mutation survivor: v2 package with checkpoint verifies, but an altered checkpoint note fails", async () => {
  const ok = await verifyPackage(structuredClone(v2CheckpointPkg), { trustedKeys: v2Keys });
  assert.equal(ok.valid, true, JSON.stringify(ok.checks.filter((c) => !c.ok)));
  const bad = structuredClone(v2CheckpointPkg);
  assert.ok(bad.migrationCheckpoint?.payload?.note);
  bad.migrationCheckpoint.payload.note = "This checkpoint re-signs the legacy history.";
  const r = await verifyPackage(bad, { trustedKeys: v2Keys });
  assert.equal(r.valid, false);
  assert.ok(r.checks.some((c) => c.id === "checkpoint" && !c.ok));
});

test("mutation survivor: checkpoint note check is isolated from the signature (re-signed note change fails)", async () => {
  // v2-092 altered the note and then RE-SIGNED the checkpoint with the trusted key, so the
  // signature is valid and the checkpoint hash (which does not cover the note) matches. The
  // exact-note equality in verify-core §13d is the ONLY check that can fail here: if that
  // check is removed, this package verifies. Asserting the single failing check is the note
  // error (and not a signature error) proves the failure is for the right reason.
  const r = await verifyPackage(structuredClone(v2NoteChangedPkg), { trustedKeys: v2Keys });
  assert.equal(r.valid, false, "re-signed checkpoint with altered note must not verify");
  const failing = r.checks.filter((c) => !c.ok);
  assert.equal(failing.length, 1, `expected exactly one failing check, got: ${JSON.stringify(failing)}`);
  const only = failing[0];
  assert.ok(only);
  assert.equal(only.id, "checkpoint");
  assert.match(only.message, /note was changed/);
});

test("mutation survivor: server verifier rejects a non-Ed25519 signature algorithm", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-mutant-"));
  try {
    const { store } = KeyStore.initialize(dir, null, "2026-01-01T00:00:00.000Z");
    const env = signPayload(store, { schema: "test/v1", value: 1 }, "2026-06-01T12:00:00.000Z");
    assert.equal(verifyEnvelope(env, store.list()).valid, true);
    const wrongAlg = structuredClone(env) as unknown as Record<string, unknown>;
    (wrongAlg.signature as Record<string, unknown>)["alg"] = "RS256";
    assert.deepEqual(verifyEnvelope(wrongAlg as never, store.list()), { valid: false, reason: "UNSUPPORTED_ALGORITHM" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mutation survivor: admin role cannot be combined with any other role", () => {
  for (const roles of [["admin", "caseworker"], ["admin", "reviewer"]] as const) {
    assert.throws(
      () => checkRoleCombination(roles, "local"),
      (e: unknown) => (e as { code?: string }).code === "ADMIN_ROLE_EXCLUSIVE",
    );
  }
  assert.doesNotThrow(() => checkRoleCombination(["admin"], "local"));
  assert.doesNotThrow(() => checkRoleCombination(["caseworker", "reviewer"], "local"));
});
