// RFC-072 — Grounding check, end to end over HTTP on the SQLite harness.
//
// A template advisory run carries a claims list; the deterministic check
// runs against the run's RFC-067 snapshot and the Grounding Map is stored
// with the recommendation. This test proves:
//   1. the recommendation cites the map by hash, and the map is served at
//      the grounding route with the run's snapshot reference;
//   2. the template's category claim — bound by reference to the matter it
//      was shown — verdicts bound;
//   3. the template's no-analysis statement — honestly marked unsupported —
//      verdicts missing / unsupported (an honest label, not an error);
//   4. the map validates, and carries no aggregate field of any kind.

import { test } from "node:test";
import assert from "node:assert/strict";
import { validateGroundingMap } from "../../src/server/domain/grounding.js";
import { startTestEnv } from "../helpers/harness.js";

test("RFC-072: advisory claims are bound to the snapshot or labelled missing, claim by claim", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", { title: "SYNTHETIC grounding matter", category: "public_benefits", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
    assert.equal(matter.status, 201, matter.text);
    const matterId: string = matter.body.matter.id;

    const rec = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(rec.status, 201, rec.text);
    assert.match(rec.body.recommendation.groundingMapHash, /^[0-9a-f]{64}$/, "the recommendation cites the grounding map by hash");

    const res = await cw.get(`/api/matters/${matterId}/recommendations/${rec.body.recommendation.id}/grounding`);
    assert.equal(res.status, 200, res.text);
    const map = res.body.groundingMap;
    assert.equal(map.mapHash, rec.body.recommendation.groundingMapHash);
    assert.equal(map.integrityVerified, true);
    assert.equal(map.recommendationRef, rec.body.recommendation.id);

    const snap = await cw.get(`/api/matters/${matterId}/recommendations/${rec.body.recommendation.id}/snapshot`);
    assert.equal(map.snapshotRef, snap.body.snapshot.snapshotId, "claims bind against the run's recorded reading list");

    assert.equal(map.claims.length, 2);
    const [categoryClaim, noAnalysisClaim] = map.claims;
    assert.equal(categoryClaim.verdict, "bound", "the category claim resolves to the matter the advisor was shown");
    assert.equal(categoryClaim.failure, null);
    assert.equal(noAnalysisClaim.verdict, "missing");
    assert.equal(noAnalysisClaim.failure, "unsupported");

    const { recordHash: _rh, integrityVerified: _iv, ...mapRecord } = map;
    assert.deepEqual(validateGroundingMap(mapRecord), { ok: true, errors: [] });
    for (const key of Object.keys(mapRecord)) assert.ok(!/score|percent|grade|rate/i.test(key), `no aggregate field (${key})`);
  } finally {
    await env.close();
  }
});
