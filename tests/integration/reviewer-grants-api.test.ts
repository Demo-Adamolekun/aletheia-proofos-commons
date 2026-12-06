// External Reviewer Access Grants API (RFC-076).
//
// Covers the whole grant lifecycle over HTTP: permission-gated issuance,
// fail-closed issuance validation, receipted allowed access, recorded
// refusals (scope excess, out-of-scope matter, wrong reviewer, expiry,
// revocation), and read access for the auditor role. Synthetic data only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const MATTER = { title: "SYNTHETIC reviewer grant matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true };

test("reviewer access grants: issuance, receipted access, recorded refusals, revocation", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    const admin = await env.as("admin");
    const cw = await env.as("caseworker");
    const r1 = await env.as("reviewer1");
    const r2 = await env.as("reviewer2");
    const auditor = await env.as("auditor");

    const m1 = await cw.post("/api/matters", MATTER);
    assert.equal(m1.status, 201, m1.text);
    const matterId = m1.body.matter.id as string;
    const m2 = await cw.post("/api/matters", { ...MATTER, title: "SYNTHETIC other matter" });
    const otherMatterId = m2.body.matter.id as string;

    const inTwoHours = new Date(env.clock.now().getTime() + 2 * 3600_000).toISOString();
    const grantBody = { reviewerUserId: env.users.reviewer1.id, matterScope: [matterId], artifactScope: "redacted_bundle", expiresAt: inTwoHours };

    // Permissions: anonymous is unauthenticated; roles without grants.manage cannot issue.
    assert.equal((await anon.get("/api/reviewer-grants")).status, 401);
    assert.equal((await cw.post("/api/reviewer-grants", grantBody)).status, 403);
    assert.equal((await auditor.post("/api/reviewer-grants", grantBody)).status, 403);
    assert.equal((await r1.post("/api/reviewer-grants", grantBody)).status, 403);

    // Issuance validation (negative): each failure is a refusal to issue, never a partial grant.
    const emptyScope = await admin.post("/api/reviewer-grants", { ...grantBody, matterScope: [] });
    assert.equal(emptyScope.status, 400, emptyScope.text);
    const pastExpiry = await admin.post("/api/reviewer-grants", { ...grantBody, expiresAt: new Date(env.clock.now().getTime() - 60_000).toISOString() });
    assert.equal(pastExpiry.status, 400, pastExpiry.text);
    assert.equal(pastExpiry.body.error.code, "GRANT_EXPIRY_IN_PAST");
    const ghostReviewer = await admin.post("/api/reviewer-grants", { ...grantBody, reviewerUserId: "user_does_not_exist" });
    assert.equal(ghostReviewer.status, 400, ghostReviewer.text);
    assert.equal(ghostReviewer.body.error.code, "GRANT_REVIEWER_NOT_FOUND");
    const ghostMatter = await admin.post("/api/reviewer-grants", { ...grantBody, matterScope: ["matter_does_not_exist"] });
    assert.equal(ghostMatter.status, 400, ghostMatter.text);
    assert.equal(ghostMatter.body.error.code, "GRANT_MATTER_NOT_FOUND");
    const badScopeClass = await admin.post("/api/reviewer-grants", { ...grantBody, artifactScope: "everything" });
    assert.equal(badScopeClass.status, 400, badScopeClass.text);
    assert.deepEqual((await admin.get("/api/reviewer-grants")).body.grants, []);

    // Happy path: issuance.
    const issued = await admin.post("/api/reviewer-grants", grantBody);
    assert.equal(issued.status, 201, issued.text);
    const grant = issued.body.grant;
    assert.equal(grant.status, "active");
    assert.equal(grant.reviewerUserId, env.users.reviewer1.id);
    assert.deepEqual(grant.matterScope, [matterId]);
    assert.equal(grant.artifactScope, "redacted_bundle");
    const grantId = grant.grantId as string;

    // Read access (feature parity): every signed-in role may open the
    // grants page — caseworker and reviewer read the list and the detail
    // (grants.read), exactly as the auditor already could. Management
    // stays admin-only: a caseworker revoking is still refused.
    const cwList = await cw.get("/api/reviewer-grants");
    assert.equal(cwList.status, 200, cwList.text);
    assert.equal(cwList.body.grants.length, 1);
    assert.equal((await r1.get("/api/reviewer-grants")).status, 200);
    assert.equal((await cw.get(`/api/reviewer-grants/${grantId}`)).status, 200);
    assert.equal((await r2.get(`/api/reviewer-grants/${grantId}`)).status, 200);
    assert.equal((await cw.post(`/api/reviewer-grants/${grantId}/revoke`, {})).status, 403);

    // Allowed exercises are receipted (granted scope, and a narrower one).
    const a1 = await r1.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "evidence-bundle", requestedScope: "redacted_bundle" });
    assert.equal(a1.status, 201, a1.text);
    assert.equal(a1.body.receipt.grantId, grantId);
    assert.equal(a1.body.receipt.scopeExercised, "redacted_bundle");
    const a2 = await r1.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "matter-summary", requestedScope: "metadata_only" });
    assert.equal(a2.status, 201, a2.text);

    // Refused exercises are recorded: scope excess, out-of-scope matter, wrong reviewer.
    const excess = await r1.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "raw-file", requestedScope: "specific_artifacts" });
    assert.equal(excess.status, 403, excess.text);
    assert.equal(excess.body.error.code, "GRANT_ACCESS_REFUSED");
    const outOfScope = await r1.post(`/api/reviewer-grants/${grantId}/access`, { matterId: otherMatterId, artifactRef: "evidence-bundle", requestedScope: "metadata_only" });
    assert.equal(outOfScope.status, 403, outOfScope.text);
    const wrongReviewer = await r2.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "evidence-bundle", requestedScope: "metadata_only" });
    assert.equal(wrongReviewer.status, 403, wrongReviewer.text);

    // The auditor reads the grant with its receipts and refusals.
    const detail = await auditor.get(`/api/reviewer-grants/${grantId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.body.receipts.length, 2);
    assert.equal(detail.body.refusals.length, 3);
    const reasons = detail.body.refusals.map((r: { reasons: string[] }) => r.reasons[0]).sort();
    assert.deepEqual(reasons, ["MATTER_OUT_OF_SCOPE", "NOT_THE_NAMED_REVIEWER", "SCOPE_EXCEEDS_GRANT"]);
    assert.ok(detail.body.refusals.every((r: { refusingPolicy: string }) => r.refusingPolicy === "RFC-076 external reviewer access grant"));

    // Expiry: after the grant's window, access is refused and recorded.
    env.clock.advanceSeconds(3 * 3600);
    const expired = await r1.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "evidence-bundle", requestedScope: "metadata_only" });
    assert.equal(expired.status, 403, expired.text);
    const afterExpiry = await auditor.get(`/api/reviewer-grants/${grantId}`);
    assert.equal(afterExpiry.body.refusals.length, 4);
    assert.equal(afterExpiry.body.refusals.at(-1).reasons[0], "GRANT_EXPIRED");
    assert.equal(afterExpiry.body.receipts.length, 2, "an expired access attempt must not write a receipt");

    // Revocation: immediate, recorded, and idempotent.
    const second = await admin.post("/api/reviewer-grants", { ...grantBody, expiresAt: new Date(env.clock.now().getTime() + 3600_000).toISOString() });
    assert.equal(second.status, 201, second.text);
    const secondId = second.body.grant.grantId as string;
    const revoked = await admin.post(`/api/reviewer-grants/${secondId}/revoke`, {});
    assert.equal(revoked.status, 200, revoked.text);
    assert.equal(revoked.body.grant.status, "revoked");
    assert.ok(revoked.body.grant.revokedAt);
    const afterRevoke = await r1.post(`/api/reviewer-grants/${secondId}/access`, { matterId, artifactRef: "evidence-bundle", requestedScope: "metadata_only" });
    assert.equal(afterRevoke.status, 403, afterRevoke.text);
    const revokedAgain = await admin.post(`/api/reviewer-grants/${secondId}/revoke`, {});
    assert.equal(revokedAgain.status, 200, revokedAgain.text);
    assert.equal(revokedAgain.body.grant.status, "revoked");

    // Unknown grants are 404s, not silent successes.
    assert.equal((await auditor.get("/api/reviewer-grants/grant_missing")).status, 404);
    assert.equal((await admin.post("/api/reviewer-grants/grant_missing/revoke", {})).status, 404);
    const missingAccess = await r1.post("/api/reviewer-grants/grant_missing/access", { matterId, artifactRef: "x", requestedScope: "metadata_only" });
    assert.equal(missingAccess.status, 404, missingAccess.text);
  } finally {
    await env.close();
  }
});
