// Decision latency in the console's matter detail: null while a matter is
// open, and the raw elapsed hours (intake → finalized draft) once the matter
// is finalized. PG-gated like the other release-gate fixtures: without
// ALETHEIA_TEST_POSTGRES_URL the suite skips wholesale.

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { preparedNotice, startTestEnv, type TestEnv } from "../helpers/harness.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

let env: TestEnv;

before(async () => {
  if (!PG_URL) return;
  env = await startTestEnv({ postgresUrl: PG_URL });
});

after(async () => {
  if (env) await env.close();
});

describe("decision latency (matter detail)", () => {
  test("null while open; raw hours once finalized", async (t) => {
    if (!PG_URL) {
      t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
      return;
    }
    const notice = await preparedNotice(env);
    const beforeFinalize = await notice.rv.get(`/api/matters/${notice.matterId}`);
    assert.equal(beforeFinalize.status, 200);
    assert.equal(beforeFinalize.body.decisionLatencyHours, null, "an open matter has no decision latency yet");

    await notice.cw.execute(notice.actionId);
    await env.app.tick();
    const fin = await notice.rv.post(`/api/matters/${notice.matterId}/finalize`, { closingNote: "Complete." });
    assert.equal(fin.status, 201);

    const afterFinalize = await notice.rv.get(`/api/matters/${notice.matterId}`);
    assert.equal(afterFinalize.status, 200);
    const hours = afterFinalize.body.decisionLatencyHours;
    assert.equal(typeof hours, "number", "a finalized matter reports its decision latency");
    assert.ok(hours >= 0, "latency is never negative");
    assert.ok(hours < 24, "the fixture matter lived for minutes, not days — the interval is the real one");
  });
});
