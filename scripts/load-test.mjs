// Load check for Aletheia ProofOS (V19-TEST-005).
//
// Drives a real server (real HTTP, SQLite, Ed25519) with concurrent API
// operations and reports MEASURED latencies and error rates — no interpolated
// SLOs. Three phases:
//   A. mixed write load: sign-in + create matter + create action, N concurrent clients;
//   B. read load: GET /api/health and GET /api/meta, N concurrent clients;
//   C. duplicate-execution race: M concurrent executes of the same action with
//      distinct idempotency keys — exactly one must PERMIT, the rest DENY.
//
//   node scripts/load-test.mjs [--clients N] [--ops N] [--out evidence/v19/load-report.json]
//   node scripts/load-test.mjs --postgres-url postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia_load_test [--out evidence/v21/load-report-pg.json]
//
// --postgres-url (v21): run the load against Postgres instead of SQLite.
// The URL must point at a disposable test database (the name must contain
// "test"; the script drops its schema first, mirroring the test harness).
// The app then runs as the migrator role (same as the harness PG tests);
// the release gate attaches and Phase C executes through it. Without the
// flag the script keeps its original SQLite behaviour (test-only store
// override, no gate — Phase C then 503s, because protected execution is
// PG-only after the v21 cutover).
//
// Defaults: 10 clients, 5 ops each (50 write ops). Exits 0 when every phase
// meets its stated assertions, 1 otherwise. Requires a built dist/.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const CLIENTS = Number(opt("--clients", "10"));
const OPS = Number(opt("--ops", "5"));
const PG_URL = opt("--postgres-url", null);
const OUT = opt("--out", PG_URL ? "evidence/v21/load-report-pg.json" : "evidence/v19/load-report.json");
const PASSWORD = "load-test-password-123";

const { loadConfig } = await import(join(root, "dist/src/server/config.js"));
const { initializeDeploymentAsync, openAppAsync, packageRoot } = await import(join(root, "dist/src/server/app.js"));
const { Database, migrate } = await import(join(root, "dist/src/server/db/database.js"));
const { SqliteStore } = await import(join(root, "dist/src/server/db/store.js"));
const { PostgresDatabase } = await import(join(root, "dist/src/server/db/postgres.js"));
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));

const dir = mkdtempSync(join(tmpdir(), "aletheia-load-"));
const config = loadConfig(
  { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Load Test (synthetic)" },
  { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, workerIntervalMs: 60000, ...(PG_URL ? { postgresUrl: PG_URL } : {}) },
);
let app;
if (PG_URL) {
  const name = decodeURIComponent(new URL(PG_URL).pathname.replace(/^\//, ""));
  if (!/test/i.test(name)) throw new Error("load-test --postgres-url must point at a *test* database; refusing to drop its schema.");
  const admin = new PostgresDatabase({ connectionString: PG_URL, max: 2 });
  await admin.connect();
  try {
    await admin.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  } finally {
    await admin.close();
  }
  await initializeDeploymentAsync(config, { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD });
  app = await openAppAsync({ config, worker: false, logger: jsonLogger(process.stderr) });
} else {
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(packageRoot(), "migrations"), new Date().toISOString());
  store = new SqliteStore(db);
  await initializeDeploymentAsync(config, { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD }, undefined, undefined, { storeOverride: store });
  app = await openAppAsync({ config, worker: false, logger: jsonLogger(process.stderr), storeOverride: store });
}
const sys = { kind: "system", userId: null };
for (const [email, name, roles] of [
  ["casey@demo.invalid", "Casey Caseworker", ["caseworker"]],
  ["riley@demo.invalid", "Riley Reviewer", ["reviewer"]],
]) {
  await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD }, sys);
}
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url} clients=${CLIENTS} ops=${OPS}`);

function pct(sorted, p) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}
function summarize(name, samples) {
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  const errors = samples.filter((s) => !s.ok).length;
  return {
    name,
    n: samples.length,
    errors,
    errorRate: samples.length ? errors / samples.length : 0,
    p50Ms: pct(ms, 50),
    p95Ms: pct(ms, 95),
    p99Ms: pct(ms, 99),
    maxMs: ms.length ? ms[ms.length - 1] : null,
    meanMs: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null,
  };
}

async function login(email) {
  const res = await fetch(`${url}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = await res.json();
  return { cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "", csrf: body.csrfToken };
}
async function timed(fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    return { ms: Date.now() - t0, ok: r };
  } catch {
    return { ms: Date.now() - t0, ok: false };
  }
}

const cw = await login("casey@demo.invalid");
const headers = { cookie: cw.cookie, "content-type": "application/json", "x-csrf-token": cw.csrf };

// Phase A: concurrent write load.
const phaseA = [];
const phaseAFailures = [];
await Promise.all(
  Array.from({ length: CLIENTS }, async (_, c) => {
    for (let i = 0; i < OPS; i += 1) {
      phaseA.push(
        await timed(async () => {
          const m = await fetch(`${url}/api/matters`, {
            method: "POST",
            headers,
            body: JSON.stringify({ title: `Load matter ${c}-${i}`, category: "housing", clientName: "Jordan Example", description: "Synthetic load.", isSynthetic: true }),
          });
          if (m.status !== 201) { phaseAFailures.push({ step: "create-matter", status: m.status, body: (await m.text()).slice(0, 200) }); return false; }
          const matter = await m.json();
          const a = await fetch(`${url}/api/matters/${matter.matter.id}/actions`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              type: "send_client_notice",
              title: "Advice letter",
              recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
              content: "Dear Jordan Example,\n\nSynthetic load text.\n",
              recommendationId: null,
            }),
          });
          if (a.status !== 201) { phaseAFailures.push({ step: "create-action", status: a.status, body: (await a.text()).slice(0, 200) }); return false; }
          return true;
        }),
      );
    }
  }),
);
const reportA = summarize("A: create matter + action", phaseA);
reportA.errorSamples = phaseAFailures.slice(0, 5);

// Phase B: concurrent read load.
const phaseB = [];
await Promise.all(
  Array.from({ length: CLIENTS }, async () => {
    for (let i = 0; i < OPS * 2; i += 1) {
      phaseB.push(
        await timed(async () => {
          const h = await fetch(`${url}/api/health`);
          const m = await fetch(`${url}/api/meta`, { headers: { cookie: cw.cookie } });
          return h.status === 200 && m.status === 200;
        }),
      );
    }
  }),
);
const reportB = summarize("B: health + meta reads", phaseB);

// Phase C: duplicate-execution race on one prepared action.
const m = await fetch(`${url}/api/matters`, {
  method: "POST",
  headers,
  body: JSON.stringify({ title: "Race matter", category: "housing", clientName: "Jordan Example", description: "Synthetic race.", isSynthetic: true }),
});
const matterId = (await m.json()).matter.id;
const a = await fetch(`${url}/api/matters/${matterId}/actions`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    type: "send_client_notice",
    title: "Advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: "Dear Jordan Example,\n\nWe reviewed the notice you received. You can reach our office at 555-201-3344.\n",
    recommendationId: null,
  }),
});
const actionId = (await a.json()).action.id;
const rv = await login("riley@demo.invalid");
const rvHeaders = { cookie: rv.cookie, "content-type": "application/json", "x-csrf-token": rv.csrf };
// Same order as the test harness preparedNotice: submit, redaction review, approve.
await fetch(`${url}/api/actions/${actionId}/submit`, {
  method: "POST",
  headers,
  body: JSON.stringify({ expectedRevision: 1 }),
});
const detail = await (await fetch(`${url}/api/actions/${actionId}`, { headers: rvHeaders })).json();
const fps = detail.findings.map((f) => f.fingerprint);
await fetch(`${url}/api/actions/${actionId}/redaction-reviews`, {
  method: "POST",
  headers: rvHeaders,
  body: JSON.stringify({ expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Office phone is intended." }),
});
await fetch(`${url}/api/actions/${actionId}/approvals`, {
  method: "POST",
  headers: rvHeaders,
  body: JSON.stringify({ expectedRevision: 1, decision: "approve", rationale: "Accurate." }),
});
const RACE_N = 10;
const race = await Promise.all(
  Array.from({ length: RACE_N }, async (_, i) => {
    const t0 = Date.now();
    const res = await fetch(`${url}/api/actions/${actionId}/execute`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": `load-race-${i}` },
      body: JSON.stringify({}),
    });
    const body = await res.json();
    return { ms: Date.now() - t0, decision: body.decision, status: res.status };
  }),
);
const permits = race.filter((r) => r.decision === "PERMIT").length;
const denies = race.filter((r) => r.decision === "DENY").length;
const reportC = {
  name: "C: duplicate-execution race (10 concurrent executes, distinct idempotency keys)",
  n: RACE_N,
  permits,
  denies,
  other: RACE_N - permits - denies,
  p50Ms: pct(race.map((r) => r.ms).sort((x, y) => x - y), 50),
  p95Ms: pct(race.map((r) => r.ms).sort((x, y) => x - y), 95),
  maxMs: Math.max(...race.map((r) => r.ms)),
  raceDetail: race.map((r) => ({ decision: r.decision, status: r.status })),
};

const report = {
  tool: "scripts/load-test.mjs",
  generatedAt: new Date().toISOString(),
  backend: PG_URL ? "postgres" : "sqlite",
  config: { clients: CLIENTS, opsPerClient: OPS, passwordHashN: 1024 },
  phases: [reportA, reportB, reportC],
  assertions: {
    phaseAErrorRateZero: reportA.errorRate === 0,
    phaseBErrorRateZero: reportB.errorRate === 0,
    exactlyOnePermit: permits === 1,
    allOthersDeny: denies === RACE_N - 1,
  },
};
report.pass = Object.values(report.assertions).every(Boolean);
const outPath = join(root, OUT);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(report, null, 2));
for (const p of [reportA, reportB]) {
  console.log(`${p.name}: n=${p.n} errors=${p.errors} (${(p.errorRate * 100).toFixed(1)}%) p50=${p.p50Ms}ms p95=${p.p95Ms}ms p99=${p.p99Ms}ms max=${p.maxMs}ms mean=${p.meanMs?.toFixed(1)}ms`);
}
console.log(`${reportC.name}: permits=${permits} denies=${denies} other=${reportC.other} p50=${reportC.p50Ms}ms p95=${reportC.p95Ms}ms max=${reportC.maxMs}ms`);
console.log(`assertions: ${JSON.stringify(report.assertions)}`);
console.log(`wrote ${outPath}`);
await app.close();
process.exit(report.pass ? 0 : 1);
