// RFC-073 typed advisory roles — PostgreSQL parity. The happy path
// against a real database through the pg adapter, and the PG
// migration's append-only triggers: a deliberation seals six
// contributions and one deliberation record on PostgreSQL exactly as
// on SQLite, and both tables refuse UPDATE and DELETE in the
// database itself (forbid_change, pg migration 001).
//
// Gated on ALETHEIA_TEST_POSTGRES_URL like the other PG suites;
// skipped where no database is configured (CI provides one).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"];

test("deliberation on PostgreSQL: a run seals and reads back, and both tables are append-only in the database", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const store = env.app.context.store;
    for (const trigger of ["advisory_contributions_no_change", "advisory_deliberations_no_change"]) {
      const guard = await store.get<{ blocked: string }>(
        "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = ? AND NOT tgisinternal) THEN 'yes' ELSE 'no' END AS blocked",
        trigger,
      );
      assert.equal(guard?.blocked, "yes", `the PG append-only trigger ${trigger} must be installed`);
    }

    const cw = await env.as("caseworker");
    const m = await cw.post("/api/matters", { title: "SYNTHETIC deliberation matter (PG)", category: "housing", clientName: "Jordan Example", description: "The landlord served a notice and the client asks what to do next.", isSynthetic: true });
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    const run = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(run.status, 201, run.text);
    const d = run.body.deliberation;
    assert.equal(d.contributions.length, 6);
    assert.equal(d.integrityVerified, true);
    assert.equal(d.dissentPresent, true);

    const list = await cw.get(`/api/matters/${matterId}/deliberations`);
    assert.equal(list.body.deliberations.length, 1);
    assert.equal(list.body.deliberations[0].contributions.length, 6);

    await assert.rejects(() => store.run("UPDATE advisory_contributions SET record_json = 'tampered' WHERE deliberation_id = ?", d.id), "contribution rows refuse UPDATE on PostgreSQL");
    await assert.rejects(() => store.run("DELETE FROM advisory_deliberations WHERE id = ?", d.id), "deliberation rows refuse DELETE on PostgreSQL");
  } finally {
    await env.close();
  }
});
