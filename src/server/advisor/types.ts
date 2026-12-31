// Aletheia AI advisory layer.
//
// An advisor produces a *recommendation*: text for a human to read and, optionally, a draft action
// a caseworker may adopt. An advisor cannot create an action, approve anything, or influence the
// release gate. Its output is untrusted input: schema-checked, length-limited and stored as an
// immutable record marked advisoryOnly.

import type { MatterCategory } from "../domain/matters.js";

export type ActionType = "send_client_notice" | "release_records_to_third_party" | "submit_agency_filing";
export type RecipientKind = "client" | "third_party" | "agency";

export interface AdvisorMatter {
  reference: string;
  title: string;
  category: MatterCategory;
  clientName: string;
  description: string;
}

export interface AdvisorOutput {
  summary: string;
  rationale: string;
  proposedActionType: ActionType | null;
  proposedRecipientKind: RecipientKind | null;
  draftContent: string | null;
  risks: string[];
}

export interface AdvisorSource {
  kind: "template" | "anthropic" | "human";
  name: string;
  version: string;
  isAiModel: boolean;
  model: string | null;
  providerRequestId: string | null;
  /**
   * Per-call cost accounting (CN-AI, AI_CONSOLIDATION.md §3): the
   * provider's own token usage for the call that produced this
   * record, recorded on the record's provenance. Token counts are
   * the provider's accounting; no price is recorded, because prices
   * change and a recorded price would go stale on the record.
   * Absent when the substrate reports no usage (the deterministic
   * template advisor, human entry, and records written before this
   * field existed).
   */
  usage?: { inputTokens: number; outputTokens: number } | null;
}

/**
 * Coarse availability of an advisor's upstream, for operator surfaces
 * (the /api/health advisor field). Deliberately a small closed set: it
 * tells an operator which class of problem to look for — a rejected
 * credential, an unreachable upstream, or another upstream failure —
 * and never carries the credential, a header, or upstream response
 * detail. "not_configured" is not a value here; it is the health
 * route's statement when no advisor with a check is configured.
 */
export type AdvisorAvailability = "ok" | "auth_failed" | "unreachable" | "error";

export interface Advisor {
  readonly id: "template" | "anthropic";
  readonly label: string;
  readonly isAiModel: boolean;
  recommend(matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }>;
  /**
   * Probe the upstream without producing a recommendation, so an
   * expired or replaced credential is visible on the health surface
   * before a user hits a failed recommendation. Optional: only
   * advisors backed by an external credential implement it (the
   * deterministic template advisor has no upstream to probe).
   * Implementations never throw and never log credential material.
   */
  checkAvailability?(): Promise<AdvisorAvailability>;
}

export const ACTION_TYPE_VALUES: readonly ActionType[] = ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"];
export const RECIPIENT_KIND_VALUES: readonly RecipientKind[] = ["client", "third_party", "agency"];

// ---------------------------------------------------------------------------
// RFC-073 typed advisory roles.
//
// A role is a contract: a defined input view over the recorded input
// snapshot, and a closed output shape of *analyses* — findings, cited
// record references, risks, objections. A role output has no field that
// can express approval, authorization, consent, or clearance, and the
// validator below refuses any such field rather than dropping it: an
// output that tries to carry one is rejected whole, and the rejection
// is the record. Role outputs are advisory only, exactly like advisor
// output: they cannot create an action, approve anything, or influence
// the release gate.
// ---------------------------------------------------------------------------

/** The six RFC-073 role keys, in orchestration order. Public names live in roles.ts. */
export type AdvisoryRoleKey = "sensor" | "simulator" | "rule_keeper" | "legibility" | "adversarial_critic" | "consequence_checker";

export const ADVISORY_ROLE_KEYS: readonly AdvisoryRoleKey[] = ["sensor", "simulator", "rule_keeper", "legibility", "adversarial_critic", "consequence_checker"];

export type RoleFindingKind = "observation" | "risk" | "objection" | "path_critique";
export const ROLE_FINDING_KINDS: readonly RoleFindingKind[] = ["observation", "risk", "objection", "path_critique"];

/** A role's position on the candidate path, stated in words. Never a score, never a vote weight. */
export type RoleStance = "supports" | "concerns" | "objects" | "neutral";
export const ROLE_STANCES: readonly RoleStance[] = ["supports", "concerns", "objects", "neutral"];

export interface RoleFinding {
  kind: RoleFindingKind;
  statement: string;
  /** References to records the finding rests on (record ids and hashes). Records, not per-claim citations (RFC-072). */
  recordRefs: string[];
}

export interface RoleOutput {
  roleKey: AdvisoryRoleKey;
  stance: RoleStance;
  findings: RoleFinding[];
}

/** Validate an advisor source (provenance) record field by field. A contribution cannot be constructed without one. */
export function checkAdvisorSource(value: unknown): AdvisorSource {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("advisor source must be an object");
  const v = value as Record<string, unknown>;
  const allowed = ["kind", "name", "version", "isAiModel", "model", "providerRequestId", "usage"];
  for (const key of Object.keys(v)) if (!allowed.includes(key)) throw new Error(`advisor source has unexpected field ${key}`);
  if (v["kind"] !== "template" && v["kind"] !== "anthropic" && v["kind"] !== "human") throw new Error("advisor source kind is invalid");
  if (typeof v["name"] !== "string" || v["name"].length === 0 || v["name"].length > 200) throw new Error("advisor source name is invalid");
  if (typeof v["version"] !== "string" || v["version"].length === 0 || v["version"].length > 100) throw new Error("advisor source version is invalid");
  if (typeof v["isAiModel"] !== "boolean") throw new Error("advisor source isAiModel is invalid");
  if (v["model"] !== null && (typeof v["model"] !== "string" || v["model"].length > 200)) throw new Error("advisor source model is invalid");
  if (v["providerRequestId"] !== null && (typeof v["providerRequestId"] !== "string" || v["providerRequestId"].length > 500)) throw new Error("advisor source providerRequestId is invalid");
  let usage: AdvisorSource["usage"];
  if ("usage" in v) {
    const u = v["usage"];
    if (u === null) {
      usage = null;
    } else {
      if (typeof u !== "object" || Array.isArray(u)) throw new Error("advisor source usage is invalid");
      const uv = u as Record<string, unknown>;
      const uAllowed = ["inputTokens", "outputTokens"];
      for (const key of Object.keys(uv)) if (!uAllowed.includes(key)) throw new Error(`advisor source usage has unexpected field ${key}`);
      const isCount = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 100_000_000;
      if (!isCount(uv["inputTokens"]) || !isCount(uv["outputTokens"])) throw new Error("advisor source usage counts are invalid");
      usage = { inputTokens: uv["inputTokens"], outputTokens: uv["outputTokens"] };
    }
  }
  return {
    kind: v["kind"] as AdvisorSource["kind"],
    name: v["name"] as string,
    version: v["version"] as string,
    isAiModel: v["isAiModel"] as boolean,
    model: v["model"] as string | null,
    providerRequestId: v["providerRequestId"] as string | null,
    ...(usage !== undefined ? { usage } : {}),
  };
}

/**
 * Validate a role output field by field, in the manner of checkAdvisorOutput:
 * anything unexpected is rejected rather than repaired. In particular a role
 * output carrying a field that purports to approve, authorize, consent to, or
 * clear anything is refused whole — no such field exists in the shape.
 */
export function checkRoleOutput(value: unknown, expectedRoleKey?: AdvisoryRoleKey): RoleOutput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("role output must be an object");
  const v = value as Record<string, unknown>;
  const allowed = ["roleKey", "stance", "findings"];
  for (const key of Object.keys(v)) if (!allowed.includes(key)) throw new Error(`role output has unexpected field ${key}`);
  if (!ADVISORY_ROLE_KEYS.includes(v["roleKey"] as AdvisoryRoleKey)) throw new Error(`unknown advisory role key ${String(v["roleKey"])}`);
  if (expectedRoleKey !== undefined && v["roleKey"] !== expectedRoleKey) throw new Error(`role output is for ${String(v["roleKey"])}, expected ${expectedRoleKey}`);
  if (!ROLE_STANCES.includes(v["stance"] as RoleStance)) throw new Error("role output stance is invalid");
  const findingsRaw = v["findings"];
  if (!Array.isArray(findingsRaw) || findingsRaw.length > 20) throw new Error("role output findings are invalid");
  const findings: RoleFinding[] = findingsRaw.map((f) => {
    if (typeof f !== "object" || f === null || Array.isArray(f)) throw new Error("role finding must be an object");
    const fv = f as Record<string, unknown>;
    const fAllowed = ["kind", "statement", "recordRefs"];
    for (const key of Object.keys(fv)) if (!fAllowed.includes(key)) throw new Error(`role finding has unexpected field ${key}`);
    if (!ROLE_FINDING_KINDS.includes(fv["kind"] as RoleFindingKind)) throw new Error("role finding kind is invalid");
    if (typeof fv["statement"] !== "string" || fv["statement"].trim().length === 0 || fv["statement"].length > 2000) throw new Error("role finding statement is invalid");
    const refs = fv["recordRefs"];
    if (!Array.isArray(refs) || refs.length > 20 || refs.some((r) => typeof r !== "string" || r.length === 0 || r.length > 500)) throw new Error("role finding recordRefs are invalid");
    return { kind: fv["kind"] as RoleFindingKind, statement: (fv["statement"] as string).trim(), recordRefs: refs as string[] };
  });
  return { roleKey: v["roleKey"] as AdvisoryRoleKey, stance: v["stance"] as RoleStance, findings };
}

/** A contribution dissents when its role objects, or carries an objection finding. Dissent is preserved verbatim, never averaged away. */
export function isDissentingOutput(output: RoleOutput): boolean {
  return output.stance === "objects" || output.findings.some((f) => f.kind === "objection");
}

/** Validate advisor output field by field. Anything unexpected is rejected rather than repaired. */
export function checkAdvisorOutput(value: unknown): AdvisorOutput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("advisor output must be an object");
  const v = value as Record<string, unknown>;
  const allowed = ["summary", "rationale", "proposedActionType", "proposedRecipientKind", "draftContent", "risks"];
  for (const key of Object.keys(v)) if (!allowed.includes(key)) throw new Error(`advisor output has unexpected field ${key}`);
  const text = (key: string, max: number, nullable: boolean): string | null => {
    const x = v[key];
    if (x === null && nullable) return null;
    if (typeof x !== "string" || x.trim().length === 0 || x.length > max) throw new Error(`advisor output field ${key} is invalid`);
    return x.trim();
  };
  const actionType = v["proposedActionType"];
  if (actionType !== null && !ACTION_TYPE_VALUES.includes(actionType as ActionType)) throw new Error("advisor proposed an unknown action type");
  const recipientKind = v["proposedRecipientKind"];
  if (recipientKind !== null && !RECIPIENT_KIND_VALUES.includes(recipientKind as RecipientKind)) throw new Error("advisor proposed an unknown recipient kind");
  const risks = v["risks"];
  if (!Array.isArray(risks) || risks.length > 10 || risks.some((r) => typeof r !== "string" || r.length === 0 || r.length > 500)) {
    throw new Error("advisor output field risks is invalid");
  }
  return {
    summary: text("summary", 1000, false) as string,
    rationale: text("rationale", 5000, false) as string,
    proposedActionType: actionType as ActionType | null,
    proposedRecipientKind: recipientKind as RecipientKind | null,
    draftContent: text("draftContent", 20000, true),
    risks: (risks as string[]).map((r) => r.trim()),
  };
}
