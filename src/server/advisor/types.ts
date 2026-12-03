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
}

export interface Advisor {
  readonly id: "template" | "anthropic";
  readonly label: string;
  readonly isAiModel: boolean;
  recommend(matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }>;
}

export const ACTION_TYPE_VALUES: readonly ActionType[] = ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"];
export const RECIPIENT_KIND_VALUES: readonly RecipientKind[] = ["client", "third_party", "agency"];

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
