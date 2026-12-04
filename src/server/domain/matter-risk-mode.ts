// Matter Risk Mode (RFC-056): a signed, per-matter heightened-scrutiny state.
//
// A matter is in exactly one mode at a time — "routine" or "heightened". Transitions are new
// sealed records, never edits, and the full sequence of records is the matter's permanent mode
// history. Entry happens only on recorded, measured signals (counts and states of existing
// records over a stated window — never a computed score, index, or a model's impression):
// either a policy entry, where every cited signal meets its threshold and at least one is a
// severe signal named in advance, or a supervisor's recorded act (a user holding the reviewer
// or admin role). An adviser may RECOMMEND entry by recording a proposal; an adviser can never
// enter the mode — an adviser entry attempt fails (canon Appendix C test 19, attached to
// RFC-056 as an entry criterion). Exit happens only through a recorded stabilisation review
// judged "stable" by a human; a review judged "not_stable" is recorded and the mode continues.
// The mode authorises nothing: it only restricts. While heightened, the deterministic effects
// below apply — advisory automation for the matter is held (see recommendations.ts), and the
// gate-condition helper reports the release block as a failing condition citing the mode
// record, for the mechanisms that hold power to evaluate.

import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, forbidden, newId } from "../util.js";
import type { SessionUser } from "../auth/users.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getMatterRowAsync } from "./matters.js";

/** Closed set of measured entry-signal types (RFC-056 Proposal; RFC-042 / RFC-052 / RFC-020 sources). */
export const RISK_SIGNAL_TYPES = [
  "contradiction_surge",
  "deadline_collapse",
  "repeated_failed_tests",
  "event_chain_anomaly",
  "open_critical_contradictions",
  "source_verification_failure",
  "authority_dispute",
  "supervision_insufficient_verdicts",
  "ingestion_failure",
] as const;
export type RiskSignalType = (typeof RISK_SIGNAL_TYPES)[number];

/**
 * Signals severe enough for a policy (automatic) entry when their threshold is met.
 * Every other signal may only support a proposal or a supervisor's recorded act.
 */
export const AUTOMATIC_ENTRY_SIGNALS: readonly RiskSignalType[] = ["event_chain_anomaly", "source_verification_failure", "repeated_failed_tests"];

export interface RiskSignalObservation {
  signalType: RiskSignalType;
  /** Count or state value observed for the signal at record time (copied in, never referenced live). */
  observedValue: number;
  /** The threshold the profile states for this signal. */
  threshold: number;
  windowStart: string;
  windowEnd: string;
}

export interface RiskModeEffects {
  advisoryAutomationPaused: boolean;
  releaseBlocked: boolean;
  additionalWitnessRequired: boolean;
  capabilityPresentationBlocked: boolean;
  capabilityLifetimesShortened: boolean;
}

/** The closed list of effects (RFC-056): a profile cannot invent new ones. */
export function riskModeEffects(mode: "routine" | "heightened"): RiskModeEffects {
  const heightened = mode === "heightened";
  return {
    advisoryAutomationPaused: heightened,
    releaseBlocked: heightened,
    additionalWitnessRequired: heightened,
    capabilityPresentationBlocked: heightened,
    capabilityLifetimesShortened: heightened,
  };
}

/**
 * The deterministic gate condition the mode contributes to a release-class evaluation
 * (RFC-056 Gate integration): routine passes; heightened fails, citing the mode record,
 * so a blocked release explains itself in the vocabulary of the matter's state.
 * Pure and score-free — it reads the recorded mode, nothing else.
 */
export function riskModeGateCondition(current: MatterRiskModeRecord | null): { passed: boolean; code: string; modeRecordId: string | null } {
  if (!current || current.mode === "routine") return { passed: true, code: "OK", modeRecordId: current?.id ?? null };
  return { passed: false, code: "MATTER_IN_HEIGHTENED_SCRUTINY", modeRecordId: current.id };
}

export interface MatterRiskModeRecord {
  schema: "aletheia.matter-risk-mode/v1";
  id: string;
  matterId: string;
  tenantId: string;
  mode: "routine" | "heightened";
  enteredAt: string;
  entryBasis: {
    kind: "signal_threshold" | "supervisor_act" | "stabilisation_review";
    signals: RiskSignalObservation[];
    enteredByActorId: string | null;
    enteredByKind: "user" | "policy";
    stabilisationReviewId: string | null;
  };
  modePolicyRef: { profileId: string; version: number };
}

export interface RiskModeProposalRecord {
  schema: "aletheia.matter-risk-mode-proposal/v1";
  id: string;
  matterId: string;
  proposedByKind: "advisor" | "user" | "system";
  proposedByActorId: string | null;
  signals: RiskSignalObservation[];
  rationale: string;
  createdAt: string;
}

export interface StabilisationReviewRecord {
  schema: "aletheia.stabilisation-review/v1";
  id: string;
  modeRecordId: string;
  matterId: string;
  reviewerActorId: string;
  signalValuesAtReview: RiskSignalObservation[];
  dispositions: string[];
  judgement: "stable" | "not_stable";
  reasons: string;
  acceptedResidualRisk: string[];
  heldWorkDisposition: "resume" | "discard" | "redo" | "none_held";
  reviewedAt: string;
}

/**
 * Who is attempting an act. An adviser descriptor exists so the advisory boundary is
 * enforceable in one place: proposals accept any kind; entry and stabilisation accept
 * only "user" (with a supervisor role) or, for entry only, "policy".
 */
export type RiskModeActor =
  | { kind: "user"; user: SessionUser }
  | { kind: "advisor"; advisorId: string }
  | { kind: "policy"; profileId: string }
  | { kind: "system"; actorId: string | null };

function chainActor(actor: RiskModeActor): Actor {
  return actor.kind === "user" ? { kind: "user", userId: actor.user.id } : { kind: "system", userId: null };
}

function actorIdOf(actor: RiskModeActor): string | null {
  if (actor.kind === "user") return actor.user.id;
  if (actor.kind === "advisor") return actor.advisorId;
  if (actor.kind === "policy") return actor.profileId;
  return actor.actorId;
}

function assertSupervisor(actor: RiskModeActor, act: string): void {
  if (actor.kind === "advisor") {
    throw forbidden(`An adviser may recommend ${act} but can never perform it (RFC-056: advisory, never authority).`);
  }
  if (actor.kind !== "user") throw forbidden(`Only an authorised human may record ${act}.`);
  if (!actor.user.roles.includes("reviewer") && !actor.user.roles.includes("admin")) {
    throw forbidden(`Recording ${act} requires a supervisor role (reviewer or admin).`);
  }
}

export function validateSignals(signals: RiskSignalObservation[]): RiskSignalObservation[] {
  if (!Array.isArray(signals) || signals.length === 0) throw badRequest("SIGNALS_REQUIRED", "At least one recorded signal is required.");
  if (signals.length > 20) throw badRequest("TOO_MANY_SIGNALS", "At most 20 signals may be cited.");
  const seen = new Set<string>();
  for (const s of signals) {
    if (!(RISK_SIGNAL_TYPES as readonly string[]).includes(s.signalType)) {
      throw badRequest("UNKNOWN_SIGNAL_TYPE", `Signal type "${String(s.signalType)}" is not in the closed RFC-056 set.`);
    }
    if (seen.has(s.signalType)) throw badRequest("DUPLICATE_SIGNAL", `Signal "${s.signalType}" is cited twice.`);
    seen.add(s.signalType);
    if (!Number.isFinite(s.observedValue) || s.observedValue < 0) throw badRequest("SIGNAL_VALUE_INVALID", "A signal's observed value must be a non-negative number.");
    if (!Number.isFinite(s.threshold) || s.threshold <= 0) throw badRequest("SIGNAL_THRESHOLD_INVALID", "A signal's threshold must be a positive number.");
    if (Number.isNaN(Date.parse(s.windowStart)) || Number.isNaN(Date.parse(s.windowEnd)) || Date.parse(s.windowEnd) < Date.parse(s.windowStart)) {
      throw badRequest("SIGNAL_WINDOW_INVALID", "A signal's window must be a valid start/end pair.");
    }
  }
  return signals;
}

async function currentModeRow(db: Store | TxStore, matterId: string) {
  return await db.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM matter_risk_mode_records WHERE matter_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    matterId,
  );
}

export async function getCurrentRiskModeAsync(db: Store | TxStore, matterId: string): Promise<(MatterRiskModeRecord & { recordHash: string }) | null> {
  const row = await currentModeRow(db, matterId);
  if (!row) return null;
  const { record } = openRecord<MatterRiskModeRecord>(row.record_json, row.record_hash);
  return { ...record, recordHash: row.record_hash };
}

export async function getRiskModeStateAsync(db: Store | TxStore, matterId: string) {
  await getMatterRowAsync(db, matterId);
  const modeRows = await db.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM matter_risk_mode_records WHERE matter_id = ? ORDER BY created_at, rowid",
    matterId,
  );
  const history = modeRows.map((row) => {
    const { record, valid } = openRecord<MatterRiskModeRecord>(row.record_json, row.record_hash);
    return { ...record, recordHash: row.record_hash, integrityVerified: valid };
  });
  const proposalRows = await db.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM matter_risk_mode_proposals WHERE matter_id = ? ORDER BY created_at, rowid",
    matterId,
  );
  const proposals = proposalRows.map((row) => {
    const { record, valid } = openRecord<RiskModeProposalRecord>(row.record_json, row.record_hash);
    return { ...record, recordHash: row.record_hash, integrityVerified: valid };
  });
  const reviewRows = await db.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM matter_risk_stabilisation_reviews WHERE matter_id = ? ORDER BY created_at, rowid",
    matterId,
  );
  const stabilisationReviews = reviewRows.map((row) => {
    const { record, valid } = openRecord<StabilisationReviewRecord>(row.record_json, row.record_hash);
    return { ...record, recordHash: row.record_hash, integrityVerified: valid };
  });
  const current = history.length > 0 ? history[history.length - 1]! : null;
  const mode = current?.mode ?? "routine";
  return {
    matterId,
    mode,
    current,
    effects: riskModeEffects(mode),
    gateCondition: riskModeGateCondition(current),
    history,
    proposals,
    stabilisationReviews,
  };
}

/**
 * The MatterRiskModeController — the build primitive for RFC-056 (renaming register,
 * 2026-12-02: the source material's controller name, in the published series' score-free
 * form). One controller surface over the functions below: proposals, entry, stabilisation,
 * and state reads. The controller holds no authority of its own — entry and exit remain
 * the recorded acts of policy or an authorised human, exactly as the functions enforce.
 */
export const MatterRiskModeController = {
  recordProposal: recordRiskModeProposalAsync,
  enter: enterRiskModeAsync,
  stabilisationReview: recordStabilisationReviewAsync,
  getState: getRiskModeStateAsync,
  getCurrent: getCurrentRiskModeAsync,
  effects: riskModeEffects,
  gateCondition: riskModeGateCondition,
} as const;

/** Record a mode proposal. Any actor kind may propose — including an adviser. A proposal never changes the mode. */
export async function recordRiskModeProposalAsync(
  app: AppContext,
  matterId: string,
  input: { signals: RiskSignalObservation[]; rationale: string },
  actor: RiskModeActor,
): Promise<RiskModeProposalRecord & { recordHash: string }> {
  const db = app.store;
  const signals = validateSignals(input.signals);
  const rationale = input.rationale.trim();
  if (rationale.length < 3 || rationale.length > 5000) throw badRequest("RATIONALE_REQUIRED", "Explain the proposal (3 to 5000 characters).");
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; its mode can no longer change.");
    const record: RiskModeProposalRecord = {
      schema: "aletheia.matter-risk-mode-proposal/v1",
      id: newId("mrp"),
      matterId,
      proposedByKind: actor.kind === "policy" ? "system" : actor.kind,
      proposedByActorId: actorIdOf(actor),
      signals,
      rationale,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      "INSERT INTO matter_risk_mode_proposals (id, matter_id, proposed_by_kind, proposed_by_actor_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      record.id,
      matterId,
      record.proposedByKind,
      record.proposedByActorId,
      sealed.json,
      sealed.hash,
      now,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "matter.risk_mode_proposed",
      actor: chainActor(actor),
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { proposalId: record.id, proposedByKind: record.proposedByKind, signalTypes: signals.map((s) => s.signalType), recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}

/**
 * Enter heightened mode. Entry criteria (RFC-056 + canon Appendix C test 19):
 * an adviser attempt fails outright; a policy entry requires every cited signal at or
 * above its threshold and at least one severe (automatic-entry) signal among them;
 * a supervisor act requires a user with the reviewer or admin role and at least one
 * recorded signal (thresholds are copied into the record either way, so the basis can
 * be judged later against what was actually observed).
 */
export async function enterRiskModeAsync(
  app: AppContext,
  matterId: string,
  input: { basisKind: "signal_threshold" | "supervisor_act"; signals: RiskSignalObservation[]; modePolicyRef: { profileId: string; version: number } },
  actor: RiskModeActor,
): Promise<MatterRiskModeRecord & { recordHash: string }> {
  const db = app.store;
  if (actor.kind === "advisor") {
    throw forbidden("An adviser may recommend entry into heightened-scrutiny mode but can never enter it (RFC-056; canon Appendix C test 19).");
  }
  const signals = validateSignals(input.signals);
  if (actor.kind === "policy") {
    if (input.basisKind !== "signal_threshold") throw badRequest("POLICY_ENTRY_REQUIRES_SIGNALS", "A policy entry must cite the signal threshold it crossed.");
    const below = signals.filter((s) => s.observedValue < s.threshold);
    if (below.length > 0) {
      throw conflict("SIGNAL_THRESHOLD_NOT_MET", "A policy entry requires every cited signal to meet its threshold.", { below: below.map((s) => s.signalType) });
    }
    if (!signals.some((s) => AUTOMATIC_ENTRY_SIGNALS.includes(s.signalType))) {
      throw conflict("NO_AUTOMATIC_ENTRY_SIGNAL", "None of the cited signals is named for automatic entry; entry needs a supervisor's recorded act.");
    }
  } else {
    assertSupervisor(actor, "entry into heightened-scrutiny mode");
    if (input.basisKind === "signal_threshold") {
      const below = signals.filter((s) => s.observedValue < s.threshold);
      if (below.length > 0) {
        throw conflict("SIGNAL_THRESHOLD_NOT_MET", "A signal-threshold entry requires every cited signal to meet its threshold; use a supervisor act to enter on recorded signals below threshold.", { below: below.map((s) => s.signalType) });
      }
    }
  }
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; its mode can no longer change.");
    const current = await getCurrentRiskModeAsync(tx, matterId);
    if (current?.mode === "heightened") throw conflict("ALREADY_HEIGHTENED", "This matter is already in heightened-scrutiny mode.", { modeRecordId: current.id });
    const record: MatterRiskModeRecord = {
      schema: "aletheia.matter-risk-mode/v1",
      id: newId("mode"),
      matterId,
      tenantId: matter.tenant_id ?? "default",
      mode: "heightened",
      enteredAt: now,
      entryBasis: {
        kind: input.basisKind,
        signals,
        enteredByActorId: actorIdOf(actor),
        enteredByKind: actor.kind === "policy" ? "policy" : "user",
        stabilisationReviewId: null,
      },
      modePolicyRef: input.modePolicyRef,
    };
    const sealed = sealRecord(record);
    await tx.run(
      "INSERT INTO matter_risk_mode_records (id, matter_id, tenant_id, mode, entry_basis_kind, entered_by_actor_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      record.id,
      matterId,
      record.tenantId,
      record.mode,
      record.entryBasis.kind,
      record.entryBasis.enteredByActorId,
      sealed.json,
      sealed.hash,
      now,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "matter.risk_mode_entered",
      actor: chainActor(actor),
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { modeRecordId: record.id, basisKind: record.entryBasis.kind, signalTypes: signals.map((s) => s.signalType), recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}

/**
 * Record a stabilisation review — the only way out of heightened mode. Human-only:
 * an adviser can neither judge stabilisation nor exit the mode. A "not_stable"
 * judgement is recorded and the mode continues. A "stable" judgement exits, but a
 * signal still at or above its threshold may only be left behind when the reviewer
 * explicitly accepts that residual risk on the record.
 */
export async function recordStabilisationReviewAsync(
  app: AppContext,
  matterId: string,
  input: {
    signalValuesAtReview: RiskSignalObservation[];
    dispositions: string[];
    judgement: "stable" | "not_stable";
    reasons: string;
    acceptedResidualRisk: string[];
    heldWorkDisposition: "resume" | "discard" | "redo" | "none_held";
  },
  actor: RiskModeActor,
): Promise<{ review: StabilisationReviewRecord & { recordHash: string }; exited: boolean; modeRecord: (MatterRiskModeRecord & { recordHash: string }) | null }> {
  const db = app.store;
  assertSupervisor(actor, "a stabilisation review");
  if (actor.kind !== "user") throw forbidden("Only an authorised human may record a stabilisation review.");
  const reviewer = actor.user;
  const signals = validateSignals(input.signalValuesAtReview);
  const reasons = input.reasons.trim();
  if (reasons.length < 3 || reasons.length > 5000) throw badRequest("REASONS_REQUIRED", "Record the reasons for the stabilisation judgement (3 to 5000 characters).");
  const dispositions = input.dispositions.map((d) => d.trim()).filter((d) => d.length > 0);
  if (input.judgement === "stable") {
    if (dispositions.length === 0) throw badRequest("DISPOSITIONS_REQUIRED", "A stabilisation exit must disposition each object that triggered entry.");
    const warm = signals.filter((s) => s.observedValue >= s.threshold).map((s) => s.signalType);
    const unaccepted = warm.filter((t) => !input.acceptedResidualRisk.includes(t));
    if (unaccepted.length > 0) {
      throw conflict("RESIDUAL_RISK_NOT_ACCEPTED", "A signal is still at or above its threshold; exit requires explicitly accepting that residual risk on the record.", { unaccepted });
    }
  }
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; its mode can no longer change.");
    const current = await getCurrentRiskModeAsync(tx, matterId);
    if (!current || current.mode !== "heightened") throw conflict("NOT_HEIGHTENED", "This matter is not in heightened-scrutiny mode; there is nothing to stabilise.");
    const review: StabilisationReviewRecord = {
      schema: "aletheia.stabilisation-review/v1",
      id: newId("stb"),
      modeRecordId: current.id,
      matterId,
      reviewerActorId: reviewer.id,
      signalValuesAtReview: signals,
      dispositions,
      judgement: input.judgement,
      reasons,
      acceptedResidualRisk: [...new Set(input.acceptedResidualRisk)].sort(),
      heldWorkDisposition: input.heldWorkDisposition,
      reviewedAt: now,
    };
    const sealedReview = sealRecord(review);
    await tx.run(
      "INSERT INTO matter_risk_stabilisation_reviews (id, mode_record_id, matter_id, reviewer_actor_id, judgement, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      review.id,
      current.id,
      matterId,
      reviewer.id,
      review.judgement,
      sealedReview.json,
      sealedReview.hash,
      now,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "matter.stabilisation_reviewed",
      actor: chainActor(actor),
      occurredAt: now,
      subjectHash: sealedReview.hash,
      payload: { reviewId: review.id, modeRecordId: current.id, judgement: review.judgement, recordHash: sealedReview.hash },
    });
    if (input.judgement === "not_stable") return { review: { ...review, recordHash: sealedReview.hash }, exited: false, modeRecord: null };
    const exitRecord: MatterRiskModeRecord = {
      schema: "aletheia.matter-risk-mode/v1",
      id: newId("mode"),
      matterId,
      tenantId: matter.tenant_id ?? "default",
      mode: "routine",
      enteredAt: now,
      entryBasis: {
        kind: "stabilisation_review",
        signals,
        enteredByActorId: reviewer.id,
        enteredByKind: "user",
        stabilisationReviewId: review.id,
      },
      modePolicyRef: current.modePolicyRef,
    };
    const sealedExit = sealRecord(exitRecord);
    await tx.run(
      "INSERT INTO matter_risk_mode_records (id, matter_id, tenant_id, mode, entry_basis_kind, entered_by_actor_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      exitRecord.id,
      matterId,
      exitRecord.tenantId,
      exitRecord.mode,
      exitRecord.entryBasis.kind,
      reviewer.id,
      sealedExit.json,
      sealedExit.hash,
      now,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "matter.risk_mode_exited",
      actor: chainActor(actor),
      occurredAt: now,
      subjectHash: sealedExit.hash,
      payload: { modeRecordId: exitRecord.id, stabilisationReviewId: review.id, recordHash: sealedExit.hash },
    });
    return { review: { ...review, recordHash: sealedReview.hash }, exited: true, modeRecord: { ...exitRecord, recordHash: sealedExit.hash } };
  });
}
