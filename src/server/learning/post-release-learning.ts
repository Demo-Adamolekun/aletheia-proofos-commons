// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Post-release learning (RFC-035, RFC-046, RFC-057; implementation map item 3.9).
//
// Later events in a released matter's life — new evidence, a correction, an appeal, a
// dispute — are linked to the release as NEW events and SUPERSEDING records. The release
// chain itself is never rewritten (canon Appendix C test 20: post-release learning must
// not mutate historical proof objects). This module is the pure, deterministic core of
// that rule, in three parts:
//
//   1. RFC-035 Correction by Supersession. A finalized artefact is immutable. A mistake
//      is corrected by a new artefact of the same class that carries supersedesId, a
//      plain-language correctionReason, a correctionScope from the class's fixed list,
//      correctedBy / correctedAt, and a resolving approvalRef. The gate-side checks the
//      RFC specifies live here: an in-place edit is refused outright, a supersession
//      without approval does not move the head, a second successor to the same version
//      is a branch and is refused, and a change whose computed difference exceeds the
//      declared scope — or that touches a decision-bearing field — is refused, because
//      that is a new decision, not a correction.
//
//   2. RFC-046 Institutional Learning Signals. Aggregate, per-tenant learning computed
//      from counts over matters only. There is no person key anywhere in the input or
//      the output: a cell carrying one is rejected. A cell below the cohort floor is
//      not computed at all; it is reported in suppressedCells by type only, so silence
//      cannot be mistaken for health. Benchmarks are distributions (band -> count),
//      never a computed score or index of any kind.
//
//   3. RFC-057 Governed Institutional Memory Deltas. A change to what the institution
//      remembers (a template, checklist, precedent, workflow pattern, or risk pattern)
//      is a signed lifecycle object: proposed -> approved -> deployed, with rejected
//      and rolled_back as recorded branches. Proposal and approval are separate acts
//      by separate people; the evidence basis must resolve to records that existed at
//      proposal time; rollback restores the prior version as current; a rolled-back
//      change may be re-proposed only by a new delta that cites the rollback. A delta
//      that reaches for a rule of decision (the RFC's narrowed-out policy_update type)
//      is refused — rules travel the RFC-028 lifecycle, not this one.
//
// Advisory-never-authority: nothing in this module changes a gate outcome, a released
// record, or another matter's state. Learning signals recommend; memory deltas change
// memory artefacts only, through a person's recorded act; supersession creates a new
// artefact and leaves the superseded one byte-for-byte intact.

import { recordHash } from "../crypto/hash.js";
import { newId } from "../util.js";

export class PostReleaseLearningError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "PostReleaseLearningError";
    this.code = code;
  }
}

function refuse(code: string, message: string): never {
  throw new PostReleaseLearningError(code, message);
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Top-level content keys whose values differ between two artefact contents (added, removed, or changed). */
function changedContentKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (recordHash(before[key] ?? null) !== recordHash(after[key] ?? null)) changed.push(key);
  }
  return changed.sort();
}

// =============================================================================================
// RFC-035 — Correction by Supersession for Finalized Records
// =============================================================================================

export type ArtefactClass = "verification_manifest" | "export_receipt" | "finalized_record" | "replay_result";

export interface FinalizedArtefact {
  schema: "aletheia.finalized-artefact/v1";
  artefactId: string;
  artefactClass: ArtefactClass;
  tenantId: string;
  matterId: string;
  /** The artefact's content as issued. Frozen at finalization; never edited afterwards. */
  content: Record<string, unknown>;
  /** SHA-256 of the canonical form of { artefactId, artefactClass, content }. */
  contentHash: string;
  finalizedBy: string;
  finalizedAt: string;
  /** Set only on a superseding artefact: the artefact this one replaces (RFC-035 supersedesId). */
  supersedesId: string | null;
}

export interface CorrectionEvent {
  schema: "aletheia.correction-event/v1";
  correctionId: string;
  tenantId: string;
  matterId: string;
  artefactClass: ArtefactClass;
  supersededArtefactId: string;
  supersededArtefactHash: string;
  newArtefactId: string;
  newArtefactHash: string;
  correctionReason: string;
  correctionScope: string;
  correctedBy: string;
  correctedAt: string;
  approvalRef: string;
}

/** Fixed correction scopes per artefact class (RFC-035: a fixed, versioned list per class). */
export const CORRECTION_SCOPES: Record<ArtefactClass, readonly string[]> = {
  export_receipt: ["receipt_metadata", "transport_detail"],
  verification_manifest: ["manifest_metadata", "clause_reference"],
  finalized_record: ["record_metadata", "summary_count"],
  replay_result: ["replay_metadata"],
};

/** The content keys each scope is allowed to change. Anything beyond this is not a correction. */
const SCOPE_ALLOWED_KEYS: Record<string, readonly string[]> = {
  receipt_metadata: ["metadata"],
  transport_detail: ["transport"],
  manifest_metadata: ["metadata"],
  clause_reference: ["clauseRefs"],
  record_metadata: ["metadata"],
  summary_count: ["summaryCounts"],
  replay_metadata: ["metadata"],
};

/** Decision-bearing content keys. Changing one changes a decision, not its record: never a correction. */
const DECISION_KEYS: readonly string[] = ["decision", "outcome", "releasedContent", "payload", "payloadHash"];

function artefactHash(artefactId: string, artefactClass: ArtefactClass, content: Record<string, unknown>): string {
  return recordHash({ artefactId, artefactClass, content });
}

/** Finalize an artefact. The returned object is deeply frozen: it is history from this moment on. */
export function finalizeArtefact(input: {
  artefactId?: string;
  artefactClass: ArtefactClass;
  tenantId: string;
  matterId: string;
  content: Record<string, unknown>;
  finalizedBy: string;
  finalizedAt: string;
  supersedesId?: string | null;
}): FinalizedArtefact {
  const artefactId = input.artefactId ?? newId("art");
  const content = JSON.parse(JSON.stringify(input.content)) as Record<string, unknown>;
  const artefact: FinalizedArtefact = {
    schema: "aletheia.finalized-artefact/v1",
    artefactId,
    artefactClass: input.artefactClass,
    tenantId: input.tenantId,
    matterId: input.matterId,
    content,
    contentHash: artefactHash(artefactId, input.artefactClass, content),
    finalizedBy: input.finalizedBy,
    finalizedAt: input.finalizedAt,
    supersedesId: input.supersedesId ?? null,
  };
  return deepFreeze(artefact);
}

/** Recompute an artefact's hash from its content. True only if the artefact is exactly as issued. */
export function verifyFinalizedArtefact(artefact: FinalizedArtefact): boolean {
  return artefactHash(artefact.artefactId, artefact.artefactClass, artefact.content) === artefact.contentHash;
}

/**
 * The one operation this system does not have. Any attempt to edit a finalized artefact
 * in place is refused, whatever the caller, whatever the patch (RFC-035: "There is no
 * administrative exception and no repair tool"). Corrections go through createSupersession.
 */
export function attemptInPlaceEdit(artefact: FinalizedArtefact, _patch: Record<string, unknown>): never {
  return refuse(
    "IN_PLACE_EDIT_REFUSED",
    `Finalized artefact ${artefact.artefactId} is immutable. Correct it by supersession (RFC-035), never by editing it in place.`,
  );
}

/**
 * Create a correction: a NEW artefact of the same class superseding the current head,
 * plus its CorrectionEvent. The superseded artefact is not touched. Refusals, in order:
 * unapproved supersession, unknown artefact, branch (the target is not the head),
 * unknown scope for the class, a no-op "correction", a decision change wearing a
 * correction's name, and a computed difference that exceeds the declared scope.
 */
export function createSupersession(input: {
  artefacts: readonly FinalizedArtefact[];
  supersededArtefactId: string;
  newArtefactId?: string;
  newContent: Record<string, unknown>;
  correctionReason: string;
  correctionScope: string;
  correctedBy: string;
  correctedAt: string;
  approvalRef: string;
}): { artefact: FinalizedArtefact; event: CorrectionEvent } {
  if (!input.approvalRef || input.approvalRef.trim() === "") {
    refuse("UNAPPROVED_SUPERSESSION", "A correction event without a resolving approvalRef is invalid: corrections are approved acts.");
  }
  const superseded = input.artefacts.find((a) => a.artefactId === input.supersededArtefactId);
  if (!superseded) refuse("ARTEFACT_NOT_FOUND", `No finalized artefact with id ${input.supersededArtefactId}.`);
  const existingSuccessor = input.artefacts.find((a) => a.supersedesId === superseded.artefactId);
  if (existingSuccessor) {
    refuse("SUPERSESSION_BRANCH", `Artefact ${superseded.artefactId} already has a successor (${existingSuccessor.artefactId}). Supersession links form a chain, never a branch; correct the current head instead.`);
  }
  if (!CORRECTION_SCOPES[superseded.artefactClass].includes(input.correctionScope)) {
    refuse("UNKNOWN_CORRECTION_SCOPE", `Scope "${input.correctionScope}" is not in the fixed scope list for ${superseded.artefactClass}.`);
  }
  const changed = changedContentKeys(superseded.content, input.newContent);
  if (changed.length === 0) refuse("EMPTY_CORRECTION", "The proposed content is identical to the superseded artefact; there is nothing to correct.");
  const decisionChange = changed.filter((k) => DECISION_KEYS.includes(k));
  if (decisionChange.length > 0) {
    refuse("DECISION_CHANGE_NOT_A_CORRECTION", `Changing ${decisionChange.join(", ")} changes a decision rather than its record. That is a new decision through the normal path, not a correction.`);
  }
  const allowed = SCOPE_ALLOWED_KEYS[input.correctionScope] ?? [];
  const beyondScope = changed.filter((k) => !allowed.includes(k));
  if (beyondScope.length > 0) {
    refuse("CORRECTION_EXCEEDS_SCOPE", `The computed difference changes ${beyondScope.join(", ")}, beyond the declared scope "${input.correctionScope}" (which allows ${allowed.join(", ")}).`);
  }
  const artefact = finalizeArtefact({
    artefactId: input.newArtefactId ?? newId("art"),
    artefactClass: superseded.artefactClass,
    tenantId: superseded.tenantId,
    matterId: superseded.matterId,
    content: input.newContent,
    finalizedBy: input.correctedBy,
    finalizedAt: input.correctedAt,
    supersedesId: superseded.artefactId,
  });
  const event: CorrectionEvent = deepFreeze({
    schema: "aletheia.correction-event/v1",
    correctionId: newId("correction"),
    tenantId: superseded.tenantId,
    matterId: superseded.matterId,
    artefactClass: superseded.artefactClass,
    supersededArtefactId: superseded.artefactId,
    supersededArtefactHash: superseded.contentHash,
    newArtefactId: artefact.artefactId,
    newArtefactHash: artefact.contentHash,
    correctionReason: input.correctionReason,
    correctionScope: input.correctionScope,
    correctedBy: input.correctedBy,
    correctedAt: input.correctedAt,
    approvalRef: input.approvalRef,
  });
  return { artefact, event };
}

export interface SupersessionResolution {
  /** The current head: the only version consumers may rely on. */
  head: FinalizedArtefact;
  /** Every version from the requested one forward to the head, in chain order. */
  chain: FinalizedArtefact[];
  /** One entry per supersession step after the requested version, with its reason and scope. */
  steps: { supersededArtefactId: string; newArtefactId: string; correctionReason: string; correctionScope: string; correctedBy: string; correctedAt: string }[];
  /** True when the requested version is not the head. Superseded is a status ABOUT it, never a change TO it. */
  requestedIsSuperseded: boolean;
}

/** Deterministic head resolution (RFC-035): following supersedesId links from any version reaches the head. */
export function resolveCurrentHead(
  artefacts: readonly FinalizedArtefact[],
  events: readonly CorrectionEvent[],
  artefactId: string,
): SupersessionResolution {
  const start = artefacts.find((a) => a.artefactId === artefactId);
  if (!start) refuse("ARTEFACT_NOT_FOUND", `No finalized artefact with id ${artefactId}.`);
  const chain: FinalizedArtefact[] = [start];
  const steps: SupersessionResolution["steps"] = [];
  let current = start;
  for (;;) {
    const successor = artefacts.find((a) => a.supersedesId === current.artefactId);
    if (!successor) break;
    const event = events.find((e) => e.supersededArtefactId === current.artefactId && e.newArtefactId === successor.artefactId);
    steps.push({
      supersededArtefactId: current.artefactId,
      newArtefactId: successor.artefactId,
      correctionReason: event?.correctionReason ?? "",
      correctionScope: event?.correctionScope ?? "",
      correctedBy: event?.correctedBy ?? successor.finalizedBy,
      correctedAt: event?.correctedAt ?? successor.finalizedAt,
    });
    chain.push(successor);
    current = successor;
  }
  return { head: current, chain, steps, requestedIsSuperseded: current.artefactId !== start.artefactId };
}

/**
 * Dependents are re-pointed explicitly, never silently (RFC-035): a dependent bound to a
 * superseded version keeps its original reference and is REPORTED as referencing a
 * superseded version until it is re-issued or re-affirmed against the new head.
 */
export function reportDependentsOnSuperseded(
  artefacts: readonly FinalizedArtefact[],
  dependents: readonly { dependentId: string; artefactId: string; artefactHash: string }[],
): { dependentId: string; artefactId: string; status: "current" | "references_superseded"; currentHeadId: string }[] {
  return dependents.map((d) => {
    const resolution = resolveCurrentHead(artefacts, [], d.artefactId);
    const isHead = resolution.head.artefactId === d.artefactId && resolution.head.contentHash === d.artefactHash;
    return {
      dependentId: d.dependentId,
      artefactId: d.artefactId,
      status: isHead ? ("current" as const) : ("references_superseded" as const),
      currentHeadId: resolution.head.artefactId,
    };
  });
}

// =============================================================================================
// RFC-046 — Institutional Learning Signals & Aggregate Benchmarks
// =============================================================================================

export const SIGNAL_TYPES = [
  "recurring_contradiction",
  "planner_overreach_pattern",
  "correction_cluster",
  "low_confidence_cluster",
  "engagement_quality_gap",
  "source_quality_issue",
  "policy_gap",
  "gate_false_positive",
  "gate_false_negative",
  "replay_drift_pattern",
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

/** Series minimum cohort floor. A profile may set a higher floor, never a lower one. */
export const SERIES_MINIMUM_COHORT = { minMatters: 5, minContributors: 3 } as const;

const RECOMMENDED_ACTIONS: Record<SignalType, string> = {
  recurring_contradiction: "Review the contradiction class with the process owner and amend the checklist or source guidance that lets it recur.",
  planner_overreach_pattern: "Re-register the advisory scope for the suggestion class that is repeatedly corrected, through the normal configuration path.",
  correction_cluster: "Inspect the artefact class or clause type where corrections concentrate and consider a governed memory delta (RFC-057).",
  low_confidence_cluster: "Review the domain where low-confidence paths concentrate and record whether guidance, sources, or intake need work.",
  engagement_quality_gap: "Process owners may infer training themes for the question class answered thinly across the cohort; no individual is identified.",
  source_quality_issue: "Repair or replace the source integration whose class repeatedly fails integrity or adequacy checks.",
  policy_gap: "Place the undescribed act on the agenda for a profile amendment through its own lifecycle.",
  gate_false_positive: "Review the recorded outcomes behind this signal at the next phase review; the signal itself changes no gate setting.",
  gate_false_negative: "Review the recorded outcomes behind this signal at the next phase review; the signal itself changes no gate setting.",
  replay_drift_pattern: "Investigate the recurring replay drift cause as a process defect, with the drift records as evidence.",
};

const PERSON_KEY_NAMES = ["reviewer", "reviewerid", "userid", "actorid", "person", "personid", "staff", "employee", "name", "email"];

function assertNoPersonKeys(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((child, i) => assertNoPersonKeys(child, `${path}[${i}]`));
    return;
  }
  if (isPlainRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
      if (PERSON_KEY_NAMES.includes(normalized)) {
        refuse("PERSON_KEY_FORBIDDEN", `Learning inputs and outputs carry no person key (found "${key}" at ${path}). Aggregation is over matters and processes, never over people.`);
      }
      assertNoPersonKeys(child, `${path}.${key}`);
    }
  }
}

export interface LearningCell {
  signalType: SignalType;
  /** Distinct matters behind this cell. */
  matterCount: number;
  /** Distinct contributors behind this cell, as a count only — computed upstream, never retained per person. */
  contributorCount: number;
  sourceCounts: { matters: number; editorialOperations: number; editDeltas: number; lowConfidencePaths: number; blockedExports: number };
  /** Band -> count distributions contributed by this cell (for example readiness bands). Counts and states only. */
  bandDistributions?: Record<string, Record<string, number>>;
  /** Gate outcome signals (RFC-046) may be emitted only from recorded later outcomes, never asserted at detection time. */
  outcomeRecorded?: boolean;
}

export interface LearningSignal {
  signalType: SignalType;
  severity: "watch" | "material";
  signalSummary: string;
  sourceCounts: LearningCell["sourceCounts"];
  recommendedAction: string;
  surfacedTo: ("supervisor" | "auditor" | "admin")[];
}

export interface InstitutionalLearningReport {
  schema: "aletheia.institutional-learning-report/v1";
  reportId: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  cohortFloor: { minMatters: number; minContributors: number };
  signals: LearningSignal[];
  /** Distributions only: band -> count, aggregated over computed cells. There is deliberately no single-figure summary. */
  benchmarks: { bandDistributions: Record<string, Record<string, number>> };
  /** Cells withheld for cohort size, named by type only — never by content, never with partial counts. */
  suppressedCells: string[];
  generatedAt: string;
  internalOnly: true;
}

/**
 * Build one periodic learning report from aggregate cells. Pure and deterministic:
 * identical cells and configuration yield an identical report. Advisory only — the
 * report recommends actions to process owners and executes none of them.
 */
export function buildLearningReport(input: {
  reportId?: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  cohortFloor: { minMatters: number; minContributors: number };
  cells: readonly LearningCell[];
  generatedAt: string;
}): InstitutionalLearningReport {
  assertNoPersonKeys(input.cells, "cells");
  if (
    input.cohortFloor.minMatters < SERIES_MINIMUM_COHORT.minMatters ||
    input.cohortFloor.minContributors < SERIES_MINIMUM_COHORT.minContributors
  ) {
    refuse(
      "COHORT_FLOOR_BELOW_SERIES_MINIMUM",
      `Cohort floors have a series minimum of ${SERIES_MINIMUM_COHORT.minMatters} matters and ${SERIES_MINIMUM_COHORT.minContributors} contributors; a lower floor would let an "aggregate" name a person.`,
    );
  }
  const signals: LearningSignal[] = [];
  const suppressedCells: string[] = [];
  const bandDistributions: Record<string, Record<string, number>> = {};
  for (const cell of input.cells) {
    if (!SIGNAL_TYPES.includes(cell.signalType)) refuse("UNKNOWN_SIGNAL_TYPE", `Unknown signal type "${String(cell.signalType)}".`);
    const belowFloor = cell.matterCount < input.cohortFloor.minMatters || cell.contributorCount < input.cohortFloor.minContributors;
    if (belowFloor) {
      if (!suppressedCells.includes(cell.signalType)) suppressedCells.push(cell.signalType);
      continue;
    }
    if ((cell.signalType === "gate_false_positive" || cell.signalType === "gate_false_negative") && cell.outcomeRecorded !== true) {
      refuse("GATE_OUTCOME_NOT_RECORDED", "A gate false positive / false negative signal may be emitted only from a recorded later outcome (a correction, a replay failure, a supersession), never asserted at detection time.");
    }
    signals.push({
      signalType: cell.signalType,
      severity: cell.matterCount >= input.cohortFloor.minMatters * 2 ? "material" : "watch",
      signalSummary: `${cell.signalType.replace(/_/g, " ")} observed across ${cell.matterCount} matters in the period ${input.periodStart} to ${input.periodEnd}.`,
      sourceCounts: { ...cell.sourceCounts },
      recommendedAction: RECOMMENDED_ACTIONS[cell.signalType],
      surfacedTo: ["supervisor", "auditor"],
    });
    for (const [bandGroup, bands] of Object.entries(cell.bandDistributions ?? {})) {
      const target = (bandDistributions[bandGroup] ??= {});
      for (const [band, count] of Object.entries(bands)) target[band] = (target[band] ?? 0) + count;
    }
  }
  const report: InstitutionalLearningReport = {
    schema: "aletheia.institutional-learning-report/v1",
    reportId: input.reportId ?? newId("ilr"),
    tenantId: input.tenantId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    cohortFloor: { ...input.cohortFloor },
    signals,
    benchmarks: { bandDistributions },
    suppressedCells,
    generatedAt: input.generatedAt,
    internalOnly: true,
  };
  assertNoPersonKeys(report, "report");
  return report;
}

// =============================================================================================
// RFC-057 — Governed Institutional Memory Deltas
// =============================================================================================

export type MemoryArtefactKind = "template" | "checklist" | "precedent" | "workflow_pattern" | "risk_pattern";
export type MemoryDeltaState = "proposed" | "approved" | "deployed" | "rolled_back" | "rejected";

/** The delta types this lifecycle governs. policy_update is deliberately absent (see proposeMemoryDelta). */
export const MEMORY_DELTA_TYPES = ["template_improvement", "precedent", "workflow_pattern", "risk_pattern"] as const;
export type MemoryDeltaType = (typeof MEMORY_DELTA_TYPES)[number];

export interface InstitutionalMemoryDelta {
  schema: "aletheia.institutional-memory-delta/v1";
  deltaId: string;
  tenantId: string;
  artefact: { artefactId: string; kind: MemoryArtefactKind; beforeHash: string; afterHash: string };
  deltaType: MemoryDeltaType;
  evidenceBasis: { signalIds: string[]; matterCount: number; statement: string };
  expectedEffect: { measure: string; direction: "decrease" | "increase"; reviewAfterMatters: number } | null;
  /** True when no measurable expected effect was stated; profiles may refuse such deltas for protective artefacts. */
  unmeasurable: boolean;
  state: MemoryDeltaState;
  proposedByActorId: string;
  approvedByActorId: string | null;
  proposedAt: string;
  deployedAt: string | null;
  rollbackReason: string | null;
  /** Set when this delta re-proposes a change an earlier delta rolled back: the rolled-back delta it cites. */
  citesRollbackOfDeltaId: string | null;
}

export interface MemoryArtefactRegistry {
  /** artefactId -> ordered version hashes; the last entry is the current version. Versions are retained forever. */
  versions: Record<string, string[]>;
  /** matterId -> the artefact version hash the matter started under. Deployment never moves a pin. */
  matterPins: Record<string, { artefactId: string; versionHash: string }[]>;
}

export function createMemoryArtefactRegistry(): MemoryArtefactRegistry {
  return { versions: {}, matterPins: {} };
}

export function registerMemoryArtefact(registry: MemoryArtefactRegistry, artefactId: string, initialVersionHash: string): void {
  if (registry.versions[artefactId]) refuse("ARTEFACT_ALREADY_REGISTERED", `Memory artefact ${artefactId} is already registered.`);
  registry.versions[artefactId] = [initialVersionHash];
}

export function currentMemoryVersion(registry: MemoryArtefactRegistry, artefactId: string): string {
  const versions = registry.versions[artefactId];
  if (!versions || versions.length === 0) refuse("ARTEFACT_NOT_FOUND", `No memory artefact with id ${artefactId}.`);
  return versions[versions.length - 1] as string;
}

function memoryVersions(registry: MemoryArtefactRegistry, artefactId: string): string[] {
  const versions = registry.versions[artefactId];
  if (!versions) refuse("ARTEFACT_NOT_FOUND", `No memory artefact with id ${artefactId}.`);
  return versions;
}

/** Pin a matter to the artefact version in force when it starts. Later deployments do not move the pin. */
export function pinMatterMemoryVersion(registry: MemoryArtefactRegistry, matterId: string, artefactId: string): string {
  const versionHash = currentMemoryVersion(registry, artefactId);
  const pins = (registry.matterPins[matterId] ??= []);
  if (!pins.some((p) => p.artefactId === artefactId)) pins.push({ artefactId, versionHash });
  return versionHash;
}

export function matterMemoryVersion(registry: MemoryArtefactRegistry, matterId: string, artefactId: string): string | null {
  return registry.matterPins[matterId]?.find((p) => p.artefactId === artefactId)?.versionHash ?? null;
}

/**
 * Propose a governed memory delta. The evidence basis must resolve to signals that
 * existed at proposal time; the beforeHash must be the artefact's current version;
 * a change an earlier delta rolled back may be re-proposed only by citing that rollback.
 */
export function proposeMemoryDelta(input: {
  deltaId?: string;
  tenantId: string;
  registry: MemoryArtefactRegistry;
  artefactId: string;
  artefactKind: MemoryArtefactKind;
  afterHash: string;
  deltaType: string;
  evidenceSignalIds: string[];
  knownSignals: readonly { signalId: string; createdAt: string }[];
  evidenceMatterCount: number;
  evidenceStatement: string;
  expectedEffect: InstitutionalMemoryDelta["expectedEffect"];
  proposedByActorId: string;
  proposedAt: string;
  priorDeltas: readonly InstitutionalMemoryDelta[];
  citesRollbackOfDeltaId?: string | null;
}): InstitutionalMemoryDelta {
  if (input.deltaType === "policy_update") {
    refuse("RULE_OF_DECISION_OUT_OF_SCOPE", "A memory delta may not change a rule of decision. Profiles, burden tables, and constitution clauses travel the RFC-028 amendment lifecycle; this delta would only record and deploy such a change, never substitute for it.");
  }
  if (!MEMORY_DELTA_TYPES.includes(input.deltaType as MemoryDeltaType)) {
    refuse("UNKNOWN_DELTA_TYPE", `Unknown memory delta type "${input.deltaType}".`);
  }
  const beforeHash = currentMemoryVersion(input.registry, input.artefactId);
  if (input.afterHash === beforeHash) refuse("EMPTY_DELTA", "The proposed version is identical to the current version; there is nothing to change.");
  for (const signalId of input.evidenceSignalIds) {
    const signal = input.knownSignals.find((s) => s.signalId === signalId);
    if (!signal) refuse("EVIDENCE_DOES_NOT_RESOLVE", `Evidence signal ${signalId} does not resolve to a record that existed at proposal time.`);
    if (signal.createdAt > input.proposedAt) refuse("EVIDENCE_AFTER_PROPOSAL", `Evidence signal ${signalId} was created after this proposal; evidence created after approval cannot be cited as its basis.`);
  }
  const rolledBack = input.priorDeltas.find(
    (d) => d.artefact.artefactId === input.artefactId && d.state === "rolled_back" && d.artefact.afterHash === input.afterHash,
  );
  if (rolledBack && input.citesRollbackOfDeltaId !== rolledBack.deltaId) {
    refuse("REPROPOSAL_MUST_CITE_ROLLBACK", "This change was rolled back before. It may be re-proposed only by a new delta citing the rollback and stating what differs; silent resurrection is non-conformant.");
  }
  return {
    schema: "aletheia.institutional-memory-delta/v1",
    deltaId: input.deltaId ?? newId("delta"),
    tenantId: input.tenantId,
    artefact: { artefactId: input.artefactId, kind: input.artefactKind, beforeHash, afterHash: input.afterHash },
    deltaType: input.deltaType as MemoryDeltaType,
    evidenceBasis: { signalIds: [...input.evidenceSignalIds], matterCount: input.evidenceMatterCount, statement: input.evidenceStatement },
    expectedEffect: input.expectedEffect,
    unmeasurable: input.expectedEffect === null,
    state: "proposed",
    proposedByActorId: input.proposedByActorId,
    approvedByActorId: null,
    proposedAt: input.proposedAt,
    deployedAt: null,
    rollbackReason: null,
    citesRollbackOfDeltaId: input.citesRollbackOfDeltaId ?? null,
  };
}

/** Approve a proposed delta. Proposal and approval are separate acts by separate people. */
export function approveMemoryDelta(delta: InstitutionalMemoryDelta, approvedByActorId: string): InstitutionalMemoryDelta {
  if (delta.state !== "proposed") refuse("DELTA_NOT_PROPOSED", `Delta ${delta.deltaId} is ${delta.state}, not proposed.`);
  if (approvedByActorId === delta.proposedByActorId) refuse("SELF_APPROVAL_REFUSED", "The proposer of a memory delta may not approve it; proposal and approval are separate acts by separate people.");
  return { ...delta, state: "approved", approvedByActorId };
}

export function rejectMemoryDelta(delta: InstitutionalMemoryDelta): InstitutionalMemoryDelta {
  if (delta.state !== "proposed" && delta.state !== "approved") refuse("DELTA_NOT_REJECTABLE", `Delta ${delta.deltaId} is ${delta.state}.`);
  return { ...delta, state: "rejected" };
}

/** Deploy an approved delta: the registry's current-version pointer moves. Matters already pinned keep their version. */
export function deployMemoryDelta(delta: InstitutionalMemoryDelta, registry: MemoryArtefactRegistry, deployedAt: string): InstitutionalMemoryDelta {
  if (delta.state !== "approved") refuse("DELTA_NOT_APPROVED", `Delta ${delta.deltaId} is ${delta.state}, not approved. Deployment is the act that makes the new version current, and it follows approval.`);
  if (currentMemoryVersion(registry, delta.artefact.artefactId) !== delta.artefact.beforeHash) {
    refuse("DELTA_BASE_MOVED", "The artefact's current version has moved since this delta was proposed. Re-propose against the current version so the change is reviewed against what is actually in force.");
  }
  memoryVersions(registry, delta.artefact.artefactId).push(delta.artefact.afterHash);
  return { ...delta, state: "deployed", deployedAt };
}

/** Roll back a deployed delta: the prior version becomes current again, on the record, with its reason. */
export function rollbackMemoryDelta(delta: InstitutionalMemoryDelta, registry: MemoryArtefactRegistry, reason: string): InstitutionalMemoryDelta {
  if (delta.state !== "deployed") refuse("DELTA_NOT_DEPLOYED", `Delta ${delta.deltaId} is ${delta.state}, not deployed.`);
  if (currentMemoryVersion(registry, delta.artefact.artefactId) !== delta.artefact.afterHash) {
    refuse("DELTA_NOT_CURRENT", "Only the delta whose version is current can be rolled back directly; later deltas must be disposed of first, in order.");
  }
  memoryVersions(registry, delta.artefact.artefactId).push(delta.artefact.beforeHash);
  return { ...delta, state: "rolled_back", rollbackReason: reason };
}
