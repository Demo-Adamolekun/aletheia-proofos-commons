// PostgreSQL camelCase-alias regression test.
//
// PostgreSQL folds unquoted identifiers to lowercase: SELECT x AS tenantId
// returns the key "tenantid", so every camelCase field read back through an
// unquoted alias is undefined on Postgres — while SQLite preserves the
// alias case, so the entire SQLite-backed suite stays green. On Postgres
// this defect (a) made proposal creation fail with PROPOSAL_RECORD_CORRUPT
// after its INSERT had already landed, (b) made matter detail return 500
// for any matter holding a proposal (listActionProposals is on the detail
// path), (c) made every reviewer-grant read throw GRANT_RECORD_CORRUPT,
// (d) made retained learning reports unreadable (LEARNING_REPORT_CORRUPT),
// and (e) silently emptied gate-denial reasons in learning signals.
//
// The fix quotes the aliases (AS "tenantId") in action-proposals.ts,
// reviewer-grants.ts, learning-reports.ts and learning-signals.ts. This
// test exercises all four modules' read paths against real PostgreSQL and
// fails on the unquoted code. It runs ONLY when ALETHEIA_TEST_POSTGRES_URL
// names a disposable test database (same gate as the other PG suites).

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore, type Store } from "../../src/server/db/store.js";
import { startTestEnv } from "../helpers/harness.js";
import type { AppContext } from "../../src/server/context.js";
import { createMatterAsync, getMatterRowAsync } from "../../src/server/domain/matters.js";
import { createActionAsync } from "../../src/server/domain/actions.js";
import {
  createActionProposal,
  listActionProposals,
  getActionProposal,
  decideActionProposal,
  listProposalDecisions,
} from "../../src/server/domain/action-proposals.js";
import {
  issueReviewerGrant,
  getReviewerGrant,
  listReviewerGrants,
  exerciseReviewerAccess,
  listAccessReceipts,
  listAccessRefusals,
} from "../../src/server/pilot/reviewer-grants.js";
import {
  generateLearningReportSnapshot,
  getLearningReportSnapshot,
  listLearningReportSnapshots,
} from "../../src/server/learning/learning-reports.js";
import { collectLearningCells } from "../../src/server/learning/learning-signals.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const NOW = "2026-12-05T12:00:00.000Z";
const LATER = "2026-12-05T13:00:00.000Z";
const PERIOD_START = "2026-12-01T00:00:00.000Z";
const PERIOD_END = "2027-01-01T00:00:00.000Z";

async function seedUsers(store: Store, suffix: string): Promise<{ caseworker: string; reviewer: string }> {
  const cw = `usr_cw_${suffix}`;
  const rv = `usr_rv_${suffix}`;
  for (const [id, email, name, role] of [
    [cw, `cw-${suffix}@test.invalid`, "Case Worker", "caseworker"],
    [rv, `rv-${suffix}@test.invalid`, "Rev One", "reviewer"],
  ] as const) {
    await store.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", id, email, name, NOW, NOW);
    await store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, NOW);
  }
  return { caseworker: cw, reviewer: rv };
}

test("postgres camelCase aliases: proposals, grants, learning reports and signals round-trip on real PostgreSQL", async (t) => {
  if (!url || !/test/.test(new URL(url).pathname)) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set to a test database; no real PostgreSQL was run in this environment.");
    return;
  }
  const pg = new PostgresDatabase({ connectionString: url });
  await pg.connect();
  try {
    await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
  } finally {
    await pg.close();
  }

  const env = await startTestEnv();
  t.after(() => env.close());
  const pgStore = new PostgresStore(url);
  await pgStore.connect();
  t.after(() => pgStore.close());
  const eventKeys = env.app.context.db.signedEventKeyStore;
  assert.ok(eventKeys, "harness app must have a matter-event signer bound");
  pgStore.bindMatterEventSigner(eventKeys);
  const pgApp: AppContext = { ...env.app.context, store: pgStore };

  const suffix = `alias${Date.now().toString(36)}`;
  const users = await seedUsers(pgStore, suffix);
  const actor = { kind: "user" as const, userId: users.caseworker };
  const matter = await createMatterAsync(pgApp, { title: `Alias regression matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic alias regression matter.", isSynthetic: true }, actor);
  const matterRow = await getMatterRowAsync(pgStore, matter.id);
  const tenantId = matterRow.tenant_id ?? "default";

  // --- Action proposals (RFC-077): create, list, decide, re-read. --------
  const proposal = await createActionProposal(pgStore, {
    tenantId,
    matterId: matter.id,
    createdBy: users.caseworker,
    nowIso: NOW,
    proposedAction: "Send the prepared notice to the client",
    purpose: "Advance the matter with the minimum sufficient step",
    requiredArtifacts: ["evidence-bundle"],
    requiredApprovals: ["supervisor"],
    consentBasis: "Client consented to notices",
    evidenceBasis: ["evidence-bundle"],
    blockedUntil: [],
    expectedBenefit: "Keeps the matter moving",
    risksReduced: ["missed deadline"],
    risksIntroduced: [],
    actionType: null,
  });
  assert.equal(proposal.tenantId, tenantId);
  assert.equal(proposal.matterId, matter.id);
  assert.equal(proposal.createdBy, users.caseworker);
  assert.deepEqual(proposal.evidenceBasis, ["evidence-bundle"]);
  assert.deepEqual(proposal.risksReduced, ["missed deadline"]);

  const listed = await listActionProposals(pgStore, tenantId, matter.id);
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.proposalId, proposal.proposalId);
  assert.equal(listed[0]?.proposedAction, "Send the prepared notice to the client");

  await decideActionProposal(pgStore, {
    tenantId,
    proposalId: proposal.proposalId,
    decidedBy: users.reviewer,
    nowIso: LATER,
    decision: "accepted",
    reason: "Evidence basis is sufficient.",
    overrideUnsupported: false,
  });
  const decisions = await listProposalDecisions(pgStore, tenantId, proposal.proposalId);
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0]?.decidedBy, users.reviewer);
  assert.equal(decisions[0]?.proposalId, proposal.proposalId);
  const decided = await getActionProposal(pgStore, tenantId, proposal.proposalId);
  assert.equal(decided?.decidedBy, users.reviewer);
  assert.equal(decided?.decisionRef, decisions[0]?.decisionId);

  // --- Reviewer access grants (RFC-076): issue, read, exercise. ---------
  const grant = await issueReviewerGrant(pgStore, {
    tenantId,
    reviewerUserId: users.reviewer,
    matterScope: [matter.id],
    artifactScope: "redacted_bundle",
    expiresAt: "2027-06-01T00:00:00.000Z",
    issuedBy: users.caseworker,
    nowIso: NOW,
  });
  const got = await getReviewerGrant(pgStore, tenantId, grant.grantId);
  assert.equal(got?.reviewerUserId, users.reviewer);
  assert.deepEqual(got?.matterScope, [matter.id]);
  assert.equal(got?.issuedBy, users.caseworker);
  assert.equal(got?.issuedAt, NOW);
  const allGrants = await listReviewerGrants(pgStore, tenantId);
  assert.ok(allGrants.some((g) => g.grantId === grant.grantId));

  const exercised = await exerciseReviewerAccess(pgStore, {
    tenantId,
    grantId: grant.grantId,
    actorUserId: users.reviewer,
    matterId: matter.id,
    artifactRef: "evidence-bundle",
    requestedScope: "redacted_bundle",
    nowIso: LATER,
  });
  assert.equal(exercised.allowed, true);
  const receipts = await listAccessReceipts(pgStore, tenantId, grant.grantId);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]?.artifactRef, "evidence-bundle");
  assert.equal(receipts[0]?.scopeExercised, "redacted_bundle");
  assert.equal(receipts[0]?.grantId, grant.grantId);

  const otherMatter = await createMatterAsync(pgApp, { title: `Alias regression other matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic out-of-scope matter.", isSynthetic: true }, actor);
  const refused = await exerciseReviewerAccess(pgStore, {
    tenantId,
    grantId: grant.grantId,
    actorUserId: users.reviewer,
    matterId: otherMatter.id,
    artifactRef: "evidence-bundle",
    requestedScope: "redacted_bundle",
    nowIso: LATER,
  });
  assert.equal(refused.allowed, false);
  const refusals = await listAccessRefusals(pgStore, tenantId, grant.grantId);
  assert.equal(refusals.length, 1);
  assert.equal(refusals[0]?.grantId, grant.grantId);
  assert.ok((refusals[0]?.actorRef ?? "").length > 0);
  assert.ok((refusals[0]?.attemptedAction ?? "").length > 0);

  // --- Learning reports: generate a snapshot and read it back. -----------
  const snapshot = await generateLearningReportSnapshot(pgStore, {
    tenantId,
    periodStart: PERIOD_START,
    periodEnd: PERIOD_END,
    cohortFloor: { minMatters: 5, minContributors: 3 },
    actorUserId: users.caseworker,
    nowIso: NOW,
  });
  const readBack = await getLearningReportSnapshot(pgStore, tenantId, snapshot.report.reportId);
  assert.equal(readBack?.reportId, snapshot.report.reportId);
  assert.equal(readBack?.contentHash, snapshot.report.contentHash);
  const summaries = await listLearningReportSnapshots(pgStore, tenantId);
  const summary = summaries.find((s) => s.reportId === snapshot.report.reportId);
  assert.ok(summary, "snapshot summary must be listed");
  assert.equal(summary?.reportHash, snapshot.report.contentHash);
  assert.equal(summary?.periodStart, PERIOD_START);
  assert.equal(summary?.tenantId, tenantId);

  // --- Learning signals: a gate DENY envelope's reasons are collected. ---
  const action = await createActionAsync(pgApp, matter.id, {
    type: "send_client_notice",
    title: "Client notice",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.",
    recommendationId: null,
  }, actor);
  await pgStore.run(
    "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES (?, ?, ?, 'execute', 'api', 'DENY', ?, 'synthetic-envelope-hash', ?)",
    `gev_${suffix}`,
    matter.id,
    action.id,
    JSON.stringify({ reasons: ["ACTION_TYPE_NOT_PERMITTED"] }),
    "2026-12-05T12:30:00.000Z",
  );
  const collected = await collectLearningCells(pgStore, tenantId, PERIOD_START, PERIOD_END);
  const policyGap = collected.cells.find((c) => c.signalType === "policy_gap");
  assert.ok(policyGap, "the DENY envelope's policy-gap reason must produce a policy_gap cell on Postgres");
  assert.ok(policyGap.matterCount >= 1);
});
