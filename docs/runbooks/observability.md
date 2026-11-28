# Runbook — Observability (health, metrics, alerts)

Applies to Aletheia ProofOS v21.

## Endpoints

- `GET /api/health` — public. 200 `{status: "ok", version, database,
  signing, policy}` when everything is up; 503 `{status: "degraded",
  ...}` with the failing component named (`database: "unavailable"`,
  `signing: "unavailable"`, `policy: "unavailable"` /
  `"integrity_failure"`). This is the readiness proxy — there is no
  separate `/readiness` endpoint.
- `GET /api/metrics` — auditor only (`audit.read`). Prometheus text
  (`aletheia_http_requests_total`, `aletheia_http_errors_total`,
  `aletheia_http_request_duration_milliseconds_*`,
  `aletheia_uptime_seconds`). 403 for other roles. 503
  `METRICS_DISABLED` when the deployment disables metrics
  (`ALETHEIA_METRICS_ENABLED=false`).

## Alert rules

Two copies, kept in parity (the check script verifies this):

- `deploy/alerts.yml` — the Prometheus rules an operator loads (5
  rules: `AletheiaHttp5xx`, `AletheiaHttpErrorRate`,
  `AletheiaHttpLatencyHigh`, `AletheiaRestarted`, `AletheiaNoTraffic`).
- `ALERT_RULES` in `src/server/http/metrics.ts` — the same rules as
  code, evaluated in-process by `HttpMetrics.evaluateAlerts()`.
  Thresholds: any 5xx in 5 min; error rate > 1% over 10 min (min 20
  requests); p95 > 1000 ms over 5 min per route; uptime < 120 s; no
  requests in 15 min when uptime > 15 min.

**`for:` semantics differ:** `evaluateAlerts()` reports a condition
holding *now*; Prometheus delays firing by the rule's `for:` (1m / 5m /
2m). A rule firing in-process is not a page — see below.

## Check (proves the endpoints and rules against a live server)

```sh
export PATH=$HOME/workspace/work/v21-build/tools/node-v22.13.0-linux-x64/bin:$PATH
node scripts/ops-observability-check.mjs
```

Exit 0 means: health 200 with all fields, metrics 200 as auditor with
counters increasing after real traffic (including a recorded 404), 403
as caseworker, all 5 rules in parity with `deploy/alerts.yml`, baseline
firing `AletheiaRestarted` on a fresh boot, a forced failure (app
database closed → real 503/500 responses) firing `AletheiaHttp5xx`,
and the remaining three rules firing under labelled synthetic
evaluation. Report:
`evidence/v21/prodops/observability/observability-report.json`. Full
log: `evidence/v21/prodops.log` (STEP 9).

## What is NOT wired up

**No Alertmanager pipeline is exercised.** `deploy/alerts.yml` itself
says paging is unproven until a rule fires once in staging. Do not
claim anyone gets paged until that has happened. The in-process
`evaluateAlerts()` is a rule-logic check, not an alerting path — the
sample log is bounded (10,000 entries, oldest dropped) and lives only
in the process's memory.

## When something fires

- `AletheiaHttp5xx` — the gate must fail closed, never silently. Check
  structured logs by `requestId`, then the audit chains.
- `AletheiaHttpErrorRate` / `AletheiaHttpLatencyHigh` — check which
  route (the rules are per-route); smoke baselines were 0% errors and
  p95 96.6 ms at concurrency 10, so 1% / 1 s are deliberately loose.
- `AletheiaRestarted` — expected on every fresh boot (uptime < 120 s);
  only interesting outside a release window. In-flight executions are
  re-driven by the worker after a restart.
- `AletheiaNoTraffic` — a canary for a dead scrape or a hung process;
  tune the 15-minute window to the deployment's hours before relying on
  it.
