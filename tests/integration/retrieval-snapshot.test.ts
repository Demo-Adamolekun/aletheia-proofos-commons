// RFC-067 — Retrieval Snapshot, end to end over HTTP on the SQLite harness.
//
// For every advisory run the server records a sealed retrieval snapshot —
// what the advisor was shown, what was considered and left out (with a
// reason), and how duplicates were folded — and binds its hash into the
// recommendation record. This test proves:
//   1. a generated (template) recommendation carries a snapshotHash, and the
//      snapshot is retrievable both by recommendation and by snapshot id,
//      with the hash recomputing over the recorded sources;
//   2. a second (human) run's snapshot records the first recommendation as
//      excluded, out of scope for the advisor contract;
//   3. the evidence package carries the snapshots, and the unmodified
//      package verifies in BOTH independent verifiers;
//   4. tampering with a recorded source inside the package makes BOTH
//      verifiers fail with the retrieval.snapshot check.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { computeSnapshotHash, validateRetrievalSnapshot } from "../../src/server/domain/retrieval-snapshots.js";
import { startTestEnv } from "../helpers/harness.js";

const PY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-snapshot-"));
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

test("RFC-067: advisory runs record hash-bound retrieval snapshots that both verifiers check", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", { title: "SYNTHETIC snapshot matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
    assert.equal(matter.status, 201, matter.text);
    const matterId: string = matter.body.matter.id;

    // 1. Template run: the recommendation carries the snapshot hash.
    const rec1 = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(rec1.status, 201, rec1.text);
    const snapshotHash1: string = rec1.body.recommendation.snapshotHash;
    assert.match(snapshotHash1, /^[0-9a-f]{64}$/, "recommendation binds the snapshot hash");

    const byRec = await cw.get(`/api/matters/${matterId}/recommendations/${rec1.body.recommendation.id}/snapshot`);
    assert.equal(byRec.status, 200, byRec.text);
    const snap1 = byRec.body.snapshot;
    assert.equal(snap1.snapshotHash, snapshotHash1);
    assert.equal(snap1.integrityVerified, true);
    assert.equal(snap1.matterId, matterId);
    assert.equal(snap1.advisorKind, "template");
    assert.deepEqual(snap1.includedSources.map((s: { ref: string }) => s.ref), [matterId], "the advisor was shown the matter summary");
    const { recordHash: _rh, integrityVerified: _iv, ...snap1Record } = snap1;
    assert.deepEqual(validateRetrievalSnapshot(snap1Record), { ok: true, errors: [] });

    const byId = await cw.get(`/api/snapshots/${snap1.snapshotId}`);
    assert.equal(byId.status, 200, byId.text);
    assert.equal(byId.body.snapshot.snapshotHash, snapshotHash1);

    // 2. Human run: the earlier recommendation is recorded as excluded.
    const rec2 = await cw.post(`/api/matters/${matterId}/recommendations`, {
      summary: "Human reviewer recommendation.",
      rationale: "Written by the caseworker after reading the file.",
      proposedActionType: "send_client_notice",
      proposedRecipientKind: "client",
      draftContent: null,
      risks: [],
    });
    assert.equal(rec2.status, 201, rec2.text);
    const snap2Res = await cw.get(`/api/matters/${matterId}/recommendations/${rec2.body.recommendation.id}/snapshot`);
    assert.equal(snap2Res.status, 200, snap2Res.text);
    const snap2 = snap2Res.body.snapshot;
    assert.equal(snap2.advisorKind, "human");
    const excludedFirst = snap2.excludedSources.find((e: { ref: string }) => e.ref === rec1.body.recommendation.id);
    assert.ok(excludedFirst, "the second run's snapshot records the first recommendation as considered and left out");
    assert.equal(excludedFirst.reason, "out_of_scope");

    // 3. Export: both snapshots are in the package and it verifies in both verifiers.
    const auditor = await env.as("auditor");
    const trusted = (await auditor.get("/api/keys/trusted")).body;
    const auditor2 = await env.as("auditor");
    const res = await auditor2.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(res.status, 200, res.text);
    const pkg = res.body;
    assert.equal(pkg.records.retrievalSnapshots.length, 2, "the package carries one snapshot per advisory run");

    const jsGood = await verifyPackage(structuredClone(pkg), { trustedKeys: trusted });
    assert.equal(jsGood.valid, true, jsGood.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));
    assert.ok(jsGood.checks.some((c) => c.id === "retrieval.snapshot" && c.ok), "JS verifier runs the snapshot check");
    const pyGood = pyVerify(pkg, trusted);
    assert.equal(pyGood.valid, true, pyGood.errors.map((e) => `${e.id}: ${e.message}`).join("\n"));

    // 4. Tamper with a recorded source: both verifiers fail the snapshot check.
    const tampered = structuredClone(pkg);
    tampered.records.retrievalSnapshots[0].includedSources[0].contentHash = "0".repeat(64);
    const jsBad = await verifyPackage(structuredClone(tampered), { trustedKeys: trusted });
    assert.equal(jsBad.valid, false, "JS verifier must reject a tampered snapshot");
    assert.ok(jsBad.checks.some((c) => c.id === "retrieval.snapshot" && c.severity === "error"), "JS failure is the retrieval.snapshot check");
    const pyBad = pyVerify(tampered, trusted);
    assert.equal(pyBad.valid, false, "Python verifier must reject a tampered snapshot");
    assert.ok(pyBad.errors.some((e) => e.id === "retrieval.snapshot"), "Python failure is the retrieval.snapshot check");

    // 5. A snapshot citing a reference that resolves nowhere in the package —
    //    with its hash honestly recomputed, so only the resolution check can
    //    catch it — fails the same check in both verifiers.
    const dangling = structuredClone(pkg);
    const snap = dangling.records.retrievalSnapshots[0];
    snap.excludedSources.push({ ref: "rec_does_not_exist", reason: "out_of_scope", reasonRef: "advisor-contract-v1-scope" });
    snap.snapshotHash = computeSnapshotHash(snap);
    for (const rec of dangling.records.recommendations) {
      if (rec.id === snap.recommendationId) rec.snapshotHash = snap.snapshotHash;
    }
    const jsDangling = await verifyPackage(structuredClone(dangling), { trustedKeys: trusted });
    assert.equal(jsDangling.valid, false, "JS verifier must reject an unresolvable snapshot reference");
    assert.ok(
      jsDangling.checks.some((c) => c.id === "retrieval.snapshot" && c.severity === "error" && c.message.includes("does not resolve")),
      "JS failure names the unresolved reference",
    );
    const pyDangling = pyVerify(dangling, trusted);
    assert.equal(pyDangling.valid, false, "Python verifier must reject an unresolvable snapshot reference");
    assert.ok(pyDangling.errors.some((e) => e.id === "retrieval.snapshot" && e.message.includes("does not resolve")), "Python failure names the unresolved reference");
  } finally {
    await env.close();
  }
});
