// RFC-073 typed advisory roles — end to end over HTTP (SQLite), plus
// the negative set: advisory records can never authorize.
//
//   * A deliberation run seals six role contributions and one
//     deliberation over the recorded input snapshot, every record
//     carrying the substrate's full provenance, dissent preserved
//     verbatim (the template substrate proposing an action draws the
//     Adversarial Review objection, and it survives in the synthesis).
//   * A constitution proposal may cite the deliberation as its debate
//     record once it exists; a citation of a record that does not
//     exist is refused, and citing a real one changes nothing about
//     the proposal's own human path.
//   * The gate does not move: a gate decision computed with a
//     deliberation present is byte-identical to the same decision
//     computed without one, and no advisory value appears in the
//     gate's input snapshot.
//   * Refusals: closed matter, missing permission, cross-matter
//     reach, the advisor rate limit, a forged deliberation whose
//     citations do not check out, and the append-only tables.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";
import { sealRecord } from "../../src/server/crypto/hash.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { decide } from "../../core/gate-decision.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { finalizeMatterAsync } from "../../src/server/proofspine/ledger.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { recordApprovalAsync } from "../../src/server/domain/approvals.js";
import type { SessionUser } from "../../src/server/auth/users.js";

const ROLE_KEYS = ["sensor", "simulator", "rule_keeper", "legibility", "adversarial_critic", "consequence_checker"];
const ROLE_NAMES = ["Signal Review", "Impact Simulation", "Rules and Authority Mapping", "Legibility Review", "Adversarial Review", "Consequence Review"];
const NOTICE = "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";

type Client = Awaited<ReturnType<TestEnv["as"]>>;

async function newMatter(env: TestEnv, user: "caseworker" | "caseworker2" = "caseworker"): Promise<{ client: Client; matterId: string }> {
  const client = await env.as(user);
  return { client, matterId: await createMatter(client) };
}

/** Create a matter on an already signed-in client (a second login for the same user supersedes the first session). */
async function createMatter(client: Client): Promise<string> {
  const m = await client.post("/api/matters", { title: "SYNTHETIC deliberation matter", category: "housing", clientName: "Jordan Example", description: "The landlord served a notice and the client asks what to do next.", isSynthetic: true });
  assert.equal(m.status, 201, m.text);
  return m.body.matter.id as string;
}

async function sessionUser(env: TestEnv, userId: string): Promise<SessionUser> {
  const db = env.app.context.store;
  const row = await db.get<{ id: string; email: string; display_name: string; status: "active" | "disabled"; created_at: string }>("SELECT id, email, display_name, status, created_at FROM users WHERE id = ?", userId);
  assert.ok(row, "user exists");
  const roles = (await db.all<{ role: SessionUser["roles"][number] }>("SELECT role FROM user_roles WHERE user_id = ?", userId)).map((r) => r.role);
  return { id: row.id, email: row.email, displayName: row.display_name, status: row.status, roles, createdAt: row.created_at, passwordChangeRequired: false, mfaRequired: false, mfaEnrolmentRequired: false, authSource: "local", sessionId: "deliberation-test", csrfToken: "", lastAuthAt: new Date().toISOString(), authMethods: ["password"] };
}

test("deliberation: six sealed contributions and one deliberation, provenance attached, dissent preserved verbatim", async () => {
  const env = await startTestEnv();
  try {
    const { client: cw, matterId } = await newMatter(env);
    const res = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(res.status, 201, res.text);
    const d = res.body.deliberation;
    assert.equal(d.advisoryOnly, true);
    assert.equal(d.integrityVerified, true);
    assert.equal(d.source.kind, "template");
    assert.equal(d.source.isAiModel, false, "the template substrate is labelled not-an-AI-model in the record");
    assert.equal(d.contributions.length, 6);
    assert.deepEqual(d.contributions.map((c: { roleKey: string }) => c.roleKey), ROLE_KEYS);
    assert.deepEqual(d.contributions.map((c: { roleName: string }) => c.roleName), ROLE_NAMES);
    assert.deepEqual(d.contributionHashes, d.contributions.map((c: { recordHash: string }) => c.recordHash), "the deliberation cites every contribution by its seal hash");
    for (const c of d.contributions) {
      assert.equal(c.advisoryOnly, true);
      assert.equal(c.integrityVerified, true);
      assert.equal(c.snapshotHash, d.snapshotHash, "every contribution cites the run's one snapshot");
      assert.equal(c.snapshotId, d.snapshotId);
      assert.deepEqual(c.source, d.source, "every contribution carries the substrate's full provenance");
    }
    // Dissent: the template substrate proposed an action it states it
    // did not fact-analyse; the Adversarial Review objection is in the
    // synthesis verbatim.
    const critic = d.contributions.find((c: { roleKey: string }) => c.roleKey === "adversarial_critic");
    const objection = critic.findings.find((f: { kind: string }) => f.kind === "objection");
    assert.ok(objection, "the adversarial contribution objects");
    assert.equal(critic.dissent, true);
    assert.equal(d.dissentPresent, true);
    assert.ok(d.synthesis.dissent.statements.includes(objection.statement), "the objection survives verbatim in the synthesis");
    assert.equal(d.synthesis.provenanceNote, "Structured rationale and advisor provenance recorded.");
    assert.equal(d.synthesis.disagreementRegister.length, 1);
    assert.equal(d.synthesis.disagreementRegister[0].positions.length, 6);

    const list = await cw.get(`/api/matters/${matterId}/deliberations`);
    assert.equal(list.status, 200);
    assert.equal(list.body.deliberations.length, 1);
    assert.equal(list.body.deliberations[0].id, d.id);
    const single = await cw.get(`/api/matters/${matterId}/deliberations/${d.id}`);
    assert.equal(single.status, 200);
    assert.equal(single.body.deliberation.recordHash, d.recordHash);
    assert.equal(single.body.deliberation.contributions.length, 6);
  } finally {
    await env.close();
  }
});

test("debate record citation: a constitution proposal may cite a real deliberation; a non-existent one is refused", async () => {
  const env = await startTestEnv();
  try {
    const { client: cw, matterId } = await newMatter(env);
    const run = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(run.status, 201, run.text);
    const deliberationId = run.body.deliberation.id as string;

    const admin = await env.as("admin");
    const body = (debateRecordId: string | null) => ({
      clauseId: "intake.eligibility.standard",
      proposedText: "SYNTHETIC amended clause text.",
      changeReason: "SYNTHETIC deliberation citation exercise.",
      advisoryOrigin: { originKind: "advisory", originRef: "deliberation-panel", debateRecordId },
    });
    const bogus = await admin.post("/api/constitution/proposals", body("delib_does_not_exist"));
    assert.equal(bogus.status, 400, bogus.text);
    assert.equal(bogus.body.error.code, "DEBATE_RECORD_NOT_FOUND");
    const cited = await admin.post("/api/constitution/proposals", body(deliberationId));
    assert.equal(cited.status, 201, cited.text);
    assert.equal(cited.body.proposal.advisoryOrigin.debateRecordId, deliberationId, "the citation is recorded as provenance — and the proposal still stands on its own human path");
  } finally {
    await env.close();
  }
});

test("the gate does not move: a deliberation changes no gate decision and appears in no gate input", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const { matterId } = await newMatter(env);
    const rvUser = await sessionUser(env, env.users.reviewer1.id);
    const actor = { kind: "user" as const, userId: env.users.caseworker.id };
    const action = await createActionAsync(app, matterId, { type: "send_client_notice", title: "Client notice", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, content: NOTICE, recommendationId: null }, actor);
    await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
    await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "No findings." }, rvUser);
    await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, rvUser);

    const before = await buildSnapshotAsync(app, { actionId: action.id, phase: "execute", requesterId: env.users.caseworker.id });
    const decisionBefore = decide(before.snapshot, before.policy.definition);
    assert.equal(decisionBefore.decision, "PERMIT", `baseline must PERMIT: ${decisionBefore.reasons.join(",")}`);

    const cw = await env.as("caseworker");
    const run = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(run.status, 201, run.text);
    const deliberation = run.body.deliberation;

    const after = await buildSnapshotAsync(app, { actionId: action.id, phase: "execute", requesterId: env.users.caseworker.id });
    const decisionAfter = decide(after.snapshot, after.policy.definition);
    assert.equal(JSON.stringify(decisionAfter), JSON.stringify(decisionBefore), "the gate decision is byte-identical with a deliberation present");
    const snapshotJson = JSON.stringify(after.snapshot);
    assert.ok(!snapshotJson.includes(deliberation.id), "no deliberation value appears in the gate input");
    for (const hash of deliberation.contributionHashes) assert.ok(!snapshotJson.includes(hash), "no contribution value appears in the gate input");
    assert.ok(!snapshotJson.includes("advisory-contribution"), "no advisory record type appears in the gate input");
  } finally {
    await env.close();
  }
});

test("refusals: closed matter, missing permission, cross-matter reach, rate limit, forged citations, append-only tables", async () => {
  const env = await startTestEnv({ configOverrides: { advisorRateLimitPerUser: 2, advisorRateLimitPerIp: 1000, advisorRateLimitWindowMinutes: 60 } });
  try {
    const { client: cw, matterId } = await newMatter(env);
    const other = { matterId: await createMatter(cw) };

    // Missing permission: the auditor may read but may not run a deliberation.
    const auditor = await env.as("auditor");
    const denied = await auditor.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(denied.status, 403, denied.text);

    const first = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(first.status, 201, first.text);
    const deliberationId = first.body.deliberation.id as string;

    // Cross-matter reach: the deliberation is not readable under another matter.
    const cross = await cw.get(`/api/matters/${other.matterId}/deliberations/${deliberationId}`);
    assert.equal(cross.status, 404, cross.text);
    const crossList = await cw.get(`/api/matters/${other.matterId}/deliberations`);
    assert.equal(crossList.body.deliberations.length, 0);

    // The advisor budget is shared and fail-closed: the third run is refused.
    const second = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(second.status, 201, second.text);
    const limited = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(limited.status, 429, limited.text);
    assert.equal(limited.body.error.code, "ADVISOR_RATE_LIMITED");

    // Append-only in the database itself.
    const store = env.app.context.store;
    await assert.rejects(() => store.run("UPDATE advisory_contributions SET record_json = 'tampered' WHERE deliberation_id = ?", deliberationId), "contribution rows refuse UPDATE");
    await assert.rejects(() => store.run("DELETE FROM advisory_deliberations WHERE id = ?", deliberationId), "deliberation rows refuse DELETE");

    // A forged deliberation citing a contribution that does not check out fails the read closed.
    const forged = {
      schema: "aletheia.deliberation/v1",
      id: "delib_forged",
      matterId,
      advisoryOnly: true,
      source: { kind: "template", name: "deterministic-template-advisor", version: "17.0.0", isAiModel: false, model: null, providerRequestId: null },
      snapshotId: "snapshot_forged",
      snapshotHash: "sha256:forged",
      contributionIds: ["contrib_missing"],
      contributionHashes: ["0".repeat(64)],
      synthesis: { agreementSummary: "Forged.", disagreementRegister: [], dissent: { present: false, roleKeys: [], roleNames: [], statements: [] }, provenanceNote: "Structured rationale and advisor provenance recorded." },
      dissentPresent: false,
      requestedBy: env.users.caseworker.id,
      createdAt: new Date().toISOString(),
    };
    const sealedForged = sealRecord(forged);
    await store.run("INSERT INTO advisory_deliberations (id, matter_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?)", forged.id, matterId, sealedForged.json, sealedForged.hash, forged.createdAt);
    const forgedRead = await cw.get(`/api/matters/${matterId}/deliberations/${forged.id}`);
    assert.equal(forgedRead.status, 500, forgedRead.text);
    assert.equal(forgedRead.body.error.code, "DELIBERATION_INTEGRITY_FAILURE");

    // Closed matter: no new deliberation, mirroring recommendations.
    // (Closed through the domain finalize, as the HTTP finalize route
    // additionally requires a step-up session.)
    const { client: cw2, matterId: closedId } = await newMatter(env, "caseworker2");
    await finalizeMatterAsync(env.app.context, closedId, "Closed for the refusal test.", env.users.caseworker2.id);
    const refused = await cw2.post(`/api/matters/${closedId}/deliberations`, { advisor: "template" });
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.body.error.code, "MATTER_CLOSED");
  } finally {
    await env.close();
  }
});
