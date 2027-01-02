// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-028 — Constitution Amendment Lifecycle (domain ledger).
//
// The institution's rule-book changes rarely, and only by ratification.
// This module is the record machinery for that lifecycle:
//
//   ConstitutionalPatchProposal — a proposed clause change, carrying the
//     clause diff, its change reason, and its advisory origin. A proposal
//     has NO effect: it is inert until ratified. Where the proposal came
//     out of structured debate, the debate record (RFC-012's Advisory
//     Council Protocol record, built separately) is referenced by ID
//     only — this lifecycle never requires, reads, or embeds it.
//   HumanRatificationEvent — the signed-form record of an authorised
//     human's ratify/reject decision. This is the Human Ratification
//     Record whose home is the supervision record (RFC-039): RFC-039 has
//     no separate code surface in this tree, so ratification events are
//     kept here as the ledger's supervision-record section, each naming
//     its supervision record reference. No automated, stage, service, or
//     advisory identity can ratify: the actor kind must be a human user
//     holding a ratifier role, and a proposer cannot ratify their own
//     proposal. Ratification preserves advisory origin — it does not
//     convert an advisory origin into authority; the version records who
//     ratified, separately from where the proposal came from.
//   ConstitutionVersion — the Constitution Entry of RFC-028: written
//     exactly once, at ratification (canonization), and only then does
//     the new clause text take effect. Versions form an append-only,
//     immutable lineage per clause: a later ratified version supersedes
//     the earlier one (which stays fully readable forever), and a
//     rollback is recorded on the version itself — what fired, what was
//     restored, what could not be restored — never by deleting or
//     rewriting history. The effective version of a clause at any moment
//     is a pure function of its version chain.
//
// RFC-062 interface: the Rule Template Registry routes changes to
// templates of the rule_of_decision class "only via an RFC-028 record"
// and records the resulting Constitution Entry reference as the
// registration's adoption reference. `resolveRatifiedAmendment(entryId)`
// is that reference's resolution surface: given a ConstitutionVersion id
// it returns the citable amendment record (entry id, clause, version,
// ratification event, proposal), and null for anything that is not a
// ratified version — a proposal id never resolves.
//
// Scope of this build (honest subset): the lifecycle transitions and
// record invariants are enforced here as a pure domain ledger with
// hash-sealed records, following the versioned-record conventions of
// domain/policies.ts and domain/approvals.ts. Persistence in the store
// and the HTTP routes live in domain/constitution-store.ts (migration
// 027 / pg 033), which hydrates this ledger from sealed rows and appends
// each transition's delta; snapshotState()/fromState() below are the
// seam between the two. Proof Pack export (RFC-010) and offline-verifier
// replay of entry chains are NOT built; they remain RFC-028 rollout
// steps. Nothing here authorises any product action: this lifecycle
// sequences and records amendment of the rule-book itself, and
// ratification remains a human act.

import { recordHash, sealRecord } from "../crypto/hash.js";
import { AppError, badRequest, conflict, newId } from "../util.js";

/** Actor kinds that are NOT human. Only `kind: "user"` may commit or ratify. */
export interface ConstitutionActor {
  kind: "user" | "system" | "stage" | "advisor" | "service" | string;
  actorId: string;
  roles: string[];
}

/** Roles permitted to ratify a constitutional amendment. */
export const CONSTITUTION_RATIFIER_ROLES: readonly string[] = ["admin"];

export interface AdvisoryOrigin {
  /** Where the proposal came from. Preserved verbatim onto the version. */
  originKind: "human" | "advisory";
  originRef: string;
  /** RFC-012 debate record, referenced by ID only; never required. */
  debateRecordId: string | null;
}

export interface DissentEntry {
  actorRef: string;
  grounds: string;
}

export interface RollbackCondition {
  kind: "metric_threshold" | "harm_indicator" | "time_bound";
  detail: string;
}

export interface EmergencyWindow {
  shortened: boolean;
  authorisingPolicyRef: string | null;
  reason: string;
}

export type ProposalStatus =
  | "proposed"
  | "shadow_reviewed"
  | "committed"
  | "verified"
  | "canonized"
  | "rejected"
  | "rolled_back";

export interface ConstitutionalPatchProposal {
  schema: "aletheia.constitutional-patch-proposal/v1";
  id: string;
  tenantId: string;
  clauseId: string;
  /** Effective version this proposal would supersede (null: new clause). */
  baseVersion: number | null;
  proposedText: string;
  changeReason: string;
  proposedBy: string;
  advisoryOrigin: AdvisoryOrigin;
  emergencyWindow: EmergencyWindow | null;
  status: ProposalStatus;
  shadowReviewRef: string | null;
  commitRef: string | null;
  dissent: DissentEntry[];
  rollbackConditions: RollbackCondition[];
  verificationRef: string | null;
  verificationPassed: boolean | null;
  createdAt: string;
}

export interface HumanRatificationEvent {
  schema: "aletheia.human-ratification-event/v1";
  id: string;
  proposalId: string;
  tenantId: string;
  clauseId: string;
  decision: "ratify" | "reject";
  ratifierId: string;
  ratifierRolesAtDecision: string[];
  rationale: string;
  /** The supervision record (RFC-039) this event is recorded in. */
  supervisionRecordRef: string;
  /** Set on a ratify decision: the ConstitutionVersion it brought into effect. */
  constitutionVersionId: string | null;
  createdAt: string;
}

export interface RolledBackMarker {
  packet: string;
  conditionFired: string;
  restored: string[];
  notRestored: string[];
  rolledBackBy: string;
  rolledBackAt: string;
}

export interface ConstitutionVersion {
  schema: "aletheia.constitution-version/v1";
  /** The Constitution Entry id — the reference RFC-062 registrations cite. */
  id: string;
  tenantId: string;
  clauseId: string;
  version: number;
  priorVersion: number | null;
  lineageParent: string | null;
  text: string;
  textHash: string;
  changeReason: string;
  proposalId: string;
  ratificationEventId: string;
  commitRef: string;
  dissent: DissentEntry[];
  rollbackConditions: RollbackCondition[];
  verificationRef: string;
  advisoryOrigin: AdvisoryOrigin;
  ratifiedBy: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  rolledBack: RolledBackMarker | null;
}

/** The citable form of a ratified amendment, as consumed by RFC-062. */
export interface RatifiedAmendmentRef {
  entryId: string;
  clauseId: string;
  version: number;
  ratificationEventId: string;
  proposalId: string;
}

export interface ProposeInput {
  tenantId: string;
  clauseId: string;
  proposedText: string;
  changeReason: string;
  proposedBy: ConstitutionActor;
  advisoryOrigin: AdvisoryOrigin;
  emergencyWindow?: EmergencyWindow | null;
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) freeze(v);
    Object.freeze(value);
  }
  return value;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function requireHuman(actor: ConstitutionActor, what: string): void {
  if (actor.kind !== "user") {
    throw new AppError(403, "ACTOR_MUST_BE_HUMAN", `${what} requires an authorised human; an automated, stage, service, or advisory identity cannot perform it.`);
  }
}

function requireRatifier(actor: ConstitutionActor): void {
  if (actor.kind !== "user") {
    throw new AppError(403, "RATIFIER_MUST_BE_HUMAN", "Ratification requires an authorised human; an automated, stage, service, or advisory identity cannot ratify.");
  }
  if (!CONSTITUTION_RATIFIER_ROLES.some((r) => actor.roles.includes(r))) {
    throw new AppError(403, "RATIFIER_ROLE_REQUIRED", `Ratification requires one of these roles: ${CONSTITUTION_RATIFIER_ROLES.join(", ")}.`);
  }
}

/** A rollback condition is evaluable only if it names a measurable bound. */
function checkRollbackConditionsEvaluable(conditions: RollbackCondition[]): void {
  for (const c of conditions) {
    if (!/\d/.test(c.detail)) {
      const err = badRequest(
        "ROLLBACK_CONDITION_NOT_EVALUABLE",
        `Rollback condition (${c.kind}) names no metric, indicator value, or time bound: "${c.detail}". A condition that cannot be checked cannot fire.`,
      );
      throw err;
    }
  }
}

/** The ledger's full state, as plain records — the persistence seam used
 * by domain/constitution-store.ts. Versions appear in their CURRENT state
 * (a superseded or rolled-back version carries its effectiveTo / marker);
 * the store layer is responsible for keeping the as-ratified form. */
export interface ConstitutionLedgerState {
  proposals: ConstitutionalPatchProposal[];
  versions: ConstitutionVersion[];
  ratifications: HumanRatificationEvent[];
  sealedVersions: Record<string, { json: string; hash: string }>;
}

export class ConstitutionLedger {
  private proposals = new Map<string, ConstitutionalPatchProposal>();
  private versions: ConstitutionVersion[] = [];
  private ratifications: HumanRatificationEvent[] = [];
  private sealedVersions = new Map<string, { json: string; hash: string }>();

  /** Deep-cloned snapshot of the whole ledger state (unfrozen copies). */
  snapshotState(): ConstitutionLedgerState {
    return {
      proposals: [...this.proposals.values()].map((p) => clone(p)),
      versions: this.versions.map((v) => clone(v)),
      ratifications: this.ratifications.map((e) => clone(e)),
      sealedVersions: Object.fromEntries([...this.sealedVersions.entries()].map(([k, v]) => [k, { ...v }])),
    };
  }

  /** Rebuild a ledger from a snapshot produced by snapshotState(). */
  static fromState(state: ConstitutionLedgerState): ConstitutionLedger {
    const ledger = new ConstitutionLedger();
    for (const p of state.proposals) ledger.proposals.set(p.id, clone(p));
    ledger.versions = state.versions.map((v) => clone(v));
    ledger.ratifications = state.ratifications.map((e) => clone(e));
    ledger.sealedVersions = new Map(Object.entries(state.sealedVersions).map(([k, v]) => [k, { ...v }]));
    return ledger;
  }

  /** All proposals for a tenant, newest first — the console's list view. */
  listProposals(tenantId: string): ConstitutionalPatchProposal[] {
    return [...this.proposals.values()]
      .filter((p) => p.tenantId === tenantId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1))
      .map((p) => freeze(clone(p)));
  }

  propose(input: ProposeInput, now: string): ConstitutionalPatchProposal {
    if (!input.proposedText.trim()) throw badRequest("PROPOSED_TEXT_REQUIRED", "A proposal must carry the proposed clause text.");
    if (!input.changeReason.trim()) throw badRequest("CHANGE_REASON_REQUIRED", "A proposal must state its change reason.");
    if (input.emergencyWindow?.shortened && !input.emergencyWindow.authorisingPolicyRef) {
      throw badRequest(
        "EMERGENCY_POLICY_REQUIRED",
        "A shortened observation window is permitted only where a signed, versioned governance policy pre-authorises it for this clause class; the shortening, the authorising policy, and the reason must be recorded.",
      );
    }
    const current = this.effectiveVersion(input.tenantId, input.clauseId, now);
    const proposal: ConstitutionalPatchProposal = {
      schema: "aletheia.constitutional-patch-proposal/v1",
      id: newId("CPP"),
      tenantId: input.tenantId,
      clauseId: input.clauseId,
      baseVersion: current ? current.version : null,
      proposedText: input.proposedText,
      changeReason: input.changeReason,
      proposedBy: input.proposedBy.actorId,
      advisoryOrigin: clone(input.advisoryOrigin),
      emergencyWindow: input.emergencyWindow ? clone(input.emergencyWindow) : null,
      status: "proposed",
      shadowReviewRef: null,
      commitRef: null,
      dissent: [],
      rollbackConditions: [],
      verificationRef: null,
      verificationPassed: null,
      createdAt: now,
    };
    this.proposals.set(proposal.id, proposal);
    return freeze(clone(proposal));
  }

  getProposal(proposalId: string): ConstitutionalPatchProposal | null {
    const p = this.proposals.get(proposalId);
    return p ? freeze(clone(p)) : null;
  }

  recordShadowReview(proposalId: string, input: { reviewRef: string; reviewer: ConstitutionActor }, now: string): ConstitutionalPatchProposal {
    void now;
    const p = this.mustGetProposal(proposalId);
    if (p.status !== "proposed") throw conflict("INVALID_TRANSITION", `Shadow review can only follow proposal; this proposal is ${p.status}.`);
    if (!input.reviewRef.trim()) throw badRequest("SHADOW_REVIEW_REF_REQUIRED", "Shadow review must cite its review record.");
    p.shadowReviewRef = input.reviewRef;
    p.status = "shadow_reviewed";
    return freeze(clone(p));
  }

  commit(
    proposalId: string,
    input: { actor: ConstitutionActor; commitRef: string; dissent: DissentEntry[]; rollbackConditions: RollbackCondition[] },
    now: string,
  ): ConstitutionalPatchProposal {
    void now;
    const p = this.mustGetProposal(proposalId);
    if (!p.shadowReviewRef) throw conflict("SHADOW_REVIEW_REQUIRED", "An amendment must complete shadow review before it can be committed.");
    if (p.status !== "shadow_reviewed") throw conflict("INVALID_TRANSITION", `Commit can only follow shadow review; this proposal is ${p.status}.`);
    requireHuman(input.actor, "A human Commit (RFC-012)");
    if (input.rollbackConditions.length === 0) {
      throw badRequest("ROLLBACK_CONDITIONS_REQUIRED", "A Commit for an amendment that records no rollback condition is incomplete and invalid.");
    }
    // Dissent and rollback conditions are stored on the proposal record
    // itself at Commit, and copied byte-identically onto the version at
    // ratification.
    p.dissent = clone(input.dissent);
    p.rollbackConditions = clone(input.rollbackConditions);
    p.commitRef = input.commitRef;
    p.status = "committed";
    return freeze(clone(p));
  }

  recordVerification(proposalId: string, input: { verificationRef: string; passed: boolean }, now: string): ConstitutionalPatchProposal {
    void now;
    const p = this.mustGetProposal(proposalId);
    if (!p.commitRef) throw conflict("COMMIT_REQUIRED", "Verification follows the human Commit; this proposal has none.");
    if (p.status !== "committed") throw conflict("INVALID_TRANSITION", `Verification can only follow commit; this proposal is ${p.status}.`);
    // Pre-canonization gate check (RFC-028): rollback conditions recorded
    // at Commit are checked for evaluability before a passing comparison
    // can be recorded — a condition naming no metric, indicator, or bound
    // can never objectively fire.
    checkRollbackConditionsEvaluable(p.rollbackConditions);
    p.verificationRef = input.verificationRef;
    p.verificationPassed = input.passed;
    p.status = "verified";
    return freeze(clone(p));
  }

  recordRatificationDecision(
    proposalId: string,
    input: { actor: ConstitutionActor; decision: "reject"; rationale: string },
    now: string,
  ): HumanRatificationEvent {
    const p = this.mustGetProposal(proposalId);
    if (p.status === "canonized" || p.status === "rejected") {
      throw conflict("INVALID_TRANSITION", `A ratification decision can only be recorded for a proposal that has not been decided; this proposal is ${p.status}.`);
    }
    requireRatifier(input.actor);
    if (input.actor.actorId === p.proposedBy) {
      const err = conflict("SELF_RATIFICATION_NOT_PERMITTED", "You proposed this amendment, so you cannot ratify or reject it.");
      throw err;
    }
    const event = this.buildRatificationEvent(p, input.actor, "reject", input.rationale, null, now);
    this.ratifications.push(event);
    p.status = "rejected";
    return freeze(clone(event));
  }

  ratify(
    proposalId: string,
    input: { actor: ConstitutionActor; rationale: string },
    now: string,
  ): { ratification: HumanRatificationEvent; version: ConstitutionVersion } {
    const p = this.mustGetProposal(proposalId);
    if (p.status === "canonized" || p.status === "rejected") {
      throw conflict("INVALID_TRANSITION", `Ratification can only be recorded for a proposal that has not been decided; this proposal is ${p.status}.`);
    }
    requireRatifier(input.actor);
    if (input.actor.actorId === p.proposedBy) {
      throw conflict("SELF_RATIFICATION_NOT_PERMITTED", "You proposed this amendment, so you cannot ratify it.");
    }
    // The canonization precondition, enforced mechanically, each ground
    // separately (RFC-028 Tests & conformance).
    if (!p.shadowReviewRef) throw conflict("SHADOW_REVIEW_REQUIRED", "Canonization requires a completed shadow review.");
    if (!p.commitRef) throw conflict("COMMIT_REQUIRED", "Canonization requires a valid human Commit, with dissent and rollback conditions recorded.");
    if (p.rollbackConditions.length === 0) throw badRequest("ROLLBACK_CONDITIONS_REQUIRED", "Canonization requires rollback conditions recorded at Commit.");
    checkRollbackConditionsEvaluable(p.rollbackConditions);
    if (!p.verificationRef || p.verificationPassed !== true) {
      throw conflict("VERIFICATION_REQUIRED", "Canonization requires a passing forecast-vs-realized verification comparison for the amendment's window.");
    }
    const prior = this.effectiveVersion(p.tenantId, p.clauseId, now);
    const versionNumber = (prior ? prior.version : (p.baseVersion ?? 0)) + 1;
    const event = this.buildRatificationEvent(p, input.actor, "ratify", input.rationale, null, now);
    const version: ConstitutionVersion = {
      schema: "aletheia.constitution-version/v1",
      id: newId("CE"),
      tenantId: p.tenantId,
      clauseId: p.clauseId,
      version: versionNumber,
      priorVersion: prior ? prior.version : null,
      lineageParent: prior ? prior.id : null,
      text: p.proposedText,
      textHash: `sha256:${recordHash(p.proposedText)}`,
      changeReason: p.changeReason,
      proposalId: p.id,
      ratificationEventId: event.id,
      commitRef: p.commitRef,
      dissent: clone(p.dissent),
      rollbackConditions: clone(p.rollbackConditions),
      verificationRef: p.verificationRef,
      advisoryOrigin: clone(p.advisoryOrigin),
      ratifiedBy: input.actor.actorId,
      effectiveFrom: now,
      effectiveTo: null,
      rolledBack: null,
    };
    event.constitutionVersionId = version.id;
    if (prior) {
      const storedPrior = this.versions.find((v) => v.id === prior.id);
      if (storedPrior && storedPrior.effectiveTo === null) storedPrior.effectiveTo = now;
    }
    this.versions.push(version);
    this.sealedVersions.set(version.id, sealRecord(clone(version)));
    this.ratifications.push(event);
    p.status = "canonized";
    return { ratification: freeze(clone(event)), version: freeze(clone(version)) };
  }

  rollback(
    versionId: string,
    input: { actor: ConstitutionActor; conditionFired: string; restored: string[]; notRestored: string[] },
    now: string,
  ): ConstitutionVersion {
    requireRatifier(input.actor);
    const stored = this.versions.find((v) => v.id === versionId);
    if (!stored) throw badRequest("VERSION_NOT_FOUND", "No such ConstitutionVersion.");
    if (stored.rolledBack) throw conflict("ALREADY_ROLLED_BACK", "This version has already been rolled back; the marker is append-only.");
    stored.rolledBack = {
      packet: newId("PKT"),
      conditionFired: input.conditionFired,
      restored: [...input.restored],
      notRestored: [...input.notRestored],
      rolledBackBy: input.actor.actorId,
      rolledBackAt: now,
    };
    stored.effectiveTo = now;
    const p = this.proposals.get(stored.proposalId);
    if (p && p.status === "canonized") p.status = "rolled_back";
    return freeze(clone(stored));
  }

  /** Append-only lineage for a clause, oldest first. Entries are never deleted. */
  history(tenantId: string, clauseId: string): ConstitutionVersion[] {
    return this.versions
      .filter((v) => v.tenantId === tenantId && v.clauseId === clauseId)
      .sort((a, b) => a.version - b.version)
      .map((v) => freeze(clone(v)));
  }

  /**
   * The effective version of a clause at `at` (default: the latest state
   * of the chain). A pure function of the entry chain: walk versions in
   * order; a version is in effect from its ratification until a later
   * version supersedes it or its own rollback takes effect, in which
   * case the restored prior version is effective again.
   */
  effectiveVersion(tenantId: string, clauseId: string, at?: string): ConstitutionVersion | null {
    const chain = this.versions
      .filter((v) => v.tenantId === tenantId && v.clauseId === clauseId)
      .sort((a, b) => a.version - b.version);
    let effective: ConstitutionVersion | null = null;
    for (const v of chain) {
      if (at !== undefined && v.effectiveFrom > at) continue;
      if (v.rolledBack && (at === undefined || v.rolledBack.rolledBackAt <= at)) {
        // Rolled back: the restored prior version (the current effective
        // candidate before this one) stands again.
        continue;
      }
      effective = v;
    }
    if (at !== undefined && effective && effective.rolledBack && effective.rolledBack.rolledBackAt <= at) return null;
    return effective ? freeze(clone(effective)) : null;
  }

  /** The sealed record as written at canonization, for integrity checks. */
  storedVersion(versionId: string): { json: string; hash: string } | null {
    return this.sealedVersions.get(versionId) ?? null;
  }

  /** All Human Ratification Events for a proposal — its supervision-record section. */
  ratificationEvents(proposalId: string): HumanRatificationEvent[] {
    return this.ratifications.filter((e) => e.proposalId === proposalId).map((e) => freeze(clone(e)));
  }

  /**
   * RFC-062 interface: resolve a citable ratified-amendment reference.
   * Only a ConstitutionVersion id resolves; proposal ids and unknown ids
   * return null, so a template registry can never cite an unratified
   * proposal as an adoption record.
   */
  resolveRatifiedAmendment(entryId: string): RatifiedAmendmentRef | null {
    const v = this.versions.find((x) => x.id === entryId);
    if (!v) return null;
    return {
      entryId: v.id,
      clauseId: v.clauseId,
      version: v.version,
      ratificationEventId: v.ratificationEventId,
      proposalId: v.proposalId,
    };
  }

  private mustGetProposal(proposalId: string): ConstitutionalPatchProposal {
    const p = this.proposals.get(proposalId);
    if (!p) throw badRequest("PROPOSAL_NOT_FOUND", "No such ConstitutionalPatchProposal.");
    return p;
  }

  private buildRatificationEvent(
    p: ConstitutionalPatchProposal,
    actor: ConstitutionActor,
    decision: "ratify" | "reject",
    rationale: string,
    versionId: string | null,
    now: string,
  ): HumanRatificationEvent {
    return {
      schema: "aletheia.human-ratification-event/v1",
      id: newId("HRE"),
      proposalId: p.id,
      tenantId: p.tenantId,
      clauseId: p.clauseId,
      decision,
      ratifierId: actor.actorId,
      ratifierRolesAtDecision: [...actor.roles].sort(),
      rationale,
      supervisionRecordRef: `SUPREC_${p.id}`,
      constitutionVersionId: versionId,
      createdAt: now,
    };
  }
}
