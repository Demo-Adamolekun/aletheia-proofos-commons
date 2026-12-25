// Migration tool test (v21 cutover, V18-OPS-001).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (migrator role). Otherwise the test passes with a recorded skip.
//
// Builds a synthetic v20 SQLite database with the app's own Async domain
// functions on a directly-constructed test-only SqliteStore (the fixture
// still lands in SQLite for the migration tool to copy: users, policy,
// matter, action, recommendation, consent, approval, redaction review —
// all synthetic, labelled), then runs
// scripts/migrate-sqlite-to-postgres.mjs against a freshly dropped +
// re-migrated aletheia_test schema and checks:
//   1. exit 0, report ok, row counts match per table;
//   2. the events hash chain verifies in Postgres (contiguous seq +
//      prev_hash links) per scope;
//   3. schema_migrations version 005 is reported skipped (never ported);
//   4. a second run is idempotent (exit 0, rows skipped), while a
//      divergent target row (extra matter not in SQLite) refuses;
//   5. a tampered fixture (first event hash changed) refuses on the
//      chain check;
//   6. --dry-run exits 0 and leaves Postgres empty.
// The test restores the app-role grants afterwards (dropping the schema
// removes them): it re-executes migrations/pg/008_v21_app_role_hardening.sql
// plus the roles.sql grant block, so later Postgres tests in the same
// suite run still see the enforced privileges.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { loadConfig } from "../../src/server/config.js";
import { initializeDeploymentAsync, openAppAsync, packageRoot } from "../../src/server/app.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";
import { ManualClock } from "../../src/server/util.js";
import { jsonLogger } from "../../src/server/context.js";
import { createUserAsync } from "../../src/server/auth/users.js";
import { installDefaultPolicyAsync } from "../../src/server/domain/policies.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { recordHumanRecommendationAsync } from "../../src/server/domain/recommendations.js";
import { recordConsentAsync } from "../../src/server/domain/consents.js";
import { recordApprovalAsync } from "../../src/server/domain/approvals.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";

const execFileAsync = promisify(execFile);
const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const NOW_ISO = "2026-11-20T15:00:00.000Z";
const CONTENT = "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";

async function buildFixture(dir: string): Promise<string> {
  const clock = new ManualClock("2026-11-20T15:00:00.000Z");
  const config = loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false, institutionName: "Synthetic fixture" },
  );
  mkdirSync(dirname(config.dbPath), { recursive: true });
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(packageRoot(), "migrations"), clock.now().toISOString());
  const store = new SqliteStore(db);
  await initializeDeploymentAsync(config, null, clock, undefined, { storeOverride: store });
  const app = await openAppAsync({ config, clock, logger: jsonLogger(process.stdout, true), worker: false, storeOverride: store });
  try {
    const ctx = app.context;
    const sys = { kind: "system" as const, userId: null };
    const cw = await createUserAsync(ctx, { email: "cw@fixture.invalid", displayName: "Casey", roles: ["caseworker"], password: "correct-horse-battery-staple", passwordHash: "synthetic" }, sys);
    const rv = await createUserAsync(ctx, { email: "rv@fixture.invalid", displayName: "Riley", roles: ["reviewer"], password: "correct-horse-battery-staple", passwordHash: "synthetic" }, sys);
    await installDefaultPolicyAsync(ctx, sys);
    const matter = await createMatterAsync(ctx, { title: "Fixture matter", category: "housing", clientName: "Jordan Example", description: "Synthetic migration fixture.", isSynthetic: true }, { kind: "user", userId: cw.id });
    const action = await createActionAsync(ctx, matter.id, {
      type: "send_client_notice", title: "Client notice",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: CONTENT, recommendationId: null,
    }, { kind: "user", userId: cw.id });
    await submitActionAsync(ctx, action.id, { expectedRevision: 1 }, { kind: "user", userId: cw.id });
    await recordHumanRecommendationAsync(ctx, matter.id, {
      summary: "Send it.", rationale: "Routine.", proposedActionType: "send_client_notice",
      proposedRecipientKind: "client", draftContent: CONTENT, risks: [],
    }, { kind: "user", userId: cw.id });
    await recordConsentAsync(ctx, matter.id, {
      subjectName: "Jordan Example", scope: ["send_client_notice"], recipient: null,
      method: "written", evidenceReference: "FORM-1", grantedAt: null, expiresAt: null,
    }, { kind: "user", userId: cw.id });
    await recordApprovalAsync(ctx, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." },
      { id: rv.id, email: rv.email, displayName: "Riley", roles: ["reviewer"], status: "active", authSource: "local", passwordChangeRequired: false, mfaRequired: false, mfaEnrolmentRequired: false, createdAt: "", sessionId: "", csrfToken: "", lastAuthAt: null, authMethods: ["password"] });
    await recordRedactionReviewAsync(ctx, action.id, { expectedRevision: 1, decision: "changes_required", acknowledgedFingerprints: [], notes: "Needs a second look." },
      { id: rv.id, email: rv.email, displayName: "Riley", roles: ["reviewer"], status: "active", authSource: "local", passwordChangeRequired: false, mfaRequired: false, mfaEnrolmentRequired: false, createdAt: "", sessionId: "", csrfToken: "", lastAuthAt: null, authMethods: ["password"] });
    return config.dbPath;
  } finally {
    app.close();
  }
}

async function freshSchema(pg: PostgresDatabase): Promise<void> {
  await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
}

async function restoreGrants(pg: PostgresDatabase): Promise<void> {
  // DROP SCHEMA removes every grant on the old tables. Re-assert the
  // deploy-time privileges from the repo files: the broad grants from
  // roles.sql (inline here — roles.sql itself needs psql variables for
  // the CREATE ROLE part) followed by 008, which narrows them again.
  await pg.exec("GRANT USAGE, CREATE ON SCHEMA public TO aletheia_migrator");
  await pg.exec("GRANT USAGE ON SCHEMA public TO aletheia_app");
  await pg.exec("GRANT USAGE ON SCHEMA public TO aletheia_auditor");
  await pg.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aletheia_app");
  await pg.exec("GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO aletheia_app");
  await pg.exec("GRANT SELECT ON ALL TABLES IN SCHEMA public TO aletheia_auditor");
  await pg.exec("REVOKE ALL ON TABLE schema_migrations FROM aletheia_app");
  await pg.exec("GRANT SELECT ON TABLE schema_migrations TO aletheia_app");
  await pg.exec(readFileSync(join(process.cwd(), "migrations", "pg", "008_v21_app_role_hardening.sql"), "utf8"));
}

async function runTool(sqlitePath: string, outPath: string, extra: string[] = []): Promise<{ code: number; stdout: string; stderr: string; report: Record<string, unknown> | null }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath,
      [join(process.cwd(), "scripts", "migrate-sqlite-to-postgres.mjs"), "--sqlite", sqlitePath, "--postgres-url", url, "--out", outPath, ...extra],
      { cwd: process.cwd(), timeout: 120_000 });
    return { code: 0, stdout, stderr, report: JSON.parse(readFileSync(outPath, "utf8")) as Record<string, unknown> };
  } catch (error) {
    const e = error as { code?: number; stdout?: string; stderr?: string };
    let report: Record<string, unknown> | null = null;
    try { report = JSON.parse(readFileSync(outPath, "utf8")) as Record<string, unknown>; } catch { report = null; }
    return { code: e.code ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? "", report };
  }
}

test("migrate-sqlite-to-postgres: synthetic v20 fixture migrates and verifies", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-migration-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sqlitePath = await buildFixture(join(dir, "fixture-data"));
  const outPath = join(dir, "report.json");

  const pg = new PostgresDatabase({ connectionString: url });
  await pg.connect();
  t.after(() => pg.close());
  try {
    await freshSchema(pg);
    const run = await runTool(sqlitePath, outPath);
    assert.equal(run.code, 0, `migration tool failed: ${run.stdout} ${run.stderr}`);
    assert.equal(run.report?.["ok"], true);
    const tables = run.report?.["tables"] as Record<string, { rows: number; status: string }>;
    assert.ok((tables["matters"]?.rows ?? 0) >= 1, "matters migrated");
    assert.ok((tables["actions"]?.rows ?? 0) >= 1, "actions migrated");
    assert.ok((tables["approvals"]?.rows ?? 0) >= 1, "approvals migrated");
    assert.ok((tables["consents"]?.rows ?? 0) >= 1, "consents migrated");
    assert.ok((tables["events"]?.rows ?? 0) >= 6, `events migrated, got ${tables["events"]?.rows}`);
    assert.equal((run.report?.["schemaMigrations"] as Record<string, { status: string }>)["5"]?.status, "skipped-no-pg-port");

    // Row counts match SQLite for the populated tables.
    const lite = new DatabaseSync(sqlitePath, { readOnly: true });
    try {
      for (const table of ["users", "matters", "actions", "approvals", "consents", "recommendations", "redaction_reviews", "events", "policy_versions", "policy_activations"]) {
        const nLite = (lite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
        const nPg = await pg.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
        assert.equal(Number(nPg?.n ?? -1), nLite, `${table} row count must match`);
      }
    } finally {
      lite.close();
    }

    // Events chain verifies in Postgres, per scope.
    const scopes = await pg.query<{ scope: string }>("SELECT DISTINCT scope FROM events ORDER BY scope");
    assert.ok(scopes.length >= 2, "at least system + matter scopes");
    for (const { scope } of scopes) {
      const chain = await pg.query<{ seq: number; prev_hash: string | null; event_hash: string }>("SELECT seq, prev_hash, event_hash FROM events WHERE scope = $1 ORDER BY seq ASC", [scope]);
      let prev: string | null = null;
      chain.forEach((e, i) => {
        assert.equal(Number(e.seq), i + 1, `${scope} seq`);
        assert.equal(e.prev_hash, prev, `${scope} link at seq ${e.seq}`);
        prev = e.event_hash;
      });
    }

    // Second run is idempotent: every target row is identical to the
    // source, so everything is skipped and the run exits 0.
    const again = await runTool(sqlitePath, join(dir, "report2.json"));
    assert.equal(again.code, 0, `second run must be idempotent: ${again.stdout} ${again.stderr}`);
    assert.equal(again.report?.["ok"], true);
    assert.ok(((again.report?.["tables"] as Record<string, { skippedSeedRows?: number }>)["matters"]?.skippedSeedRows ?? 0) >= 1, "second run skips already-migrated matters");

    // A divergent target row refuses: an extra matter that is not in SQLite.
    const cw = await pg.get<{ id: string }>("SELECT id FROM users WHERE email = 'cw@fixture.invalid'");
    await pg.run(
      "INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES ($1,$2,$3,'other','Divergent','Synthetic','open',1,$4,$5,$5)",
      ["mat_divergent", "REF-DIVERGENT", "Divergent matter", cw?.id, NOW_ISO],
    );
    const divergent = await runTool(sqlitePath, join(dir, "report-divergent.json"));
    assert.notEqual(divergent.code, 0, "divergent target must refuse");
    assert.match(`${divergent.stdout} ${divergent.stderr} ${JSON.stringify(divergent.report)}`, /not identical/);

    // Dry run on a fresh schema exits 0 and leaves Postgres empty.
    await freshSchema(pg);
    const dry = await runTool(sqlitePath, join(dir, "report-dry.json"), ["--dry-run"]);
    assert.equal(dry.code, 0, `dry run failed: ${dry.stdout} ${dry.stderr}`);
    assert.equal(dry.report?.["dryRun"], true);
    const nMatters = await pg.get<{ n: number }>("SELECT COUNT(*) AS n FROM matters");
    assert.equal(Number(nMatters?.n ?? -1), 0, "dry run must not write rows");

    // Tampered fixture: first event hash changed -> chain check refuses.
    // The copy's append-only trigger is dropped first (simulating a
    // tampered source database; the real fixture is never modified).
    const tampered = join(dir, "tampered.db");
    copyFileSync(sqlitePath, tampered);
    const tdb = new DatabaseSync(tampered);
    try {
      tdb.exec("DROP TRIGGER IF EXISTS events_no_update");
      const first = tdb.prepare("SELECT scope FROM events ORDER BY scope, seq LIMIT 1").get() as { scope: string };
      tdb.prepare("UPDATE events SET event_hash = 'tampered' WHERE scope = ? AND seq = 1").run(first.scope);
    } finally {
      tdb.close();
    }
    await freshSchema(pg);
    const bad = await runTool(tampered, join(dir, "report-tampered.json"));
    assert.notEqual(bad.code, 0, "tampered chain must refuse");
    assert.match(`${bad.stdout} ${bad.stderr} ${JSON.stringify(bad.report)}`, /chain|prev_hash|link/i);
  } finally {
    // Restore the deploy-time grants whatever happened, so later Postgres
    // tests in this suite run still see the enforced privileges.
    await freshSchema(pg).catch(() => undefined);
    await restoreGrants(pg).catch(() => undefined);
  }
});
