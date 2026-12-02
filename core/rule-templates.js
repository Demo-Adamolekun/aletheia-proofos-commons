// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-062 — Rule Template System: the pure registry discipline.
//
// One register for every reusable rule template an institution works
// under. This module is the registry's rulebook and nothing else: it
// validates registration records, derives each template's change
// lifecycle from its declared class, applies lifecycle transitions, and
// resolves TemplateCitations against a set of registrations. It stores
// nothing and decides nothing — a template is what work is checked
// against; the release gate (RFC-002) is what decides. Templates
// authorise nothing, and no score of any kind is computed here.
//
// Invariants (RFC-062):
//   * lifecycleRoute is a pure function of templateClass —
//     rule_of_decision travels RFC-028's amendment lifecycle, ordinary
//     templates travel RFC-057's delta lifecycle — and is never set
//     independently. A class change is itself an RFC-028 act.
//   * Adoption references name the lifecycle record that gave a version
//     effect, in the form "rfc028:<reference>" or "rfc057:<reference>".
//     Activation with a reference from the wrong lifecycle is refused.
//   * A citation resolves to at most one registered version; a citation
//     naming an unregistered or draft version is non-conformant on its
//     face, and a citation whose canonical hash differs from the
//     registered version's hash is non-conformant. Hashes are computed
//     by each kind's own discipline (RFC-038 compilation, RFC-011
//     template hash, RFC-015 configuration hashing); the registry
//     stores and resolves them and never recomputes them, so the check
//     here is equality against the registered hash — the cross-check —
//     never a second derivation.
//   * History is append-only: this module only ever produces new record
//     states (draft -> active -> superseded / retired); it never edits
//     a registration's binding fields.

/** @typedef {"workflow_definition" | "threshold_set" | "burden_table" | "draft_profile" | "prompt_template"} TemplateKind */
/** @typedef {"rule_of_decision" | "ordinary"} TemplateClass */
/** @typedef {"rfc028" | "rfc057"} LifecycleRoute */
/** @typedef {"draft" | "active" | "superseded" | "retired"} RegistrationStatus */

/**
 * @typedef {object} RuleTemplateRegistration
 * @property {"rule_template_registration"} type
 * @property {string} templateId
 * @property {TemplateKind} kind
 * @property {string} version
 * @property {string} canonicalHash
 * @property {TemplateClass} templateClass
 * @property {LifecycleRoute} lifecycleRoute
 * @property {string | null} adoptionRef
 * @property {string | null} supersedesRef
 * @property {RegistrationStatus} status
 * @property {string} registeredBy
 * @property {string} registeredAt
 */

/**
 * @typedef {object} TemplateCitation
 * @property {string} templateId
 * @property {string} version
 * @property {string} canonicalHash
 */

/** The five kinds admitted at adoption; a kind is admitted only when an RFC specifies its content. */
export const TEMPLATE_KINDS = Object.freeze(["workflow_definition", "threshold_set", "burden_table", "draft_profile", "prompt_template"]);
export const TEMPLATE_CLASSES = Object.freeze(["rule_of_decision", "ordinary"]);
export const REGISTRATION_STATUSES = Object.freeze(["draft", "active", "superseded", "retired"]);

const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEMPLATE_ID_PATTERN = /^template_[A-Za-z0-9][A-Za-z0-9_-]*$/;
const ADOPTION_REF_PATTERN = /^(rfc028|rfc057):.+$/;

/** @param {any} v */
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The lifecycle route is a pure function of the declared class.
 * @param {any} templateClass
 * @returns {LifecycleRoute | null}
 */
export function lifecycleRouteForClass(templateClass) {
  if (templateClass === "rule_of_decision") return "rfc028";
  if (templateClass === "ordinary") return "rfc057";
  return null;
}

/**
 * Which lifecycle an adoption reference belongs to, from its prefix.
 * @param {any} adoptionRef
 * @returns {LifecycleRoute | null}
 */
export function adoptionRouteOf(adoptionRef) {
  if (typeof adoptionRef !== "string") return null;
  const m = ADOPTION_REF_PATTERN.exec(adoptionRef);
  return m ? /** @type {LifecycleRoute} */ (m[1]) : null;
}

/**
 * Validate a TemplateCitation's shape.
 * @param {any} citation
 * @returns {string[]} problems (empty when the citation is well-formed)
 */
export function validateTemplateCitation(citation) {
  if (!isPlainObject(citation)) return ["citation must be an object"];
  /** @type {string[]} */
  const errors = [];
  if (typeof citation.templateId !== "string" || !TEMPLATE_ID_PATTERN.test(citation.templateId)) errors.push("citation.templateId must be a template identifier (template_<id>)");
  if (typeof citation.version !== "string" || citation.version.length === 0 || citation.version.length > 100) errors.push("citation.version must be a non-empty string of at most 100 characters");
  if (typeof citation.canonicalHash !== "string" || !HASH_PATTERN.test(citation.canonicalHash)) errors.push("citation.canonicalHash must be a sha256:<hex> hash");
  return errors;
}

/**
 * Validate a full registration record, including the route/class
 * invariant. Used for stored records; buildRegistration (below) is the
 * entry point for new ones.
 * @param {any} record
 * @returns {{ ok: boolean, errors: string[], value?: RuleTemplateRegistration }}
 */
export function validateRegistration(record) {
  if (!isPlainObject(record)) return { ok: false, errors: ["registration must be a JSON object"] };
  /** @type {string[]} */
  const errors = [];
  if (record.type !== "rule_template_registration") errors.push('registration.type must be "rule_template_registration"');
  if (typeof record.templateId !== "string" || !TEMPLATE_ID_PATTERN.test(record.templateId)) errors.push("registration.templateId must be a template identifier (template_<id>)");
  if (!TEMPLATE_KINDS.includes(record.kind)) errors.push(`registration.kind must be one of: ${TEMPLATE_KINDS.join(", ")}`);
  if (typeof record.version !== "string" || record.version.length === 0 || record.version.length > 100) errors.push("registration.version must be a non-empty string of at most 100 characters");
  if (typeof record.canonicalHash !== "string" || !HASH_PATTERN.test(record.canonicalHash)) errors.push("registration.canonicalHash must be a sha256:<hex> hash computed by the kind's own discipline");
  if (!TEMPLATE_CLASSES.includes(record.templateClass)) errors.push(`registration.templateClass must be one of: ${TEMPLATE_CLASSES.join(", ")}`);
  const route = lifecycleRouteForClass(record.templateClass);
  if (route !== null && record.lifecycleRoute !== route) errors.push(`registration.lifecycleRoute must be ${route} for templateClass ${record.templateClass} (the route is derived from the class, never set independently)`);
  if (record.adoptionRef !== null && adoptionRouteOf(record.adoptionRef) === null) errors.push('registration.adoptionRef must be null or an "rfc028:<reference>" / "rfc057:<reference>" reference');
  if (record.supersedesRef !== null && (typeof record.supersedesRef !== "string" || record.supersedesRef.length === 0 || record.supersedesRef.length > 300)) errors.push("registration.supersedesRef must be null or a non-empty reference string");
  if (!REGISTRATION_STATUSES.includes(record.status)) errors.push(`registration.status must be one of: ${REGISTRATION_STATUSES.join(", ")}`);
  // A non-draft registration must carry an adoption reference — the
  // lifecycle record that gave it effect. Which lifecycle may issue
  // that reference is enforced at the transition itself
  // (activateRegistration, reclassifyRegistration), not re-derived
  // here: a later RFC-028 reclassification legitimately changes a
  // version's class while its original adoption reference stands in
  // the record, with the change itself carried in the history.
  if (record.status !== "draft" && adoptionRouteOf(record.adoptionRef) === null) errors.push("a non-draft registration must carry an adoption reference (the lifecycle record that gave it effect)");
  if (typeof record.registeredBy !== "string" || record.registeredBy.length === 0) errors.push("registration.registeredBy must name who registered the template version");
  if (typeof record.registeredAt !== "string" || Number.isNaN(Date.parse(record.registeredAt))) errors.push("registration.registeredAt must be an RFC 3339 timestamp");
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, errors: [], value: /** @type {RuleTemplateRegistration} */ (record) };
}

/**
 * Build a new registration. Registration is the moment a template
 * version becomes citable, and every registration enters as a draft:
 * a caller may not mint an active record directly. lifecycleRoute is
 * derived from the class; an input route that disagrees is invalid.
 * @param {any} input
 * @param {{ registeredBy: string, registeredAt: string }} meta
 * @returns {{ ok: boolean, errors: string[], value?: RuleTemplateRegistration }}
 */
export function buildRegistration(input, meta) {
  if (!isPlainObject(input)) return { ok: false, errors: ["registration input must be a JSON object"] };
  if (input.status !== undefined && input.status !== "draft") return { ok: false, errors: ["a new registration enters as a draft; activation is a separate lifecycle step"] };
  const record = {
    type: "rule_template_registration",
    templateId: input.templateId,
    kind: input.kind,
    version: input.version,
    canonicalHash: input.canonicalHash,
    templateClass: input.templateClass,
    lifecycleRoute: input.lifecycleRoute ?? lifecycleRouteForClass(input.templateClass),
    adoptionRef: null,
    supersedesRef: input.supersedesRef ?? null,
    status: "draft",
    registeredBy: meta?.registeredBy,
    registeredAt: meta?.registeredAt,
  };
  return validateRegistration(record);
}

/**
 * Activate a draft registration on the adoption reference of its
 * class's lifecycle. A rule of decision presented with an RFC-057
 * delta reference is refused — the refusal, not an editor's memory,
 * keeps the delta path from becoming the cheap amendment path.
 * @param {RuleTemplateRegistration} record
 * @param {any} adoptionRef
 * @returns {{ ok: boolean, errors: string[], value?: RuleTemplateRegistration }}
 */
export function activateRegistration(record, adoptionRef) {
  const checked = validateRegistration(record);
  if (!checked.ok) return checked;
  if (record.status !== "draft") return { ok: false, errors: [`only a draft registration can be activated (this version is ${record.status})`] };
  const route = adoptionRouteOf(adoptionRef);
  if (route === null) return { ok: false, errors: ['activation requires an adoption reference of the form "rfc028:<reference>" or "rfc057:<reference>"'] };
  if (route !== record.lifecycleRoute) {
    return { ok: false, errors: [`a ${record.templateClass} template takes effect only through its lifecycle route ${record.lifecycleRoute} (${record.lifecycleRoute === "rfc028" ? "RFC-028's amendment lifecycle" : "RFC-057's delta lifecycle"}); an ${route} reference does not activate it`] };
  }
  return { ok: true, errors: [], value: { ...record, status: "active", adoptionRef } };
}

/**
 * Advance a registration to superseded or retired. Supersession and
 * retirement are new states recorded against the version; the record
 * itself is never edited or deleted.
 * @param {RuleTemplateRegistration} record
 * @param {any} toStatus
 * @returns {{ ok: boolean, errors: string[], value?: RuleTemplateRegistration }}
 */
export function transitionRegistration(record, toStatus) {
  const checked = validateRegistration(record);
  if (!checked.ok) return checked;
  if (toStatus !== "superseded" && toStatus !== "retired") return { ok: false, errors: ["transition target must be superseded or retired"] };
  const allowed = record.status === "active" || (record.status === "draft" && toStatus === "retired");
  if (!allowed) return { ok: false, errors: [`a ${record.status} registration cannot become ${toStatus}`] };
  return { ok: true, errors: [], value: { ...record, status: toStatus } };
}

/**
 * Reclassify a template version. A class change is itself an RFC-028
 * act, whichever direction it travels: the adoption reference must be
 * an RFC-028 record, and the derived route follows the new class.
 * @param {RuleTemplateRegistration} record
 * @param {any} newClass
 * @param {any} adoptionRef
 * @returns {{ ok: boolean, errors: string[], value?: RuleTemplateRegistration }}
 */
export function reclassifyRegistration(record, newClass, adoptionRef) {
  const checked = validateRegistration(record);
  if (!checked.ok) return checked;
  if (!TEMPLATE_CLASSES.includes(newClass)) return { ok: false, errors: [`new class must be one of: ${TEMPLATE_CLASSES.join(", ")}`] };
  if (newClass === record.templateClass) return { ok: false, errors: ["reclassification must change the template's class"] };
  if (adoptionRouteOf(adoptionRef) !== "rfc028") return { ok: false, errors: ["a class change is an RFC-028 act; the adoption reference must be an RFC-028 record"] };
  const route = lifecycleRouteForClass(newClass);
  if (route === null) return { ok: false, errors: [`new class must be one of: ${TEMPLATE_CLASSES.join(", ")}`] };
  return { ok: true, errors: [], value: { ...record, templateClass: newClass, lifecycleRoute: route } };
}

/**
 * Resolve a set of TemplateCitations against registrations. Each
 * citation resolves to at most one registered version (templateId +
 * version); the registered hash is cross-checked, never recomputed.
 * @param {any} citations
 * @param {RuleTemplateRegistration[]} registrations
 * @returns {{ conformant: boolean, problems: string[], results: { citation: any, outcome: string, inForce: boolean, registration: RuleTemplateRegistration | null }[] }}
 */
export function resolveCitations(citations, registrations) {
  if (!Array.isArray(citations)) return { conformant: false, problems: ["citations must be an array"], results: [] };
  /** @type {string[]} */
  const problems = [];
  const results = citations.map((citation, i) => {
    if (validateTemplateCitation(citation).length > 0) {
      problems.push(`citation ${i}: malformed template citation`);
      return { citation, outcome: "malformed", inForce: false, registration: null };
    }
    const reg = registrations.find((r) => r.templateId === citation.templateId && r.version === citation.version) ?? null;
    if (!reg) {
      problems.push(`citation ${citation.templateId}@${citation.version}: unregistered template version`);
      return { citation, outcome: "unregistered", inForce: false, registration: null };
    }
    if (reg.canonicalHash !== citation.canonicalHash) {
      problems.push(`citation ${citation.templateId}@${citation.version}: canonical hash does not match the registered version`);
      return { citation, outcome: "hash_mismatch", inForce: false, registration: reg };
    }
    if (reg.status === "draft") {
      problems.push(`citation ${citation.templateId}@${citation.version}: cites a draft template version`);
      return { citation, outcome: "draft", inForce: false, registration: reg };
    }
    return { citation, outcome: "resolved", inForce: reg.status === "active", registration: reg };
  });
  return { conformant: problems.length === 0, problems, results };
}

/**
 * The verifier form of the citation check: the list of problems with a
 * citation set, empty when every citation resolves to a registered,
 * non-draft version with a matching hash. Mirrored exactly by
 * check_template_citations in verifier/python/aletheia_verify.py.
 * @param {any} citations
 * @param {RuleTemplateRegistration[]} registrations
 * @returns {string[]}
 */
export function checkTemplateCitations(citations, registrations) {
  return resolveCitations(citations, registrations).problems;
}

/**
 * The citations in force: one TemplateCitation per active registered
 * version, sorted by templateId then version, so the registry state
 * recomputes identically from the same registrations in any order.
 * @param {RuleTemplateRegistration[]} registrations
 * @returns {TemplateCitation[]}
 */
export function inForceCitations(registrations) {
  return registrations
    .filter((r) => r.status === "active")
    .map((r) => ({ templateId: r.templateId, version: r.version, canonicalHash: r.canonicalHash }))
    .sort((a, b) => (a.templateId === b.templateId ? (a.version < b.version ? -1 : a.version > b.version ? 1 : 0) : a.templateId < b.templateId ? -1 : 1));
}
