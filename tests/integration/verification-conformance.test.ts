// CN-VER (25D) — verification interoperability confirmation run.
//
// VERIFICATION_INTEROPERABILITY.md §2's plan, executed:
//   1. a conformance run over actual application state proving all
//      five artefacts — ReleaseGateEvaluation, VerificationManifest,
//      ExportReceipt, ReplayVerification, MatterLedgerRecord —
//      generate for the same matter and cross-reference
//      consistently (the Decision Receipt's state mapping is the
//      checklist: the evaluation authorizes, the receipt initiates
//      from it, the replay independently verifies it, the manifest
//      binds them into the export, the ledger record seals them);
//   2. verifier parity re-run as a consolidation gate: the JS
//      core, the Python verifier, and the standalone Node verifier
//      CLI on the identical fresh package must agree;
//   3. per-key-era regression cases: packages and attestations
//      from earlier key eras must still verify (test 2, not
//      PG-gated).
//
// Test 1 is PostgreSQL-only (protected execution is PG-only) and
// runs when ALETHEIA_TEST_POSTGRES_URL is set; otherwise it passes
// with a recorded skip, per the standing rule that skipped tests
// are reported separately, never folded into passes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { readEventKeyHistory, type KeyMetadata } from "../../src/server/crypto/keystore.js";
import { verifyEnvelope, type Envelope } from "../../src/server/crypto/signing.js";
import { preparedNotice, startTestEnv, type TestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const ROOT = packageRoot();
const PY = join(ROOT, "verifier", "python", "aletheia_verify.py");
const NODE_CLI = join(ROOT, "verifier", "aletheia-verify.mjs");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-cnver-"));
let counter = 0;

function writeJson(value: unknown): string {
  counter += 1;
  const p = join(scratch, `artefact-${counter}.json`);
  writeFileSync(p, JSON.stringify(value));
  return p;
}

interface VerifierReport {
  valid: boolean;
  verifiedClaims: string[];
  warningClaims: string[];
  unverifiedClaims: string[];
}

function pythonVerify(pkg: unknown, trusted: unknown): VerifierReport {
  const res = spawnSync("python3", ["-I", PY, writeJson(pkg), "--json", "--trusted-keys", writeJson(trusted)], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as VerifierReport;
  assert.equal(res.status, report.valid ? 0 : 1, "python exit status reflects validity");
  return report;
}

function nodeCliVerify(pkg: unknown, trusted: unknown): VerifierReport {
  const res = spawnSync(process.execPath, [NODE_CLI, writeJson(pkg), "--json", "--trusted-keys", writeJson(trusted)], { encoding: "utf8", env: { ...process.env } });
  if (res.status !== 0 && res.status !== 1) throw new Error(`node verifier CLI failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as VerifierReport;
  assert.equal(res.status, report.valid ? 0 : 1, "node CLI exit status reflects validity");
  return report;
}

test("CN-VER conformance: five artefacts for one matter, cross-referenced, with verifier parity", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env: TestEnv = await startTestEnv({ postgresUrl: url });
  try {
    const { cw, matterId, actionId } = await preparedNotice(env);
    const auditor = await env.as("auditor");

    // Drive the release: execute, dispatch, delivered.
    const exec = await cw.execute(actionId);
    assert.equal(exec.status, 200, exec.text);
    assert.equal(exec.body.decision, "PERMIT");
    const executionId = exec.body.executionId as string;
    await env.app.tick();

    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.action.status, "delivered");

    // Artefact 1 — ReleaseGateEvaluation (execute + dispatch phases).
    const evaluations = detail.body.evaluations as { evaluationId: string; phase: string; decision: string; envelopeHash: string }[];
    assert.equal(evaluations.length, 2, "one execute-phase and one dispatch-phase evaluation");
    const executeEval = evaluations.find((e) => e.phase === "execute")!;
    const dispatchEval = evaluations.find((e) => e.phase === "dispatch")!;
    assert.equal(executeEval.decision, "PERMIT");
    assert.equal(dispatchEval.decision, "PERMIT");

    // Artefact 2 — ExportReceipt, initiated from the evaluations.
    const receipt = detail.body.receipt as { payload: Record<string, any>; envelopeHash: string };
    assert.ok(receipt, "a delivered action carries its export receipt");
    assert.equal(receipt.payload.schema, "aletheia.export-receipt/v1");
    assert.equal(receipt.payload.matterId, matterId);
    assert.equal(receipt.payload.actionId, actionId);
    assert.equal(receipt.payload.executionId, executionId);
    assert.equal(receipt.payload.authorization.evaluationId, executeEval.evaluationId, "receipt cites the execute evaluation as its authorization");
    assert.equal(receipt.payload.authorization.envelopeHash, executeEval.envelopeHash);
    assert.equal(receipt.payload.dispatchAuthorization.evaluationId, dispatchEval.evaluationId, "receipt cites the dispatch evaluation");
    assert.equal(receipt.payload.outcome, "DELIVERED");

    // Artefact 3 — ReplayVerification for each evaluation: the
    // replay, never the export itself, is the independent check.
    const replayHashes = new Map<string, string>();
    for (const ev of evaluations) {
      const replay = await auditor.post(`/api/evaluations/${ev.evaluationId}/replay`, {});
      assert.equal(replay.status, 201, replay.text);
      const payload = replay.body.envelope.payload as Record<string, any>;
      assert.equal(payload.schema, "aletheia.replay-verification/v1");
      assert.equal(payload.matterId, matterId);
      assert.equal(payload.evaluationId, ev.evaluationId);
      assert.equal(payload.evaluationEnvelopeHash, ev.envelopeHash, "replay binds the exact evaluation envelope");
      assert.equal(payload.signatureValid, true);
      assert.equal(payload.matches, true, "the recorded decision reproduces from its recorded inputs");
      replayHashes.set(ev.evaluationId, replay.body.envelopeHash as string);
    }

    // Artefact 4 — VerificationManifest: the export binds all of
    // the above into one package for this matter.
    const trusted = (await auditor.get("/api/keys/trusted")).body;
    // The chain head as of just before the export: replays append
    // their own events, so the head must be read before exporting,
    // not after.
    const chainBeforeExport = await auditor.get(`/api/matters/${matterId}/events`);
    const pkgRes = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(pkgRes.status, 200, pkgRes.text);
    const pkg = pkgRes.body;
    assert.equal(pkg.format, "aletheia.evidence-package/v2");
    const manifest = pkg.manifest.payload as Record<string, any>;
    assert.equal(manifest.matterId, matterId);
    const entryIds = (collection: string) =>
      new Set((manifest.entries as { collection: string; id: string }[]).filter((e) => e.collection === collection).map((e) => e.id));
    for (const ev of evaluations) assert.ok(entryIds("evaluations").has(ev.evaluationId), `manifest binds evaluation ${ev.evaluationId}`);
    assert.ok(entryIds("exportReceipts").has(receipt.payload.receiptId), "manifest binds the export receipt");
    for (const ev of evaluations) {
      const replayRecord = (pkg.records.replayVerifications as { payload: Record<string, any> }[]).find((r) => r.payload.evaluationId === ev.evaluationId);
      assert.ok(replayRecord, `package carries the replay verification for ${ev.evaluationId}`);
    }
    assert.equal(manifest.chainHead.eventHash, chainBeforeExport.body.chain.head.eventHash, "manifest chain head is the matter chain's head at export time");
    assert.equal(manifest.chainHead.seq, chainBeforeExport.body.chain.head.seq);
    assert.equal(chainBeforeExport.body.chain.valid, true);

    // Verifier parity on the identical package: JS core, Python,
    // and the standalone Node CLI agree on validity and claims.
    const js = await verifyPackage(structuredClone(pkg), { trustedKeys: structuredClone(trusted) });
    assert.equal(js.valid, true, js.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));
    const py = pythonVerify(pkg, trusted);
    const cli = nodeCliVerify(pkg, trusted);
    for (const [name, report] of [["python", py], ["node-cli", cli]] as const) {
      assert.equal(report.valid, js.valid, `${name} verifier agrees on validity`);
      assert.deepEqual([...report.verifiedClaims].sort(), [...js.verifiedClaims].sort(), `${name} verifier agrees on verified claims`);
      assert.deepEqual([...report.warningClaims].sort(), [...js.warningClaims].sort(), `${name} verifier agrees on warning claims`);
    }

    // Artefact 5 — MatterLedgerRecord: finalizing seals the matter
    // and the record cross-references the evaluations and receipt.
    // The record seals the chain head as it stood when finalization
    // began (the finalize event itself extends the chain), so the
    // head is read before the finalize call.
    const chainBeforeFinalize = await auditor.get(`/api/matters/${matterId}/events`);
    const fin = await (await env.as("reviewer1")).post(`/api/matters/${matterId}/finalize`, { closingNote: "CN-VER conformance run." });
    assert.equal(fin.status, 201, fin.text);
    const pkg2Res = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(pkg2Res.status, 200, pkg2Res.text);
    const ledgerRecords = pkg2Res.body.records.ledgerRecords as { payload: Record<string, any> }[];
    assert.equal(ledgerRecords.length, 1, "exactly one ledger record seals the matter");
    const ledger = ledgerRecords[0]!.payload;
    assert.equal(ledger.schema, "aletheia.matter-ledger-record/v1");
    assert.equal(ledger.matterId, matterId);
    assert.equal(ledger.finalStatus, "closed");
    for (const ev of evaluations) {
      const cited = (ledger.evaluations as { id: string; envelopeHash: string; decision: string }[]).find((e) => e.id === ev.evaluationId);
      assert.ok(cited, `ledger record cites evaluation ${ev.evaluationId}`);
      assert.equal(cited!.envelopeHash, ev.envelopeHash);
      assert.equal(cited!.decision, "PERMIT");
    }
    const citedReceipt = (ledger.exportReceipts as { id: string; envelopeHash: string; outcome: string }[]).find((r) => r.id === receipt.payload.receiptId);
    assert.ok(citedReceipt, "ledger record cites the export receipt");
    assert.equal(citedReceipt!.envelopeHash, receipt.envelopeHash);
    assert.equal(citedReceipt!.outcome, "DELIVERED");
    assert.equal(ledger.chainHead.eventHash, chainBeforeFinalize.body.chain.head.eventHash, "ledger record seals the chain head as it stood when finalization began");
    assert.equal(ledger.chainHead.seq, chainBeforeFinalize.body.chain.head.seq);
    const js2 = await verifyPackage(structuredClone(pkg2Res.body), { trustedKeys: structuredClone(trusted) });
    assert.equal(js2.valid, true, "the post-finalize package, ledger record included, still verifies");
  } finally {
    await env.close();
  }
});

test("CN-VER key-era regression: packages and attestations from earlier key eras still verify", async () => {
  const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
  const PIN = readJson("tests/fixtures/tsa/manifest.json").fingerprints.rootCa as string;

  // Era 1 — the v21-era flagship export: unbound revocation list.
  // It still verifies in default mode and still carries exactly
  // the legacy warnings of its era — compatibility is preserved,
  // not silently upgraded.
  const original = readJson("tests/fixtures/tsa/v2-package-cms.json");
  const originalKeys = readJson("tests/fixtures/tsa/v2-package-cms-trusted-keys.json");
  const jsOriginal = await verifyPackage(structuredClone(original), { trustedKeys: structuredClone(originalKeys), tsaRootFingerprint: PIN });
  assert.equal(jsOriginal.valid, true, "the v21-era package still verifies");
  assert.ok(jsOriginal.warningClaims.includes("revocation"), "the legacy unbound-list warning is still reported for its era");
  const pyOriginal = pythonVerify(original, originalKeys);
  assert.equal(pyOriginal.valid, true, "the python verifier agrees on the v21-era package");

  // Era 2 — the current re-export of the same matter: bound list,
  // revocation fully verified, only the synthetic notice remains.
  const reexport = readJson("tests/fixtures/flagship/flagship-package.json");
  const reexportKeys = readJson("tests/fixtures/flagship/flagship-trusted-keys.json");
  const jsReexport = await verifyPackage(structuredClone(reexport), { trustedKeys: structuredClone(reexportKeys), tsaRootFingerprint: PIN });
  assert.equal(jsReexport.valid, true, "the current-era re-export verifies");
  assert.ok(jsReexport.verifiedClaims.includes("revocation"));
  assert.deepEqual(jsReexport.warningClaims, ["synthetic"]);

  // Era 3 — the 2026-11-30 system-chain key era (the Defect 2
  // era): the eight live attestations of that era verify against
  // the recovered key published in the key-history artifact.
  const artifactPath = join(ROOT, "deploy", "demo-recovered-event-keys.json");
  assert.ok(existsSync(artifactPath), "the recovered-key history artifact is present");
  const keys: KeyMetadata[] = readEventKeyHistory(artifactPath);
  const key1 = keys.find((k) => k.keyId === "ed25519:ee052ec7f64a96e7a5422c391c480015");
  assert.ok(key1, "the artifact carries the recovered 2026-11-30 key");
  const fixture = readJson("tests/fixtures/system-chain-attestations-2026-11-30.json") as Record<string, Envelope<unknown>>;
  const attestations = Object.values(fixture);
  assert.equal(attestations.length, 8, "the fixture holds all eight system-chain attestations of that era");
  for (const env of attestations) {
    assert.equal(env.signature.keyId, key1.keyId);
    assert.deepEqual(verifyEnvelope(env, [key1]), { valid: true, reason: "OK" }, "an attestation from the 2026-11-30 era verifies against its era's recovered key");
  }
});
