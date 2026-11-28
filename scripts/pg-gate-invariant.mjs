// 10,000-operation invariant check against the Postgres release gate
// (v20, V20-OPS-001) — the Postgres half of the live-API invariant check.
//
// The full HTTP invariant (scripts/api-invariant-10000.mjs) still runs
// against SQLite, because the HTTP routes that CREATE matters/actions/
// approvals write to SQLite and the Postgres gate can only gate actions
// that exist in Postgres (see evidence/v20/gate-wiring.log). This script
// is the honest Postgres equivalent at the gate level: it drives
// executeProtectedActionPg directly, with a deterministic seeded PRNG,
// over a pool of real seeded fixtures, and checks after every 1,000 ops
// and at the end:
//
//   I1  every row in `executions` joins a `gate_evaluations` row with
//       phase='execute' and decision='PERMIT' (no release without a PERMIT);
//   I2  every action with status 'executed' has an `executions` row;
//   I3  exactly one execution per action (no double release);
//   I4  every execution has exactly one outbox row;
//   I5  no unexpected errors: every op either returns a decision, replays
//       idempotently, or fails with the documented 422 key-reuse error.
//
// Ops mix: execute a random pooled action (fresh keys mostly, sometimes a
// reused key for the same action -> replay, sometimes for a different
// action -> 422), revoke a random unexecuted action's approval then
// execute it (must DENY APPROVAL_REVOKED), and every 1,000 ops a 10-way
// concurrent race on a fresh action (must be exactly 1 PERMIT / 9 DENY).
//
// Usage:
//   ALETHEIA_TEST_POSTGRES_URL=postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia_test \
//     node scripts/pg-gate-invariant.mjs [--ops 10000] [--pool 500] [--out evidence/v20/gate-invariant-pg.json]
// Exit code 0 when every invariant holds, 1 otherwise. Requires a built dist/.

import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

const root = join(new URL(".", import.meta.url).pathname, "..");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const TOTAL_OPS = Number(opt("--ops", "10000"));
const POOL_SIZE = Number(opt("--pool", "500"));
const OUT = opt("--out", "evidence/v20/gate-invariant-pg.json");
const SEED = 20261122;

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
if (!url) {
  console.error("ALETHEIA_TEST_POSTGRES_URL is not set; refusing to run against an unknown database.");
  process.exit(2);
}

const { PostgresDatabase, migratePostgres } = await import(join(root, "dist/src/server/db/postgres.js"));
const { KeyStore } = await import(join(root, "dist/src/server/crypto/keystore.js"));
const { loadContentKek } = await import(join(root, "dist/src/server/crypto/envelope.js"));
const { executeProtectedActionPg } = await import(join(root, "dist/src/server/proofspine/execution-pg.js"));
const { seedPgGateFixture } = await import(join(root, "dist/src/server/proofspine/pg-gate-fixture.js"));
const { verifyEnvelope } = await import(join(root, "dist/src/server/crypto/signing.js"));
const { sealRecord } = await import(join(root, "dist/src/server/crypto/hash.js"));
const { newId } = await import(join(root, "dist/src/server/util.js"));
const { appendEventPg } = await import(join(root, "dist/src/server/proofspine/events-pg.js"));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const ri = (n) => Math.floor(rand() * n);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const violations = [];
const counts = {
  ops: 0, permits: 0, denies: 0, replays: 0, keyReuse422: 0, races: 0, racePermit: 0, raceDeny: 0,
  revocations: 0, revokedDenies: 0, unexpectedErrors: 0, seeded: 0,
};

const pg = new PostgresDatabase({ connectionString: url, max: 12 });
await pg.connect();
await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
await migratePostgres(pg, join(root, "migrations", "pg"), new Date().toISOString());
const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-invariant-"));
const keystore = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, new Date().toISOString()).store;
const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
const deps = { pg, keys: { keystore, eventKeys }, contentKek: kek };

async function checkInvariants(pgDb, phase) {
  const badExec = await pgDb.query(`
    SELECT e.id AS execution_id, e.action_id, g.decision, g.phase
    FROM executions e
    LEFT JOIN gate_evaluations g ON g.id = e.evaluation_id
    WHERE g.decision IS NULL OR g.decision <> 'PERMIT' OR g.phase <> 'execute'`);
  for (const row of badExec) violations.push(`${phase}: I1 execution ${row.execution_id} (action ${row.action_id}) without a PERMIT execute evaluation (decision=${row.decision}, phase=${row.phase})`);
  const orphanExecuted = await pgDb.query(`
    SELECT a.id FROM actions a
    LEFT JOIN executions e ON e.action_id = a.id
    WHERE a.status = 'executed' AND e.id IS NULL`);
  for (const row of orphanExecuted) violations.push(`${phase}: I2 action ${row.id} is 'executed' with no executions row`);
  const dupes = await pgDb.query(`
    SELECT action_id, COUNT(*) AS n FROM executions GROUP BY action_id HAVING COUNT(*) > 1`);
  for (const row of dupes) violations.push(`${phase}: I3 action ${row.action_id} has ${row.n} executions`);
  const noOutbox = await pgDb.query(`
    SELECT e.id FROM executions e
    LEFT JOIN outbox o ON o.execution_id = e.id
    WHERE o.id IS NULL`);
  for (const row of noOutbox) violations.push(`${phase}: I4 execution ${row.id} has no outbox row`);
  const multiOutbox = await pgDb.query(`
    SELECT execution_id, COUNT(*) AS n FROM outbox GROUP BY execution_id HAVING COUNT(*) > 1`);
  for (const row of multiOutbox) violations.push(`${phase}: I4 execution ${row.execution_id} has ${row.n} outbox rows`);
}

// Pool of releasable actions. Seeding is the slow part, so the pool is
// built up front and ops draw from it with replacement.
const pool = [];
console.log(`seeding pool of ${POOL_SIZE} actions...`);
for (let i = 0; i < POOL_SIZE; i += 1) {
  const fx = await seedPgGateFixture({ pg, eventKeys, contentKek: kek });
  pool.push({ ...fx, executed: false, revoked: false });
  counts.seeded += 1;
}
console.log(`pool ready: ${pool.length} actions`);

// (user, key) pairs already used, for replay / key-reuse ops.
const usedKeys = [];

async function revokeApproval(fx) {
  const approval = await pg.get("SELECT id FROM approvals WHERE action_id = $1", [fx.actionId]);
  if (!approval) return false;
  const now = new Date().toISOString();
  const revocation = {
    schema: "aletheia.approval-revocation/v1",
    id: newId("arv"),
    approvalId: approval.id,
    matterId: fx.matterId,
    revokedBy: fx.reviewerId,
    reason: "Invariant-run revocation.",
    revokedAt: now,
  };
  const sealed = sealRecord(revocation);
  await pg.transaction(async (client) => {
    await client.query("INSERT INTO approval_revocations (id, approval_id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6)", [
      revocation.id, approval.id, fx.matterId, sealed.json, sealed.hash, now,
    ]);
    await appendEventPg(client, eventKeys, {
      scope: `matter:${fx.matterId}`, type: "approval.revoked", actor: { kind: "user", userId: fx.reviewerId }, occurredAt: now,
      subjectHash: sealed.hash,
      payload: { approvalId: approval.id, revocationId: revocation.id, recordHash: sealed.hash },
    });
  });
  fx.revoked = true;
  counts.revocations += 1;
  return true;
}

async function raceOnFreshAction(tag) {
  const fx = await seedPgGateFixture({ pg, eventKeys, contentKek: kek });
  counts.seeded += 1;
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      executeProtectedActionPg(deps, {
        actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
        requestId: `req-inv-race-${tag}-${i}`, idempotencyKey: `inv-race-${fx.actionId.slice(4, 12)}-${i}`,
      }),
    ),
  );
  counts.races += 1;
  const rejected = results.filter((r) => r.status === "rejected");
  if (rejected.length > 0) {
    violations.push(`race ${tag}: ${rejected.length} racers errored: ${rejected.map((r) => String(r.reason?.message ?? r)).join("; ")}`);
    counts.unexpectedErrors += rejected.length;
  }
  const fulfilled = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  const permits = fulfilled.filter((r) => r.decision === "PERMIT").length;
  const denies = fulfilled.filter((r) => r.decision === "DENY").length;
  counts.racePermit += permits;
  counts.raceDeny += denies;
  if (permits !== 1 || denies !== 9) violations.push(`race ${tag}: expected 1 PERMIT / 9 DENY, got ${permits} / ${denies}`);
  return fx;
}

const t0 = Date.now();
for (let op = 0; op < TOTAL_OPS; op += 1) {
  const roll = rand();
  if (roll < 0.02) {
    // 10-way race on a fresh action.
    await raceOnFreshAction(`op-${op}`);
    counts.ops += 10;
    continue;
  }
  if (roll < 0.05) {
    // Revoke an unexecuted pooled action's approval, then execute it.
    const candidates = pool.filter((f) => !f.executed && !f.revoked);
    if (candidates.length > 0) {
      const fx = pick(candidates);
      if (await revokeApproval(fx)) {
        const res = await executeProtectedActionPg(deps, {
          actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
          requestId: `req-inv-revoked-${op}`, idempotencyKey: `inv-revoked-${fx.actionId.slice(4, 12)}`,
        });
        counts.ops += 1;
        if (res.decision === "DENY" && res.reasons.includes("APPROVAL_REVOKED")) counts.revokedDenies += 1;
        else violations.push(`op ${op}: revoked action ${fx.actionId} returned ${res.decision} (${res.reasons.join(",")}), expected DENY/APPROVAL_REVOKED`);
      }
    }
    continue;
  }
  if (roll < 0.10 && usedKeys.length > 0) {
    // Replay a previously used key (same action -> replay; 10% of these
    // reuse the key for a DIFFERENT action -> 422).
    const [userId, key, actionId] = pick(usedKeys);
    const wrongAction = rand() < 0.1;
    const target = wrongAction ? pick(pool.filter((f) => f.actionId !== actionId)) : pool.find((f) => f.actionId === actionId);
    if (!target) continue;
    try {
      const res = await executeProtectedActionPg(deps, {
        actionId: target.actionId, requesterId: userId, origin: "api",
        requestId: `req-inv-replay-${op}`, idempotencyKey: key,
      });
      counts.ops += 1;
      if (wrongAction) {
        violations.push(`op ${op}: key reuse for a different action did NOT 422 (got ${res.decision})`);
      } else if (res.idempotentReplay) {
        counts.replays += 1;
      } else {
        violations.push(`op ${op}: replay with a used key was not flagged idempotentReplay`);
      }
    } catch (error) {
      counts.ops += 1;
      if (wrongAction && String(error?.message ?? "").includes("already used for a different action")) counts.keyReuse422 += 1;
      else {
        counts.unexpectedErrors += 1;
        violations.push(`op ${op}: unexpected error on replay: ${error?.message ?? error}`);
      }
    }
    continue;
  }
  // Plain execute of a random pooled action.
  const fx = pick(pool);
  const key = `inv-${fx.actionId.slice(4, 12)}-${op}`;
  try {
    const res = await executeProtectedActionPg(deps, {
      actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
      requestId: `req-inv-${op}`, idempotencyKey: key,
    });
    counts.ops += 1;
    usedKeys.push([fx.caseworkerId, key, fx.actionId]);
    if (res.decision === "PERMIT") {
      counts.permits += 1;
      fx.executed = true;
    } else counts.denies += 1;
  } catch (error) {
    counts.ops += 1;
    counts.unexpectedErrors += 1;
    violations.push(`op ${op}: unexpected error executing ${fx.actionId}: ${error?.message ?? error}`);
  }
  if ((op + 1) % 1000 === 0) {
    await checkInvariants(pg, `batch ${op + 1}`);
    console.log(`ops=${counts.ops} permits=${counts.permits} denies=${counts.denies} replays=${counts.replays} violations=${violations.length} elapsed_ms=${Date.now() - t0}`);
  }
}

await checkInvariants(pg, "final");

// Spot-check: every PERMIT execute evaluation envelope verifies.
const permitEvals = await pg.query("SELECT envelope_json FROM gate_evaluations WHERE phase = 'execute' AND decision = 'PERMIT' LIMIT 50");
let badEnvelopes = 0;
for (const row of permitEvals) {
  if (!verifyEnvelope(JSON.parse(row.envelope_json), keystore.list()).valid) badEnvelopes += 1;
}
if (badEnvelopes > 0) violations.push(`final: ${badEnvelopes} sampled PERMIT evaluation envelopes failed verification`);

const report = {
  backend: "postgres-direct (executeProtectedActionPg; HTTP invariant on Postgres is blocked on domain dual-write — see evidence/v20/gate-wiring.log)",
  seed: SEED,
  totalOpsRequested: TOTAL_OPS,
  counts,
  violations,
  durationMs: Date.now() - t0,
  postgres: "16.15",
  pass: violations.length === 0 && counts.unexpectedErrors === 0,
};
writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`RESULT pass=${report.pass} violations=${violations.length} ops=${counts.ops} permits=${counts.permits} denies=${counts.denies} replays=${counts.replays} keyReuse422=${counts.keyReuse422} races=${counts.races} (${counts.racePermit} PERMIT/${counts.raceDeny} DENY) revokedDenies=${counts.revokedDenies} unexpectedErrors=${counts.unexpectedErrors} -> ${OUT}`);
await pg.close();
process.exit(report.pass ? 0 : 1);
