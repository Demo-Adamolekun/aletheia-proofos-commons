// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-063 — Source Manifest and code-bound evidence (unit level).
//
// The manifest lists every file in its declared scope with the file's
// SHA-256; its hash is computed over the canonical core. CI regeneration
// (scripts/source-manifest.mjs --check, exercised here) fails on any
// drift between the committed manifest and the tree. Every
// VerificationManifest cites the hash; both verifiers check the citation
// and, when the manifest is supplied, recompute it — never trust it.
// The manifest authorises nothing and the gate never reads it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeSourceManifestHash, sourceManifestIdFor, sourceManifestProblems } from "../../core/source-manifest.js";
import { verifyPackage } from "../../core/verify-core.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}
const repoRoot = findRoot();
const syntheticPkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
const syntheticKeys = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-public-keys.json"), "utf8"));
const committed = JSON.parse(readFileSync(join(repoRoot, "source-manifest.json"), "utf8"));

async function manifestDoc(files: { path: string; sha256: string }[], supersedesRef: string | null = null) {
  const draft = { type: "source_manifest", version: "22.0.0", scope: { include: ["src/"], exclude: [] }, files };
  const manifestHash = await computeSourceManifestHash(draft);
  return {
    ...draft,
    manifestId: sourceManifestIdFor(manifestHash),
    fileCount: files.length,
    manifestHash,
    supersedesRef,
    createdAt: "2026-12-02T00:00:00.000Z",
  };
}

test("RFC-063: the committed manifest matches the tree (the CI regeneration gate)", () => {
  const out = execFileSync(process.execPath, [join(repoRoot, "scripts", "source-manifest.mjs"), "--check"], { cwd: repoRoot, encoding: "utf8" });
  assert.match(out, /OK: committed manifest matches the tree/);
  assert.deepEqual(sourceManifestProblems(committed), []);
});

test("RFC-063: generated directories (Python bytecode caches) are never enumerated as source", () => {
  // The Python verifier's runs create verifier/python/__pycache__/*.pyc
  // inside an in-scope directory. If those were enumerated, the gate
  // would pass or fail depending on whether the Python tests ran first.
  const dir = mkdtempSync(join(tmpdir(), "aletheia-manifest-scope-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "verifier", "python", "__pycache__"), { recursive: true });
    writeFileSync(join(dir, "src", "a.ts"), "export {};\n");
    writeFileSync(join(dir, "verifier", "python", "__pycache__", "aletheia_verify.cpython-312.pyc"), "bytecode");
    const driver = join(dir, "drive.mjs");
    writeFileSync(driver, "import { enumerateSourceFiles } from " + JSON.stringify(join(repoRoot, "scripts", "source-manifest.mjs")) + ";\nconsole.log(JSON.stringify(enumerateSourceFiles(process.argv[2])));\n");
    const listed = JSON.parse(execFileSync(process.execPath, [driver, dir], { encoding: "utf8" })) as string[];
    assert.ok(listed.some((f) => f.endsWith(join("src", "a.ts"))), JSON.stringify(listed));
    assert.ok(!listed.some((f) => f.includes("__pycache__")), JSON.stringify(listed));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RFC-063: the hash is deterministic and one changed byte is a different manifest", async () => {
  const files = [
    { path: "src/a.ts", sha256: "a".repeat(64) },
    { path: "src/b.ts", sha256: "b".repeat(64) },
  ];
  const doc = await manifestDoc(files);
  assert.equal(await computeSourceManifestHash(doc), doc.manifestHash, "recomputation reproduces the stated hash");
  assert.equal(doc.manifestId, sourceManifestIdFor(doc.manifestHash), "identity is derived from the hash");
  const tampered = await manifestDoc([files[0]!, { path: "src/b.ts", sha256: "c".repeat(64) }]);
  assert.notEqual(tampered.manifestHash, doc.manifestHash, "one file's hash changed -> a different manifest");
  // A stated hash that does not recompute is detectable from the document alone.
  const lying = { ...doc, manifestHash: `sha256:${"0".repeat(64)}` };
  assert.notEqual(await computeSourceManifestHash(lying), lying.manifestHash);
});

test("RFC-063: structural problems are reported, not silently accepted", async () => {
  const doc = await manifestDoc([
    { path: "src/b.ts", sha256: "b".repeat(64) },
    { path: "src/a.ts", sha256: "a".repeat(64) },
  ]);
  assert.ok(sourceManifestProblems(doc).some((p) => /not sorted/.test(p)), "unsorted file list is a problem");
  const badCount = { ...(await manifestDoc([{ path: "src/a.ts", sha256: "a".repeat(64) }])), fileCount: 7 };
  assert.ok(sourceManifestProblems(badCount).some((p) => /fileCount/.test(p)));
  const noScope = { ...(await manifestDoc([{ path: "src/a.ts", sha256: "a".repeat(64) }])), scope: { include: [], exclude: [] } };
  assert.ok(sourceManifestProblems(noScope).some((p) => /scope/.test(p)), "an undeclared scope is a problem (anti-scope-gaming)");
});

test("RFC-063 verifier: absent citation is unchecked; malformed citation is an error", async () => {
  const r0 = await verifyPackage(structuredClone(syntheticPkg), { trustedKeys: syntheticKeys });
  const c0 = r0.checks.filter((c) => c.id === "source-manifest");
  assert.equal(c0.length, 1);
  assert.equal(c0[0]!.severity, "warning");
  assert.match(c0[0]!.message, /unchecked/);

  const bad = structuredClone(syntheticPkg);
  bad.manifest.payload.sourceManifestHash = "not-a-hash";
  const r1 = await verifyPackage(bad, { trustedKeys: syntheticKeys });
  assert.ok(r1.checks.some((c) => c.id === "source-manifest" && c.severity === "error" && /malformed/.test(c.message)));
});

test("RFC-063 verifier: supplied manifest must recompute to the citation; a successor is reported as superseded", async () => {
  const doc = await manifestDoc([{ path: "src/a.ts", sha256: "a".repeat(64) }]);
  const cited = structuredClone(syntheticPkg);
  cited.manifest.payload.sourceManifestHash = doc.manifestHash;

  const noSupply = await verifyPackage(structuredClone(cited), { trustedKeys: syntheticKeys });
  assert.ok(noSupply.checks.some((c) => c.id === "source-manifest" && c.severity === "info"), "citation alone is format-checked");

  const supplied = await verifyPackage(structuredClone(cited), { trustedKeys: syntheticKeys, sourceManifest: doc });
  assert.ok(supplied.checks.some((c) => c.id === "source-manifest" && c.severity === "info"), "supplied manifest recomputes to the citation");
  assert.ok(!supplied.checks.some((c) => c.id === "source-manifest" && c.severity === "error"));

  const other = await manifestDoc([{ path: "src/z.ts", sha256: "f".repeat(64) }]);
  const wrong = await verifyPackage(structuredClone(cited), { trustedKeys: syntheticKeys, sourceManifest: other });
  assert.ok(wrong.checks.some((c) => c.id === "source-manifest" && c.severity === "error"), "a different manifest does not satisfy the citation");

  const successor = await manifestDoc([{ path: "src/a.ts", sha256: "d".repeat(64) }], doc.manifestHash);
  const superseded = await verifyPackage(structuredClone(cited), { trustedKeys: syntheticKeys, sourceManifest: successor });
  const sc = superseded.checks.filter((c) => c.id === "source-manifest");
  assert.ok(sc.some((c) => c.severity === "warning" && /supersedes/.test(c.message)), "cited-but-superseded is reported, with the successor named");
  assert.ok(!sc.some((c) => c.severity === "error"), "a superseded citation still verifies");
});
