// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-065 Operational Readiness Mirror, end to end: before any record,
// the mirror reads empty; a recompute signs a record whose unevidenced
// checks fail (absent evidence is never an assumed pass); recorded
// drill/probe runs become the evidence later recomputes cite; history
// keeps every record; and the Python verifier independently derives
// the same state from the same record.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTestEnv } from "../helpers/harness.js";
import { packageRoot } from "../../src/server/app.js";

const DEFINITION = "ready means ready to request Proof Spine evaluation — and nothing more";

describe("RFC-065 operational readiness mirror", () => {
  test("recompute, recorded evidence, read-time state, history, and Python parity", async () => {
    const env = await startTestEnv();
    try {
      const auditor = await env.as("auditor");
      const admin = await env.as("admin");
      const cw = await env.as("caseworker");

      const empty = await auditor.get("/api/readiness");
      assert.equal(empty.status, 200);
      assert.equal(empty.body.readiness, null);
      assert.equal(empty.body.stateDefinition, DEFINITION);

      // Readiness writes are operator acts: a caseworker cannot perform them.
      assert.equal((await cw.post("/api/readiness/recompute", {})).status, 403);
      assert.equal((await cw.post("/api/readiness/checks", { checkId: "restore_drill", result: "pass", evidenceRef: "drill:1" })).status, 403);

      // First recompute: no drill has ever been recorded, so the drill
      // checks fail — absent evidence is a failed check, not a pass.
      const first = await admin.post("/api/readiness/recompute", {});
      assert.equal(first.status, 201, JSON.stringify(first.body));
      const p1 = first.body.readiness.payload;
      assert.equal(p1.stateDefinition, DEFINITION);
      assert.equal(p1.checks.length, 7);
      const byId1 = Object.fromEntries(p1.checks.map((c: { checkId: string }) => [c.checkId, c]));
      assert.equal(byId1["restore_drill"].result, "fail");
      assert.equal(byId1["restore_drill"].evidenceRef, null);
      assert.equal(byId1["key_service"].result, "pass"); // the dev keystore enumerates its keys
      assert.equal(p1.state, "not_ready");
      assert.ok(first.body.readiness.signature?.value, "the record is signed (release signer path)");

      // Live-state checks cannot be asserted into existence by recording.
      const forged = await admin.post("/api/readiness/checks", { checkId: "key_service", result: "pass", evidenceRef: "operator-says-so" });
      assert.equal(forged.status, 400);

      // Record the drill/probe runs; the next recompute cites them.
      for (const checkId of ["restore_drill", "failover_drill", "tsa_pair", "observability"]) {
        const rec = await admin.post("/api/readiness/checks", { checkId, result: "pass", evidenceRef: `run:${checkId}:2026-06` });
        assert.equal(rec.status, 201, JSON.stringify(rec.body));
      }
      const second = await admin.post("/api/readiness/recompute", {});
      assert.equal(second.status, 201);
      const byId2 = Object.fromEntries(second.body.readiness.payload.checks.map((c: { checkId: string }) => [c.checkId, c]));
      assert.equal(byId2["restore_drill"].result, "pass");
      assert.equal(byId2["restore_drill"].evidenceRef, "run:restore_drill:2026-06");
      assert.equal(byId2["observability"].result, "pass");

      // A later failed drill run is the evidence the next record cites.
      await admin.post("/api/readiness/checks", { checkId: "restore_drill", result: "fail", evidenceRef: "run:restore_drill:failed" });
      const third = await admin.post("/api/readiness/recompute", {});
      const byId3 = Object.fromEntries(third.body.readiness.payload.checks.map((c: { checkId: string }) => [c.checkId, c]));
      assert.equal(byId3["restore_drill"].result, "fail");
      assert.equal(third.body.readiness.payload.state, "not_ready");

      // Read paths: latest record with read-time state; full history,
      // including the not_ready periods, newest first.
      const current = await auditor.get("/api/readiness");
      assert.equal(current.body.readiness.envelope.payload.recordId, third.body.readiness.payload.recordId);
      assert.equal(current.body.readiness.state, "not_ready");
      const history = await auditor.get("/api/readiness/history");
      assert.equal(history.body.history.length, 3);

      // Python parity: the independent verifier derives the same state
      // from the same signed record.
      const dir = mkdtempSync(join(tmpdir(), "aletheia-readiness-py-"));
      try {
        const keyset = (await admin.get("/api/keys/trusted")).body.trustedKeys ?? (await admin.get("/api/keys/trusted")).body;
        writeFileSync(join(dir, "envelope.json"), JSON.stringify(third.body.readiness));
        writeFileSync(join(dir, "keys.json"), JSON.stringify(keyset));
        const driver = join(dir, "drive.py");
        writeFileSync(
          driver,
          [
            "import importlib.util, json, sys",
            "spec = importlib.util.spec_from_file_location('av', sys.argv[1])",
            "av = importlib.util.module_from_spec(spec); spec.loader.exec_module(av)",
            "env = json.load(open(sys.argv[2])); keys = json.load(open(sys.argv[3]))",
            "rep = av.verify_readiness_record(env, trusted_keys=keys, at_time=env['payload']['computedAt'])",
            "print(json.dumps({'valid': rep['valid'], 'derivedState': rep['derivedState'], 'checks': rep['checks']}))",
          ].join("\n"),
        );
        const out = execFileSync("python3", [driver, join(packageRoot(), "verifier/python/aletheia_verify.py"), join(dir, "envelope.json"), join(dir, "keys.json")], { encoding: "utf8" });
        const rep = JSON.parse(out.trim().split("\n").pop()!);
        assert.equal(rep.valid, true, JSON.stringify(rep.checks));
        assert.equal(rep.derivedState, "not_ready");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    } finally {
      await env.close();
    }
  });
});
