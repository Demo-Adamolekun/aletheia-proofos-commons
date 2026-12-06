// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Minimum Sufficient Action Proposals for Advisory Output (RFC-077):
// instead of open-ended advice, the advisor proposes the smallest next
// action that stays within authority, evidence, and consent — naming
// what it needs, what it deliberately does not do, and what it is
// blocked by. A human accepts or rejects the proposal; the decisions
// are append-only records with reasons.
//
// A proposal is advisory only. No proposal, accepted or not, authorizes
// a release, satisfies an approval or consent requirement, or is read
// by the release gate. A proposal that names a gate-governed action
// (one of the closed ActionType sends) as its action is invalid at
// write time and is refused. A proposal whose evidence basis is empty
// carries the derived label "unsupported"; it cannot be accepted unless
// the accepting human's decision record explicitly overrides the label.

import type { Store } from "../db/store.js";
import { newId } from "../util.js";
import { ACTION_TYPE_VALUES, type ActionType } from "../advisor/types.js";

export type ProposalStatus = "proposed" | "accepted" | "rejected" | "superseded";
export type ProposalDecisionKind = "accepted" | "rejected" | "superseded";
export type SupportLabel = "supported" | "unsupported";

export const PROPOSAL_DECISIONS: readonly ProposalDecisionKind[] = ["accepted", "rejected", "superseded"];

export interface ActionProposal {
  proposalId: string;
  tenantId: string;
  matterId: string;
  proposedAction: string;
  purpose: string;
  requiredArtifacts: string[];
  requiredApprovals: string[];
  consentBasis: string;
  evidenceBasis: string[];
  blockedUntil: string[];
  expectedBenefit: string;
  risksReduced: string[];
  risksIntroduced: string[];
  actionType: ActionType | null;
  supportLabel: SupportLabel;
  status: ProposalStatus;
  createdBy: string;
  createdAt: string;
  decidedBy: string | null;
  decisionRef: string | null;
}

export interface ProposalDecision {
  decisionId: string;
  proposalId: string;
  tenantId: string;
  decision: ProposalDecisionKind;
  decidedBy: string;
  reason: string;
  overridesUnsupported: boolean;
  decidedAt: string;
}

export class ActionProposalError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ActionProposalError";
    this.code = code;
  }
}

/** The support label is derived, never stored: an empty evidence basis is "unsupported". */
export function supportLabelFor(evidenceBasis: readonly string[]): SupportLabel {
  return evidenceBasis.length === 0 ? "unsupported" : "supported";
}

export interface CreateProposalInput {
  proposedAction: string;
  purpose: string;
  requiredArtifacts: string[];
  requiredApprovals: string[];
  consentBasis: string;
  evidenceBasis: string[];
  blockedUntil: string[];
  expectedBenefit: string;
  risksReduced: string[];
  risksIntroduced: string[];
  actionType: ActionType | null;
}

/**
 * The pure creation check. Returns the refusal code for an invalid
 * proposal, or null when the proposal may be written. The governing
 * rule: a proposal may never name a gate-governed send as its action —
 * the closed ActionType set is exactly the set of actions the release
 * gate governs, so naming one is a category error, refused at write
 * time rather than merely warned about.
 */
export function checkProposalCreation(input: CreateProposalInput): string | null {
  if (input.actionType !== null) {
    if (!(ACTION_TYPE_VALUES as readonly string[]).includes(input.actionType)) return "PROPOSAL_ACTION_TYPE_INVALID";
    return "PROPOSAL_NAMES_GOVERNED_ACTION";
  }
  return null;
}

export interface DecideProposalInput {
  decision: ProposalDecisionKind;
  reason: string;
  overrideUnsupported: boolean;
}

/**
 * The pure decision check, ordered: an undecided proposal is required
 * before the unsupported-override rule is reached, so a refusal always
 * names the strongest reason.
 */
export function checkProposalDecision(
  proposal: Pick<ActionProposal, "status" | "supportLabel">,
  input: DecideProposalInput,
): string | null {
  if (proposal.status !== "proposed") return "PROPOSAL_ALREADY_DECIDED";
  if (input.decision === "accepted" && proposal.supportLabel === "unsupported" && !input.overrideUnsupported) {
    return "PROPOSAL_UNSUPPORTED_OVERRIDE_REQUIRED";
  }
  return null;
}

const MAX_TEXT = 5000;
const MAX_LIST = 50;
const MAX_ITEM = 500;

function checkText(field: string, value: string): void {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > MAX_TEXT) {
    throw new ActionProposalError("PROPOSAL_FIELD_INVALID", `Proposal field ${field} must be a non-empty string of at most ${MAX_TEXT} characters.`);
  }
}

function checkList(field: string, value: string[]): void {
  if (!Array.isArray(value) || value.length > MAX_LIST || value.some((x) => typeof x !== "string" || x.trim().length === 0 || x.length > MAX_ITEM)) {
    throw new ActionProposalError("PROPOSAL_FIELD_INVALID", `Proposal field ${field} must be a list of at most ${MAX_LIST} non-empty strings of at most ${MAX_ITEM} characters.`);
  }
}

interface ProposalRow {
  id: string;
  tenantId: string;
  matterId: string;
  proposedAction: string;
  purpose: string;
  requiredArtifacts: string;
  requiredApprovals: string;
  consentBasis: string;
  evidenceBasis: string;
  blockedUntil: string;
  expectedBenefit: string;
  risksReduced: string;
  risksIntroduced: string;
  actionType: string | null;
  status: string;
  createdBy: string;
  createdAt: string;
}

// Column aliases in this module's SELECTs are double-quoted on purpose:
// PostgreSQL folds unquoted identifiers to lowercase, so AS tenantId
// returns the key "tenantid" and every camelCase field reads back
// undefined (SQLite preserves the case, which hid this until PG).
const PROPOSAL_COLUMNS =
  "id, tenant_id AS \"tenantId\", matter_id AS \"matterId\", proposed_action AS \"proposedAction\", purpose, required_artifacts AS \"requiredArtifacts\", required_approvals AS \"requiredApprovals\", consent_basis AS \"consentBasis\", evidence_basis AS \"evidenceBasis\", blocked_until AS \"blockedUntil\", expected_benefit AS \"expectedBenefit\", risks_reduced AS \"risksReduced\", risks_introduced AS \"risksIntroduced\", action_type AS \"actionType\", status, created_by AS \"createdBy\", created_at AS \"createdAt\"";

function parseStringList(proposalId: string, field: string, raw: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ActionProposalError("PROPOSAL_RECORD_CORRUPT", `Stored action proposal ${proposalId} has an unparseable ${field}.`);
  }
  if (!Array.isArray(value) || value.some((x) => typeof x !== "string")) {
    throw new ActionProposalError("PROPOSAL_RECORD_CORRUPT", `Stored action proposal ${proposalId} has a malformed ${field}.`);
  }
  return value as string[];
}

async function latestDecision(store: Store, tenantId: string, proposalId: string): Promise<ProposalDecision | null> {
  const row = await store.get<{
    id: string;
    proposalId: string;
    tenantId: string;
    decision: string;
    decidedBy: string;
    reason: string;
    overridesUnsupported: number;
    decidedAt: string;
  }>(
    "SELECT id, proposal_id AS \"proposalId\", tenant_id AS \"tenantId\", decision, decided_by AS \"decidedBy\", reason, overrides_unsupported AS \"overridesUnsupported\", decided_at AS \"decidedAt\" FROM action_proposal_decisions WHERE tenant_id = ? AND proposal_id = ? ORDER BY decided_at DESC, id DESC LIMIT 1",
    tenantId,
    proposalId,
  );
  if (!row) return null;
  return {
    decisionId: row.id,
    proposalId: row.proposalId,
    tenantId: row.tenantId,
    decision: row.decision as ProposalDecisionKind,
    decidedBy: row.decidedBy,
    reason: row.reason,
    overridesUnsupported: row.overridesUnsupported === 1,
    decidedAt: row.decidedAt,
  };
}

async function toProposal(store: Store, row: ProposalRow): Promise<ActionProposal> {
  const evidenceBasis = parseStringList(row.id, "evidence basis", row.evidenceBasis);
  const decision = row.status === "proposed" ? null : await latestDecision(store, row.tenantId, row.id);
  return {
    proposalId: row.id,
    tenantId: row.tenantId,
    matterId: row.matterId,
    proposedAction: row.proposedAction,
    purpose: row.purpose,
    requiredArtifacts: parseStringList(row.id, "required artifacts", row.requiredArtifacts),
    requiredApprovals: parseStringList(row.id, "required approvals", row.requiredApprovals),
    consentBasis: row.consentBasis,
    evidenceBasis,
    blockedUntil: parseStringList(row.id, "blocked-until list", row.blockedUntil),
    expectedBenefit: row.expectedBenefit,
    risksReduced: parseStringList(row.id, "risks reduced", row.risksReduced),
    risksIntroduced: parseStringList(row.id, "risks introduced", row.risksIntroduced),
    actionType: row.actionType as ActionType | null,
    supportLabel: supportLabelFor(evidenceBasis),
    status: row.status as ProposalStatus,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    decidedBy: decision?.decidedBy ?? null,
    decisionRef: decision?.decisionId ?? null,
  };
}

export interface CreateActionProposalInput extends CreateProposalInput {
  tenantId: string;
  matterId: string;
  createdBy: string;
  nowIso: string;
}

/** Create a proposal on a matter. Every validation failure is a refusal — there is no partial proposal. */
export async function createActionProposal(store: Store, input: CreateActionProposalInput): Promise<ActionProposal> {
  checkText("proposedAction", input.proposedAction);
  checkText("purpose", input.purpose);
  checkText("consentBasis", input.consentBasis);
  checkText("expectedBenefit", input.expectedBenefit);
  checkList("requiredArtifacts", input.requiredArtifacts);
  checkList("requiredApprovals", input.requiredApprovals);
  checkList("evidenceBasis", input.evidenceBasis);
  checkList("blockedUntil", input.blockedUntil);
  checkList("risksReduced", input.risksReduced);
  checkList("risksIntroduced", input.risksIntroduced);
  const refusal = checkProposalCreation(input);
  if (refusal === "PROPOSAL_ACTION_TYPE_INVALID") {
    throw new ActionProposalError(refusal, "actionType must be null for a proposal; a named action type is always a gate-governed send.");
  }
  if (refusal === "PROPOSAL_NAMES_GOVERNED_ACTION") {
    throw new ActionProposalError(
      refusal,
      "A proposal may never name a release or any gate-governed send as its action. Propose the smallest preparatory step instead.",
    );
  }
  const matter = await store.get<{ id: string }>("SELECT id FROM matters WHERE id = ? AND tenant_id = ?", input.matterId, input.tenantId);
  if (!matter) {
    throw new ActionProposalError("PROPOSAL_MATTER_NOT_FOUND", "The matter does not exist in that institution; a proposal cannot be recorded against it.");
  }
  const proposalId = newId("proposal");
  await store.run(
    "INSERT INTO action_proposals (id, tenant_id, matter_id, proposed_action, purpose, required_artifacts, required_approvals, consent_basis, evidence_basis, blocked_until, expected_benefit, risks_reduced, risks_introduced, action_type, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?)",
    proposalId,
    input.tenantId,
    input.matterId,
    input.proposedAction,
    input.purpose,
    JSON.stringify(input.requiredArtifacts),
    JSON.stringify(input.requiredApprovals),
    input.consentBasis,
    JSON.stringify(input.evidenceBasis),
    JSON.stringify(input.blockedUntil),
    input.expectedBenefit,
    JSON.stringify(input.risksReduced),
    JSON.stringify(input.risksIntroduced),
    input.actionType,
    input.createdBy,
    input.nowIso,
  );
  const proposal = await getActionProposal(store, input.tenantId, proposalId);
  if (!proposal) throw new ActionProposalError("PROPOSAL_RECORD_CORRUPT", "The proposal was written but could not be read back.");
  return proposal;
}

export async function getActionProposal(store: Store, tenantId: string, proposalId: string): Promise<ActionProposal | null> {
  const row = await store.get<ProposalRow>(`SELECT ${PROPOSAL_COLUMNS} FROM action_proposals WHERE tenant_id = ? AND id = ?`, tenantId, proposalId);
  return row ? toProposal(store, row) : null;
}

export async function listActionProposals(store: Store, tenantId: string, matterId: string): Promise<ActionProposal[]> {
  const rows = await store.all<ProposalRow>(
    `SELECT ${PROPOSAL_COLUMNS} FROM action_proposals WHERE tenant_id = ? AND matter_id = ? ORDER BY created_at DESC, id DESC`,
    tenantId,
    matterId,
  );
  const out: ActionProposal[] = [];
  for (const row of rows) out.push(await toProposal(store, row));
  return out;
}

export interface DecideActionProposalInput extends DecideProposalInput {
  tenantId: string;
  proposalId: string;
  decidedBy: string;
  nowIso: string;
}

/**
 * Record a human decision on a proposal. The decision is an append-only
 * record with a reason; the proposal's status moves exactly once, from
 * "proposed" to the decided state. Accepting an unsupported proposal
 * requires the decision to record an explicit override of the label —
 * the label itself is never edited.
 */
export async function decideActionProposal(store: Store, input: DecideActionProposalInput): Promise<{ proposal: ActionProposal; decision: ProposalDecision }> {
  if (!(PROPOSAL_DECISIONS as readonly string[]).includes(input.decision)) {
    throw new ActionProposalError("PROPOSAL_DECISION_INVALID", `decision must be one of: ${PROPOSAL_DECISIONS.join(", ")}.`);
  }
  if (typeof input.reason !== "string" || input.reason.trim().length === 0 || input.reason.length > MAX_TEXT) {
    throw new ActionProposalError("PROPOSAL_DECISION_REASON_REQUIRED", "A decision on a proposal must record its reason.");
  }
  const existing = await getActionProposal(store, input.tenantId, input.proposalId);
  if (!existing) {
    throw new ActionProposalError("PROPOSAL_NOT_FOUND", "No such action proposal in that institution.");
  }
  const refusal = checkProposalDecision(existing, input);
  if (refusal === "PROPOSAL_ALREADY_DECIDED") {
    throw new ActionProposalError(refusal, `The proposal has already been decided (${existing.status}); a decision is recorded once and is not edited.`);
  }
  if (refusal === "PROPOSAL_UNSUPPORTED_OVERRIDE_REQUIRED") {
    throw new ActionProposalError(
      refusal,
      "This proposal's evidence basis is empty, so it is labelled unsupported. Accepting it requires the decision to record an explicit override of that label.",
    );
  }
  const decision: ProposalDecision = {
    decisionId: newId("decision"),
    proposalId: input.proposalId,
    tenantId: input.tenantId,
    decision: input.decision,
    decidedBy: input.decidedBy,
    reason: input.reason,
    overridesUnsupported: input.decision === "accepted" && existing.supportLabel === "unsupported" ? input.overrideUnsupported : false,
    decidedAt: input.nowIso,
  };
  await store.run(
    "INSERT INTO action_proposal_decisions (id, proposal_id, tenant_id, decision, decided_by, reason, overrides_unsupported, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    decision.decisionId,
    decision.proposalId,
    decision.tenantId,
    decision.decision,
    decision.decidedBy,
    decision.reason,
    decision.overridesUnsupported ? 1 : 0,
    decision.decidedAt,
  );
  await store.run(
    "UPDATE action_proposals SET status = ? WHERE tenant_id = ? AND id = ? AND status = 'proposed'",
    input.decision,
    input.tenantId,
    input.proposalId,
  );
  const proposal = await getActionProposal(store, input.tenantId, input.proposalId);
  if (!proposal) throw new ActionProposalError("PROPOSAL_RECORD_CORRUPT", "The decision was written but the proposal could not be read back.");
  return { proposal, decision };
}

export async function listProposalDecisions(store: Store, tenantId: string, proposalId: string): Promise<ProposalDecision[]> {
  const rows = await store.all<{
    id: string;
    proposalId: string;
    tenantId: string;
    decision: string;
    decidedBy: string;
    reason: string;
    overridesUnsupported: number;
    decidedAt: string;
  }>(
    "SELECT id, proposal_id AS \"proposalId\", tenant_id AS \"tenantId\", decision, decided_by AS \"decidedBy\", reason, overrides_unsupported AS \"overridesUnsupported\", decided_at AS \"decidedAt\" FROM action_proposal_decisions WHERE tenant_id = ? AND proposal_id = ? ORDER BY decided_at, id",
    tenantId,
    proposalId,
  );
  return rows.map((r) => ({
    decisionId: r.id,
    proposalId: r.proposalId,
    tenantId: r.tenantId,
    decision: r.decision as ProposalDecisionKind,
    decidedBy: r.decidedBy,
    reason: r.reason,
    overridesUnsupported: r.overridesUnsupported === 1,
    decidedAt: r.decidedAt,
  }));
}
