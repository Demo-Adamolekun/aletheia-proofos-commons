// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Legal Analysis Structure (RFC-075) — pure rules for the Legal Analysis
// Record. This module is advisory work product only: it is never a gate
// input, never part of a manifest or evidence package, and never shown to
// a verifier. It computes no score, grade, percentage or rating of any
// kind (RFC-026 discipline; M0 quarantine).
//
// Support states are set BY RULE from recorded support links:
//   * no support links                       -> unsupported
//   * a disputed link, or a disputed element -> disputed
//   * links present, marked partial          -> partially_supported
//   * links present                          -> supported
// A caller-supplied support state can therefore be linked up, never
// talked up: claiming "supported" with no links yields "unsupported".

export const ANALYSIS_TYPE = "legal_analysis";
export const ANALYSIS_CAPTION = "Structure is not judgment. This record is advisory work product, not legal advice and not a finding of law.";
export const ISSUE_TYPES = ["jurisdiction", "standing", "statutory_claim", "constitutional_claim", "remedy", "preservation", "procedural"];
export const ELEMENT_KINDS = ["fact", "assumption", "inference", "disputed"];
export const SUPPORT_STATES = ["supported", "partially_supported", "unsupported", "disputed"];
export const REVIEWER_STATUSES = ["unexamined", "examined", "accepted_with_uncertainty"];
export const BOUNDARY_TARGETS = ["gate", "manifest", "evidence_package", "verifier"];

const SCORE_FIELDS = new Set(["score", "grade", "percentage", "percent", "rating", "strength", "strengthindex", "winprobability", "completenessscore", "completenesspercentage"]);

/** @param {string} code @param {string} message */
function fail(code, message) {
  const err = /** @type {any} */ (new Error(message));
  err.code = code;
  return err;
}

/** @param {any} v */
function isPlainObject(v) { return typeof v === "object" && v !== null && !Array.isArray(v); }
/** @param {any} v @param {string} field @param {number} [max] */
function reqString(v, field, max = 5000) {
  if (typeof v !== "string" || v.trim().length === 0 || v.length > max) throw fail("ANALYSIS_VALIDATION", `${field} must be a non-empty string of at most ${max} characters`);
  return v.trim();
}
/** @param {any} v @param {string} field @param {number} [max] */
function optString(v, field, max = 5000) {
  if (v === undefined || v === null) return null;
  return reqString(v, field, max);
}
/** @param {any} v @param {string} field @param {number} [maxItems] */
function stringArray(v, field, maxItems = 100) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > maxItems) throw fail("ANALYSIS_VALIDATION", `${field} must be an array of at most ${maxItems} strings`);
  return v.map((x, i) => reqString(x, `${field}[${i}]`, 500));
}

/** @param {any} value @param {string} [path] @returns {void} */
export function assertNoScoreFields(value, path = "analysis") {
  if (Array.isArray(value)) { value.forEach((v, i) => assertNoScoreFields(v, `${path}[${i}]`)); return; }
  if (!isPlainObject(value)) return;
  for (const [k, v] of Object.entries(value)) {
    if (SCORE_FIELDS.has(k.toLowerCase().replace(/[^a-z]/g, ""))) throw fail("ANALYSIS_SCORE_FORBIDDEN", `${path}.${k}: scores, grades and percentages are not permitted in a legal analysis record (RFC-026)`);
    assertNoScoreFields(v, `${path}.${k}`);
  }
}

/** Derive an element's support state by rule from its recorded links. */
/** @param {any} element @param {string[]} [disputedLinkIds] @returns {string} */
export function deriveSupportState(element, disputedLinkIds = []) {
  const links = Array.isArray(element?.supportLinks) ? element.supportLinks : [];
  if (links.length === 0) return "unsupported";
  const disputed = new Set(disputedLinkIds ?? []);
  if (element?.kind === "disputed" || links.some((/** @type {string} */ l) => disputed.has(l))) return "disputed";
  if (element?.partialSupport === true || element?.supportState === "partially_supported") return "partially_supported";
  return "supported";
}

/** @param {any} raw @param {string} path @returns {any} */
function normalizeElement(raw, path) {
  if (!isPlainObject(raw)) throw fail("ANALYSIS_VALIDATION", `${path} must be an object`);
  if (!ELEMENT_KINDS.includes(raw.kind)) throw fail("ANALYSIS_VALIDATION", `${path}.kind must be one of: ${ELEMENT_KINDS.join(", ")}`);
  const supportLinks = stringArray(raw.supportLinks, `${path}.supportLinks`);
  const disputedLinkIds = stringArray(raw.disputedLinkIds, `${path}.disputedLinkIds`);
  const el = /** @type {any} */ ({
    elementId: optString(raw.elementId, `${path}.elementId`, 200) ?? "",
    proposition: reqString(raw.proposition, `${path}.proposition`),
    kind: raw.kind,
    supportLinks,
    ...(raw.partialSupport === true ? { partialSupport: true } : {}),
    contributedBy: optString(raw.contributedBy, `${path}.contributedBy`, 200),
    adoptedBy: optString(raw.adoptedBy, `${path}.adoptedBy`, 200),
  });
  el.supportState = deriveSupportState({ ...el, supportState: raw.supportState }, disputedLinkIds);
  return el;
}

/** @param {any} raw @param {string} path @returns {any} */
function normalizeCounterargument(raw, path) {
  if (!isPlainObject(raw)) throw fail("ANALYSIS_VALIDATION", `${path} must be an object`);
  return {
    argument: reqString(raw.argument, `${path}.argument`),
    supportLinks: stringArray(raw.supportLinks, `${path}.supportLinks`),
    response: optString(raw.response, `${path}.response`),
    respondedBy: optString(raw.respondedBy, `${path}.respondedBy`, 200),
  };
}

/** Validate and normalize the caller-authored body of an analysis record.
 * Server-owned fields (ids, version, hash, timestamps) are assigned by the
 * server domain, not accepted here beyond element ids. */
/** @param {any} input @returns {any} */
export function normalizeAnalysisInput(input) {
  assertNoScoreFields(input ?? {});
  if (!isPlainObject(input)) throw fail("ANALYSIS_VALIDATION", "analysis must be an object");
  if (!Array.isArray(input.issues) || input.issues.length > 50) throw fail("ANALYSIS_VALIDATION", "issues must be an array of at most 50 issues");
  const issues = input.issues.map((/** @type {any} */ rawIssue, /** @type {number} */ ii) => {
    const path = `issues[${ii}]`;
    if (!isPlainObject(rawIssue)) throw fail("ANALYSIS_VALIDATION", `${path} must be an object`);
    if (!ISSUE_TYPES.includes(rawIssue.type)) throw fail("ANALYSIS_VALIDATION", `${path}.type must be one of: ${ISSUE_TYPES.join(", ")}`);
    const reviewerStatus = rawIssue.reviewerStatus ?? "unexamined";
    if (!REVIEWER_STATUSES.includes(reviewerStatus)) throw fail("ANALYSIS_VALIDATION", `${path}.reviewerStatus must be one of: ${REVIEWER_STATUSES.join(", ")}`);
    const claimsIn = rawIssue.claims ?? [];
    if (!Array.isArray(claimsIn) || claimsIn.length > 50) throw fail("ANALYSIS_VALIDATION", `${path}.claims must be an array of at most 50 claims`);
    const claims = claimsIn.map((rawClaim, ci) => {
      const cpath = `${path}.claims[${ci}]`;
      if (!isPlainObject(rawClaim)) throw fail("ANALYSIS_VALIDATION", `${cpath} must be an object`);
      const elementsIn = rawClaim.elements ?? [];
      if (!Array.isArray(elementsIn) || elementsIn.length > 100) throw fail("ANALYSIS_VALIDATION", `${cpath}.elements must be an array of at most 100 elements`);
      const countersIn = rawClaim.counterarguments ?? [];
      if (!Array.isArray(countersIn) || countersIn.length > 50) throw fail("ANALYSIS_VALIDATION", `${cpath}.counterarguments must be an array of at most 50 counterarguments`);
      return {
        claimId: optString(rawClaim.claimId, `${cpath}.claimId`, 200) ?? "",
        statement: reqString(rawClaim.statement, `${cpath}.statement`),
        elements: elementsIn.map((e, ei) => normalizeElement(e, `${cpath}.elements[${ei}]`)),
        counterarguments: countersIn.map((c, ki) => normalizeCounterargument(c, `${cpath}.counterarguments[${ki}]`)),
      };
    });
    return {
      issueId: optString(rawIssue.issueId, `${path}.issueId`, 200) ?? "",
      type: rawIssue.type,
      question: reqString(rawIssue.question, `${path}.question`),
      assertedBasis: optString(rawIssue.assertedBasis, `${path}.assertedBasis`) ?? "",
      reviewerStatus,
      reviewedBy: optString(rawIssue.reviewedBy, `${path}.reviewedBy`, 200),
      claims,
      openQuestions: stringArray(rawIssue.openQuestions, `${path}.openQuestions`),
    };
  });
  const remedyIn = isPlainObject(input.remedy) ? input.remedy : {};
  const dutiesIn = input.preservationDuties ?? [];
  if (!Array.isArray(dutiesIn) || dutiesIn.length > 100) throw fail("ANALYSIS_VALIDATION", "preservationDuties must be an array of at most 100 duties");
  return {
    issues,
    remedy: { requested: optString(remedyIn.requested, "remedy.requested") ?? "", scopeLimitations: stringArray(remedyIn.scopeLimitations, "remedy.scopeLimitations") },
    preservationDuties: dutiesIn.map((d, i) => {
      if (!isPlainObject(d)) throw fail("ANALYSIS_VALIDATION", `preservationDuties[${i}] must be an object`);
      return { duty: reqString(d.duty, `preservationDuties[${i}].duty`), ownerRef: optString(d.ownerRef, `preservationDuties[${i}].ownerRef`, 200) ?? "", state: optString(d.state, `preservationDuties[${i}].state`, 100) ?? "open" };
    }),
  };
}

/** Render a record for display: unanswered counterarguments are explicit,
 * and unadopted elements are marked as such. Nothing is hidden. */
/** @param {any} record @returns {any} */
export function renderAnalysis(record) {
  const issues = (record.issues ?? []).map((/** @type {any} */ issue) => ({
    ...issue,
    claims: (issue.claims ?? []).map((/** @type {any} */ claim) => ({
      ...claim,
      elements: (claim.elements ?? []).map((/** @type {any} */ el) => ({ ...el, adopted: el.adoptedBy != null, visuallyDistinct: el.adoptedBy == null && el.contributedBy != null })),
      counterarguments: (claim.counterarguments ?? []).map((/** @type {any} */ c) => ({ ...c, displayResponse: c.response ? c.response : "UNANSWERED", unanswered: !c.response })),
    })),
  }));
  return { ...record, caption: ANALYSIS_CAPTION, issues };
}

/** Adopt one element. Only a named human reviewer may adopt; there is no
 * adviser adoption operation — an adviser-kind caller is refused. Returns a
 * new issues array; the caller persists it as a new record version. */
/** @param {any} issues @param {string} elementId @param {any} reviewer @returns {any} */
export function adoptElementInIssues(issues, elementId, reviewer) {
  if (!reviewer || reviewer.kind !== "human" || typeof reviewer.id !== "string" || reviewer.id.trim() === "") {
    throw fail("ANALYSIS_ADOPTION_REFUSED", "Only a named human reviewer may adopt an element. The adviser cannot adopt its own contributions.");
  }
  let found = false;
  const next = (issues ?? []).map((/** @type {any} */ issue) => ({
    ...issue,
    claims: (issue.claims ?? []).map((/** @type {any} */ claim) => ({
      ...claim,
      elements: (claim.elements ?? []).map((/** @type {any} */ el) => {
        if (el.elementId !== elementId) return el;
        found = true;
        return { ...el, adoptedBy: reviewer.id };
      }),
    })),
  }));
  if (!found) throw fail("ANALYSIS_ELEMENT_NOT_FOUND", `No element with id ${elementId} exists in this analysis.`);
  return next;
}

/** Meaningful-review completeness report: per issue, in words, what is
 * present, absent and unanswered. No percentage, grade or score is
 * computed, stored or returned. Unadopted elements are excluded from the
 * completeness statements and listed separately. */
/** @param {any} record @returns {any} */
export function completenessReport(record) {
  const lines = [ANALYSIS_CAPTION, `Legal analysis completeness report for matter ${record.matterId} (analysis version ${record.version}).`, "This report lists what is present, absent and unanswered. It is not a verdict and carries no score."];
  const issuesReport = [];
  for (const issue of record.issues ?? []) {
    const present = [];
    const absent = [];
    const unanswered = [];
    const unadopted = [];
    if (issue.assertedBasis) present.push("asserted basis is stated"); else absent.push("asserted basis is absent");
    if (issue.reviewerStatus && issue.reviewerStatus !== "unexamined") present.push(`reviewer status is ${issue.reviewerStatus}`); else absent.push("no reviewer has examined this issue yet");
    let adoptedCount = 0;
    for (const claim of issue.claims ?? []) {
      for (const el of claim.elements ?? []) {
        if (el.adoptedBy == null && el.contributedBy != null) { unadopted.push(`element "${el.proposition}" (${el.kind}) is adviser-contributed and not yet adopted`); continue; }
        adoptedCount += 1;
        if (el.supportState === "unsupported") absent.push(`element "${el.proposition}" (${el.kind}) has no support links and is unsupported`);
        else if (el.supportState === "disputed") absent.push(`element "${el.proposition}" (${el.kind}) is disputed`);
        else present.push(`element "${el.proposition}" (${el.kind}) is ${el.supportState.replace(/_/g, " ")}`);
      }
      if (!claim.counterarguments || claim.counterarguments.length === 0) absent.push(`claim "${claim.statement}" has no counterargument section`);
      for (const c of claim.counterarguments ?? []) {
        if (!c.response) unanswered.push(`counterargument "${c.argument}" is UNANSWERED`);
        else present.push(`counterargument "${c.argument}" has a recorded response`);
      }
    }
    if ((issue.claims ?? []).length === 0) absent.push("no claims are recorded for this issue");
    if (adoptedCount > 0) present.push("adopted elements are included in this statement");
    for (const q of issue.openQuestions ?? []) unanswered.push(`open question: ${q}`);
    const structurallyComplete = absent.length === 0 && unanswered.length === 0;
    issuesReport.push({ issueId: issue.issueId, type: issue.type, question: issue.question, present, absent, unanswered, unadopted, structurallyComplete });
    lines.push("", `Issue (${issue.type}): ${issue.question}`);
    lines.push(structurallyComplete ? "  Structure: complete in structure for meaningful review." : "  Structure: not yet complete in structure for meaningful review.");
    for (const p of present) lines.push(`  Present: ${p}.`);
    for (const a of absent) lines.push(`  Absent: ${a}.`);
    for (const u of unanswered) lines.push(`  Unanswered: ${u}.`);
    for (const u of unadopted) lines.push(`  Not counted (unadopted): ${u}.`);
  }
  return { matterId: record.matterId, analysisId: record.analysisId, version: record.version, caption: ANALYSIS_CAPTION, issues: issuesReport, lines };
}

/** True when a candidate value is (or contains) a legal analysis record. */
/** @param {any} value @param {number} [depth] @returns {boolean} */
export function containsAnalysisRecord(value, depth = 0) {
  if (depth > 6 || value == null) return false;
  if (Array.isArray(value)) return value.some((v) => containsAnalysisRecord(v, depth + 1));
  if (isPlainObject(value)) {
    if (value.type === ANALYSIS_TYPE || value.schema === "aletheia.legal-analysis/v1" || typeof value.analysisId === "string") return true;
    return Object.values(value).some((v) => containsAnalysisRecord(v, depth + 1));
  }
  return false;
}

/** Hard boundary: an analysis record is refused as an input to the gate, a
 * manifest, an evidence package, or a verifier — in every case. */
/** @param {string} target @param {any} candidate @returns {boolean} */
export function assertNotAnalysisBoundaryInput(target, candidate) {
  if (!BOUNDARY_TARGETS.includes(target)) throw fail("ANALYSIS_BOUNDARY_UNKNOWN", `Unknown boundary target: ${target}`);
  if (containsAnalysisRecord(candidate)) {
    throw fail("ANALYSIS_BOUNDARY_REFUSED", `A legal analysis record is advisory work product and is refused as an input to the ${target.replace(/_/g, " ")}. It is never a gate input, never in a manifest or evidence package, and never shown to a verifier (RFC-075).`);
  }
  return true;
}

/** The one permitted Proof Spine contact: a draft's provenance may cite the
 * analysis version it was drafted from — citation of formation only, with
 * no analysis content included. */
/** @param {any} record @returns {any} */
export function draftProvenanceCitation(record) {
  return { analysisId: record.analysisId, analysisVersion: record.version, analysisHash: record.analysisHash };
}
