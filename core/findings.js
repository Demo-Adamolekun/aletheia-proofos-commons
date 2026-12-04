// RFC-069 — Verifier Finding Register (operator-side).
//
// Findings from verifier runs, RFC-003 divergences, external reviews (the
// human gates) and operators, kept as tracked records with a governed
// lifecycle — raised → acknowledged → resolved (with a fix or re-run
// reference) or accepted_with_rationale (with a named senior actor and a
// written rationale). History is append-only, enforced by a hash chain
// over each finding's entries: editing a written entry breaks the chain
// and the register refuses to load. The register is NOT a gate input: an
// open finding at any severity blocks nothing, and a clean register
// enables nothing. Severity is a triage label proposed by the raiser and
// confirmed by a human — never computed, never a score.
//
// This module is the register's whole machinery: plain data functions over
// a JSON document, used by the `aletheia findings` CLI and by the
// differential check's divergence filing. It holds no database state.

import { createHash } from "node:crypto";
import { canonicalize } from "./canonical.js";

/**
 * @typedef {{kind: "verifier_run"|"external_review"|"operator", ref: string}} RaisedBy
 * @typedef {{transition: string, actor: string, at: string, note: string, fixRef: string|null, rationale: string|null, severity: string|null, entryHash: string}} HistoryEntry
 * @typedef {{type: "verifier_finding", findingId: string, tenantId: string|null, raisedBy: RaisedBy, subjectRefs: string[], observed: string, expected: string, severityProposed: string, severityConfirmed: string|null, status: "raised"|"acknowledged"|"resolved"|"accepted_with_rationale", relatedFindingRef: string|null, dedupeKey: string, history: HistoryEntry[], createdAt: string}} VerifierFinding
 * @typedef {{schema: "aletheia.finding-register/v1", findings: VerifierFinding[]}} FindingRegister
 */

const STATUSES = ["raised", "acknowledged", "resolved", "accepted_with_rationale"];
const RAISED_KINDS = ["verifier_run", "external_review", "operator"];

/** @param {unknown} value @returns {string} */
function sha256Hex(value) {
  return createHash("sha256").update(canonicalize(value), "utf8").digest("hex");
}

/** @param {unknown} value @param {string} label @param {number} [max] @returns {string} */
function requireText(value, label, max = 5000) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) throw new Error(`finding ${label} is required and must be a non-empty string`);
  return value.trim();
}

/** @param {unknown} actor @returns {string} */
function requireActor(actor) {
  if (typeof actor !== "string" || actor.trim().length === 0) throw new Error("a transition requires a named actor");
  return actor.trim();
}

/** @param {VerifierFinding} finding @param {Omit<HistoryEntry, "entryHash">} entry @returns {HistoryEntry} */
function chainedEntry(finding, entry) {
  const last = finding.history[finding.history.length - 1];
  const prev = last ? last.entryHash : finding.findingId;
  const entryHash = sha256Hex({ prev, findingId: finding.findingId, ...entry });
  return { ...entry, entryHash };
}

/** @param {VerifierFinding} finding @param {Omit<HistoryEntry, "entryHash">} entry @returns {HistoryEntry} */
function appendTransition(finding, entry) {
  const full = chainedEntry(finding, entry);
  finding.history.push(full);
  return full;
}

/** @returns {FindingRegister} */
export function createRegister() {
  return { schema: "aletheia.finding-register/v1", findings: [] };
}

/**
 * File a new finding in `raised`. Mutates the register; returns the finding.
 * @param {FindingRegister} register
 * @param {{findingId: string, tenantId?: string|null, raisedBy: RaisedBy, subjectRefs: string[], observed: string, expected: string, severityProposed: string, actor: string, at: string, relatedFindingRef?: string|null}} input
 * @returns {VerifierFinding}
 */
export function fileFinding(register, input) {
  if (!RAISED_KINDS.includes(input.raisedBy?.kind)) throw new Error("finding raisedBy.kind must be verifier_run, external_review or operator");
  requireText(input.raisedBy.ref, "raisedBy.ref", 500);
  if (!Array.isArray(input.subjectRefs) || input.subjectRefs.length === 0) throw new Error("a finding cites its subject by at least one reference");
  const actor = requireActor(input.actor);
  /** @type {VerifierFinding} */
  const finding = {
    type: "verifier_finding",
    findingId: requireText(input.findingId, "findingId", 200),
    tenantId: input.tenantId ?? null,
    raisedBy: { kind: input.raisedBy.kind, ref: input.raisedBy.ref.trim() },
    subjectRefs: input.subjectRefs.map((r) => requireText(r, "subjectRef", 500)),
    observed: requireText(input.observed, "observed"),
    expected: requireText(input.expected, "expected"),
    severityProposed: requireText(input.severityProposed, "severityProposed", 100),
    severityConfirmed: null,
    status: "raised",
    relatedFindingRef: input.relatedFindingRef ?? null,
    dedupeKey: "",
    history: [],
    createdAt: input.at,
  };
  if (register.findings.some((f) => f.findingId === finding.findingId)) throw new Error(`finding ${finding.findingId} already exists`);
  finding.dedupeKey = sha256Hex({ subjectRefs: finding.subjectRefs, observed: finding.observed });
  appendTransition(finding, { transition: "raised", actor, at: input.at, note: "", fixRef: null, rationale: null, severity: null });
  register.findings.push(finding);
  return finding;
}

/** @param {FindingRegister} register @param {string} findingId @returns {VerifierFinding} */
function mustFind(register, findingId) {
  const finding = register.findings.find((f) => f.findingId === findingId);
  if (!finding) throw new Error(`finding ${findingId} was not found`);
  return finding;
}

/** @param {VerifierFinding} finding @param {string} status @param {string} action */
function mustBe(finding, status, action) {
  if (finding.status === "resolved" || finding.status === "accepted_with_rationale") throw new Error(`finding ${finding.findingId} is in a terminal state (${finding.status}); no further transitions`);
  if (finding.status !== status) throw new Error(`cannot ${action} a finding in state ${finding.status}; it must be ${status} first`);
}

/** @param {FindingRegister} register @param {string} findingId @param {{actor: string, at: string, note?: string}} input */
export function acknowledgeFinding(register, findingId, input) {
  const finding = mustFind(register, findingId);
  const actor = requireActor(input.actor);
  mustBe(finding, "raised", "acknowledge");
  appendTransition(finding, { transition: "acknowledged", actor, at: input.at, note: input.note ?? "", fixRef: null, rationale: null, severity: null });
  finding.status = "acknowledged";
  return finding;
}

/** @param {FindingRegister} register @param {string} findingId @param {{actor: string, at: string, severity: string}} input */
export function confirmSeverity(register, findingId, input) {
  const finding = mustFind(register, findingId);
  const actor = requireActor(input.actor);
  if (finding.status === "resolved" || finding.status === "accepted_with_rationale") throw new Error(`finding ${finding.findingId} is in a terminal state (${finding.status}); no further transitions`);
  const severity = requireText(input.severity, "severity", 100);
  appendTransition(finding, { transition: "severity_confirmed", actor, at: input.at, note: "", fixRef: null, rationale: null, severity });
  finding.severityConfirmed = severity;
  return finding;
}

/** @param {FindingRegister} register @param {string} findingId @param {{actor: string, at: string, fixRef: string, note?: string}} input */
export function resolveFinding(register, findingId, input) {
  const finding = mustFind(register, findingId);
  const actor = requireActor(input.actor);
  mustBe(finding, "acknowledged", "resolve");
  if (typeof input.fixRef !== "string" || input.fixRef.trim().length === 0) throw new Error("resolved requires a fix or re-run reference");
  appendTransition(finding, { transition: "resolved", actor, at: input.at, note: input.note ?? "", fixRef: input.fixRef.trim(), rationale: null, severity: null });
  finding.status = "resolved";
  return finding;
}

/** @param {FindingRegister} register @param {string} findingId @param {{actor: string, at: string, rationale: string}} input */
export function acceptFinding(register, findingId, input) {
  const finding = mustFind(register, findingId);
  const actor = requireActor(input.actor);
  mustBe(finding, "acknowledged", "accept");
  if (typeof input.rationale !== "string" || input.rationale.trim().length === 0) throw new Error("accepted_with_rationale requires a written rationale");
  appendTransition(finding, { transition: "accepted_with_rationale", actor, at: input.at, note: "", fixRef: null, rationale: input.rationale.trim(), severity: null });
  finding.status = "accepted_with_rationale";
  return finding;
}

/**
 * File a verifier divergence (RFC-003) as a finding. If the same
 * divergence (same subjects + observation) is still open, returns the
 * existing finding without duplicating it. If it was previously resolved
 * or accepted, files a NEW finding linked to the old one via
 * relatedFindingRef — a recurrence is a new fact, never a silent reopening.
 * @param {FindingRegister} register
 * @param {{findingId: string, subjectRef: string, observed: string, expected: string, runRef: string, actor: string, at: string, severityProposed?: string, tenantId?: string|null}} input
 * @returns {{finding: VerifierFinding, created: boolean}}
 */
export function fileDivergenceFinding(register, input) {
  const dedupeKey = sha256Hex({ subjectRefs: [input.subjectRef], observed: input.observed.trim() });
  const same = register.findings.filter((f) => f.dedupeKey === dedupeKey);
  const open = same.find((f) => f.status === "raised" || f.status === "acknowledged");
  if (open) return { finding: open, created: false };
  const prior = same.length > 0 ? same[same.length - 1] : null;
  const finding = fileFinding(register, {
    findingId: input.findingId,
    tenantId: input.tenantId ?? null,
    raisedBy: { kind: "verifier_run", ref: input.runRef },
    subjectRefs: [input.subjectRef],
    observed: input.observed,
    expected: input.expected,
    severityProposed: input.severityProposed ?? "medium",
    actor: input.actor,
    at: input.at,
    relatedFindingRef: prior ? prior.findingId : null,
  });
  return { finding, created: true };
}

/**
 * Validate a register: every finding's history chain recomputes, statuses
 * match their last lifecycle transition, and state invariants hold.
 * @param {FindingRegister} register @returns {{ok: boolean, errors: string[]}}
 */
export function validateRegister(register) {
  const errors = [];
  if (register?.schema !== "aletheia.finding-register/v1" || !Array.isArray(register?.findings)) return { ok: false, errors: ["register schema is not aletheia.finding-register/v1"] };
  for (const f of register.findings) {
    if (!STATUSES.includes(f.status)) errors.push(`${f.findingId}: unknown status ${f.status}`);
    if (!Array.isArray(f.history) || f.history.length === 0) {
      errors.push(`${f.findingId}: history is empty`);
      continue;
    }
    let prev = f.findingId;
    for (const entry of f.history) {
      const { entryHash, ...rest } = entry;
      const recomputed = sha256Hex({ prev, findingId: f.findingId, ...rest });
      if (recomputed !== entryHash) errors.push(`${f.findingId}: history chain broken at a ${entry.transition} entry (a written entry was edited)`);
      prev = entryHash;
    }
    const lifecycle = f.history.filter((e) => ["raised", "acknowledged", "resolved", "accepted_with_rationale"].includes(e.transition));
    const last = lifecycle[lifecycle.length - 1];
    if (!last || last.transition !== f.status) errors.push(`${f.findingId}: status ${f.status} does not match its last lifecycle transition`);
    if (f.status === "resolved" && !lifecycle.some((e) => e.transition === "resolved" && e.fixRef)) errors.push(`${f.findingId}: resolved without a fix or re-run reference`);
    if (f.status === "accepted_with_rationale" && !lifecycle.some((e) => e.transition === "accepted_with_rationale" && e.rationale)) errors.push(`${f.findingId}: accepted without a rationale`);
  }
  return { ok: errors.length === 0, errors };
}

/** @param {FindingRegister} register @returns {string} */
export function serializeRegister(register) {
  return canonicalize(register);
}

/** @param {string} text @returns {FindingRegister} */
export function parseRegister(text) {
  let register;
  try {
    register = JSON.parse(text);
  } catch {
    throw new Error("finding register is not valid JSON");
  }
  const { ok, errors } = validateRegister(register);
  if (!ok) throw new Error(`finding register failed validation: ${errors.join("; ")}`);
  return register;
}

const EXPORT_HISTORY_KEYS = ["transition", "actor", "at", "note", "fixRef", "rationale", "severity"];

/**
 * The register's export: references and statements only, through a field
 * allowlist — the same discipline as the public verifier's export. Any
 * other field a stored record may carry never reaches the export.
 * @param {FindingRegister} register
 */
export function exportRegister(register) {
  return register.findings.map((f) => ({
    findingId: f.findingId,
    tenantId: f.tenantId,
    raisedBy: { kind: f.raisedBy.kind, ref: f.raisedBy.ref },
    subjectRefs: [...f.subjectRefs],
    observed: f.observed,
    expected: f.expected,
    severityProposed: f.severityProposed,
    severityConfirmed: f.severityConfirmed,
    status: f.status,
    relatedFindingRef: f.relatedFindingRef,
    history: f.history.map((e) => Object.fromEntries(EXPORT_HISTORY_KEYS.map((k) => [k, /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (e))[k] ?? null]))),
    createdAt: f.createdAt,
  }));
}
