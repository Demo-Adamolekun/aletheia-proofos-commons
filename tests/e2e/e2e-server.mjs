// Shared e2e server setup (test-only; synthetic data only).
//
// SQLite (default) preserves the historical e2e behaviour. But the
// production release gate — gate-preview and execute — is Postgres-only by
// design (src/server/proofspine/execution.ts: the SQLite gate was deleted
// in v21; requirePgGate fails closed with 503 POSTGRES_GATE_UNAVAILABLE
// when no gate is attached). A script that reaches the release panel
// therefore cannot complete on the SQLite server: the workflow and matter
// e2e scripts failed at "Not releasable yet." / "Not required by policy"
// for exactly this reason.
//
// Postgres mode: set ALETHEIA_E2E_POSTGRES_URL to a DISPOSABLE database
// (the operator creates it; the app connects as that URL's role, which
// must be able to create the schema — a superuser in this environment).
// The helper drops and recreates schema public, initializes the deployment
// on Postgres, and openAppAsync attaches the production gate to the same
// database. Nothing here touches production code; the SQLite path is
// unchanged when the variable is unset.

import { join } from "node:path";

export function e2ePostgresUrl() {
  return process.env["ALETHEIA_E2E_POSTGRES_URL"] ?? "";
}

// opts: { root, env, options, admin, worker, logger, mailer? }
//   root: repo root; env: loadConfig env overrides (must include
//   ALETHEIA_DATA_DIR); options: loadConfig options; admin: the bootstrap
//   admin { email, displayName, password }; worker: start the dispatcher
//   worker; logger: app logger; mailer: optional mailer override.
// Returns { config, app }.
export async function openE2EServer(opts) {
  const { root, env, options, admin, worker, logger, mailer } = opts;
  const { loadConfig } = await import(join(root, "dist/src/server/config.js"));
  const { initializeDeploymentAsync, openAppAsync, packageRoot } = await import(join(root, "dist/src/server/app.js"));
  const pgUrl = e2ePostgresUrl();
  if (pgUrl) {
    // Fresh disposable schema: the previous run's matters, users and policy
    // must not leak into this one.
    const { Client } = await import("pg");
    const client = new Client({ connectionString: pgUrl });
    await client.connect();
    try {
      await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    } finally {
      await client.end();
    }
    const config = loadConfig({ ...env, ALETHEIA_POSTGRES_URL: pgUrl }, options);
    await initializeDeploymentAsync(config, admin);
    const app = await openAppAsync({ config, worker, logger, ...(mailer ? { mailer } : {}) });
    return { config, app };
  }
  const { Database, migrate } = await import(join(root, "dist/src/server/db/database.js"));
  const { SqliteStore } = await import(join(root, "dist/src/server/db/store.js"));
  const config = loadConfig(env, options);
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(packageRoot(), "migrations"), new Date().toISOString());
  const store = new SqliteStore(db);
  await initializeDeploymentAsync(config, admin, undefined, undefined, { storeOverride: store });
  const app = await openAppAsync({ config, worker, logger, ...(mailer ? { mailer } : {}), storeOverride: store });
  return { config, app };
}
