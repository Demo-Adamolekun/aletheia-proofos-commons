// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC3 — AI-proposed rule translation conformance
// tests (POLICY-AS-CODE-SPEC §4; docs/build-specs/policy-as-code-pc3-build-spec.md).
//
// Covers the spec's binding rules against the deterministic
// fixture translator: the display rule (side-by-side coverage with
// untranslated and unsourced lists computed, and present even when
// empty), the ambiguity rule (an unreadable or multiple rule block
// is recorded as an ambiguity, never resolved silently), and the
// shape of the validation record. Activation is not tested here
// because this layer has none: a proposal takes effect only through
// recorded human validation and the RFC-028 lifecycle (the API
// suite proves the validated proposal is still inert).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { PolicyRule } from "../../src/server/domain/constitution-engine.js";
import {
  buildTranslationProposal,
  FixturePolicyTranslator,
  validatePolicyProvisions,
  validateTranslationValidation,
  type PolicyTranslator,
  type TranslatorProposal,
} from "../../src/server/domain/policy-translation.js";

const RULE_BLOCK = [
  "A procurement decision exceeding the configured threshold requires two approvals.",
  "",
  "```aletheia-policy-rule",
  JSON.stringify({
    ruleId: "procurement-dual-approval",
    action: "procurement",
    conditions: { amount: { op: "gt", value: 1000 } },
    requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
  }),
  "```",
].join("\n");

test("a provision carrying one valid rule block yields a draft rule citing it, side by side", () => {
  const proposal = buildTranslationProposal({
    policyId: "POL100",
    version: 1,
    provisions: validatePolicyProvisions([
      { id: "P-1", text: RULE_BLOCK },
      { id: "P-2", text: "The institution values careful stewardship of public funds." },
    ]),
    translator: new FixturePolicyTranslator(),
  });
  assert.equal(proposal.draftDocument?.policyId, "POL100");
  assert.equal(proposal.draftDocument?.rules.length, 1);
  assert.deepEqual(proposal.provisionRules, [
    { provisionId: "P-1", ruleIds: ["procurement-dual-approval"] },
    { provisionId: "P-2", ruleIds: [] },
  ]);
  assert.deepEqual(proposal.untranslatedProvisionIds, ["P-2"]);
  assert.deepEqual(proposal.unsourcedRuleIds, []);
  assert.deepEqual(proposal.ambiguities, []);
  assert.equal(proposal.translatorSource.isAiModel, false);
  assert.match(proposal.notice, /not a definitive determination of legal compliance/);
});

test("coverage lists are present even when empty — neither list is empty-checked silently", () => {
  const proposal = buildTranslationProposal({
    policyId: "POL101",
    version: 1,
    provisions: validatePolicyProvisions([{ id: "P-1", text: RULE_BLOCK }]),
    translator: new FixturePolicyTranslator(),
  });
  assert.deepEqual(proposal.untranslatedProvisionIds, []);
  assert.deepEqual(proposal.unsourcedRuleIds, []);
  assert.ok("untranslatedProvisionIds" in proposal && "unsourcedRuleIds" in proposal);
});

test("the ambiguity rule: unreadable and multiple blocks are recorded, never resolved", () => {
  const proposal = buildTranslationProposal({
    policyId: "POL102",
    version: 1,
    provisions: validatePolicyProvisions([
      { id: "P-1", text: "```aletheia-policy-rule\n{not json\n```" },
      { id: "P-2", text: "```aletheia-policy-rule\n{}\n```\n\n```aletheia-policy-rule\n{}\n```" },
      { id: "P-3", text: "Plain language with no block at all." },
    ]),
    translator: new FixturePolicyTranslator(),
  });
  assert.equal(proposal.draftDocument, null);
  assert.equal(proposal.ambiguities.length, 2);
  assert.equal(proposal.ambiguities.find((a) => a.provisionId === "P-1")?.kind, "unreadable-rule-block");
  assert.equal(proposal.ambiguities.find((a) => a.provisionId === "P-2")?.kind, "multiple-rule-blocks");
  assert.deepEqual(proposal.untranslatedProvisionIds, ["P-1", "P-2", "P-3"]);
});

test("a rule block the document validator refuses is an ambiguity record, not a rule", () => {
  const proposal = buildTranslationProposal({
    policyId: "POL103",
    version: 1,
    provisions: validatePolicyProvisions([
      { id: "P-1", text: "```aletheia-policy-rule\n" + JSON.stringify({ ruleId: "x", action: "a", conditions: {}, requirements: {}, bogusField: true }) + "\n```" },
    ]),
    translator: new FixturePolicyTranslator(),
  });
  assert.equal(proposal.draftDocument, null);
  assert.equal(proposal.ambiguities.length, 1);
  assert.equal(proposal.ambiguities[0]!.kind, "invalid-rule");
});

test("an unsourced rule — one citing no provision — is listed as unsourced", () => {
  const stub: PolicyTranslator = {
    source: { kind: "fixture", name: "stub-translator", version: "0.0.1", isAiModel: false },
    propose(): TranslatorProposal {
      const rule: PolicyRule = {
        ruleId: "invented-rule",
        action: "procurement",
        conditions: {},
        requirements: { requiredApprovals: 0, requiredRoles: [], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] },
        exceptions: [],
        provenance: [],
        priority: null,
      };
      return { rules: [{ rule, sourceProvisionIds: [] }], ambiguities: [] };
    },
  };
  const proposal = buildTranslationProposal({
    policyId: "POL104",
    version: 1,
    provisions: validatePolicyProvisions([{ id: "P-1", text: "Some provision." }]),
    translator: stub,
  });
  assert.deepEqual(proposal.unsourcedRuleIds, ["invented-rule"]);
  assert.deepEqual(proposal.untranslatedProvisionIds, ["P-1"]);
});

test("the validation record is closed and carries its dispositions", () => {
  const validation = validateTranslationValidation({
    id: "PTRV-1",
    tenantId: "tenant-1",
    proposalId: "PTRN-1",
    validatorId: "admin-1",
    confirmedAt: "2026-06-15T12:00:00.000Z",
    note: "Reviewed provision by provision.",
    ambiguityDispositions: [{ ambiguityId: "AMB-1", disposition: "Referred to the policy owner for redrafting." }],
    createdBy: "admin-1",
    createdAt: "2026-06-15T12:00:00.000Z",
  });
  assert.equal(validation.validatorId, "admin-1");
  assert.equal(validation.ambiguityDispositions.length, 1);
  assert.throws(
    () => validateTranslationValidation({ id: "PTRV-2", tenantId: "t", proposalId: "p", validatorId: "a", confirmedAt: "2026-06-15T12:00:00.000Z", note: "n", createdBy: "a", createdAt: "2026-06-15T12:00:00.000Z", activate: true }),
    (e: unknown) => (e as { code?: string }).code === "POLICY_TRANSLATION_VALIDATION_INVALID",
  );
});

test("provision validation is closed: unknown fields and duplicate ids are refused", () => {
  assert.throws(() => validatePolicyProvisions([{ id: "P-1", text: "x", confidence: 0.9 }]), (e: unknown) => (e as { code?: string }).code === "POLICY_TRANSLATION_INVALID");
  assert.throws(
    () =>
      validatePolicyProvisions([
        { id: "P-1", text: "x" },
        { id: "P-1", text: "y" },
      ]),
    (e: unknown) => (e as { code?: string }).code === "POLICY_TRANSLATION_INVALID",
  );
});
