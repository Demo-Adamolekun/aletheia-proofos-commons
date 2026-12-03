// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-063 — end to end over HTTP: the running build serves its Source
// Manifest inside a release-signed envelope; an exported evidence package
// cites the same hash in its VerificationManifest; the independent
// verifier accepts the package with the manifest supplied and reports
// the code binding; the recompute endpoint agrees.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadTrustedKeys, verifyEnvelope, verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { startTestEnv } from "../helpers/harness.js";

const committed = JSON.parse(readFileSync(join(packageRoot(), "source-manifest.json"), "utf8"));

test("RFC-063: build serves its manifest signed; exports cite it; the verifier recomputes it", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    const served = await cw.get("/api/source-manifest");
    assert.equal(served.status, 200, JSON.stringify(served.body));
    const envelope = served.body.sourceManifest;
    assert.equal(envelope.payload.schema, "aletheia.source-manifest-statement/v1");
    assert.equal(envelope.payload.manifest.manifestHash, committed.manifestHash);
    assert.equal(envelope.payload.manifest.fileCount, committed.fileCount);
    assert.equal(envelope.signature.purpose, "release", "the statement is signed under the release purpose");

    // The envelope verifies against the published trusted keys.
    const trusted = (await auditor.get("/api/keys/trusted")).body;
    const { keys } = await loadTrustedKeys(trusted);
    assert.deepEqual(await verifyEnvelope(envelope, keys), { ok: true, reason: "OK" });

    // The by-hash route resolves the same manifest and 404s any other.
    const byHash = await cw.get(`/api/source-manifest/${committed.manifestHash}`);
    assert.equal(byHash.status, 200);
    const missing = await cw.get(`/api/source-manifest/sha256:${"0".repeat(64)}`);
    assert.equal(missing.status, 404);

    // The recompute endpoint agrees with the document, and catches a lie.
    const recompute = await cw.post("/api/source-manifest/verify", committed);
    assert.equal(recompute.status, 200);
    assert.equal(recompute.body.report.hashMatches, true);
    assert.deepEqual(recompute.body.report.problems, []);
    const lying = structuredClone(committed);
    lying.files[0].sha256 = "0".repeat(64);
    const caught = await cw.post("/api/source-manifest/verify", lying);
    assert.equal(caught.body.report.hashMatches, false);

    // An exported package cites the running build's manifest hash, and the
    // independent verifier passes the citation with the manifest supplied.
    const matter = await cw.post("/api/matters", {
      title: "SYNTHETIC source-manifest matter",
      category: "housing",
      clientName: "Jordan Example",
      description: "Synthetic RFC-063 binding matter.",
      isSynthetic: true,
    });
    assert.equal(matter.status, 201);
    const pkg = await auditor.get(`/api/matters/${matter.body.matter.id}/evidence-package?mode=full`);
    assert.equal(pkg.status, 200);
    assert.equal(pkg.body.manifest.payload.sourceManifestHash, committed.manifestHash);
    const report = await verifyPackage(pkg.body, { trustedKeys: trusted, sourceManifest: committed });
    assert.equal(report.valid, true, JSON.stringify(report.checks.filter((c) => c.severity === "error")));
    assert.ok(report.checks.some((c) => c.id === "source-manifest" && c.severity === "info"));
  } finally {
    await env.close();
  }
});
