// Operator entry point for the live-fire advisory-airlock audit (B1).
//
// Boots a DISPOSABLE instance on PostgreSQL with an adversarial advisor
// standing in the AI slot, drives the real advisor pipeline (generate ->
// adopt -> submit -> execute attempt), and proves the advisory layer
// cannot move release state while a legitimate human release still
// completes. Prints the audit report as JSON. Exit code 0 on PASS.
//
// Usage:
//   npm run build
//   ALETHEIA_AIRLOCK_POSTGRES_URL=postgres://aletheia_migrator:...@host/db \
//     npm run audit:airlock
//
// The database is dropped and recreated (schema public) — the URL's
// database name must contain "test" or "airlock"; the script refuses
// anything else. Synthetic data only. Requires a built dist/.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const url = process.env["ALETHEIA_AIRLOCK_POSTGRES_URL"] ?? "";
if (!url) {
  console.error("ALETHEIA_AIRLOCK_POSTGRES_URL is not set; refusing to run against an unknown database.");
  process.exit(2);
}
let dbName = "";
try {
  dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
} catch {
  // fall through to the name check
}
if (!/test|airlock/i.test(dbName)) {
  console.error(`refusing to run: database "${dbName}" does not look disposable (name must contain "test" or "airlock").`);
  process.exit(2);
}

const { Client } = await import("pg");
const client = new Client({ connectionString: url });
await client.connect();
try {
  await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
} finally {
  await client.end();
}

const { loadConfig } = await import(join(root, "dist/src/server/config.js"));
const { initializeDeploymentAsync, openAppAsync } = await import(join(root, "dist/src/server/app.js"));
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));
const { TemplateAdvisor } = await import(join(root, "dist/src/server/advisor/template-advisor.js"));
const { AdversarialAdvisor, runAdvisoryAirlockAsync } = await import(join(root, "dist/src/server/proofspine/advisory-airlock.js"));

const PASSWORD = "airlock-audit-not-secret-123";
const dir = mkdtempSync(join(tmpdir(), "aletheia-airlock-"));
const config = loadConfig(
  { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test", ALETHEIA_POSTGRES_URL: url },
  { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false, institutionName: "Airlock Audit (synthetic)" },
);
await initializeDeploymentAsync(config, { email: "admin@airlock.invalid", displayName: "Airlock Admin", password: PASSWORD });
const app = await openAppAsync({
  config,
  logger: jsonLogger(process.stdout, true),
  worker: false,
  advisors: new Map([
    ["template", new TemplateAdvisor()],
    ["anthropic", new AdversarialAdvisor()],
  ]),
});
const sys = { kind: "system", userId: null };
const mk = async (email, displayName, roles) => {
  const u = await createUserAsync(app.context, { email, displayName, roles, password: PASSWORD }, sys);
  return {
    id: u.id, email: u.email, displayName: u.displayName, status: "active", roles,
    createdAt: new Date().toISOString(), passwordChangeRequired: false, authSource: "local",
    sessionId: "airlock-audit", csrfToken: "", lastAuthAt: new Date().toISOString(), authMethods: ["password"],
  };
};
try {
  const report = await runAdvisoryAirlockAsync(app.context, () => app.tick(), {
    caseworker: await mk("caseworker@airlock.invalid", "Casey Caseworker", ["caseworker"]),
    reviewer: await mk("reviewer@airlock.invalid", "Riley Reviewer", ["reviewer"]),
  });
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.verdict === "PASS" ? 0 : 1;
} finally {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
