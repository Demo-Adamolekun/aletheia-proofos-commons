// Load smoke test (v19 WS5, V18-OPS-005).
// Fires a fixed number of real HTTP requests at a real test server
// (harness startTestEnv) across read and light-write endpoints and prints
// measured p50/p95/max latency and error rate per route. This is a smoke
// run, not a sustained soak: numbers are a baseline, not a guarantee.
// Usage: node scripts/load-smoke.mjs [totalRequests] [concurrency]
//   defaults: 200 requests, concurrency 10.
// Requires `npm run build` first (imports dist/).

import { startTestEnv } from "../dist/tests/helpers/harness.js";

const total = Number(process.argv[2] ?? 200);
const concurrency = Number(process.argv[3] ?? 10);

function percentile(sorted, q) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

async function main() {
  const env = await startTestEnv();
  try {
    const auditor = await env.as("auditor");
    const cw = await env.as("caseworker");
    const anon = env.client();

    // One warm-up round so the numbers are steady-state, not cold-start.
    await auditor.get("/api/metrics");
    await cw.post("/api/matters", { title: "SYNTHETIC load warm-up", category: "housing", clientName: "Jordan Example", description: "synthetic", isSynthetic: true });

    const plan = [];
    for (let i = 0; i < total; i++) {
      const pick = i % 5;
      if (pick === 0) plan.push({ name: "GET /api/matters", run: () => cw.get("/api/matters") });
      else if (pick === 1) plan.push({ name: "GET /api/metrics", run: () => auditor.get("/api/metrics") });
      else if (pick === 2) plan.push({ name: "GET /api/audit/chains", run: () => auditor.get("/api/audit/chains") });
      else if (pick === 3)
        plan.push({
          name: "POST /api/matters",
          run: () => cw.post("/api/matters", { title: `SYNTHETIC load ${i}`, category: "housing", clientName: "Jordan Example", description: "synthetic", isSynthetic: true }),
        });
      else plan.push({ name: "GET /api/meta", run: () => auditor.get("/api/meta") });
    }

    const samples = new Map();
    const record = (name, ms, ok) => {
      const s = samples.get(name) ?? { lat: [], errors: 0 };
      s.lat.push(ms);
      if (!ok) s.errors += 1;
      samples.set(name, s);
    };

    const started = Date.now();
    let next = 0;
    async function worker() {
      while (next < plan.length) {
        const job = plan[next++];
        const t0 = performance.now();
        let ok = false;
        try {
          const res = await job.run();
          ok = res.status >= 200 && res.status < 300;
        } catch {
          ok = false;
        }
        record(job.name, performance.now() - t0, ok);
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const wallMs = Date.now() - started;

    let allLat = [];
    let allErr = 0;
    console.log(`load-smoke: ${total} requests, concurrency ${concurrency}, wall ${wallMs}ms, ${(total / (wallMs / 1000)).toFixed(1)} req/s`);
    for (const [name, s] of [...samples.entries()].sort()) {
      const sorted = [...s.lat].sort((a, b) => a - b);
      allLat.push(...s.lat);
      allErr += s.errors;
      console.log(
        `${name}: n=${s.lat.length} errors=${s.errors} p50=${percentile(sorted, 0.5)?.toFixed(1)}ms p95=${percentile(sorted, 0.95)?.toFixed(1)}ms max=${sorted.at(-1)?.toFixed(1)}ms`,
      );
    }
    allLat.sort((a, b) => a - b);
    console.log(
      `OVERALL: n=${allLat.length} errors=${allErr} (${((allErr / allLat.length) * 100).toFixed(2)}%) p50=${percentile(allLat, 0.5)?.toFixed(1)}ms p95=${percentile(allLat, 0.95)?.toFixed(1)}ms max=${allLat.at(-1)?.toFixed(1)}ms`,
    );
    console.log(`SLO (smoke baseline): p95 < 250ms per route, error rate < 1%. ${allErr === 0 ? "Met on this run." : "NOT met — see errors above."}`);
  } finally {
    await env.close();
  }
}

main().catch((e) => {
  console.error(`load-smoke FAILED: ${e.message}`);
  process.exit(1);
});
