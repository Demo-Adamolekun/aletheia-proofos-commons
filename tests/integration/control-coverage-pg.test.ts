// Control Libraries and Evidence Coverage Mapping (RFC-098) against
// real PostgreSQL.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database; otherwise the test passes with a recorded skip (same
// convention as tests/integration/release-preflight-pg.test.ts).
//
// What this proves against real PostgreSQL 16: migration pg 032 applies,
// the standard library seeds through the PG store (quoted aliases intact
// — PostgreSQL folds unquoted aliases to lowercase, which would silently
// empty the camelCase fields), and coverage computed over PG rows
// satisfies exactly the controls the recorded evidence names.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

const MATTER = { title: "SYNTHETIC coverage matter (PG)", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true };

const CONSENT = {
  subjectName: "Jordan Example",
  scope: ["send_client_notice"],
  recipient: null,
  method: "written",
  evidenceReference: "signed consent form (synthetic)",
};

test("control coverage against PostgreSQL: library seeds, coverage computes, consent evidences its controls", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const cw = await env.as("caseworker");
    const m = await cw.post("/api/matters", MATTER);
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    const library = await cw.get("/api/control-library");
    assert.equal(library.status, 200, library.text);
    const controls = library.body.controls as { controlKey: string; evidenceObjectTypes: string[] }[];
    assert.ok(controls.length >= 10);
    const consentControl = controls.find((c) => c.controlKey === "consent-basis-recorded");
    assert.ok(consentControl, "camelCase fields survive the PG store (quoted aliases)");
    assert.deepEqual(consentControl.evidenceObjectTypes, ["consent"]);

    const fresh = await cw.get(`/api/matters/${matterId}/control-coverage`);
    assert.equal(fresh.status, 200, fresh.text);
    assert.equal(fresh.body.coverage.satisfied.length, 0);
    assert.equal(fresh.body.coverage.missing.length, fresh.body.coverage.requiredControlIds.length);

    const consent = await cw.post(`/api/matters/${matterId}/consents`, CONSENT);
    assert.equal(consent.status, 201, consent.text);
    const after = await cw.get(`/api/matters/${matterId}/control-coverage`);
    const satisfied = after.body.coverage.satisfied as { controlKey: string; evidence: { evidenceHash: string }[] }[];
    assert.deepEqual(satisfied.map((s) => s.controlKey), ["consent-basis-recorded"]);
    assert.equal(satisfied[0]!.evidence[0]!.evidenceHash, consent.body.consent.recordHash);
  } finally {
    await env.close();
  }
});
