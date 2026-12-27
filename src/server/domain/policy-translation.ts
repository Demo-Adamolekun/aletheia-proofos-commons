// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Policy as Code PC3 — AI-proposed rule translation
// (POLICY-AS-CODE-SPEC §4; build spec
// docs/build-specs/policy-as-code-pc3-build-spec.md).
//
// An authorized administrator submits an approved policy document's
// text as provisions; a translator proposes a structured rule set
// (a policy-document/v1 draft) through the PolicyTranslator
// interface — the advisor path. Three binding rules govern every
// proposal this module produces:
//
//   Display rule — the source language and the proposed rules are
//   carried side by side, provision by provision. Any source
//   provision the proposal does not cover is listed as
//   *untranslated*, and any proposed rule element with no source
//   provision is listed as *unsourced*. Both lists are computed by
//   this module from the proposal itself and are present in every
//   proposal record, even when empty; neither is ever
//   empty-checked silently.
//
//   Ambiguity rule — where the source language is ambiguous, the
//   proposal carries the ambiguity as an ambiguity record; it does
//   not resolve it. A provision whose rule block cannot be read as
//   exactly one valid rule produces an ambiguity record and no
//   rule. A translation that encounters ambiguity and does not
//   record it fails its acceptance test.
//
//   Activation rule — a proposed rule set is a draft like any
//   other. It takes effect only through explicit human validation
//   (a named administrator's recorded confirmation that the
//   translation was reviewed provision by provision, dispositioning
//   every ambiguity record) AND the RFC-028 ratification lifecycle.
//   There is no path — no confidence threshold, no administrator
//   setting — by which a translation activates itself. This module
//   and its store record proposals and validations; activation is
//   the constitution lifecycle's, unchanged.
//
// Honesty note (from the spec): the advisor that would translate
// free text is the template advisor today. The bundled translator
// is therefore a deterministic fixture translator: it extracts a
// machine-readable rule block (a fenced ```aletheia-policy-rule
// JSON block) from a provision and validates it with the PC2
// document validator. It is labelled isAiModel: false, it makes no
// translation-quality claim, and provisions without a readable
// block are reported untranslated rather than guessed at.

import { badRequest } from "../util.js";
import { validatePolicyDocument, type PolicyDocument, type PolicyRule } from "./constitution-engine.js";
import { POLICY_EVALUATION_NOTICE } from "./policy-presentation.js";

export interface PolicyProvision {
  id: string;
  text: string;
}

export interface TranslatorSource {
  kind: "fixture" | "template" | "anthropic" | "human";
  name: string;
  version: string;
  isAiModel: boolean;
}

export interface TranslationAmbiguity {
  id: string;
  provisionId: string;
  kind: "unreadable-rule-block" | "multiple-rule-blocks" | "invalid-rule" | "translator-reported";
  detail: string;
}

/** What a translator returns: rules (each citing the provisions it
 * came from) and the ambiguities it encountered. Coverage —
 * untranslated and unsourced — is computed by buildTranslationProposal,
 * never asserted by the translator. */
export interface TranslatorProposal {
  rules: { rule: PolicyRule; sourceProvisionIds: string[] }[];
  ambiguities: TranslationAmbiguity[];
}

export interface PolicyTranslator {
  readonly source: TranslatorSource;
  propose(input: { policyId: string; version: number; provisions: readonly PolicyProvision[] }): TranslatorProposal;
}

export interface TranslationProposalContent {
  schema: "aletheia.policy-translation/v1";
  policyId: string;
  version: number;
  provisions: PolicyProvision[];
  /** The proposed draft document, or null when no provision yielded
   * a readable rule — a proposal with no draft is recorded as one,
   * with every provision listed untranslated. */
  draftDocument: PolicyDocument | null;
  /** Side-by-side mapping: for each provision, the rules that cite
   * it (empty for an untranslated provision). */
  provisionRules: { provisionId: string; ruleIds: string[] }[];
  ruleSources: { ruleId: string; sourceProvisionIds: string[] }[];
  untranslatedProvisionIds: string[];
  unsourcedRuleIds: string[];
  ambiguities: TranslationAmbiguity[];
  translatorSource: TranslatorSource;
  notice: string;
}

export interface TranslationValidation {
  schema: "aletheia.policy-translation-validation/v1";
  id: string;
  tenantId: string;
  proposalId: string;
  /** The named administrator whose recorded confirmation this is. */
  validatorId: string;
  confirmedAt: string;
  note: string;
  /** One disposition per ambiguity record in the proposal. A
   * validation that leaves an ambiguity undispositioned is refused
   * by the store. */
  ambiguityDispositions: { ambiguityId: string; disposition: string }[];
  createdBy: string;
  createdAt: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireText(value: unknown, what: string, max: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    throw badRequest("POLICY_TRANSLATION_INVALID", `${what} must be a non-empty string of at most ${max} characters.`);
  }
  return value;
}

export function validatePolicyProvisions(input: unknown): PolicyProvision[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 200) {
    throw badRequest("POLICY_TRANSLATION_INVALID", "A translation submission is an array of 1 to 200 provisions.");
  }
  const seen = new Set<string>();
  return input.map((entry, i) => {
    if (!isPlainObject(entry)) throw badRequest("POLICY_TRANSLATION_INVALID", `provision[${i}] must be an object.`);
    for (const key of Object.keys(entry)) {
      if (!["id", "text"].includes(key)) throw badRequest("POLICY_TRANSLATION_INVALID", `provision[${i}] carries the unknown field "${key}".`);
    }
    const id = requireText(entry["id"], `provision[${i}].id`, 300);
    if (seen.has(id)) throw badRequest("POLICY_TRANSLATION_INVALID", `provision id "${id}" appears twice; provision ids are unique within a submission.`);
    seen.add(id);
    return { id, text: requireText(entry["text"], `provision[${i}].text`, 20000) };
  });
}

const RULE_BLOCK_PATTERN = /```aletheia-policy-rule\s*\n([\s\S]*?)```/g;

/**
 * The deterministic fixture translator. It reads a provision's
 * fenced rule block as a candidate rule and validates it by
 * building a one-rule document through the PC2 validator: a block
 * that does not parse, or parses to a rule the validator refuses,
 * becomes an ambiguity record (never a silent drop, never a guess);
 * a provision with more than one block is ambiguous in the same
 * way; a provision with no block is simply untranslated, which the
 * coverage computation reports.
 */
export class FixturePolicyTranslator implements PolicyTranslator {
  readonly source: TranslatorSource = { kind: "fixture", name: "fixture-rule-block-translator", version: "1.0.0", isAiModel: false };

  propose(input: { policyId: string; version: number; provisions: readonly PolicyProvision[] }): TranslatorProposal {
    const rules: TranslatorProposal["rules"] = [];
    const ambiguities: TranslationAmbiguity[] = [];
    let ambiguityCount = 0;
    for (const provision of input.provisions) {
      const blocks = [...provision.text.matchAll(RULE_BLOCK_PATTERN)].map((m) => m[1] ?? "");
      if (blocks.length === 0) continue;
      if (blocks.length > 1) {
        ambiguityCount += 1;
        ambiguities.push({
          id: `AMB-${ambiguityCount}`,
          provisionId: provision.id,
          kind: "multiple-rule-blocks",
          detail: `provision ${provision.id} carries ${blocks.length} rule blocks; which one states the institution's rule is ambiguous and is recorded, not resolved`,
        });
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(blocks[0]!);
      } catch {
        ambiguityCount += 1;
        ambiguities.push({
          id: `AMB-${ambiguityCount}`,
          provisionId: provision.id,
          kind: "unreadable-rule-block",
          detail: `provision ${provision.id} carries a rule block that is not readable JSON; the ambiguity is recorded, not resolved`,
        });
        continue;
      }
      try {
        const document = validatePolicyDocument({
          schema: "aletheia.policy-document/v1",
          policyId: input.policyId,
          version: input.version,
          rules: [parsed],
        });
        rules.push({ rule: document.rules[0]!, sourceProvisionIds: [provision.id] });
      } catch (error) {
        ambiguityCount += 1;
        ambiguities.push({
          id: `AMB-${ambiguityCount}`,
          provisionId: provision.id,
          kind: "invalid-rule",
          detail: `provision ${provision.id} carries a rule block the policy-document validator refuses (${error instanceof Error ? error.message : String(error)}); the ambiguity is recorded, not resolved`,
        });
      }
    }
    return { rules, ambiguities };
  }
}

/**
 * Assemble a proposal record from a translator's output, computing
 * the coverage lists from the proposal itself. Throws when the
 * translator's rules do not form a valid draft document — a
 * proposal that cannot be validated is not recorded as one.
 */
export function buildTranslationProposal(input: {
  policyId: string;
  version: number;
  provisions: readonly PolicyProvision[];
  translator: PolicyTranslator;
}): TranslationProposalContent {
  const proposed = input.translator.propose({ policyId: input.policyId, version: input.version, provisions: input.provisions });
  const draftDocument =
    proposed.rules.length === 0
      ? null
      : validatePolicyDocument({
          schema: "aletheia.policy-document/v1",
          policyId: input.policyId,
          version: input.version,
          rules: proposed.rules.map((r) => r.rule),
        });
  const provisionRules = input.provisions.map((provision) => ({
    provisionId: provision.id,
    ruleIds: proposed.rules.filter((r) => r.sourceProvisionIds.includes(provision.id)).map((r) => r.rule.ruleId),
  }));
  const ruleSources = proposed.rules.map((r) => ({ ruleId: r.rule.ruleId, sourceProvisionIds: [...r.sourceProvisionIds] }));
  return {
    schema: "aletheia.policy-translation/v1",
    policyId: input.policyId,
    version: input.version,
    provisions: input.provisions.map((p) => ({ ...p })),
    draftDocument,
    provisionRules,
    ruleSources,
    untranslatedProvisionIds: provisionRules.filter((p) => p.ruleIds.length === 0).map((p) => p.provisionId),
    unsourcedRuleIds: ruleSources.filter((r) => r.sourceProvisionIds.length === 0).map((r) => r.ruleId),
    ambiguities: proposed.ambiguities.map((a) => ({ ...a })),
    translatorSource: { ...input.translator.source },
    notice: POLICY_EVALUATION_NOTICE,
  };
}

export function validateTranslationValidation(input: unknown): TranslationValidation {
  if (!isPlainObject(input)) throw badRequest("POLICY_TRANSLATION_VALIDATION_INVALID", "A translation validation must be a JSON object.");
  const allowed = ["schema", "id", "tenantId", "proposalId", "validatorId", "confirmedAt", "note", "ambiguityDispositions", "createdBy", "createdAt"];
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw badRequest("POLICY_TRANSLATION_VALIDATION_INVALID", `translation validation carries the unknown field "${key}".`);
  }
  if (input["schema"] !== undefined && input["schema"] !== "aletheia.policy-translation-validation/v1") {
    throw badRequest("POLICY_TRANSLATION_VALIDATION_INVALID", 'A translation validation\'s schema must be "aletheia.policy-translation-validation/v1".');
  }
  const dispositionsRaw = input["ambiguityDispositions"] === undefined ? [] : input["ambiguityDispositions"];
  if (!Array.isArray(dispositionsRaw) || dispositionsRaw.length > 200) {
    throw badRequest("POLICY_TRANSLATION_VALIDATION_INVALID", "translation validation.ambiguityDispositions must be an array of at most 200 entries.");
  }
  const ambiguityDispositions = dispositionsRaw.map((entry, i) => {
    if (!isPlainObject(entry)) throw badRequest("POLICY_TRANSLATION_VALIDATION_INVALID", `ambiguityDispositions[${i}] must be an object.`);
    for (const key of Object.keys(entry)) {
      if (!["ambiguityId", "disposition"].includes(key)) throw badRequest("POLICY_TRANSLATION_VALIDATION_INVALID", `ambiguityDispositions[${i}] carries the unknown field "${key}".`);
    }
    return {
      ambiguityId: requireText(entry["ambiguityId"], `ambiguityDispositions[${i}].ambiguityId`, 300),
      disposition: requireText(entry["disposition"], `ambiguityDispositions[${i}].disposition`, 5000),
    };
  });
  const confirmedAt = requireText(input["confirmedAt"], "translation validation.confirmedAt", 100);
  if (Number.isNaN(Date.parse(confirmedAt))) throw badRequest("POLICY_TRANSLATION_VALIDATION_INVALID", "translation validation.confirmedAt must be an ISO timestamp.");
  return {
    schema: "aletheia.policy-translation-validation/v1",
    id: requireText(input["id"], "translation validation.id", 300),
    tenantId: requireText(input["tenantId"], "translation validation.tenantId", 200),
    proposalId: requireText(input["proposalId"], "translation validation.proposalId", 300),
    validatorId: requireText(input["validatorId"], "translation validation.validatorId", 300),
    confirmedAt,
    note: requireText(input["note"], "translation validation.note", 5000),
    ambiguityDispositions,
    createdBy: requireText(input["createdBy"], "translation validation.createdBy", 300),
    createdAt: requireText(input["createdAt"], "translation validation.createdAt", 100),
  };
}
