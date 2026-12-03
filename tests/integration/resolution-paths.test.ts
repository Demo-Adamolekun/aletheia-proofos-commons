// RFC-068 — Resolution Paths, end to end over HTTP on the SQLite harness.
//
// A template advisory run now also produces a Resolution Path Set framed
// against the run's RFC-067 retrieval snapshot. This test proves:
//   1. the path set is recorded with the run: snapshotRef names the run's
//      snapshot, the recommendation cites the set by hash, and the set
//      validates (hash recomputes, smallest lawful test present);
//   2. a reviewer can record a Path Selection — naming a path, or none —
//      and the selection changes no matter state (asserted against the
//      matter record and the action list);
//   3. a selection naming an invented path is rejected;
//   4. a caseworker cannot record a selection (review-side act).

import { test } from "node:test";
import assert from "node:assert/strict";
import { validateResolutionPathSet } from "../../src/server/domain/resolution-paths.js";
import { startTestEnv } from "../helpers/harness.js";

test("RFC-068: advisory runs record path sets; selections are human records that change nothing", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", { title: "SYNTHETIC path matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
    assert.equal(matter.status, 201, matter.text);
    const matterId: string = matter.body.matter.id;

    const rec = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(rec.status, 201, rec.text);
    assert.match(rec.body.recommendation.pathSetHash, /^[0-9a-f]{64}$/, "the recommendation cites the path set by hash");
    assert.match(rec.body.recommendation.snapshotHash, /^[0-9a-f]{64}$/);

    // 1. The path set, fetched both ways, is framed against the run's snapshot.
    const byRec = await cw.get(`/api/matters/${matterId}/recommendations/${rec.body.recommendation.id}/path-set`);
    assert.equal(byRec.status, 200, byRec.text);
    const pathSet = byRec.body.pathSet;
    assert.equal(pathSet.pathSetHash, rec.body.recommendation.pathSetHash);
    assert.equal(pathSet.integrityVerified, true);
    const snap = await cw.get(`/api/matters/${matterId}/recommendations/${rec.body.recommendation.id}/snapshot`);
    assert.equal(pathSet.snapshotRef, snap.body.snapshot.snapshotId, "no paths without a recorded reading list: the set names the run's snapshot");
    assert.equal(pathSet.paths.length, 1);
    assert.ok(pathSet.paths[0].smallestLawfulTest.step.length > 0);
    assert.equal(pathSet.paths[0].riskBudget.reversible, true);
    const { recordHash: _rh, integrityVerified: _iv, ...setRecord } = pathSet;
    assert.deepEqual(validateResolutionPathSet(setRecord), { ok: true, errors: [] });

    const byId = await cw.get(`/api/matters/${matterId}/path-sets/${pathSet.pathSetId}`);
    assert.equal(byId.status, 200, byId.text);
    assert.deepEqual(byId.body.selections, []);

    // Matter state before any selection.
    const before = await cw.get(`/api/matters/${matterId}`);
    assert.equal(before.status, 200, before.text);

    // 4. A caseworker cannot record a selection.
    const cwAttempt = await cw.post(`/api/matters/${matterId}/path-sets/${pathSet.pathSetId}/selection`, { selectedPathRef: pathSet.paths[0].pathId, rationale: "Caseworker attempt." });
    assert.equal(cwAttempt.status, 403, cwAttempt.text);

    // 2. A reviewer selects the path — and nothing else changes.
    const rv = await env.as("reviewer1");
    const sel = await rv.post(`/api/matters/${matterId}/path-sets/${pathSet.pathSetId}/selection`, { selectedPathRef: pathSet.paths[0].pathId, rationale: "The test is cheap and settles the category question." });
    assert.equal(sel.status, 201, sel.text);
    assert.equal(sel.body.selection.selectedPathRef, pathSet.paths[0].pathId);
    assert.equal(sel.body.selection.pathSetHash, pathSet.pathSetHash);

    const after = await cw.get(`/api/matters/${matterId}`);
    assert.equal(after.status, 200, after.text);
    assert.deepEqual(after.body.matter, before.body.matter, "recording a selection changes no matter state");
    assert.deepEqual(after.body.actions ?? [], before.body.actions ?? [], "recording a selection creates no action");

    const withSel = await cw.get(`/api/matters/${matterId}/path-sets/${pathSet.pathSetId}`);
    assert.equal(withSel.body.selections.length, 1);
    assert.equal(withSel.body.selections[0].selectionId, sel.body.selection.selectionId);

    // 3. An invented path is rejected; "none of these" is a first-class outcome.
    const invented = await rv.post(`/api/matters/${matterId}/path-sets/${pathSet.pathSetId}/selection`, { selectedPathRef: "path_invented", rationale: "No." });
    assert.equal(invented.status, 400, invented.text);
    const none = await rv.post(`/api/matters/${matterId}/path-sets/${pathSet.pathSetId}/selection`, { selectedPathRef: null, rationale: "None of these; I will record my own path." });
    assert.equal(none.status, 201, none.text);
    assert.equal(none.body.selection.selectedPathRef, null);
  } finally {
    await env.close();
  }
});
