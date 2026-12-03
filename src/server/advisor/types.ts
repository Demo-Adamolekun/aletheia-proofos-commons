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
  /** RFC-068: candidate resolution paths, where the advisor can honestly frame them. */
  resolutionPaths?: ResolutionPathsDraft;
  /** RFC-072: the material factual claims the output relies on, each bound to a source or marked unsupported. */
  claims?: AdvisorClaim[];
}

/**
 * RFC-072 — one material factual claim made by an advisory output.
 * A claim carries either source references (into the run's RFC-067
 * retrieval snapshot, at anchor granularity where the source records
 * ranges) or the explicit marker "unsupported" — never neither, and
 * never both. Binding is by reference only: a claim whose text merely
 * resembles or quotes a source is not bound.
 */
export interface AdvisorClaim {
  statement: string;
  sourceRefs: string[];
  marker: "unsupported" | null;
}

/** RFC-068 — the advisor-supplied content of a Resolution Path Set (the domain layer adds ids, the snapshot reference, and the hash). */
export interface ResolutionPathDraft {
  hypothesis: string;
  smallestLawfulTest: {
    step: string;
    lawfulBasis: string;
    expectedEvidence: string;
  };
  riskBudget: {
    scopeOfEffect: string;
    /** Required. Silence here reads as a claim of reversibility and is a conformance fault. */
    reversible: boolean;
    /** Required when reversible is false: the explicit statement that the step is not reversible. */
    irreversibilityStatement: string | null;
    witnessClass: string | null;
  };
  /** RFC-005 predictions — what is expected to change, never scores. */
  predictedEffects: string[];
  critique: string;
}

export interface ResolutionPathsDraft {
  materialUncertainty: string;
  constraints: string[];
  paths: ResolutionPathDraft[];
  /** Set when no path's smallest lawful test is within the expected selecting role's authority. */
  escalationRequiredRole: string | null;
}

export interface AdvisorSource {
  kind: "template" | "anthropic" | "human";
  name: string;
  version: string;
  isAiModel: boolean;
  model: string | null;
  providerRequestId: string | null;
}

export interface Advisor {
  readonly id: "template" | "anthropic";
  readonly label: string;
  readonly isAiModel: boolean;
  recommend(matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }>;
}

export const ACTION_TYPE_VALUES: readonly ActionType[] = ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"];
export const RECIPIENT_KIND_VALUES: readonly RecipientKind[] = ["client", "third_party", "agency"];

/** Validate the RFC-072 claims list field by field. Rejected rather than repaired. */
export function checkAdvisorClaims(value: unknown): AdvisorClaim[] {
  if (!Array.isArray(value) || value.length > 50) throw new Error("advisor claims list is invalid");
  return value.map((raw): AdvisorClaim => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("an advisor claim must be an object");
    const c = raw as Record<string, unknown>;
    const allowed = ["statement", "sourceRefs", "marker"];
    for (const key of Object.keys(c)) if (!allowed.includes(key)) throw new Error(`advisor claim has unexpected field ${key}`);
    if (typeof c["statement"] !== "string" || c["statement"].trim().length === 0 || c["statement"].length > 1000) throw new Error("advisor claim statement is invalid");
    if (!Array.isArray(c["sourceRefs"]) || c["sourceRefs"].length > 10 || c["sourceRefs"].some((r) => typeof r !== "string" || r.length === 0 || r.length > 200)) {
      throw new Error("advisor claim source references are invalid");
    }
    if (c["marker"] !== null && c["marker"] !== "unsupported") throw new Error("advisor claim marker is invalid");
    const sourceRefs = c["sourceRefs"] as string[];
    const marker = c["marker"] as "unsupported" | null;
    if (sourceRefs.length === 0 && marker !== "unsupported") {
      throw new Error("advisor claim has neither a source reference nor the unsupported marker (contract violation)");
    }
    if (marker === "unsupported" && sourceRefs.length > 0) throw new Error("advisor claim carries both source references and the unsupported marker");
    return { statement: (c["statement"] as string).trim(), sourceRefs, marker };
  });
}

/** Validate the RFC-068 resolution-paths draft field by field. Rejected rather than repaired. */
export function checkResolutionPathsDraft(value: unknown): ResolutionPathsDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("resolution paths must be an object");
  const v = value as Record<string, unknown>;
  const allowed = ["materialUncertainty", "constraints", "paths", "escalationRequiredRole"];
  for (const key of Object.keys(v)) if (!allowed.includes(key)) throw new Error(`resolution paths have unexpected field ${key}`);
  const text = (x: unknown, max: number): string => {
    if (typeof x !== "string" || x.trim().length === 0 || x.length > max) throw new Error("resolution paths contain an invalid text field");
    return x.trim();
  };
  const nullableText = (x: unknown, max: number): string | null => (x === null ? null : text(x, max));
  if (!Array.isArray(v["constraints"]) || v["constraints"].length > 10) throw new Error("resolution path constraints are invalid");
  const constraints = (v["constraints"] as unknown[]).map((c) => text(c, 500));
  if (!Array.isArray(v["paths"]) || v["paths"].length < 1 || v["paths"].length > 5) throw new Error("a path set holds one to five paths");
  const paths = (v["paths"] as unknown[]).map((raw): ResolutionPathDraft => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("a resolution path must be an object");
    const p = raw as Record<string, unknown>;
    const pathAllowed = ["hypothesis", "smallestLawfulTest", "riskBudget", "predictedEffects", "critique"];
    for (const key of Object.keys(p)) if (!pathAllowed.includes(key)) throw new Error(`resolution path has unexpected field ${key}`);
    const slt = p["smallestLawfulTest"] as Record<string, unknown> | null;
    if (typeof slt !== "object" || slt === null || Array.isArray(slt)) throw new Error("a path with no smallest lawful test is non-conformant");
    const rb = p["riskBudget"] as Record<string, unknown> | null;
    if (typeof rb !== "object" || rb === null || Array.isArray(rb)) throw new Error("a path with no risk budget is non-conformant");
    if (typeof rb["reversible"] !== "boolean") throw new Error("a risk budget must state reversibility; silence reads as a claim of reversibility");
    const irreversible = rb["reversible"] === false;
    const statement = nullableText(rb["irreversibilityStatement"] ?? null, 500);
    if (irreversible && statement === null) throw new Error("a path whose test is not reversible must say so explicitly");
    if (!Array.isArray(p["predictedEffects"]) || p["predictedEffects"].length > 10) throw new Error("predicted effects are invalid");
    return {
      hypothesis: text(p["hypothesis"], 1000),
      smallestLawfulTest: { step: text(slt["step"], 1000), lawfulBasis: text(slt["lawfulBasis"], 1000), expectedEvidence: text(slt["expectedEvidence"], 1000) },
      riskBudget: {
        scopeOfEffect: text(rb["scopeOfEffect"], 1000),
        reversible: rb["reversible"] as boolean,
        irreversibilityStatement: statement,
        witnessClass: nullableText(rb["witnessClass"] ?? null, 200),
      },
      predictedEffects: (p["predictedEffects"] as unknown[]).map((e) => text(e, 500)),
      critique: text(p["critique"], 5000),
    };
  });
  return {
    materialUncertainty: text(v["materialUncertainty"], 2000),
    constraints,
    paths,
    escalationRequiredRole: nullableText(v["escalationRequiredRole"] ?? null, 200),
  };
}

/** Validate advisor output field by field. Anything unexpected is rejected rather than repaired. */
export function checkAdvisorOutput(value: unknown): AdvisorOutput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("advisor output must be an object");
  const v = value as Record<string, unknown>;
  const allowed = ["summary", "rationale", "proposedActionType", "proposedRecipientKind", "draftContent", "risks", "resolutionPaths", "claims"];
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
  const checked: AdvisorOutput = {
    summary: text("summary", 1000, false) as string,
    rationale: text("rationale", 5000, false) as string,
    proposedActionType: actionType as ActionType | null,
    proposedRecipientKind: recipientKind as RecipientKind | null,
    draftContent: text("draftContent", 20000, true),
    risks: (risks as string[]).map((r) => r.trim()),
  };
  if (v["resolutionPaths"] !== undefined) checked.resolutionPaths = checkResolutionPathsDraft(v["resolutionPaths"]);
  if (v["claims"] !== undefined) checked.claims = checkAdvisorClaims(v["claims"]);
  return checked;
}
