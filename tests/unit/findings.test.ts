// RFC-069 — Verifier Finding Register conformance vectors (spec: Tests & conformance).
//
// Lifecycle vectors: raised → acknowledged → resolved with a fix reference
// (accepted); resolved with no fix or re-run reference (rejected);
// acceptance with no rationale (rejected); acceptance by an unnamed actor
// (rejected). Append-only vectors: an edited history entry is rejected on
// load (the hash chain breaks); a correction is a new entry. Content
// vectors: the export is a field allowlist — an injected field carrying
// would-be matter content never reaches it. Filing vectors: a verifier
// divergence files a finding as raised; the same divergence while open
// does not duplicate; after resolution it files a NEW finding linked to
// the old one rather than reopening it.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptFinding,
  acknowledgeFinding,
  confirmSeverity,
  createRegister,
  exportRegister,
  fileDivergenceFinding,
  fileFinding,
  parseRegister,
  resolveFinding,
  serializeRegister,
  validateRegister,
} from "../../core/findings.js";

const AT = "2026-12-02T00:00:00.000Z";

function filed() {
  const reg = createRegister();
  const finding = fileFinding(reg, {
    findingId: "finding_1",
    tenantId: null,
    raisedBy: { kind: "external_review", ref: "crypto-review-2026" },
    subjectRefs: ["pkg:demo-package-1"],
    observed: "The Python verifier accepted a package the JavaScript verifier rejected.",
    expected: "Both verifiers agree on every package.",
    severityProposed: "high",
    actor: "reviewer-external",
    at: AT,
  });
  return { reg, finding };
}

test("lifecycle: raised → acknowledged → resolved with a fix reference", () => {
  const { reg, finding } = filed();
  assert.equal(finding.status, "raised");
  acknowledgeFinding(reg, "finding_1", { actor: "operator-1", at: AT });
  assert.equal(finding.status, "acknowledged");
  resolveFinding(reg, "finding_1", { actor: "operator-1", at: AT, fixRef: "commit:abc123" });
  assert.equal(finding.status, "resolved");
  assert.equal(finding.history.length, 3);
  assert.deepEqual(validateRegister(reg), { ok: true, errors: [] });
});

test("resolved with no fix or re-run reference is rejected", () => {
  const { reg } = filed();
  acknowledgeFinding(reg, "finding_1", { actor: "operator-1", at: AT });
  assert.throws(() => resolveFinding(reg, "finding_1", { actor: "operator-1", at: AT, fixRef: "" }), /fix or re-run reference/);
  assert.throws(() => resolveFinding(reg, "finding_1", { actor: "operator-1", at: AT, fixRef: "   " }), /fix or re-run reference/);
});

test("acceptance requires a rationale and a named actor, from acknowledged", () => {
  const { reg, finding } = filed();
  assert.throws(() => acceptFinding(reg, "finding_1", { actor: "senior-1", at: AT, rationale: "Accepted." }), /acknowledged/, "must pass through acknowledged first");
  acknowledgeFinding(reg, "finding_1", { actor: "operator-1", at: AT });
  assert.throws(() => acceptFinding(reg, "finding_1", { actor: "senior-1", at: AT, rationale: "" }), /rationale/);
  assert.throws(() => acceptFinding(reg, "finding_1", { actor: "", at: AT, rationale: "Accepted risk." }), /named actor/);
  acceptFinding(reg, "finding_1", { actor: "senior-1", at: AT, rationale: "Out of scope for the pilot; tracked for the next review." });
  assert.equal(finding.status, "accepted_with_rationale");
  assert.throws(() => acknowledgeFinding(reg, "finding_1", { actor: "operator-1", at: AT }), /terminal/, "a closed finding takes no further transitions");
});

test("severity is proposed, then confirmed by a human — the change is a history entry", () => {
  const { reg, finding } = filed();
  assert.equal(finding.severityProposed, "high");
  assert.equal(finding.severityConfirmed, null);
  confirmSeverity(reg, "finding_1", { actor: "operator-1", at: AT, severity: "medium" });
  assert.equal(finding.severityConfirmed, "medium");
  assert.equal(finding.history.at(-1)?.transition, "severity_confirmed");
  assert.deepEqual(validateRegister(reg), { ok: true, errors: [] });
});

test("append-only: an edited history entry breaks the chain and the register refuses to load", () => {
  const { reg } = filed();
  acknowledgeFinding(reg, "finding_1", { actor: "operator-1", at: AT });
  const text = serializeRegister(reg);
  const tampered = text.replace("operator-1", "operator-9");
  assert.notEqual(tampered, text);
  assert.throws(() => parseRegister(tampered), /history chain/);
  assert.deepEqual(validateRegister(parseRegister(text)), { ok: true, errors: [] });
});

test("export is a field allowlist: injected content never reaches it", () => {
  const { reg, finding } = filed();
  (finding as unknown as Record<string, unknown>)["matterContent"] = "SECRET-MATTER-CONTENT";
  (finding.history[0] as unknown as Record<string, unknown>)["secretNote"] = "SECRET-MATTER-CONTENT";
  const exported = exportRegister(reg);
  const text = JSON.stringify(exported);
  assert.ok(!text.includes("SECRET-MATTER-CONTENT"), "export carries references and statements only");
  assert.deepEqual(Object.keys(exported[0] as object).sort(), [
    "createdAt",
    "expected",
    "findingId",
    "history",
    "observed",
    "raisedBy",
    "relatedFindingRef",
    "severityConfirmed",
    "severityProposed",
    "status",
    "subjectRefs",
    "tenantId",
  ]);
});

test("divergence filing: raised once, no duplicate while open, new linked finding after resolution", () => {
  const reg = createRegister();
  const info = { subjectRef: "pkg:demo-package-1", observed: "JS and Python verifiers disagree on manifest.coverage.", expected: "Identical verdicts.", runRef: "differential-check-2026-12-02", actor: "differential-check", at: AT };
  const first = fileDivergenceFinding(reg, { ...info, findingId: "finding_d1" });
  assert.equal(first.created, true);
  assert.equal(first.finding.status, "raised");
  assert.equal(first.finding.raisedBy.kind, "verifier_run");
  const again = fileDivergenceFinding(reg, { ...info, findingId: "finding_d2" });
  assert.equal(again.created, false, "the same open divergence is not duplicated");
  assert.equal(again.finding.findingId, "finding_d1");
  acknowledgeFinding(reg, "finding_d1", { actor: "operator-1", at: AT });
  resolveFinding(reg, "finding_d1", { actor: "operator-1", at: AT, fixRef: "rerun:differential-check-2026-12-03" });
  const recurred = fileDivergenceFinding(reg, { ...info, findingId: "finding_d3" });
  assert.equal(recurred.created, true, "a recurrence after resolution files a new finding");
  assert.equal(recurred.finding.findingId, "finding_d3");
  assert.equal(recurred.finding.relatedFindingRef, "finding_d1", "linked to the old finding, not a silent reopening");
  assert.deepEqual(validateRegister(reg), { ok: true, errors: [] });
});
