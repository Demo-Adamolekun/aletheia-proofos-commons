#!/usr/bin/env node
// SKIP LOCKED lease worker (v21 prodops, V18-OPS-002/010). Spawned by
// scripts/ops-lease-drill.mjs, never run directly by hand except for a drill.
// Loops claimDeliveryLeasesPg() (jobs.ts) until no due outbox row remains,
// logging every claim as one JSON line, then prints a summary line.
// The URL comes from ALETHEIA_LEASE_DRILL_URL (set by the parent script);
// it is never printed.
//
// Usage: node scripts/ops-lease-worker.mjs --worker-id <id> --limit <n> --delay-ms <n> --log <file>

import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).flatMap((a, i, arr) => (a.startsWith("--") ? [[a.slice(2), arr[i + 1]]] : [])),
);
const workerId = args["worker-id"];
const limit = Number(args["limit"] ?? 3);
const delayMs = Number(args["delay-ms"] ?? 0);
const logFile = args["log"];
const url = process.env["ALETHEIA_LEASE_DRILL_URL"];
if (!workerId || !logFile || !url) {
  console.error("usage: ops-lease-worker.mjs --worker-id <id> --limit <n> --delay-ms <n> --log <file> (ALETHEIA_LEASE_DRILL_URL required)");
  process.exit(2);
}
writeFileSync(logFile, "");
const { PostgresStore } = await import(join(root, "dist", "src", "server", "db", "store.js"));
const { claimDeliveryLeasesPg } = await import(join(root, "dist", "src", "server", "proofspine", "jobs.js"));

const store = new PostgresStore(url);
await store.connect();
const claimed = [];
let rounds = 0;
try {
  for (;;) {
    rounds += 1;
    const batch = await claimDeliveryLeasesPg(store, workerId, { limit });
    for (const c of batch) {
      claimed.push(c.id);
      appendFileSync(logFile, `${JSON.stringify({ worker: workerId, round: rounds, ...c, at: new Date().toISOString() })}\n`);
    }
    if (batch.length === 0) break;
    if (delayMs > 0) await new Promise((ok) => setTimeout(ok, Math.floor(Math.random() * delayMs)));
  }
} finally {
  await store.close();
}
console.log(JSON.stringify({ worker: workerId, rounds, claimed: claimed.length, ids: claimed }));
