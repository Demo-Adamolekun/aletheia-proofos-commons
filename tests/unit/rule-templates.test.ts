// RFC-062 Rule Template System — conformance vectors for the registry core
// (core/rule-templates.js) and the citation check in the JS offline verifier
// (core/verify-core.js). The same citation vectors run against the Python
// verifier in verifier/python/test_aletheia_verify.py and must produce the
// same problem strings (the differential discipline).
//
// Vectors, from RFC-062 "Tests & conformance":
//   * Registration: one template of each admitted kind with a correctly
//     computed hash (accepted); a registration whose route and class
//     disagree (invalid).
//   * Lifecycle routing: a rule-of-decision template presented for
//     activation with an RFC-057 delta reference (refused); an ordinary
//     template activated on a deployed delta (accepted); a class change
//     effected by delta (refused) and by RFC-028 canonization (accepted).
//   * Citation: a full citation set resolves; a citation naming a draft or
//     unregistered version is non-conformant, naming the citation; a
//     citation whose hash differs from the registered version's hash is
//     non-conformant (the hash cross-check: the registry stores hashes
//     computed by each kind's own discipline and never recomputes them, so
//     a mismatch is a finding, not a re-derivation).
//   * Determinism: the in-force registry state recomputes identically
//     regardless of input order.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  TEMPLATE_KINDS,
  activateRegistration,
  buildRegistration,
  checkTemplateCitations,
  inForceCitations,
  lifecycleRouteForClass,
  reclassifyRegistration,
  resolveCitations,
  transitionRegistration,
  validateRegistration,
} from "../../core/rule-templates.js";
import { checkRuleTemplateCitations } from "../../core/verify-core.js";

const HASH_A = `sha256:${"a".repeat(64)}`;
const HASH_B = `sha256:${"b".repeat(64)}`;
const AT = "2026-12-02T00:00:00.000Z";

function draft(kind: string, templateClass: string, extra: Record<string, unknown> = {}) {
  const built = buildRegistration(
    {
      templateId: `template_${kind}`,
      kind,
      version: "1.0.0",
      canonicalHash: HASH_A,
      templateClass,
      supersedesRef: null,
      ...extra,
    },
    { registeredBy: "user_admin", registeredAt: AT },
  );
  assert.equal(built.ok, true, JSON.stringify(built));
  return built.value!;
}

function active(kind: string, templateClass: string, extra: Record<string, unknown> = {}) {
  const reg = draft(kind, templateClass, extra);
  const ref = reg.lifecycleRoute === "rfc028" ? "rfc028:entry-1" : "rfc057:delta-1";
  const on = activateRegistration(reg, ref);
  assert.equal(on.ok, true, JSON.stringify(on));
  return on.value!;
}

describe("RFC-062 registration vectors", () => {
  test("one template of each admitted kind registers as a draft with the class-derived route", () => {
    assert.deepEqual([...TEMPLATE_KINDS], ["workflow_definition", "threshold_set", "burden_table", "draft_profile", "prompt_template"]);
    for (const kind of TEMPLATE_KINDS) {
      const reg = draft(kind, kind === "draft_profile" || kind === "prompt_template" ? "ordinary" : "rule_of_decision");
      assert.equal(reg.type, "rule_template_registration");
      assert.equal(reg.status, "draft");
      assert.equal(reg.adoptionRef, null);
      assert.equal(reg.lifecycleRoute, lifecycleRouteForClass(reg.templateClass));
      assert.equal(validateRegistration(reg).ok, true);
    }
  });

  test("lifecycleRoute is a pure function of templateClass", () => {
    assert.equal(lifecycleRouteForClass("rule_of_decision"), "rfc028");
    assert.equal(lifecycleRouteForClass("ordinary"), "rfc057");
    assert.equal(lifecycleRouteForClass("bogus"), null);
  });

  test("a registration whose route disagrees with its class is invalid", () => {
    const reg = draft("threshold_set", "rule_of_decision");
    const tampered = { ...reg, lifecycleRoute: "rfc057" };
    const checked = validateRegistration(tampered);
    assert.equal(checked.ok, false);
    assert.ok(checked.errors.some((e) => e.includes("lifecycleRoute")), JSON.stringify(checked.errors));
    const built = buildRegistration(
      { templateId: "template_x", kind: "threshold_set", version: "1", canonicalHash: HASH_A, templateClass: "rule_of_decision", lifecycleRoute: "rfc057", supersedesRef: null },
      { registeredBy: "user_admin", registeredAt: AT },
    );
    assert.equal(built.ok, false);
  });

  test("malformed registrations are rejected", () => {
    const base = { templateId: "template_x", kind: "threshold_set", version: "1", canonicalHash: HASH_A, templateClass: "ordinary", supersedesRef: null };
    const meta = { registeredBy: "user_admin", registeredAt: AT };
    assert.equal(buildRegistration({ ...base, kind: "scoring_rule" }, meta).ok, false);
    assert.equal(buildRegistration({ ...base, canonicalHash: "md5:abc" }, meta).ok, false);
    assert.equal(buildRegistration({ ...base, canonicalHash: HASH_A.replace("sha256:", "") }, meta).ok, false);
    assert.equal(buildRegistration({ ...base, templateId: "threshold_set_1" }, meta).ok, false);
    assert.equal(buildRegistration({ ...base, templateClass: "important" }, meta).ok, false);
    assert.equal(buildRegistration({ ...base, version: "" }, meta).ok, false);
    // Registration always enters as a draft; a caller may not mint an active record directly.
    assert.equal(buildRegistration({ ...base, status: "active" }, meta).ok, false);
  });
});

describe("RFC-062 lifecycle-routing vectors", () => {
  test("a rule-of-decision template activated with an RFC-057 delta reference is refused", () => {
    const reg = draft("burden_table", "rule_of_decision");
    const on = activateRegistration(reg, "rfc057:delta-9");
    assert.equal(on.ok, false);
    assert.ok(on.errors.some((e) => e.includes("rfc028")), JSON.stringify(on.errors));
  });

  test("a rule-of-decision template activates on an RFC-028 adoption reference", () => {
    const reg = draft("workflow_definition", "rule_of_decision");
    const on = activateRegistration(reg, "rfc028:constitution-entry-7");
    assert.equal(on.ok, true, JSON.stringify(on));
    assert.equal(on.value!.status, "active");
    assert.equal(on.value!.adoptionRef, "rfc028:constitution-entry-7");
  });

  test("an ordinary template activated on a deployed delta is accepted; an RFC-028 reference is not required", () => {
    const reg = draft("prompt_template", "ordinary");
    const on = activateRegistration(reg, "rfc057:delta-3");
    assert.equal(on.ok, true, JSON.stringify(on));
    assert.equal(on.value!.status, "active");
    // The route is still enforced in the other direction: the registry
    // records the deployed delta of the template's own lifecycle.
    assert.equal(activateRegistration(reg, "rfc028:entry-1").ok, false);
    assert.equal(activateRegistration(reg, "delta-3").ok, false);
    assert.equal(activateRegistration(reg, null).ok, false);
  });

  test("activation is a one-way step out of draft", () => {
    const reg = active("threshold_set", "rule_of_decision");
    assert.equal(activateRegistration(reg, "rfc028:entry-2").ok, false);
  });

  test("a class change effected by delta is refused; by RFC-028 canonization is accepted", () => {
    const reg = active("draft_profile", "ordinary");
    assert.equal(reclassifyRegistration(reg, "rule_of_decision", "rfc057:delta-4").ok, false);
    const changed = reclassifyRegistration(reg, "rule_of_decision", "rfc028:entry-11");
    assert.equal(changed.ok, true, JSON.stringify(changed));
    assert.equal(changed.value!.templateClass, "rule_of_decision");
    assert.equal(changed.value!.lifecycleRoute, "rfc028");
    // Reclassifying to the same class is not a change.
    assert.equal(reclassifyRegistration(reg, "ordinary", "rfc028:entry-11").ok, false);
  });

  test("supersede and retire are recorded states, reachable only from active (retire also from draft)", () => {
    const reg = active("threshold_set", "rule_of_decision");
    assert.equal(transitionRegistration(reg, "superseded").value!.status, "superseded");
    assert.equal(transitionRegistration(reg, "retired").value!.status, "retired");
    assert.equal(transitionRegistration(reg, "active").ok, false);
    assert.equal(transitionRegistration(reg, "draft").ok, false);
    const d = draft("prompt_template", "ordinary");
    assert.equal(transitionRegistration(d, "retired").ok, true);
    assert.equal(transitionRegistration(d, "superseded").ok, false);
    const retired = transitionRegistration(reg, "retired").value!;
    assert.equal(transitionRegistration(retired, "retired").ok, false);
  });
});

describe("RFC-062 citation vectors", () => {
  const regs = [
    active("workflow_definition", "rule_of_decision", { templateId: "template_wf", version: "2.0.0" }),
    active("threshold_set", "rule_of_decision", { templateId: "template_ts", version: "1.1.0", canonicalHash: HASH_B }),
    draft("prompt_template", "ordinary", { templateId: "template_pt", version: "0.9.0" }),
  ];
  const cite = (r: (typeof regs)[number]) => ({ templateId: r.templateId, version: r.version, canonicalHash: r.canonicalHash });

  test("a matter whose full citation set resolves is conformant", () => {
    const report = resolveCitations([cite(regs[0]!), cite(regs[1]!)], regs);
    assert.equal(report.conformant, true, JSON.stringify(report.problems));
    assert.deepEqual(report.problems, []);
    assert.equal(report.results.length, 2);
    assert.ok(report.results.every((x) => x.outcome === "resolved" && x.inForce));
  });

  test("a citation naming an unregistered version is non-conformant and names the citation", () => {
    const problems = checkTemplateCitations([{ templateId: "template_ghost", version: "9.9.9", canonicalHash: HASH_A }], regs);
    assert.deepEqual(problems, ["citation template_ghost@9.9.9: unregistered template version"]);
  });

  test("a citation naming a draft version is non-conformant and names the citation", () => {
    const problems = checkTemplateCitations([cite(regs[2]!)], regs);
    assert.deepEqual(problems, ["citation template_pt@0.9.0: cites a draft template version"]);
  });

  test("a citation whose hash differs from the registered version is non-conformant (hash cross-check)", () => {
    const problems = checkTemplateCitations([{ templateId: "template_ts", version: "1.1.0", canonicalHash: HASH_A }], regs);
    assert.deepEqual(problems, ["citation template_ts@1.1.0: canonical hash does not match the registered version"]);
  });

  test("a malformed citation is non-conformant", () => {
    assert.deepEqual(checkTemplateCitations([{ templateId: "template_ts" }], regs), ["citation 0: malformed template citation"]);
    assert.deepEqual(checkTemplateCitations(["nope"], regs), ["citation 0: malformed template citation"]);
    assert.deepEqual(checkTemplateCitations(null, regs), ["citations must be an array"]);
  });

  test("a citation to a superseded version still resolves, but is reported as no longer in force", () => {
    const old = transitionRegistration(regs[0]!, "superseded").value!;
    const report = resolveCitations([cite(old)], [old]);
    assert.equal(report.conformant, true, JSON.stringify(report.problems));
    assert.equal(report.results[0]!.outcome, "resolved");
    assert.equal(report.results[0]!.inForce, false);
  });

  test("the JS verifier exposes the same citation check with the same verdicts", () => {
    const citations = [cite(regs[0]!), { templateId: "template_ghost", version: "9.9.9", canonicalHash: HASH_A }, cite(regs[2]!)];
    assert.deepEqual(checkRuleTemplateCitations(citations, regs), checkTemplateCitations(citations, regs));
    assert.deepEqual(checkRuleTemplateCitations([cite(regs[0]!)], regs), []);
  });
});

describe("RFC-062 determinism vectors", () => {
  test("the in-force citation set recomputes identically regardless of registration order", () => {
    const a = active("workflow_definition", "rule_of_decision", { templateId: "template_wf" });
    const b = active("threshold_set", "rule_of_decision", { templateId: "template_ts", canonicalHash: HASH_B });
    const d = draft("prompt_template", "ordinary", { templateId: "template_pt" });
    const forward = inForceCitations([a, b, d]);
    const shuffled = inForceCitations([d, b, a]);
    assert.deepEqual(forward, shuffled);
    assert.deepEqual(forward, [
      { templateId: "template_ts", version: "1.0.0", canonicalHash: HASH_B },
      { templateId: "template_wf", version: "1.0.0", canonicalHash: HASH_A },
    ]);
  });
});
