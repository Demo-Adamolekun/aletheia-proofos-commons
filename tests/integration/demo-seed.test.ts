// SPDX-License-Identifier: MPL-2.0
// Demo seed coverage: `aletheia seed-demo` seeds the public demo's worked
// cases — the original three synthetic matters plus the dispute cases
// (credit-reporting dispute, hotel billing dispute, workers' compensation
// dispute) — and the guided tour's Integrity Graph worked example (the
// seven-year retention policy and the year-three purge), while pilot
// provisioning keeps its own separate seed of exactly the original three
// (PILOT_SEED_MATTERS in pilot/provision.ts).
// The two seeds are separate literal lists by design: widening the demo
// must never change what a pilot instance is provisioned with.
//
// Postgres-only, like the CLI suite: provisions a disposable database
// (aletheia_demo_seed_test) and runs the CLI as a separate process exactly
// as an operator would. Runs ONLY when sudo psql is available and the
// pg.env passwords resolve; otherwise the CLI part passes with a recorded
// skip (same contract as the other PG-mode suites).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageRoot } from "../../src/server/app.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";
import { PILOT_SEED_MATTERS } from "../../src/server/pilot/provision.js";

const CLI = join(packageRoot(), "dist", "src", "server", "cli.js");
const PG_DB = "aletheia_demo_seed_test";

const ORIGINAL_TITLES = [
  "SYNTHETIC: Notice to quit — habitability dispute",
  "SYNTHETIC: SNAP benefits reduction",
  "SYNTHETIC: Professional licensing — accommodation decision",
];

const NEW_TITLES = [
  "SYNTHETIC: Credit dispute — identity-theft account block",
  "SYNTHETIC: Hotel billing dispute — folio and chargeback",
  "SYNTHETIC: Workers' compensation dispute — claim documentation release",
];

function pgPasswords(): { app: string; migrator: string } | null {
  const out: { app: string | null; migrator: string | null } = {
    app: process.env["ALETHEIA_PG_APP_PASSWORD"] ?? null,
    migrator: process.env["ALETHEIA_PG_MIGRATOR_PASSWORD"] ?? null,
  };
  const f = join(homedir(), "workspace", "tools", "pg.env");
  if (existsSync(f)) {
    for (const line of readFileSync(f, "utf8").split("\n")) {
      const m = /^(ALETHEIA_PG_APP_PASSWORD|ALETHEIA_PG_MIGRATOR_PASSWORD)=(.*)$/.exec(line.trim());
      if (m) out[m[1] === "ALETHEIA_PG_APP_PASSWORD" ? "app" : "migrator"] = m[2] ?? null;
    }
  }
  if (!out.app || !out.migrator) return null;
  return { app: out.app, migrator: out.migrator };
}

let pgUrl: string | null = null;

function sh(cmd: string, args: string[], input?: string) {
  return spawnSync(cmd, args, { encoding: "utf8", ...(input !== undefined ? { input } : {}) });
}

before(() => {
  const pw = pgPasswords();
  if (!pw) return;
  if (sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${PG_DB}`]).status !== 0) return;
  if (sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${PG_DB} OWNER aletheia_migrator`]).status !== 0) return;
  const roles = sh(
    "sudo",
    ["-u", "postgres", "psql", "-d", PG_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${pw.app}`, "-v", `migrator_password=${pw.migrator}`, "-f", "-"],
    readFileSync(join(packageRoot(), "migrations", "pg", "roles.sql"), "utf8"),
  );
  if (roles.status !== 0) return;
  pgUrl = `postgres://aletheia_migrator:${encodeURIComponent(pw.migrator)}@127.0.0.1:5432/${PG_DB}`;
});

after(() => {
  if (pgUrl) sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${PG_DB}`]);
});

function cli(dir: string, args: string[], env: Record<string, string> = {}) {
  const res = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", CLI, ...args], {
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", ALETHEIA_DATA_DIR: dir, ALETHEIA_POSTGRES_URL: pgUrl ?? "", ...env },
  });
  return { code: res.status, out: res.stdout, err: res.stderr };
}

test("pilot seed stays exactly the original three matters (decoupling guard)", () => {
  assert.equal(PILOT_SEED_MATTERS.length, 3);
  assert.deepEqual(
    PILOT_SEED_MATTERS.map((m) => m.title),
    ORIGINAL_TITLES,
  );
});

test("seed-demo seeds six synthetic matters: the original three plus the dispute cases", { timeout: 120000 }, async (t) => {
  if (!pgUrl) {
    t.skip("no disposable Postgres for the demo-seed test (sudo psql or pg.env passwords missing)");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-demo-seed-"));
  try {
    const init = cli(dir, ["init", "--admin-email", "ops@example.invalid"]);
    assert.equal(init.code, 0, init.err);
    const seed = cli(dir, ["seed-demo"], { ALETHEIA_DEMO_PASSWORD: "demo-password-for-tests-only" });
    assert.equal(seed.code, 0, seed.err);
    for (const title of [...ORIGINAL_TITLES, ...NEW_TITLES]) {
      assert.ok(seed.out.includes(title), `seed-demo output lists ${title}`);
    }
    const pg = new PostgresDatabase({ connectionString: pgUrl, max: 2 });
    await pg.connect();
    try {
      const rows = await pg.query<{ title: string; category: string; is_synthetic: number }>(
        "SELECT title, category, is_synthetic FROM matters ORDER BY created_at, title",
      );
      assert.equal(rows.length, 6, "exactly six seeded matters");
      assert.ok(rows.every((r) => Number(r.is_synthetic) === 1), "every seeded matter is flagged synthetic");
      const byTitle = new Map(rows.map((r) => [r.title, r.category]));
      for (const title of ORIGINAL_TITLES) assert.ok(byTitle.has(title), `original matter present: ${title}`);
      assert.equal(byTitle.get(NEW_TITLES[0] as string), "consumer", "credit dispute is a consumer matter");
      assert.equal(byTitle.get(NEW_TITLES[1] as string), "consumer", "hotel billing dispute is a consumer matter");
      assert.equal(byTitle.get(NEW_TITLES[2] as string), "employment", "workers' compensation dispute is an employment matter");
      const actions = await pg.query<{ matter_title: string; action_type: string; status: string }>(
        "SELECT m.title AS matter_title, a.action_type, a.status FROM actions a JOIN matters m ON m.id = a.matter_id ORDER BY m.title",
      );
      assert.equal(actions.length, 3, "exactly three seeded draft actions, one per dispute matter");
      assert.ok(actions.every((a) => a.action_type === "release_records_to_third_party"), "every seeded draft action is a records release");
      assert.ok(actions.every((a) => a.status === "draft"), "every seeded draft action is in draft status");
      assert.deepEqual(
        actions.map((a) => a.matter_title).sort(),
        [...NEW_TITLES].sort(),
        "the draft release actions sit on the three dispute matters",
      );
      // The guided tour's worked example (five-minute tour, Steps 2
      // and 5): the seven-year retention policy and the year-three
      // purge must be in the graph seed-demo leaves behind, recorded
      // in the structured shapes AOCA's retention rule reads — until
      // they were seeded, Step 2 stopped with "the worked example
      // was not found" on the live demo (2027-01-01).
      const nodes = await pg.query<{ node_key: string; kind: string; attributes: unknown }>(
        "SELECT node_key, kind, attributes FROM integrity_graph_nodes ORDER BY node_key",
      );
      const byKey = new Map(nodes.map((n) => [n.node_key, n]));
      for (const key of ["proof:retention-pkt", "policy:retention", "records-administrator", "actor:records-admin", "execution:purge-at-year-3"]) {
        assert.ok(byKey.has(key), `worked-example node present: ${key}`);
      }
      const policyAttrs = ((): Record<string, unknown> => {
        const a = byKey.get("policy:retention")?.attributes;
        return (typeof a === "string" ? JSON.parse(a) : a) as Record<string, unknown>;
      })();
      assert.equal(policyAttrs["retentionYears"], 7, "the policy states its seven-year term as data");
      assert.equal(policyAttrs["requiredApprovals"], 1);
      assert.deepEqual(policyAttrs["requiredRoles"], ["records-administrator"]);
      const purgeAttrs = ((): Record<string, unknown> => {
        const a = byKey.get("execution:purge-at-year-3")?.attributes;
        return (typeof a === "string" ? JSON.parse(a) : a) as Record<string, unknown>;
      })();
      assert.equal(purgeAttrs["disposal"], true, "the purge states it is a disposal");
      assert.equal(purgeAttrs["recordCreatedAt"], "2020-01-01");
      assert.equal(purgeAttrs["executedAt"], "2023-01-01", "disposed at year three, four years before the deadline");
      const edges = await pg.query<{ edge_type: string; from_node_key: string; to_node_key: string }>(
        "SELECT edge_type, from_node_key, to_node_key FROM integrity_graph_edges ORDER BY edge_type",
      );
      const edgeSet = new Set(edges.map((e) => `${e.edge_type}:${e.from_node_key}->${e.to_node_key}`));
      assert.ok(edgeSet.has("governs:policy:retention->execution:purge-at-year-3"), "the policy governs the purge");
      assert.ok(edgeSet.has("approved_by:execution:purge-at-year-3->actor:records-admin"), "the purge's approval is recorded");
      assert.ok(edgeSet.has("assigned_to:actor:records-admin->records-administrator"), "the approver holds the required role");
    } finally {
      await pg.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
