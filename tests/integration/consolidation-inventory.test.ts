// CN-INV tree passes (docs/consolidation/INVENTORY.md §4), as a test.
//
// The connector-based inventory could not see import graphs, runtime
// wiring, or route tables; the five remaining passes live in
// scripts/consolidation-inventory.mjs. This test executes that script
// against the built tree and pins its headline results to independent
// in-test computations, so a future change that silently breaks a
// pass — a route added without an access value, a migration added to
// one dialect's ledger only, a console route left unreachable, a
// quarantined term appearing on a surface — fails here by name.
//
// Nothing in the script or this test deletes or retires any artefact;
// the M0 pass documents and verifies the quarantine only.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildRouter } from "../../src/server/routes.js";

function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

interface InventoryReport {
  failures: { pass: string; message: string }[];
  routes: { total: number; byMethod: Record<string, number> } | null;
  migrations: { sqlite: { files: number }; postgres: { files: number }; sharedSlugs: number };
  navigation: { pages: number; unreachable: string[] };
  m0Quarantine: { identifierHits: unknown[]; files: string[] };
  dependencies: { name: string; accounted: string }[];
}

function runInventory(): InventoryReport {
  const root = findRoot();
  const out = execFileSync(process.execPath, [join(root, "scripts", "consolidation-inventory.mjs"), "--json"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const jsonStart = out.indexOf("{");
  assert.ok(jsonStart >= 0, "inventory script printed a JSON report");
  return JSON.parse(out.slice(jsonStart)) as InventoryReport;
}

describe("CN-INV tree passes (consolidation inventory)", () => {
  test("all five passes complete with no unaccounted findings", () => {
    const report = runInventory();
    assert.deepEqual(report.failures, [], `inventory failures: ${JSON.stringify(report.failures)}`);
    assert.ok(report.dependencies.every((d) => d.accounted !== "UNACCOUNTED"));
  });

  test("the route re-count matches the router built in this test", () => {
    const report = runInventory();
    assert.ok(report.routes);
    assert.equal(report.routes.total, buildRouter().list().length);
    assert.ok(report.routes.total > 128, "the re-count supersedes the 2026-12-04 extraction of 128 routes in docs/API.md");
  });

  test("the migration re-count matches the ledgers on disk", () => {
    const report = runInventory();
    const root = findRoot();
    const sqlite = readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql")).length;
    const pg = readdirSync(join(root, "migrations", "pg")).filter((f) => f.endsWith(".sql")).length;
    assert.equal(report.migrations.sqlite.files, sqlite);
    assert.equal(report.migrations.postgres.files, pg);
    assert.ok(report.migrations.sharedSlugs > 0);
  });

  test("every console page is navigation-reachable and the M0 quarantine holds in code", () => {
    const report = runInventory();
    const root = findRoot();
    const pageFiles = readdirSync(join(root, "web", "src", "pages")).filter((f) => f.endsWith(".tsx")).length;
    assert.equal(report.navigation.pages, pageFiles);
    assert.deepEqual(report.navigation.unreachable, []);
    assert.deepEqual(report.m0Quarantine.identifierHits, []);
    for (const f of report.m0Quarantine.files) {
      assert.ok(
        ["src/server/rfc-registry.ts", "src/server/design-lineage.ts", "scripts/generate-rfc-registry.mjs", "scripts/generate-design-lineage.mjs", "scripts/consolidation-inventory.mjs"].includes(f),
        `quarantined terms occur only in registry/generator records, found: ${f}`,
      );
    }
  });
});
