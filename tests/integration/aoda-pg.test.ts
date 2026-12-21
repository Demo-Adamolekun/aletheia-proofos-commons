// AODA evaluation records (directive §12, Slice 4 of the
// compliance-engine build) — PostgreSQL parity. Same scenario as
// the SQLite suite, against a real database through the pg
// adapter: detection fires on an execution recorded with no
// approvals where the policy requires one, and an evaluation of the
// candidate interventions is recorded against the finding — the
// computed result sealed into the record on PostgreSQL exactly as
// on SQLite. The PG migration (pg 037) must also have landed its
// append-only triggers and role grants alongside the table.
//
// Gated on ALETHEIA_TEST_POSTGRES_URL like the other PG suites;
// skipped where no database is configured (CI provides one).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { aodaVersionHash, type AodaEvaluation } from "../../src/server/domain/aoda.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"];

test("aoda on PostgreSQL: an evaluation is recorded against a finding", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const store = env.app.context.store;
    const guard = await store.get<{ blocked: string }>(
      "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'aoda_evaluations_no_change' AND NOT tgisinternal) THEN 'yes' ELSE 'no' END AS blocked",
    );
    assert.equal(guard?.blocked, "yes", "the PG append-only trigger must be installed");

    const cw = await env.as("caseworker");
    const proof = await cw.post("/api/v1/graph/nodes", { nodeKey: "proof:pkt-aoda-pg", kind: "proof", title: "Proof packet (synthetic)" });
    assert.equal(proof.status, 201, proof.text);
    const policy = await cw.post("/api/v1/graph/nodes", {
      nodeKey: "policy:one-approval",
      kind: "policy",
      title: "One approval for a high-risk transaction",
      attributes: { requirements: { requiredApprovals: 1 } },
    });
    assert.equal(policy.status, 201, policy.text);
    const control = await cw.post("/api/v1/graph/nodes", { nodeKey: "control:signoff", kind: "control", title: "Sign-off control" });
    assert.equal(control.status, 201, control.text);
    const txn = await cw.post("/api/v1/graph/nodes", { nodeKey: "execution:txn-aoda-pg", kind: "execution", title: "High-risk transaction (synthetic)" });
    assert.equal(txn.status, 201, txn.text);
    for (const [edgeType, fromNodeKey, toNodeKey] of [
      ["governs", "policy:one-approval", "control:signoff"],
      ["implements", "execution:txn-aoda-pg", "control:signoff"],
    ] as const) {
      const edge = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: ["proof:pkt-aoda-pg"] });
      assert.equal(edge.status, 201, edge.text);
    }

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.detections.length, 1, "the unapproved execution is detected");
    const finding = run.body.run.detections[0].node;
    const findingKey = finding.nodeKey as string;

    const created = await cw.post("/api/v1/aoda/evaluations", {
      evaluationKey: "aoda:txn-aoda-pg",
      title: "Choose the remediation for the unapproved execution",
      rationale: "The finding stands; the institution records how the candidate remediations compare.",
      contradictionNodeKey: findingKey,
      weights: { benefit: 3, effectiveness: 2, fairness: 2, reversibility: 1, learning: 1, cost: 2, risk: 3, uncertainty: 1 },
      candidates: [
        {
          candidateKey: "intervention:enforce-signoff",
          subjectKind: "intervention",
          title: "Enforce sign-off at release from today",
          permitted: true,
          values: { benefit: 80, effectiveness: 70, fairness: 90, reversibility: 90, learning: 80, cost: 30, risk: 20, uncertainty: 30 },
          evidenceRefs: ["proof:pkt-aoda-pg"],
        },
        {
          candidateKey: "intervention:reverse-transaction",
          subjectKind: "intervention",
          title: "Reverse the transaction with the counterparty",
          permitted: false,
          constraint: "Settlement finality rule: a settled transaction may not be reversed by internal decision.",
          values: null,
          evidenceRefs: [],
        },
      ],
    });
    assert.equal(created.status, 201, created.text);
    const evaluation = created.body.evaluation as AodaEvaluation;
    assert.equal(evaluation.contradictionRecordHash, finding.recordHash);
    assert.equal(evaluation.result.outcome, "recommended");
    assert.equal(evaluation.result.recommendedCandidateKey, "intervention:enforce-signoff");
    const scored = evaluation.result.candidates.find((entry) => entry.candidateKey === "intervention:enforce-signoff")!;
    assert.equal(scored.utility, 580);
    const barred = evaluation.result.candidates.find((entry) => entry.candidateKey === "intervention:reverse-transaction")!;
    assert.equal(barred.status, "excluded_constraint");
    assert.equal(aodaVersionHash(evaluation), evaluation.recordHash, "the sealed version verifies on PostgreSQL");

    const versions = await cw.get("/api/v1/aoda/evaluations/aoda:txn-aoda-pg/versions");
    assert.equal(versions.body.versions.length, 1);
  } finally {
    await env.close();
  }
});
