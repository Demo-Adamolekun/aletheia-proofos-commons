#!/usr/bin/env node
// Observability check (v21 prodops, V18-OPS-005).
//
// Against a REAL running test server (throwaway SQLite app, synthetic data):
//   * /api/health — 200 with {status, version, database, signing, policy};
//     after the app database is closed, 503 degraded (database unavailable).
//   * /api/metrics — 200 as auditor with Prometheus text; counters increase
//     after real requests; 403 as caseworker; 503 METRICS_DISABLED when the
//     deployment disables metrics.
//   * ALERT_RULES (src/server/http/metrics.ts) vs deploy/alerts.yml — same
//     rule ids, severities and Prometheus exprs (whitespace-normalised).
//   * evaluateAlerts() on the live metrics object: baseline (fresh boot ->
//     AletheiaRestarted fires, uptime < 120s), then after a FORCED failure
//     (database closed -> real 503/500 responses recorded by the server
//     middleware) -> AletheiaHttp5xx fires. The remaining rules are exercised
//     with SYNTHETIC samples fed to the live object's record() and a fake
//     `now` — labelled synthetic, because they need 15 idle minutes / slow
//     traffic that a throwaway env cannot produce on demand.
//   * Alertmanager pipeline: NOT RUN — no pipeline is exercised here, and
//     deploy/alerts.yml itself says paging is unproven until it fires once
//     in staging. Also note the `for:` difference: evaluateAlerts reports a
//     condition holding NOW; Prometheus delays firing by `for:` (1m/5m/2m).
//
// Synthetic data only. Exit 0 only if every live check passes.
//
// Usage: node scripts/ops-observability-check.mjs [--out <dir>]

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : join(root, "evidence", "v21", "prodops", "observability");
mkdirSync(outDir, { recursive: true });
import { chmodSync } from "node:fs";
chmodSync(outDir, 0o755);

const report = { check: "observability", startedAt: new Date().toISOString(), steps: {}, alertmanager: "NOT RUN — no Alertmanager pipeline exercised; deploy/alerts.yml itself records paging as unproven until it fires once in staging", ok: false };
function step(name, data) {
  report.steps[name] = data;
  console.log(`[observability] ${name}: ${JSON.stringify(data)}`);
}
function totalRequests(text) {
  let n = 0;
  for (const line of text.split("\n")) {
    const m = /^aletheia_http_requests_total\{[^}]*\}\s+(\d+(?:\.\d+)?)$/.exec(line.trim());
    if (m) n += Number(m[1]);
  }
  return n;
}
function count5xx(text) {
  let n = 0;
  for (const line of text.split("\n")) {
    const m = /^aletheia_http_errors_total\{[^}]*\}\s+(\d+(?:\.\d+)?)$/.exec(line.trim());
    if (m) n += Number(m[1]);
  }
  return n;
}
const norm = (s) => s.replace(/\s+/g, " ").trim().replace(/\s*([()])\s*/g, "$1");

let envA = null;
let envB = null;
try {
  const dist = (p) => join(root, "dist", p);
  const harness = await import(dist("tests/helpers/harness.js"));
  const { ALERT_RULES } = await import(dist("src/server/http/metrics.js"));

  // ---- Env A: metrics enabled. ----
  envA = await harness.startTestEnv({});
  const ctx = envA.app.context;
  const metrics = ctx.metrics;
  if (!metrics) throw new Error("metrics object missing on a metrics-enabled env");
  const auditor = await envA.as("auditor");
  const caseworker = await envA.as("caseworker");

  const health0 = await fetch(`${envA.url}/api/health`);
  const health0Body = await health0.json();
  step("health-baseline", { status: health0.status, body: health0Body });
  if (health0.status !== 200 || health0Body.status !== "ok" || !health0Body.version || !health0Body.database || !health0Body.signing || !health0Body.policy) {
    throw new Error("baseline /api/health did not return 200 ok with all fields.");
  }

  const metrics0 = await auditor.get("/api/metrics");
  const before = typeof metrics0.body === "string" ? metrics0.body : "";
  const beforeTotal = totalRequests(before);
  const before5xx = count5xx(before);
  const hasCounters = before.includes("aletheia_http_requests_total") && before.includes("aletheia_http_errors_total") && before.includes("aletheia_uptime_seconds");
  // Real traffic: 5 health checks + 1 unknown route (404).
  for (let i = 0; i < 5; i += 1) await fetch(`${envA.url}/api/health`);
  const notFound = await fetch(`${envA.url}/api/no-such-route`);
  const metrics1 = await auditor.get("/api/metrics");
  const after = typeof metrics1.body === "string" ? metrics1.body : "";
  const afterTotal = totalRequests(after);
  const notFoundRecorded = /aletheia_http_requests_total\{[^}]*status="404"[^}]*\}\s*[1-9]/.test(after);
  step("metrics-counters", {
    metricsStatus: metrics1.status, hasCounters, requestsBefore: beforeTotal, requestsAfter: afterTotal,
    delta: afterTotal - beforeTotal, unknownRouteStatus: notFound.status, unknownRouteRecorded: notFoundRecorded,
    errors5xxBefore: before5xx, errors5xxAfter: count5xx(after),
  });
  if (metrics1.status !== 200 || !hasCounters || afterTotal - beforeTotal < 6 || !notFoundRecorded) {
    throw new Error("metrics counters did not increase with real traffic.");
  }

  const metricsAsCaseworker = await caseworker.get("/api/metrics");
  step("metrics-forbidden", { status: metricsAsCaseworker.status });
  if (metricsAsCaseworker.status !== 403) throw new Error("caseworker was not refused /api/metrics with 403.");

  // ---- Alert rules as code vs deploy/alerts.yml. ----
  const yaml = readFileSync(join(root, "deploy", "alerts.yml"), "utf8");
  const yamlRules = [];
  // Split on "- alert:" blocks; each block holds one rule's expr + severity.
  for (const block of yaml.split("- alert:").slice(1)) {
    const id = block.trim().split(/\s/)[0];
    const exprM = /expr:\s*\|?\s*\n?([\s\S]*?)\n\s*for:/.exec(block) ?? /expr:\s*(.+)/.exec(block);
    const expr = exprM ? norm(exprM[1].replace(/^\s*\|/, "")) : null;
    const sevM = /severity:\s*(\S+)/.exec(block);
    yamlRules.push({ id, expr, severity: sevM?.[1] ?? null });
  }
  const parity = ALERT_RULES.map((r) => {
    const y = yamlRules.find((x) => x.id === r.id);
    return { id: r.id, inYaml: !!y, exprMatches: y ? norm(y.expr) === norm(r.expr) : false, severityMatches: y ? y.severity === r.severity : false, yamlExpr: y?.expr ?? null, codeExpr: r.expr };
  });
  step("alert-rules-parity", { rules: parity.map(({ id, inYaml, exprMatches, severityMatches }) => ({ id, inYaml, exprMatches, severityMatches })) });
  if (parity.length !== 5 || parity.some((p) => !p.inYaml || !p.exprMatches || !p.severityMatches)) {
    throw new Error(`ALERT_RULES do not match deploy/alerts.yml: ${JSON.stringify(parity)}`);
  }

  // ---- Baseline alert evaluation (live object, real traffic so far). ----
  const firingBaseline = metrics.evaluateAlerts();
  step("alerts-baseline", { firing: firingBaseline.map((f) => f.id) });
  if (!firingBaseline.some((f) => f.id === "AletheiaRestarted")) {
    throw new Error("fresh boot did not fire AletheiaRestarted (uptime < 120s).");
  }

  // ---- Forced failure: close the app database, then hit the live server. ----
  envA.app.context.db.close();
  const healthDown = await fetch(`${envA.url}/api/health`);
  const healthDownBody = await healthDown.json().catch(() => null);
  const authedDown = await auditor.get("/api/matters");
  const firingAfterFailure = metrics.evaluateAlerts();
  step("forced-failure", {
    healthStatus: healthDown.status, healthBody: healthDownBody,
    authedMattersStatus: authedDown.status,
    firing: firingAfterFailure.map((f) => ({ id: f.id, value: f.value, detail: f.detail })),
  });
  if (healthDown.status !== 503 || healthDownBody?.status !== "degraded" || healthDownBody?.database !== "unavailable") {
    throw new Error("closing the database did not degrade /api/health to 503 with database=unavailable.");
  }
  if (!firingAfterFailure.some((f) => f.id === "AletheiaHttp5xx")) {
    throw new Error("forced 5xx traffic did not fire AletheiaHttp5xx on the live metrics object.");
  }
  await envA.close();
  envA = null;

  // ---- Synthetic rule evaluation (labelled): the live object, fake inputs. ----
  // A fresh object so the synthetic samples are the only ones in the window.
  const { HttpMetrics } = await import(dist("src/server/http/metrics.js"));
  const synth = new HttpMetrics();
  // 15 idle minutes: no requests at all in the last 15 min relative to a
  // fake now 16 minutes after boot.
  const fakeNow = Date.now() + 16 * 60 * 1000;
  const firingIdle = synth.evaluateAlerts(fakeNow);
  // Slow traffic: 5 samples at 1500ms on one route -> p95 > 1000ms.
  for (let i = 0; i < 5; i += 1) synth.record("GET", "/api/matters", 200, 1500);
  const firingSlow = synth.evaluateAlerts();
  // Error rate: 100 requests, 2 of them 5xx -> 2% > 1%.
  for (let i = 0; i < 98; i += 1) synth.record("GET", "/api/health", 200, 5);
  for (let i = 0; i < 2; i += 1) synth.record("GET", "/api/health", 500, 5);
  const firingRate = synth.evaluateAlerts();
  step("alerts-synthetic", {
    synthetic: true,
    noTrafficFires: firingIdle.some((f) => f.id === "AletheiaNoTraffic"),
    latencyFires: firingSlow.some((f) => f.id === "AletheiaHttpLatencyHigh"),
    errorRateFires: firingRate.some((f) => f.id === "AletheiaHttpErrorRate"),
    errorRateValue: firingRate.find((f) => f.id === "AletheiaHttpErrorRate")?.value ?? null,
  });
  if (!firingIdle.some((f) => f.id === "AletheiaNoTraffic") || !firingSlow.some((f) => f.id === "AletheiaHttpLatencyHigh") || !firingRate.some((f) => f.id === "AletheiaHttpErrorRate")) {
    throw new Error("synthetic alert-rule evaluation did not fire the expected rules.");
  }

  // ---- Env B: metrics disabled. ----
  envB = await harness.startTestEnv({ configOverrides: { metricsEnabled: false } });
  const auditorB = await envB.as("auditor");
  const disabled = await auditorB.get("/api/metrics");
  step("metrics-disabled", { status: disabled.status, body: disabled.body });
  if (disabled.status !== 503 || disabled.body?.error?.code !== "METRICS_DISABLED") {
    throw new Error("metrics-disabled env did not return 503 METRICS_DISABLED.");
  }
  await envB.close();
  envB = null;

  report.ok = true;
  step("result", { ok: true, alertmanager: report.alertmanager });
} catch (e) {
  report.ok = false;
  report.error = e instanceof Error ? e.message : String(e);
  console.error(`[observability] FAILED: ${report.error}`);
} finally {
  if (envA) await envA.close().catch(() => undefined);
  if (envB) await envB.close().catch(() => undefined);
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, "observability-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[observability] report: ${join(outDir, "observability-report.json")} ok=${report.ok}`);
}
process.exit(report.ok ? 0 : 1);
