// Control Libraries and Evidence Coverage Mapping API (RFC-098).
//
// The behaviour under test is the RFC's central invariant end to end:
// coverage is computed from the matter's own records — a fresh matter is
// missing every control; recording real evidence (a consent) satisfies
// exactly the controls that evidence type names, with the evidence's own
// hash; nothing a client sends can mark a control satisfied. Library
// writes are admin-only and append-only (a taken key is refused).
// Synthetic data only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const MATTER = { title: "SYNTHETIC coverage matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true };

const CONSENT = {
  subjectName: "Jordan Example",
  scope: ["send_client_notice"],
  recipient: null,
  method: "written",
  evidenceReference: "signed consent form (synthetic)",
};

test("control coverage: computed from records — missing by construction, satisfied only by real evidence", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    const admin = await env.as("admin");
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    const m = await cw.post("/api/matters", MATTER);
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    // Anonymous reads nothing; every signed-in role may read the library and coverage.
    assert.equal((await anon.get("/api/control-library")).status, 401);
    assert.equal((await anon.get(`/api/matters/${matterId}/control-coverage`)).status, 401);

    const library = await cw.get("/api/control-library");
    assert.equal(library.status, 200, library.text);
    const controls = library.body.controls as { controlKey: string; origin: string }[];
    assert.ok(controls.length >= 10, "the standard library is seeded on first read");
    assert.ok(controls.every((c) => c.origin === "standard"));
    const consentControl = controls.find((c) => c.controlKey === "consent-basis-recorded");
    assert.ok(consentControl, "the standard library includes the consent control");

    // A fresh matter evidences nothing: every control is missing, by construction.
    const fresh = await cw.get(`/api/matters/${matterId}/control-coverage`);
    assert.equal(fresh.status, 200, fresh.text);
    const freshCoverage = fresh.body.coverage;
    assert.equal(freshCoverage.satisfied.length, 0);
    assert.equal(freshCoverage.missing.length, freshCoverage.requiredControlIds.length);
    assert.equal(freshCoverage.requiredControlIds.length, controls.length);
    assert.match(freshCoverage.notice, /not certification/);
    const freshMissing = freshCoverage.missing.find((x: { controlKey: string }) => x.controlKey === "consent-basis-recorded");
    assert.deepEqual(freshMissing.evidenceObjectTypes, ["consent"], "a missing control names the record types that would evidence it");

    // Library writes are admin-only, and validation is fail-closed.
    const institutionControl = {
      controlKey: "landlord-notice-filed",
      name: "Landlord notice filed",
      description: "The notice to the landlord is on the matter's record.",
      evidenceObjectTypes: ["consent"],
      frameworkRefs: [{ framework: "NIST AI RMF", reference: "GOVERN 1.1 — Legal and regulatory requirements are understood, managed and documented" }],
    };
    assert.equal((await cw.post("/api/control-library", institutionControl)).status, 403);
    const badType = await admin.post("/api/control-library", { ...institutionControl, controlKey: "bad-type-control", evidenceObjectTypes: ["board_vibes"] });
    assert.equal(badType.status, 400, badType.text);
    assert.equal(badType.body.error.code, "CONTROL_EVIDENCE_TYPE_UNKNOWN");
    const created = await admin.post("/api/control-library", institutionControl);
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.control.origin, "institution");
    // Append-only: the same key cannot be taken again, by anyone.
    const dupe = await admin.post("/api/control-library", institutionControl);
    assert.equal(dupe.status, 400, dupe.text);
    assert.equal(dupe.body.error.code, "CONTROL_KEY_TAKEN");
    const dupeStandard = await admin.post("/api/control-library", { ...institutionControl, controlKey: "consent-basis-recorded" });
    assert.equal(dupeStandard.status, 400, dupeStandard.text);
    assert.equal(dupeStandard.body.error.code, "CONTROL_KEY_TAKEN");

    // Coverage now requires the institution control too — still missing.
    const withCustom = await auditor.get(`/api/matters/${matterId}/control-coverage`);
    assert.equal(withCustom.status, 200, withCustom.text);
    assert.equal(withCustom.body.coverage.requiredControlIds.length, controls.length + 1);
    assert.equal(withCustom.body.coverage.satisfied.length, 0);

    // Record real evidence: a consent on the matter. Exactly the controls
    // naming "consent" become satisfied, carrying the consent's own hash.
    const consent = await cw.post(`/api/matters/${matterId}/consents`, CONSENT);
    assert.equal(consent.status, 201, consent.text);
    const after = await cw.get(`/api/matters/${matterId}/control-coverage`);
    const coverage = after.body.coverage;
    const satisfiedKeys = (coverage.satisfied as { controlKey: string }[]).map((s) => s.controlKey).sort();
    assert.deepEqual(satisfiedKeys, ["consent-basis-recorded", "landlord-notice-filed"]);
    const satisfiedConsent = coverage.satisfied.find((s: { controlKey: string }) => s.controlKey === "consent-basis-recorded");
    assert.equal(satisfiedConsent.evidence.length, 1);
    assert.equal(satisfiedConsent.evidence[0].objectType, "consent");
    assert.equal(satisfiedConsent.evidence[0].evidenceHash, consent.body.consent.recordHash);
    // Controls evidenced by records the matter does not have stay missing.
    const stillMissing = (coverage.missing as { controlKey: string }[]).map((x) => x.controlKey);
    assert.ok(stillMissing.includes("gate-evaluation-on-record"));
    assert.ok(stillMissing.includes("final-decision-ledgered"));
    assert.equal(coverage.satisfied.length + coverage.missing.length, coverage.requiredControlIds.length);
  } finally {
    await env.close();
  }
});
