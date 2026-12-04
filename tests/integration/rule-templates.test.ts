// RFC-062 Rule Template System — HTTP surface.
// POST /api/v1/rule-templates registers a draft; activation requires the
// adoption reference of the template class's own lifecycle (RFC-028 for a
// rule of decision, RFC-057 for an ordinary template) and supersedes the
// previously active version of the same template; citations resolve
// against the registry and a matter's citation set records only citations
// to active registered versions.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const HASH_A = `sha256:${"a".repeat(64)}`;
const HASH_B = `sha256:${"b".repeat(64)}`;

describe("RFC-062 rule template registry API", () => {
  test("register → activate → resolve → matter citations, with lifecycle routing enforced", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const cw = await env.as("caseworker");

      // Registration is an administrator act (policies.manage).
      const denied = await cw.post("/api/v1/rule-templates", {
        templateId: "template_thresholds",
        kind: "threshold_set",
        version: "1.0.0",
        canonicalHash: HASH_A,
        templateClass: "rule_of_decision",
      });
      assert.equal(denied.status, 403);

      const created = await admin.post("/api/v1/rule-templates", {
        templateId: "template_thresholds",
        kind: "threshold_set",
        version: "1.0.0",
        canonicalHash: HASH_A,
        templateClass: "rule_of_decision",
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.equal(created.body.registration.status, "draft");
      assert.equal(created.body.registration.lifecycleRoute, "rfc028");
      assert.equal(created.body.registration.adoptionRef, null);

      // Duplicate (templateId, version) is a conflict, not an edit: history is append-only.
      const dup = await admin.post("/api/v1/rule-templates", {
        templateId: "template_thresholds",
        kind: "threshold_set",
        version: "1.0.0",
        canonicalHash: HASH_B,
        templateClass: "rule_of_decision",
      });
      assert.equal(dup.status, 409);

      // A rule of decision may not be activated on an RFC-057 delta.
      const wrongRoute = await admin.post("/api/v1/rule-templates/template_thresholds/activate", { version: "1.0.0", adoptionRef: "rfc057:delta-1" });
      assert.equal(wrongRoute.status, 400, JSON.stringify(wrongRoute.body));

      // A citation to the draft version is non-conformant.
      const draftResolve = await cw.post("/api/v1/rule-templates/resolve", {
        citations: [{ templateId: "template_thresholds", version: "1.0.0", canonicalHash: HASH_A }],
      });
      assert.equal(draftResolve.status, 200);
      assert.equal(draftResolve.body.report.conformant, false);
      assert.deepEqual(draftResolve.body.report.problems, ["citation template_thresholds@1.0.0: cites a draft template version"]);

      const activated = await admin.post("/api/v1/rule-templates/template_thresholds/activate", { version: "1.0.0", adoptionRef: "rfc028:entry-1" });
      assert.equal(activated.status, 200, JSON.stringify(activated.body));
      assert.equal(activated.body.registration.status, "active");
      assert.equal(activated.body.registration.adoptionRef, "rfc028:entry-1");

      // A second version, once activated, supersedes the first.
      const v2 = await admin.post("/api/v1/rule-templates", {
        templateId: "template_thresholds",
        kind: "threshold_set",
        version: "2.0.0",
        canonicalHash: HASH_B,
        templateClass: "rule_of_decision",
        supersedesRef: "template_thresholds@1.0.0",
      });
      assert.equal(v2.status, 201, JSON.stringify(v2.body));
      const activated2 = await admin.post("/api/v1/rule-templates/template_thresholds/activate", { version: "2.0.0", adoptionRef: "rfc028:entry-2" });
      assert.equal(activated2.status, 200, JSON.stringify(activated2.body));

      const got = await cw.get("/api/v1/rule-templates/template_thresholds");
      assert.equal(got.status, 200);
      const byVersion = new Map(got.body.versions.map((r: { version: string; status: string }) => [r.version, r.status]));
      assert.equal(byVersion.get("1.0.0"), "superseded");
      assert.equal(byVersion.get("2.0.0"), "active");
      assert.ok(Array.isArray(got.body.history) && got.body.history.length >= 4, JSON.stringify(got.body.history));

      const list = await cw.get("/api/v1/rule-templates?kind=threshold_set&status=active");
      assert.equal(list.status, 200);
      assert.deepEqual(list.body.registrations.map((r: { version: string }) => r.version), ["2.0.0"]);

      const resolved = await cw.post("/api/v1/rule-templates/resolve", {
        citations: [{ templateId: "template_thresholds", version: "2.0.0", canonicalHash: HASH_B }],
      });
      assert.equal(resolved.body.report.conformant, true);
      assert.equal(resolved.body.report.results[0].registration.templateClass, "rule_of_decision");

      // Matter citation set: only citations to active registered versions may be recorded.
      const matter = await cw.post("/api/matters", { title: "SYNTHETIC housing matter", category: "housing", clientName: "Jordan Example", description: "Synthetic matter for RFC-062 citation recording.", isSynthetic: true });
      assert.equal(matter.status, 201, JSON.stringify(matter.body));
      const matterId = matter.body.matter.id;

      const badCite = await cw.post(`/api/v1/matters/${matterId}/rule-citations`, {
        citations: [{ templateId: "template_thresholds", version: "1.0.0", canonicalHash: HASH_A }],
      });
      assert.equal(badCite.status, 400, JSON.stringify(badCite.body));

      const cited = await cw.post(`/api/v1/matters/${matterId}/rule-citations`, {
        citations: [{ templateId: "template_thresholds", version: "2.0.0", canonicalHash: HASH_B }],
      });
      assert.equal(cited.status, 201, JSON.stringify(cited.body));

      const set = await cw.get(`/api/v1/matters/${matterId}/rule-citations`);
      assert.equal(set.status, 200);
      assert.deepEqual(set.body.citations, [{ templateId: "template_thresholds", version: "2.0.0", canonicalHash: HASH_B }]);
      assert.equal(set.body.report.conformant, true);
      assert.equal(set.body.report.results[0].registration.status, "active");
    } finally {
      await env.close();
    }
  });

  test("an ordinary template activates on a deployed delta; reclassification requires RFC-028", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const created = await admin.post("/api/v1/rule-templates", {
        templateId: "template_letter",
        kind: "draft_profile",
        version: "1.0.0",
        canonicalHash: HASH_A,
        templateClass: "ordinary",
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.equal(created.body.registration.lifecycleRoute, "rfc057");

      const byDelta = await admin.post("/api/v1/rule-templates/template_letter/reclassify", { version: "1.0.0", newClass: "rule_of_decision", adoptionRef: "rfc057:delta-2" });
      assert.equal(byDelta.status, 400);

      const activated = await admin.post("/api/v1/rule-templates/template_letter/activate", { version: "1.0.0", adoptionRef: "rfc057:delta-2" });
      assert.equal(activated.status, 200, JSON.stringify(activated.body));

      const reclassified = await admin.post("/api/v1/rule-templates/template_letter/reclassify", { version: "1.0.0", newClass: "rule_of_decision", adoptionRef: "rfc028:entry-9" });
      assert.equal(reclassified.status, 200, JSON.stringify(reclassified.body));
      assert.equal(reclassified.body.registration.templateClass, "rule_of_decision");
      assert.equal(reclassified.body.registration.lifecycleRoute, "rfc028");

      const retired = await admin.post("/api/v1/rule-templates/template_letter/retire", { version: "1.0.0" });
      assert.equal(retired.status, 200, JSON.stringify(retired.body));
      assert.equal(retired.body.registration.status, "retired");

      const missing = await admin.get("/api/v1/rule-templates/template_nope");
      assert.equal(missing.status, 404);
    } finally {
      await env.close();
    }
  });
});
