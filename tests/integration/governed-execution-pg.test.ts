// Governed Execution order records (directive §9, Slice 6 of the
// compliance-engine build) against a real Postgres store — the
// same flow the SQLite suite drives, proving the Postgres
// migration (pg/038_execution_orders) enforces the same
// guarantees: append-only versions (the trigger exists in the
// catalog), closed-decision binding, second-person authorization
// of the exact intent, and dispatch with a confirmed receipt.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { executionVersionHash, type ExecutionOrder } from "../../src/server/domain/governed-execution.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"];

const PROOF = "proof:pkt-rb-1";
const CONTROL = "control:dual-signoff";
const RESOLUTION = "resolution:txn-101";
const ORDER = "execution-order:txn-101-tighten";
const enc = encodeURIComponent;

test("governed execution: the Postgres store enforces the same guarantees as SQLite", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
      const cw = await env.as("caseworker");
      const reviewer = await env.as("reviewer1");
      const store = env.app.context.store;

      const guard = await store.get<{ blocked: string }>(
        "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'execution_orders_no_change' AND NOT tgisinternal) THEN 'yes' ELSE 'no' END AS blocked",
      );
      assert.equal(guard?.blocked, "yes", "the append-only trigger landed with the Postgres migration");

      const proof = await cw.post("/api/v1/graph/nodes", { nodeKey: PROOF, kind: "proof", title: "Proof packet (synthetic)" });
      assert.equal(proof.status, 201, proof.text);
      const control = await cw.post("/api/v1/graph/nodes", { nodeKey: CONTROL, kind: "control", title: "Dual sign-off control" });
      assert.equal(control.status, 201, control.text);
      const opened = await cw.post("/api/v1/resolutions", {
        resolutionKey: RESOLUTION,
        title: "Remediate the single-approval execution",
        decisionStatement: "The control is tightened to block single-approval release.",
        rationale: "The recorded practice is corrected going forward.",
        authority: "Compliance Officer, under Financial Regulation 12",
        proofNodeKeys: [PROOF],
      });
      assert.equal(opened.status, 201, opened.text);
      const closed = await cw.post(`/api/v1/resolutions/${enc(RESOLUTION)}/close`, {
        outcome: "closed",
        rationale: "The decision is taken and stands closed.",
      });
      assert.equal(closed.status, 201, closed.text);

      const created = await cw.post("/api/v1/executions/orders", {
        orderKey: ORDER,
        idempotencyKey: "idem:txn-101-tighten",
        actionKind: "apply_node_version",
        targetKey: CONTROL,
        payload: { kind: "control", title: "Dual sign-off control — tightened", attributes: { tightened: true } },
        resolutionKey: RESOLUTION,
      });
      assert.equal(created.status, 201, created.text);
      const v1 = created.body.order as ExecutionOrder;
      assert.equal(executionVersionHash(v1), v1.recordHash, "the stored version 1 verifies against its hash");

      const selfAuth = await cw.post(`/api/v1/executions/orders/${enc(ORDER)}/authorize`, {});
      assert.equal(selfAuth.status, 409, selfAuth.text);
      assert.equal(selfAuth.body.error.code, "EXECUTION_SELF_AUTHORIZATION");

      const authorized = await reviewer.post(`/api/v1/executions/orders/${enc(ORDER)}/authorize`, {});
      assert.equal(authorized.status, 201, authorized.text);
      assert.equal(authorized.body.order.authorization?.recordedBy, env.users.reviewer1.id);

      const dispatched = await cw.post(`/api/v1/executions/orders/${enc(ORDER)}/dispatch`, {});
      assert.equal(dispatched.status, 201, dispatched.text);
      const executed = dispatched.body.order as ExecutionOrder;
      assert.equal(executed.state, "executed");
      assert.equal(executed.receipt?.confirmation, "confirmed");
      assert.equal(executionVersionHash(executed), executed.recordHash, "the executed version verifies against its hash");
      const controlAfter = await cw.get(`/api/v1/graph/nodes/${enc(CONTROL)}`);
      assert.equal(controlAfter.body.node.version, 2);

      const versions = await cw.get(`/api/v1/executions/orders/${enc(ORDER)}/versions`);
      assert.equal(versions.body.versions.length, 3);
      const readBack = await cw.get(`/api/v1/executions/orders/${enc(ORDER)}`);
      assert.equal(readBack.body.order.recordHash, executed.recordHash);
  } finally {
    await env.close();
  }
});
