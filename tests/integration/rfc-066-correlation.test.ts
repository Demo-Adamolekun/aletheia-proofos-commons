// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-066 — end-to-end propagation over HTTP: an identifier supplied by a
// trusted internal caller is honoured and recorded as supplied; without
// one, the edge issues a fresh identifier and returns it in the
// X-Correlation-Id response header. The identifier rides every matter
// event, is listed in the exported VerificationManifest, passes the
// independent verifier's enumeration check, and is answerable through the
// coverage and lookup routes — while conferring no access by itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyPackage } from "../../core/verify-core.js";
import { startTestEnv } from "../helpers/harness.js";

const SUPPLIED = "corr_integration066x";

test("RFC-066: one identifier threads request -> chain events -> export -> verifier", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    const created = await cw.post(
      "/api/matters",
      { title: "SYNTHETIC correlation matter", category: "housing", clientName: "Jordan Example", description: "Synthetic RFC-066 propagation matter.", isSynthetic: true },
      { "x-correlation-id": SUPPLIED },
    );
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const matterId = created.body.matter.id as string;
    assert.equal(created.headers.get("x-correlation-id"), SUPPLIED);

    const rec = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" }, { "x-correlation-id": SUPPLIED });
    assert.equal(rec.status, 201, JSON.stringify(rec.body));

    // Every matter event carries the supplied identifier, recorded as supplied.
    const audit = await auditor.get(`/api/audit/events?scope=matter:${matterId}`);
    assert.equal(audit.status, 200);
    assert.ok(audit.body.events.length >= 2, "matter creation + recommendation events exist");
    for (const e of audit.body.events) {
      assert.equal(e.payload.correlation?.correlationId, SUPPLIED, `event ${e.type} carries the identifier`);
      assert.equal(e.payload.correlation?.origin, "internal_caller");
    }
    assert.equal(audit.body.chain.valid, true, "stamping lives inside the hashed payload; the chain still verifies");

    // Coverage route reports complete coverage for the matter.
    const coverage = await cw.get(`/api/matters/${matterId}/correlation-coverage`);
    assert.equal(coverage.status, 200);
    assert.deepEqual(coverage.body.coverage.withoutCorrelation, []);
    assert.equal(coverage.body.coverage.withCorrelation, coverage.body.coverage.total);
    assert.deepEqual(coverage.body.coverage.correlationIds, [SUPPLIED]);

    // Lookup route returns the matter's events for the identifier.
    const lookup = await auditor.get(`/api/audit/correlation/${SUPPLIED}`);
    assert.equal(lookup.status, 200);
    assert.ok(lookup.body.events.length >= 2);
    const badLookup = await auditor.get(`/api/audit/correlation/not-an-id`);
    assert.equal(badLookup.status, 400);

    // The export enumerates the identifier and the independent verifier passes it.
    const pkg = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(pkg.status, 200);
    assert.ok((pkg.body.manifest.payload.correlationIds as string[]).includes(SUPPLIED), "manifest enumerates the identifier");
    const trusted = (await auditor.get("/api/keys/trusted")).body;
    const report = await verifyPackage(pkg.body, { trustedKeys: trusted });
    assert.equal(report.valid, true, JSON.stringify(report.checks.filter((c) => c.severity === "error")));
    assert.ok(report.checks.some((c) => c.id === "correlation" && c.severity === "info"), "verifier enumeration check passes");
  } finally {
    await env.close();
  }
});

test("RFC-066: without a supplied identifier the edge issues one and returns it", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const created = await cw.post("/api/matters", {
      title: "SYNTHETIC edge-issued matter",
      category: "public_benefits",
      clientName: "Jordan Example",
      description: "Synthetic RFC-066 edge issuance matter.",
      isSynthetic: true,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const issued = created.headers.get("x-correlation-id");
    assert.ok(issued && /^corr_[A-Za-z0-9_-]{8,}$/.test(issued), `edge issued a well-formed identifier: ${issued}`);
    const matterId = created.body.matter.id as string;
    const auditor = await env.as("auditor");
    const audit = await auditor.get(`/api/audit/events?scope=matter:${matterId}`);
    for (const e of audit.body.events) {
      assert.equal(e.payload.correlation?.correlationId, issued);
      assert.equal(e.payload.correlation?.origin, "edge");
    }
    // A malformed supplied identifier is never honoured: the edge issues its own.
    const bogus = await cw.post(
      "/api/matters",
      { title: "SYNTHETIC bogus header matter", category: "public_benefits", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true },
      { "x-correlation-id": "not a correlation id" },
    );
    assert.equal(bogus.status, 201);
    const replacement = bogus.headers.get("x-correlation-id");
    assert.ok(replacement && replacement !== "not a correlation id" && /^corr_/.test(replacement));
  } finally {
    await env.close();
  }
});
