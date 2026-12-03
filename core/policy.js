// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v17 — release policy schema and validation.
//
// A policy version is an immutable JSON document. The release gate evaluates every protected
// action against the active version. Some protections are hard floors that no policy can
// lower (see HARD_FLOORS below and docs/AUTHORIZATION.md §4).

import { REDACTION_CATEGORIES } from "./redaction-scan.js";

export const POLICY_SCHEMA = "aletheia.policy/v1";
export const ROLES = Object.freeze(["admin", "caseworker", "reviewer", "auditor"]);
export const ACTION_TYPES = Object.freeze(["send_client_notice", "release_records_to_third_party", "submit_agency_filing"]);
export const RECIPIENT_KINDS = Object.freeze(["client", "third_party", "agency"]);

/** Protections that are enforced in code and cannot be configured away. */
export const HARD_FLOORS = Object.freeze({
  minimumApprovals: 1,
  maximumApprovalTtlSeconds: 30 * 24 * 3600,
  minimumApprovalTtlSeconds: 60,
  separationOfDuties: "An approver or redaction reviewer may never be the person who proposed the action.",
  administratorsNeverApprove: "The admin role can never be an approver or redaction reviewer role.",
  defaultDeny: "Action types without a rule are denied.",
});

/**
 * @typedef {Object} ActionRule
 * @property {number} requiredApprovals
 * @property {string[]} approverRoles
 * @property {string[]} executorRoles
 * @property {number} approvalTtlSeconds
 * @property {{required: boolean, mustCoverRecipient: boolean}} consent
 * @property {{reviewRequired: boolean, reviewerRoles: string[], blockingCategories: string[]}} redaction
 * @property {string[]} allowedRecipientKinds
 * @property {boolean} [approverMfaRequired]
 */

/**
 * @typedef {Object} PolicyDefinition
 * @property {string} schema
 * @property {string} name
 * @property {string} description
 * @property {Record<string, ActionRule>} actionRules
 */

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/**
 * @param {Record<string, unknown>} obj
 * @param {readonly string[]} allowed
 * @param {string} path
 * @param {string[]} errors
 */
function checkKeys(obj, allowed, path, errors) {
  for (const key of Object.keys(obj)) if (!allowed.includes(key)) errors.push(`${path}.${key} is not a recognized field`);
  for (const key of allowed) if (!(key in obj)) errors.push(`${path}.${key} is required`);
}

/**
 * @param {unknown} list
 * @param {readonly string[]} universe
 * @param {string} path
 * @param {string[]} errors
 * @param {boolean} nonEmpty
 */
function checkSubset(list, universe, path, errors, nonEmpty) {
  if (!Array.isArray(list)) {
    errors.push(`${path} must be an array`);
    return;
  }
  if (nonEmpty && list.length === 0) errors.push(`${path} must not be empty`);
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== "string" || !universe.includes(item)) errors.push(`${path} contains unknown value ${JSON.stringify(item)}`);
    if (seen.has(item)) errors.push(`${path} contains duplicate ${JSON.stringify(item)}`);
    seen.add(item);
  }
}

/**
 * Validate one action rule. Returns a list of errors (empty when valid).
 * @param {unknown} rule
 * @param {string} path
 * @returns {string[]}
 */
export function validateRule(rule, path = "rule") {
  /** @type {string[]} */
  const errors = [];
  if (!isPlainObject(rule)) return [`${path} must be an object`];
  // F10 policy floor (OPTIONAL key): when true, an approval counts at the
  // gate only if the reviewer's recorded auth methods include a second
  // factor (totp/webauthn). checkKeys treats its list as required, so the
  // optional key is validated separately and excluded from that call.
  if ("approverMfaRequired" in rule && typeof rule["approverMfaRequired"] !== "boolean") {
    errors.push(`${path}.approverMfaRequired must be a boolean`);
  }
  const requiredShape = { ...rule };
  delete requiredShape["approverMfaRequired"];
  checkKeys(
    requiredShape,
    ["requiredApprovals", "approverRoles", "executorRoles", "approvalTtlSeconds", "consent", "redaction", "allowedRecipientKinds"],
    path,
    errors,
  );
  const n = rule["requiredApprovals"];
  if (!Number.isSafeInteger(n) || /** @type {number} */ (n) < HARD_FLOORS.minimumApprovals || /** @type {number} */ (n) > 5) {
    errors.push(`${path}.requiredApprovals must be an integer from ${HARD_FLOORS.minimumApprovals} to 5`);
  }
  checkSubset(rule["approverRoles"], ROLES, `${path}.approverRoles`, errors, true);
  checkSubset(rule["executorRoles"], ROLES, `${path}.executorRoles`, errors, true);
  const ttl = rule["approvalTtlSeconds"];
  if (
    !Number.isSafeInteger(ttl) ||
    /** @type {number} */ (ttl) < HARD_FLOORS.minimumApprovalTtlSeconds ||
    /** @type {number} */ (ttl) > HARD_FLOORS.maximumApprovalTtlSeconds
  ) {
    errors.push(`${path}.approvalTtlSeconds must be an integer from 60 to ${HARD_FLOORS.maximumApprovalTtlSeconds}`);
  }
  const consent = rule["consent"];
  if (!isPlainObject(consent)) errors.push(`${path}.consent must be an object`);
  else {
    checkKeys(consent, ["required", "mustCoverRecipient"], `${path}.consent`, errors);
    if (typeof consent["required"] !== "boolean") errors.push(`${path}.consent.required must be a boolean`);
    if (typeof consent["mustCoverRecipient"] !== "boolean") errors.push(`${path}.consent.mustCoverRecipient must be a boolean`);
    if (consent["mustCoverRecipient"] === true && consent["required"] !== true) {
      errors.push(`${path}.consent.mustCoverRecipient requires consent.required`);
    }
  }
  const redaction = rule["redaction"];
  if (!isPlainObject(redaction)) errors.push(`${path}.redaction must be an object`);
  else {
    checkKeys(redaction, ["reviewRequired", "reviewerRoles", "blockingCategories"], `${path}.redaction`, errors);
    if (typeof redaction["reviewRequired"] !== "boolean") errors.push(`${path}.redaction.reviewRequired must be a boolean`);
    checkSubset(redaction["reviewerRoles"], ROLES, `${path}.redaction.reviewerRoles`, errors, redaction["reviewRequired"] === true);
    checkSubset(redaction["blockingCategories"], REDACTION_CATEGORIES, `${path}.redaction.blockingCategories`, errors, false);
  }
  checkSubset(rule["allowedRecipientKinds"], RECIPIENT_KINDS, `${path}.allowedRecipientKinds`, errors, true);
  const approverRoles = rule["approverRoles"];
  if (Array.isArray(approverRoles) && approverRoles.includes("admin")) errors.push(`${path}.approverRoles must not include admin`);
  const reviewerRoles = isPlainObject(redaction) ? redaction["reviewerRoles"] : undefined;
  if (Array.isArray(reviewerRoles) && reviewerRoles.includes("admin")) errors.push(`${path}.redaction.reviewerRoles must not include admin`);
  return errors;
}

/**
 * Validate a full policy definition. Unknown fields anywhere are errors.
 * @param {unknown} def
 * @returns {{ok: true, value: PolicyDefinition} | {ok: false, errors: string[]}}
 */
export function validatePolicyDefinition(def) {
  /** @type {string[]} */
  const errors = [];
  if (!isPlainObject(def)) return { ok: false, errors: ["policy must be a JSON object"] };
  checkKeys(def, ["schema", "name", "description", "actionRules"], "policy", errors);
  if (def["schema"] !== POLICY_SCHEMA) errors.push(`policy.schema must be "${POLICY_SCHEMA}"`);
  if (typeof def["name"] !== "string" || def["name"].trim().length === 0 || def["name"].length > 200) {
    errors.push("policy.name must be a non-empty string of at most 200 characters");
  }
  if (typeof def["description"] !== "string" || def["description"].length > 2000) {
    errors.push("policy.description must be a string of at most 2000 characters");
  }
  const rules = def["actionRules"];
  if (!isPlainObject(rules)) errors.push("policy.actionRules must be an object");
  else {
    if (Object.keys(rules).length === 0) errors.push("policy.actionRules must define at least one action type");
    for (const [type, rule] of Object.entries(rules)) {
      if (!ACTION_TYPES.includes(type)) {
        errors.push(`policy.actionRules.${type} is not a known action type`);
        continue;
      }
      errors.push(...validateRule(rule, `policy.actionRules.${type}`));
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: /** @type {PolicyDefinition} */ (/** @type {unknown} */ (def)) };
}

/**
 * The policy installed by `aletheia init`. Institutions are expected to review and replace it.
 * @returns {PolicyDefinition}
 */
export function defaultPolicyDefinition() {
  return {
    schema: POLICY_SCHEMA,
    name: "Standard release policy",
    description:
      "Default v17 policy. Client notices need one reviewer approval and a redaction review. " +
      "Third-party record releases need two distinct reviewer approvals, recipient-specific client consent " +
      "and a redaction review. Agency filings need one approval, client consent and a redaction review.",
    actionRules: {
      send_client_notice: {
        requiredApprovals: 1,
        approverRoles: ["reviewer"],
        executorRoles: ["caseworker", "reviewer"],
        approvalTtlSeconds: 72 * 3600,
        consent: { required: false, mustCoverRecipient: false },
        redaction: { reviewRequired: true, reviewerRoles: ["reviewer"], blockingCategories: ["ssn", "payment_card", "bank_account"] },
        allowedRecipientKinds: ["client"],
      },
      release_records_to_third_party: {
        requiredApprovals: 2,
        approverRoles: ["reviewer"],
        executorRoles: ["reviewer"],
        approvalTtlSeconds: 24 * 3600,
        consent: { required: true, mustCoverRecipient: true },
        redaction: {
          reviewRequired: true,
          reviewerRoles: ["reviewer"],
          blockingCategories: ["ssn", "payment_card", "bank_account", "alien_number", "date_of_birth"],
        },
        allowedRecipientKinds: ["third_party"],
      },
      submit_agency_filing: {
        requiredApprovals: 1,
        approverRoles: ["reviewer"],
        executorRoles: ["caseworker", "reviewer"],
        approvalTtlSeconds: 48 * 3600,
        consent: { required: true, mustCoverRecipient: false },
        redaction: { reviewRequired: true, reviewerRoles: ["reviewer"], blockingCategories: ["payment_card", "bank_account"] },
        allowedRecipientKinds: ["agency"],
      },
    },
  };
}
