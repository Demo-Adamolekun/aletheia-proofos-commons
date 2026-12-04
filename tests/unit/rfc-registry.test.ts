// RFC registry tests.
//
// The registry served at GET /api/rfcs is GENERATED from docs/rfcs/ by
// scripts/generate-rfc-registry.mjs — never hand-maintained. These tests
// prove (1) the committed registry artifacts match a fresh regeneration from
// the files on disk (drift gate), and (2) the registry's content honours the
// RFC-031 maturity discipline: every RFC at M1 (Specified, not implemented),
// the three M0 concepts recorded as concepts, substrate notes only where a
// citation backs them.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { RFC_REGISTRY } from "../../src/server/rfc-registry.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/). */
function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

describe("rfc registry", () => {
  test("committed registry matches the RFC files on disk (generator --check)", () => {
    const out = execFileSync(process.execPath, [join(findRoot(), "scripts", "generate-rfc-registry.mjs"), "--check"], { cwd: findRoot(), encoding: "utf8" });
    assert.match(out, /OK: registry matches/);
  });

  test("every RFC file in docs/rfcs/ appears exactly once, in order", () => {
    assert.equal(RFC_REGISTRY.rfcs.length, 100);
    // RFC-063–066, RFC-068, RFC-070 and RFC-072 are not in this tree;
    // RFC-067, RFC-069 and RFC-071 were directed to build and publish
    // on 2026-12-02, so the published sequence carries those gaps.
    // RFC-076–110 (the Abstraction Tranche) were registered on
    // 2026-12-04 as specifications, ahead of their builds.
    const expectedIds = [
      ...Array.from({ length: 62 }, (_, i) => `RFC-${String(i + 1).padStart(3, "0")}`),
      "RFC-067",
      "RFC-069",
      "RFC-071",
      ...Array.from({ length: 35 }, (_, i) => `RFC-${String(i + 76).padStart(3, "0")}`),
    ];
    assert.deepEqual(
      RFC_REGISTRY.rfcs.map((r) => r.id),
      expectedIds,
    );
    RFC_REGISTRY.rfcs.forEach((rfc) => {
      assert.ok(rfc.title.length > 0, `${rfc.id} title`);
      assert.ok(rfc.file.startsWith("docs/rfcs/"), `${rfc.id} file`);
      assert.equal(rfc.status, "Proposal");
    });
  });

  test("every RFC has a description extracted from its own Summary section", () => {
    assert.equal(RFC_REGISTRY.rfcs.length, 100);
    for (const rfc of RFC_REGISTRY.rfcs) {
      assert.equal(typeof rfc.description, "string", `${rfc.id} description present`);
      assert.ok(rfc.description.length >= 150, `${rfc.id} description is substantive (${rfc.description.length} chars)`);
      assert.ok(rfc.description.length <= 400, `${rfc.id} description within the 400-char cap (${rfc.description.length} chars)`);
      // The description is the document's own words: it must appear in the
      // RFC's own file (its Summary section), not be invented registry-side.
      const doc = readFileSync(join(findRoot(), rfc.file), "utf8");
      assert.ok(doc.includes("### Summary"), `${rfc.id} document carries a Summary section`);
      assert.ok(doc.includes(rfc.description.replace(/…$/, "").slice(0, 120)), `${rfc.id} description text comes from its own document`);
    }
  });

  test("maturity discipline: all RFCs are M1 — Specified, not implemented", () => {
    for (const rfc of RFC_REGISTRY.rfcs) {
      assert.equal(rfc.maturity, "M1", `${rfc.id} maturity`);
      assert.equal(rfc.maturityLabel, "M1 — Specified", `${rfc.id} maturity label`);
    }
    assert.match(RFC_REGISTRY.governingNote, /not implemented in v22/);
  });

  test("tiers match the corpus: 30 Tier 1, 68 Tier 2, RFC-008 and RFC-038 the only Tier 3", () => {
    const byTier = (t: number) => RFC_REGISTRY.rfcs.filter((r) => r.tier === t);
    assert.equal(byTier(1).length, 30);
    assert.equal(byTier(2).length, 68);
    assert.deepEqual(
      byTier(3).map((r) => r.id),
      ["RFC-008", "RFC-038"],
    );
  });

  test("the three M0 concepts from RFC-031 are recorded as concepts, not RFCs", () => {
    assert.deepEqual(
      RFC_REGISTRY.concepts.map((c) => c.name),
      ["Pattern Integrity Score", '"fractal indexing"', "Compliance Load Index"],
    );
    for (const concept of RFC_REGISTRY.concepts) {
      assert.equal(concept.maturity, "M0");
      assert.equal(concept.source, "docs/rfcs/031-abstraction-maturity-levels.md");
    }
  });

  test("substrate notes exist only for RFC-002, RFC-003, RFC-010, each with citations that resolve", () => {
    const withSubstrate = RFC_REGISTRY.rfcs.filter((r) => r.substrate);
    assert.deepEqual(
      withSubstrate.map((r) => r.id),
      ["RFC-002", "RFC-003", "RFC-010"],
    );
    const root = findRoot();
    for (const rfc of withSubstrate) {
      assert.ok(rfc.substrate!.citations.length >= 2, `${rfc.id} citations`);
      for (const citation of rfc.substrate!.citations) {
        assert.ok(existsSync(join(root, citation)), `${rfc.id} citation resolves: ${citation}`);
      }
      // A substrate note must state what is NOT implemented; it never raises maturity.
      assert.ok(rfc.substrate!.notImplemented.length > 0, `${rfc.id} states the unimplemented part`);
      assert.equal(rfc.maturity, "M1", `${rfc.id} stays M1 despite substrate`);
    }
  });
});
