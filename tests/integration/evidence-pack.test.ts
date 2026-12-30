// CB-01 — Evaluator Evidence Export Pack (evidence-pack/1.0).
//
// Acceptance (a) from the CB-01 spec: export from the public demo state;
// an independent script verifies every manifest hash and every evidence
// link resolves. The independent script is scripts/verify-evidence-pack.mjs
// — it shares no code with the export path and is run here as a separate
// process against the exact archive the builder produced.
//
// Also covered: FR-3 (Proposed claims live only in the proposed section),
// FR-4 (two exports from unchanged state are byte-identical), FR-5 (the
// pack introduces no Brightfield naming beyond the register of record's
// existing text), and the access rule (evidence.export holders only).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEvidencePack, type EvidencePackManifest } from "../../src/server/evidence-pack.js";
import { packageRoot } from "../../src/server/util.js";
import { readZip } from "../../src/server/zip.js";
import { startTestEnv } from "../helpers/harness.js";

const root = packageRoot();
const VERIFIER = join(root, "scripts", "verify-evidence-pack.mjs");
const register = JSON.parse(readFileSync(join(root, "evidence", "claims_register.json"), "utf8")) as {
  claims: { id: string; status: string }[];
};
const proposedIds = register.claims.filter((c) => c.status === "Proposed").map((c) => c.id).sort();

function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) allStrings(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) allStrings(v, out);
  return out;
}
const normalize = (s: string): string => s.replace(/\s+/g, " ").trim();

test("CB-01 routes: manifest serves evidence-pack/1.0 to evidence.export holders only", async () => {
  const env = await startTestEnv();
  try {
    const auditor = await env.as("auditor");
    const res = await auditor.get("/api/evidence-pack/manifest");
    assert.equal(res.status, 200, res.text);
    const manifest = res.body as EvidencePackManifest;
    assert.equal(manifest.schema, "evidence-pack/1.0");
    assert.equal(manifest.register.claimCount, register.claims.length);
    assert.deepEqual([...manifest.sections.proposed].sort(), proposedIds);

    const zipRes = await auditor.get("/api/evidence-pack");
    assert.equal(zipRes.status, 200, zipRes.text);
    assert.match(zipRes.headers.get("content-disposition") ?? "", /aletheia-evidence-pack\.zip/);

    const caseworker = await env.as("caseworker");
    assert.equal((await caseworker.get("/api/evidence-pack/manifest")).status, 403);
    assert.equal((await caseworker.get("/api/evidence-pack")).status, 403);
  } finally {
    await env.close();
  }
});

test("CB-01 acceptance (a): the independent verifier accepts the exported pack", () => {
  const scratch = mkdtempSync(join(tmpdir(), "aletheia-evidence-pack-"));
  try {
    const pack = buildEvidencePack(root);
    const zipPath = join(scratch, "pack.zip");
    writeFileSync(zipPath, pack.zip);
    const res = spawnSync("node", [VERIFIER, zipPath, "--root", root], { encoding: "utf8" });
    assert.equal(res.status, 0, `verifier rejected the pack:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /EVIDENCE PACK OK/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("CB-01 FR-4: two exports from unchanged state are byte-identical", () => {
  const a = buildEvidencePack(root);
  const b = buildEvidencePack(root);
  assert.ok(a.zip.equals(b.zip), "archives differ across exports from unchanged state");
  assert.equal(JSON.stringify(a.manifest), JSON.stringify(b.manifest));
});

test("CB-01 FR-3/FR-5: proposed section is separate; no new Brightfield naming", () => {
  const pack = buildEvidencePack(root);
  const entries = new Map(readZip(pack.zip).map((e) => [e.name, e.data.toString("utf8")]));
  const extract = JSON.parse(entries.get("register/extract.json")!) as {
    sections: {
      evidence: { claims: { id: string }[] };
      proposed: { claims: { id: string; references: { artefact?: string }[] }[] };
    };
  };
  const evidenceIds = new Set(extract.sections.evidence.claims.map((c) => c.id));
  for (const id of proposedIds) assert.ok(!evidenceIds.has(id), `${id} is Proposed but appears in the evidence section`);
  assert.deepEqual(
    extract.sections.proposed.claims.map((c) => c.id).sort(),
    proposedIds,
    "proposed section must carry exactly the register's Proposed claims",
  );
  for (const claim of extract.sections.proposed.claims) {
    for (const ref of claim.references) assert.equal(ref.artefact, undefined, "a Proposed claim must not bundle artefacts");
  }

  // FR-5: the pack machinery authors no Brightfield naming of its own.
  // The manifest and the pack README are authored by CB-01 and must not
  // name Brightfield at all; the extract is derived, so every sentence in
  // it that names Brightfield must already exist verbatim in the register
  // of record or the limitations text. (Bundled artefacts and the two
  // byte-exact files are pre-existing repository text by construction —
  // the independent verifier proves their byte-exactness above.)
  assert.ok(!entries.get("manifest.json")!.includes("Brightfield"), "manifest must not name Brightfield");
  assert.ok(!entries.get("README.md")!.includes("Brightfield"), "pack README must not name Brightfield");
  const sources = [...allStrings(register), readFileSync(join(root, "docs", "LIMITATIONS.md"), "utf8")].map(normalize);
  for (const value of allStrings(extract)) {
    for (const sentence of value.split(/(?<=[.!?])\s+/)) {
      if (!sentence.includes("Brightfield")) continue;
      const needle = normalize(sentence);
      assert.ok(
        sources.some((s) => s.includes(needle)),
        `extract introduces Brightfield naming not present in existing copy: ${needle.slice(0, 120)}`,
      );
    }
  }
});
