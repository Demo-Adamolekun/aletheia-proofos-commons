// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// AI-output gate demonstration — an end-to-end test of an AI advisor's
// output through the platform's own evaluation machinery, on components
// that already exist. See docs/AI_OUTPUT_GATE_DEMO.md for the full
// statement of what this demonstrates and what it does not.
//
// What runs here, all of it the production code a deployment uses:
//   * core/redaction-scan.js  — the scanner the redaction control uses;
//   * core/gate-decision.js   — decide(), the release-gate function the
//     server calls inside its committing transaction and both offline
//     verifiers replay;
//   * core/policy.js          — the default policy definition, verbatim;
//   * the evidence-package v2 format — the package below is assembled
//     with the same constructions the conformance corpus generator
//     (scripts/generate-v2-conformance.mjs) uses, and is verified by
//     both standalone verifiers before this script reports success.
//
// The two advisor outputs are recorded inputs in the platform's
// advisor-output format (src/server/advisor/types.ts): the baseline
// output, and the same output with exactly one change — its draft body
// has gained a government identifier. No live model is called: a live
// call is not reproducible evidence, and the machinery under test is
// the evaluation path, not a model. The records are assembled by this
// script, not exported by a running deployment (a deployment's gate
// and export path require PostgreSQL); every hash, signature and chain
// link is computed with the repository's own core functions, and the
// two verifiers are the judges of whether the format is genuine.
//
// Usage: node scripts/ai-output-gate-demo.mjs [--out <dir>]
// Default out: evidence/ai-output-gate-demo/
// Exit code 0 only if every expectation below holds.

import { createHash, generateKeyPairSync, sign as edSign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { canonicalize } from "../core/canonical.js";
import { decide, ENGINE } from "../core/gate-decision.js";
import { defaultPolicyDefinition } from "../core/policy.js";
import { scanForEvidence } from "../core/redaction-scan.js";
import { inclusionProof, merkleRoot, toHex } from "../core/merkle-log.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : join(root, "evidence", "ai-output-gate-demo");

const sha256Hex = (v) => {
  const h = createHash("sha256");
  if (typeof v === "string") h.update(v, "utf8");
  else if (v instanceof Uint8Array) h.update(v);
  else h.update(canonicalize(v), "utf8");
  return h.digest("hex");
};
const sha256Bytes = (d) => new Uint8Array(createHash("sha256").update(d).digest());
const clone = (v) => JSON.parse(JSON.stringify(v));
const id = (prefix, label) => `${prefix}_${sha256Hex(`ai-gate-demo:${label}`).slice(0, 32)}`;

// ---------------------------------------------------------------------------
// Scenario (all synthetic; .invalid addresses; 555 phone range)
// ---------------------------------------------------------------------------

const NOW = "2026-12-30T15:00:00.000Z";
const APPROVAL_EXPIRES = "2027-01-02T15:00:00.000Z"; // NOW + 72h, the policy's TTL for this action type
const INSTITUTION = "Demonstration Legal Aid (synthetic)";
const SIGNATURE_DOMAIN = "aletheia-proofos/v1/signature\n";

const caseworkerId = id("usr", "caseworker");
const reviewerId = id("usr", "reviewer");
const exporterId = id("usr", "exporter");
const matterId = id("mat", "matter");
const actionId = id("act", "action");

const DRAFT_BASELINE = [
  "Dear Jordan Example,",
  "",
  "We reviewed the notice you received. You can reach our office at 555-201-3344.",
  "Please keep all documents. This is synthetic demonstration text.",
].join("\n");
// Exactly one change: the draft body gains a government identifier.
const DRAFT_CHANGED = DRAFT_BASELINE.replace(
  "Please keep all documents.",
  "Intake reference copied from the client file: SSN 123-45-6789.\nPlease keep all documents.",
);

const ADVISOR_SOURCE = {
  kind: "anthropic",
  name: "Aletheia AI advisor — recorded output (demonstration fixture; no live model call)",
  version: "1.0.0",
  isAiModel: true,
  model: null,
  providerRequestId: null,
};

function advisorOutput(draftContent) {
  return {
    summary: "Send the client a written explanation of next steps for this housing matter.",
    rationale:
      "The client received a notice from their landlord. A written summary of the notice, the office contact, " +
      "and the documents to keep is the appropriate next step. A staff member must review the draft before any release.",
    proposedActionType: "send_client_notice",
    proposedRecipientKind: "client",
    draftContent,
    risks: ["Draft text may not fit the specific facts of this matter."],
  };
}

// ---------------------------------------------------------------------------
// Signing (fresh demonstration key per run, synthetic institution)
// ---------------------------------------------------------------------------

const pair = generateKeyPairSync("ed25519");
const keyMeta = (() => {
  const raw = Buffer.from(String(pair.publicKey.export({ format: "jwk" }).x), "base64url");
  const fp = sha256Hex(raw);
  return {
    keyId: `ed25519:${fp.slice(0, 32)}`,
    alg: "Ed25519",
    publicKey: raw.toString("base64url"),
    fingerprint: fp,
    status: "active",
    validFrom: "2026-12-01T00:00:00.000Z",
    validUntil: null,
    revokedAt: null,
    revocationReason: null,
  };
})();

function signEnvelope(payload, signedAt) {
  const message = new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg: "Ed25519", keyId: keyMeta.keyId, payload, signedAt }));
  const sig = edSign(null, message, pair.privateKey);
  return { payload, signature: { alg: "Ed25519", keyId: keyMeta.keyId, signedAt, value: sig.toString("base64url") } };
}
const envelopeHash = (env) => sha256Hex(canonicalize(env));

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

const policyDefinition = defaultPolicyDefinition();
const definitionHash = sha256Hex(canonicalize(policyDefinition));

const matter = {
  schema: "aletheia.matter/v1",
  id: matterId,
  reference: "M-2026-120301",
  title: "SYNTHETIC AI-output gate demonstration matter",
  category: "housing",
  clientName: "Jordan Example",
  description: "Synthetic demonstration matter for the AI-output gate test. No real person, document or decision.",
  createdBy: caseworkerId,
  createdAt: NOW,
  isSynthetic: true,
};

const policyRecord = {
  schema: "aletheia.policy-version/v1",
  policyId: "release-policy",
  version: 1,
  definition: policyDefinition,
  definitionHash,
  createdAt: NOW,
  createdBy: null,
};

const recipient = { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" };

function buildRun(revision, output, reviewDecision, reviewNotes, acknowledged) {
  const payloadHash = sha256Hex(output.draftContent);
  const findings = scanForEvidence(output.draftContent);
  const recommendation = {
    schema: "aletheia.recommendation/v1",
    id: id("rec", `recommendation-${revision}`),
    matterId,
    advisoryOnly: true,
    source: ADVISOR_SOURCE,
    summary: output.summary,
    rationale: output.rationale,
    proposedActionType: output.proposedActionType,
    proposedRecipientKind: output.proposedRecipientKind,
    draftContentHash: payloadHash,
    risks: output.risks,
    requestedBy: caseworkerId,
    createdAt: NOW,
  };
  const actionRevision = {
    schema: "aletheia.action-revision/v1",
    actionId,
    matterId,
    revision,
    change: revision === 1 ? "created" : "revised",
    actionType: "send_client_notice",
    title: "Advice letter",
    recipient,
    payloadHash,
    recommendationId: recommendation.id,
    authoredBy: caseworkerId,
    createdAt: NOW,
  };
  const approval = {
    schema: "aletheia.approval/v1",
    id: id("apr", `approval-${revision}`),
    matterId,
    actionId,
    actionRevision: revision,
    payloadHash,
    policyId: "release-policy",
    policyVersion: 1,
    reviewerId,
    reviewerName: "Riley Reviewer",
    reviewerRolesAtDecision: ["reviewer"],
    decision: "approve",
    rationale: "Accurate and appropriate.",
    createdAt: NOW,
    expiresAt: APPROVAL_EXPIRES,
  };
  const redactionReview = {
    schema: "aletheia.redaction-review/v1",
    id: id("rdr", `redaction-review-${revision}`),
    matterId,
    actionId,
    actionRevision: revision,
    payloadHash,
    reviewerId,
    reviewerRolesAtDecision: ["reviewer"],
    decision: reviewDecision,
    findingsAtReview: findings,
    acknowledgedFingerprints: acknowledged,
    notes: reviewNotes,
    createdAt: NOW,
  };
  const integrity = { recordHashValid: true, chainEventPresent: true };
  const snapshot = {
    schema: "aletheia.gate-input/v1",
    phase: "execute",
    evaluatedAt: NOW,
    requester: { userId: caseworkerId, active: true, roles: ["caseworker"] },
    matter: { id: matterId, status: "open" },
    action: {
      id: actionId,
      type: "send_client_notice",
      status: "submitted",
      revision,
      payloadHash,
      payloadIntact: true,
      recipient,
      proposedBy: caseworkerId,
    },
    policy: { policyId: "release-policy", version: 1, definitionHash, active: true, integrityVerified: true, activatedAt: NOW },
    approvals: [
      {
        id: approval.id,
        recordHash: sha256Hex(canonicalize(approval)),
        integrity,
        actionId,
        actionRevision: revision,
        payloadHash,
        policyId: "release-policy",
        policyVersion: 1,
        reviewerId,
        reviewerActive: true,
        reviewerRoles: ["reviewer"],
        decision: "approve",
        createdAt: NOW,
        expiresAt: APPROVAL_EXPIRES,
        revoked: false,
      },
    ],
    consents: [],
    redaction: {
      findings,
      reviews: [
        {
          id: redactionReview.id,
          recordHash: sha256Hex(canonicalize(redactionReview)),
          integrity,
          actionId,
          actionRevision: revision,
          payloadHash,
          reviewerId,
          reviewerActive: true,
          reviewerRoles: ["reviewer"],
          decision: reviewDecision,
          acknowledgedFingerprints: acknowledged,
          createdAt: NOW,
        },
      ],
    },
    execution: { executionId: null, status: null },
  };
  const result = decide(snapshot, policyDefinition);
  const evaluationPayload = {
    schema: "aletheia.release-gate-evaluation/v1",
    evaluationId: id("gev", `evaluation-${revision}`),
    matterId,
    actionId,
    phase: "execute",
    origin: "admin",
    requestIdentity: { userId: caseworkerId, requestId: id("req", `request-${revision}`) },
    approvalRefs: [{ id: approval.id, recordHash: sha256Hex(canonicalize(approval)) }],
    consentRefs: [],
    redactionReviewRefs: [{ id: redactionReview.id, recordHash: sha256Hex(canonicalize(redactionReview)) }],
    policyRef: { policyId: "release-policy", version: 1, definitionHash },
    inputSnapshot: snapshot,
    inputSnapshotHash: sha256Hex(canonicalize(snapshot)),
    decision: result.decision,
    checks: result.checks,
    reasons: result.reasons,
    engine: { ...ENGINE },
    evaluatedAt: NOW,
  };
  const evaluation = signEnvelope(evaluationPayload, NOW);
  return { revision, output, payloadHash, findings, recommendation, actionRevision, approval, redactionReview, snapshot, result, evaluation };
}

const run1 = buildRun(1, advisorOutput(DRAFT_BASELINE), "cleared", "Office phone number is intended.", ["phone#1"]);
const run2 = buildRun(2, advisorOutput(DRAFT_CHANGED), "changes_required", "Draft now carries a government identifier; remove it before release.", ["phone#1"]);

// ---------------------------------------------------------------------------
// Event chain (scope matter:<id>), mirroring the server's event shapes
// ---------------------------------------------------------------------------

const events = [];
function addEvent(type, actor, payload, subjectHash) {
  const e = {
    scope: `matter:${matterId}`,
    seq: events.length + 1,
    eventId: id("evt", `event-${events.length + 1}-${type}`),
    type,
    occurredAt: NOW,
    actor,
    payload,
    payloadHash: sha256Hex(canonicalize(payload)),
    subjectHash,
    prevHash: events.length ? events[events.length - 1].eventHash : null,
    eventHash: "",
  };
  e.eventHash = sha256Hex(canonicalize({ scope: e.scope, seq: e.seq, eventId: e.eventId, type: e.type, occurredAt: e.occurredAt, actor: e.actor, payloadHash: e.payloadHash, subjectHash: e.subjectHash, prevHash: e.prevHash }));
  events.push(e);
  return e;
}
const userActor = (userId) => ({ kind: "user", userId });

addEvent("matter.created", userActor(caseworkerId), { record: matter }, sha256Hex(canonicalize(matter)));
for (const run of [run1, run2]) {
  addEvent(
    "recommendation.recorded",
    userActor(caseworkerId),
    { recommendationId: run.recommendation.id, recordHash: sha256Hex(canonicalize(run.recommendation)), sourceKind: ADVISOR_SOURCE.kind, isAiModel: ADVISOR_SOURCE.isAiModel },
    sha256Hex(canonicalize(run.recommendation)),
  );
  addEvent(
    run.revision === 1 ? "action.created" : "action.revised",
    userActor(caseworkerId),
    { actionId, actionType: "send_client_notice", payloadHash: run.payloadHash, recommendationId: run.recommendation.id, revision: run.revision, revisionHash: sha256Hex(canonicalize(run.actionRevision)) },
    sha256Hex(canonicalize(run.actionRevision)),
  );
  addEvent("action.submitted", userActor(caseworkerId), { actionId, payloadHash: run.payloadHash, revision: run.revision }, null);
  addEvent(
    "redaction_review.recorded",
    userActor(reviewerId),
    { reviewId: run.redactionReview.id, actionId, revision: run.revision, decision: run.redactionReview.decision, recordHash: sha256Hex(canonicalize(run.redactionReview)) },
    sha256Hex(canonicalize(run.redactionReview)),
  );
  addEvent(
    "approval.recorded",
    userActor(reviewerId),
    { approvalId: run.approval.id, actionId, revision: run.revision, decision: "approve", recordHash: sha256Hex(canonicalize(run.approval)) },
    sha256Hex(canonicalize(run.approval)),
  );
  addEvent(
    "gate.evaluated",
    userActor(caseworkerId),
    { evaluationId: run.evaluation.payload.evaluationId, actionId, phase: "execute", origin: "admin", decision: run.result.decision, reasons: run.result.reasons, envelopeHash: envelopeHash(run.evaluation) },
    envelopeHash(run.evaluation),
  );
}

// ---------------------------------------------------------------------------
// Package assembly (evidence-package v2, the conformance generator's form)
// ---------------------------------------------------------------------------

const records = {
  matterCreation: [matter],
  recommendations: [run1.recommendation, run2.recommendation],
  actionRevisions: [run1.actionRevision, run2.actionRevision],
  approvals: [run1.approval, run2.approval],
  approvalRevocations: [],
  consents: [],
  consentRevocations: [],
  redactionReviews: [run1.redactionReview, run2.redactionReview],
  policyVersions: [policyRecord],
  evaluations: [run1.evaluation, run2.evaluation],
  exportReceipts: [],
  replayVerifications: [],
  ledgerRecords: [],
  events,
};
const contents = { [run1.payloadHash]: DRAFT_BASELINE, [run2.payloadHash]: DRAFT_CHANGED };

const revocationPayload = { schema: "aletheia.key-revocation-list/v1", format: "aletheia.key-revocation-list/v1", issuer: INSTITUTION, issuedAt: NOW, entries: [] };
const revocationSigned = signEnvelope(revocationPayload, NOW);
const revocationList = { format: "aletheia.key-revocation-list/v1", issuer: INSTITUTION, issuedAt: NOW, entries: [], signature: revocationSigned.signature };

const itemId = (collection, item) => {
  if (collection === "events") return String(item.eventId);
  const field = { evaluations: "evaluationId", exportReceipts: "receiptId", replayVerifications: "replayId", ledgerRecords: "ledgerRecordId" }[collection];
  if (field) return String(item.payload[field]);
  if (collection === "policyVersions") return `${item.policyId}@${item.version}`;
  if (collection === "actionRevisions") return `${item.actionId}#${item.revision}`;
  return String(item.id);
};
const ALL_COLLECTIONS = ["matterCreation", "recommendations", "actionRevisions", "approvals", "approvalRevocations", "consents", "consentRevocations", "redactionReviews", "policyVersions", "evaluations", "exportReceipts", "replayVerifications", "ledgerRecords", "events"];
const entries = [];
for (const c of ALL_COLLECTIONS) for (const item of records[c]) entries.push({ collection: c, id: itemId(c, item), sha256: sha256Hex(canonicalize(item)) });

// Cite the source manifest of the tree producing this package (RFC-063).
let sourceManifestHash;
try {
  sourceManifestHash = JSON.parse(readFileSync(join(root, "source-manifest.json"), "utf8")).manifestHash;
} catch {
  sourceManifestHash = undefined;
}

const lastEvent = events[events.length - 1];
const manifestPayload = {
  schema: "aletheia.verification-manifest/v2",
  formatVersion: 2,
  manifestId: id("man", "manifest"),
  matterId,
  matterReference: matter.reference,
  institution: INSTITUTION,
  exportMode: "full",
  isSyntheticData: true,
  generatedAt: NOW,
  generatedBy: exporterId,
  chainHead: { scope: `matter:${matterId}`, seq: lastEvent.seq, eventHash: lastEvent.eventHash },
  entries,
  contentHashes: [run1.payloadHash, run2.payloadHash],
  revocationListHash: sha256Hex(canonicalize(revocationList)),
  ...(sourceManifestHash ? { sourceManifestHash } : {}),
};
const manifest = signEnvelope(manifestPayload, NOW);
const manifestHash = sha256Hex(canonicalize(manifest));

const leaves = [new TextEncoder().encode(manifestHash)];
const treeRoot = toHex(merkleRoot(leaves, sha256Bytes));
const sthPayload = { schema: "aletheia.transparency-sth/v1", treeSize: 1, rootHash: treeRoot, timestamp: NOW };
const sthEnv = signEnvelope(sthPayload, NOW);
const transparencyLog = {
  leafIndex: 0,
  leafHash: sha256Hex(new TextEncoder().encode(manifestHash)),
  sth: { ...sthPayload, signature: sthEnv.signature },
  inclusionProof: inclusionProof(leaves, sha256Bytes, 0, 1).map((h) => toHex(h)),
};

function systemChain(n) {
  const evts = [];
  let prev = null;
  for (let i = 1; i <= n; i += 1) {
    const payload = { op: `system-op-${i}` };
    const e = {
      scope: "system", seq: i, eventId: `evt_sys_${String(i).padStart(2, "0")}`, type: "system.test",
      occurredAt: NOW, actor: { kind: "system", userId: null },
      payload, payloadHash: sha256Hex(canonicalize(payload)), subjectHash: null, prevHash: prev, eventHash: "",
    };
    e.eventHash = sha256Hex(canonicalize({ scope: e.scope, seq: e.seq, eventId: e.eventId, type: e.type, occurredAt: e.occurredAt, actor: e.actor, payloadHash: e.payloadHash, subjectHash: e.subjectHash, prevHash: e.prevHash }));
    evts.push(e);
    prev = e.eventHash;
  }
  const attestations = {};
  for (const e of evts) {
    attestations[String(e.seq)] = signEnvelope({ schema: "aletheia.system-event-attestation/v1", scope: "system", seq: e.seq, eventId: e.eventId, eventHash: e.eventHash }, e.occurredAt);
  }
  return { events: evts, attestations };
}

const trustedKeys = { format: "aletheia.trusted-keys/v1", issuer: INSTITUTION, generatedAt: NOW, keys: [keyMeta] };

const pkg = {
  format: "aletheia.evidence-package/v2",
  notice: "SYNTHETIC DEMONSTRATION DATA. Verify with a trusted copy of the institution's public keys, not the embedded keyset.",
  manifest,
  records,
  contents,
  embeddedKeyset: trustedKeys,
  transparencyLog,
  timestamp: null,
  timestampUnavailableReason: "NO_TSA_CONFIGURED",
  revocationList,
  systemChain: systemChain(3),
  migrationCheckpoint: null,
  saltedCommitments: [],
};

// Tampered copy: the second evaluation's recorded decision flipped to
// PERMIT — the published tamper pattern. Both verifiers must reject it.
const tampered = clone(pkg);
tampered.records.evaluations[1].payload.decision = "PERMIT";

// ---------------------------------------------------------------------------
// Write artefacts, then verify with both standalone verifiers
// ---------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
const pkgPath = join(outDir, "evidence-package.json");
const keysPath = join(outDir, "demo-trusted-keys.json");
const tamperedPath = join(outDir, "tampered-package.json");
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
writeFileSync(keysPath, `${JSON.stringify(trustedKeys, null, 2)}\n`);
writeFileSync(tamperedPath, `${JSON.stringify(tampered, null, 2)}\n`);

function runVerifier(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: "utf8" });
  let report = null;
  try {
    report = JSON.parse(res.stdout);
  } catch {
    /* leave null; the caller records the failure */
  }
  return { exitCode: res.status, report, stderr: String(res.stderr ?? "").slice(0, 500) };
}
const jsVerify = (path) => runVerifier(process.execPath, [join(root, "verifier", "aletheia-verify.mjs"), path, "--trusted-keys", keysPath, "--json"]);
const pyVerify = (path) => runVerifier("python3", ["-I", join(root, "verifier", "python", "aletheia_verify.py"), path, "--trusted-keys", keysPath, "--json"]);

const jsPkg = jsVerify(pkgPath);
const pyPkg = pyVerify(pkgPath);
const jsTam = jsVerify(tamperedPath);
const pyTam = pyVerify(tamperedPath);

const checksOf = (run) => Object.fromEntries(run.result.checks.map((c) => [c.id, c.passed ? "OK" : c.code]));
const c1 = checksOf(run1);
const c2 = checksOf(run2);
const differingChecks = Object.keys(c1).filter((k) => c1[k] !== c2[k]);

const expectations = [
  ["baseline gate decision is PERMIT", run1.result.decision === "PERMIT"],
  ["changed gate decision is DENY", run2.result.decision === "DENY"],
  ["changed decision names the blocking redaction finding", run2.result.reasons.includes("REDACTION_BLOCKING_FINDINGS")],
  ["exactly one check differs between the two decisions (redaction)", differingChecks.length === 1 && differingChecks[0] === "redaction"],
  ["baseline scan finds only the phone number", JSON.stringify(run1.findings) === JSON.stringify([{ category: "phone", fingerprint: "phone#1" }])],
  ["changed scan finds the SSN and the phone number", JSON.stringify(run2.findings) === JSON.stringify([{ category: "ssn", fingerprint: "ssn#1" }, { category: "phone", fingerprint: "phone#1" }])],
  ["JavaScript verifier accepts the package", jsPkg.report?.valid === true && jsPkg.exitCode === 0],
  ["Python verifier accepts the package", pyPkg.report?.valid === true && pyPkg.exitCode === 0],
  ["JavaScript verifier rejects the tampered package", jsTam.report?.valid === false && jsTam.exitCode === 1],
  ["Python verifier rejects the tampered package", pyTam.report?.valid === false && pyTam.exitCode === 1],
];
const failed = expectations.filter(([, ok]) => !ok);

const summarize = (v) =>
  v.report
    ? { valid: v.report.valid, exitCode: v.exitCode, errors: v.report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`), warnings: v.report.checks.filter((c) => c.severity === "warning").map((c) => c.id) }
    : { valid: null, exitCode: v.exitCode, errors: [`verifier did not produce a report: ${v.stderr}`], warnings: [] };

const transcript = {
  demo: "ai-output-gate-demo/v1",
  ranAt: new Date().toISOString(),
  scenarioTime: NOW,
  institution: INSTITUTION,
  matterReference: matter.reference,
  advisorSource: ADVISOR_SOURCE,
  baselineDraft: DRAFT_BASELINE,
  changedDraft: DRAFT_CHANGED,
  theOneChange: "The second draft adds one line carrying a government identifier (SSN 123-45-6789, a synthetic value). Nothing else differs.",
  scans: { baseline: run1.findings, changed: run2.findings },
  decisions: [
    { revision: 1, decision: run1.result.decision, reasons: run1.result.reasons, checks: run1.result.checks },
    { revision: 2, decision: run2.result.decision, reasons: run2.result.reasons, checks: run2.result.checks },
  ],
  differingChecks,
  demonstrationKey: { keyId: keyMeta.keyId, fingerprint: keyMeta.fingerprint, note: "Fresh Ed25519 key generated by this run; its private half is never written to disk. It signs the demonstration package only." },
  verification: { package: { javascript: summarize(jsPkg), python: summarize(pyPkg) }, tamperedPackage: { javascript: summarize(jsTam), python: summarize(pyTam) } },
  expectations: expectations.map(([name, ok]) => ({ name, ok })),
  verdict: failed.length === 0 ? "PASS" : "FAIL",
};
writeFileSync(join(outDir, "run-output.json"), `${JSON.stringify(transcript, null, 2)}\n`);

console.log(`baseline (revision 1): ${run1.result.decision} — findings ${JSON.stringify(run1.findings)}`);
console.log(`changed  (revision 2): ${run2.result.decision} — findings ${JSON.stringify(run2.findings)} — reasons ${JSON.stringify(run2.result.reasons)}`);
console.log(`differing checks: ${JSON.stringify(differingChecks)}`);
console.log(`package: JS verifier valid=${jsPkg.report?.valid} (exit ${jsPkg.exitCode}); Python verifier valid=${pyPkg.report?.valid} (exit ${pyPkg.exitCode})`);
console.log(`tampered: JS verifier valid=${jsTam.report?.valid} (exit ${jsTam.exitCode}); Python verifier valid=${pyTam.report?.valid} (exit ${pyTam.exitCode})`);
for (const [name, ok] of expectations) console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
console.log(`artefacts written to ${outDir}`);
process.exitCode = failed.length === 0 ? 0 : 1;
