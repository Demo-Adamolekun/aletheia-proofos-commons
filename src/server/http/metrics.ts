// HTTP metrics (V18-OPS-005). In-memory counters only; no external dependency.
//
// One counter family per (method, route template, status) plus a latency
// histogram per route template. Route templates come from the router match
// ("/api/matters/:matterId"), never raw paths, so cardinality stays bounded
// and no user data lands in a label. Unmatched/static requests are recorded
// under the "unmatched" template. Counters reset on restart; the process
// start time is exported so uptime and restarts are visible to alerting.

export const LATENCY_BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

// ---------------------------------------------------------------------------------------------
// Alert rules as code (v21 prodops, V18-OPS-005 / V19-OPS-017).
//
// These are the same rules as deploy/alerts.yml, evaluated here against the
// in-memory metrics so an operator (or a drill) can ask "what would fire
// right now?" without a Prometheus + Alertmanager pipeline. The YAML stays
// the deployment's rule set; if a threshold changes, change BOTH and say so
// in the commit — the ops observability drill asserts the two agree on
// alert ids and thresholds.
//
// Windows need timestamps, and the counters above have none, so record()
// also appends a bounded sample log (timestamp, route, status, ms; capped
// at 10,000 entries, oldest dropped). The log is what the windowed rules
// read; the counters stay the source for the Prometheus text. No user data
// lands in a sample (route templates only, as in the counters).
//
// What this is NOT: there is no Alertmanager pipeline wired to these rules
// in this environment, no paging, and no tracing. A firing rule here means
// "the condition holds in this process's metrics", not "someone was paged".
// ---------------------------------------------------------------------------------------------

export interface AlertRule {
  id: string;
  severity: "page" | "ticket";
  summary: string;
  /** Prometheus expression the rule mirrors (deploy/alerts.yml), for the parity check. */
  expr: string;
}

export const ALERT_RULES: AlertRule[] = [
  { id: "AletheiaHttp5xx", severity: "page", summary: "Aletheia is returning 5xx responses", expr: "increase(aletheia_http_errors_total[5m]) > 0" },
  { id: "AletheiaHttpErrorRate", severity: "page", summary: "Aletheia error rate above 1%", expr: "sum by (route) (increase(aletheia_http_errors_total[10m])) / sum by (route) (increase(aletheia_http_requests_total[10m])) > 0.01" },
  { id: "AletheiaHttpLatencyHigh", severity: "ticket", summary: "Aletheia p95 latency above 1s", expr: "histogram_quantile(0.95, sum by (route, le) (rate(aletheia_http_request_duration_milliseconds_bucket[5m]))) > 1000" },
  { id: "AletheiaRestarted", severity: "ticket", summary: "Aletheia restarted within the last 2 minutes", expr: "aletheia_uptime_seconds < 120" },
  { id: "AletheiaNoTraffic", severity: "ticket", summary: "No HTTP requests to Aletheia in 15 minutes", expr: "increase(aletheia_http_requests_total[15m]) == 0" },
];

export interface FiringAlert {
  id: string;
  severity: "page" | "ticket";
  summary: string;
  value: number;
  detail: string;
}

interface MetricSample {
  t: number;
  route: string;
  status: number;
  ms: number;
}

const MAX_SAMPLES = 10_000;

export class HttpMetrics {
  private readonly startedAt = new Date();
  private requests = new Map<string, number>();
  private errors = new Map<string, number>();
  private latencies = new Map<string, number[]>();
  private samples: MetricSample[] = [];

  record(method: string, routeTemplate: string, status: number, ms: number): void {
    const key = `${method} ${routeTemplate} ${status}`;
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
    if (status >= 500) this.errors.set(`${method} ${routeTemplate}`, (this.errors.get(`${method} ${routeTemplate}`) ?? 0) + 1);
    const list = this.latencies.get(routeTemplate) ?? [];
    list.push(ms);
    if (list.length > 10_000) list.splice(0, list.length - 10_000);
    this.latencies.set(routeTemplate, list);
    this.samples.push({ t: Date.now(), route: routeTemplate, status, ms });
    if (this.samples.length > MAX_SAMPLES) this.samples.splice(0, this.samples.length - MAX_SAMPLES);
  }

  /** Evaluate the alert rules as code against the samples so far. `now` is injectable for drills. */
  evaluateAlerts(now: number = Date.now()): FiringAlert[] {
    const firing: FiringAlert[] = [];
    const since = (minutes: number) => this.samples.filter((s) => now - s.t <= minutes * 60_000);
    const five = since(5);
    const fiveErrors = five.filter((s) => s.status >= 500);
    if (fiveErrors.length > 0) {
      const byRoute = new Map<string, number>();
      for (const s of fiveErrors) byRoute.set(s.route, (byRoute.get(s.route) ?? 0) + 1);
      const worst = [...byRoute.entries()].sort((a, b) => b[1] - a[1])[0] as [string, number];
      firing.push({ id: "AletheiaHttp5xx", severity: "page", summary: "Aletheia is returning 5xx responses", value: fiveErrors.length, detail: `${fiveErrors.length} 5xx in the last 5 minutes; worst route ${worst[0]} (${worst[1]})` });
    }
    const ten = since(10);
    if (ten.length >= 20) {
      const byRoute = new Map<string, { total: number; errors: number }>();
      for (const s of ten) {
        const e = byRoute.get(s.route) ?? { total: 0, errors: 0 };
        e.total += 1;
        if (s.status >= 500) e.errors += 1;
        byRoute.set(s.route, e);
      }
      for (const [route, e] of [...byRoute.entries()].sort((a, b) => b[1].errors / b[1].total - a[1].errors / a[1].total)) {
        const rate = e.errors / e.total;
        if (rate > 0.01) {
          firing.push({ id: "AletheiaHttpErrorRate", severity: "page", summary: "Aletheia error rate above 1%", value: rate, detail: `error rate ${(rate * 100).toFixed(1)}% on ${route} over the last 10 minutes (${e.errors}/${e.total})` });
          break;
        }
      }
    }
    const routes = new Map<string, number[]>();
    for (const s of five) {
      const list = routes.get(s.route) ?? [];
      list.push(s.ms);
      routes.set(s.route, list);
    }
    for (const [route, ms] of routes) {
      if (ms.length === 0) continue;
      const sorted = [...ms].sort((a, b) => a - b);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))] as number;
      if (p95 > 1000) {
        firing.push({ id: "AletheiaHttpLatencyHigh", severity: "ticket", summary: "Aletheia p95 latency above 1s", value: p95, detail: `p95 ${p95}ms on ${route} over the last 5 minutes (n=${ms.length})` });
      }
    }
    const uptime = (now - this.startedAt.getTime()) / 1000;
    if (uptime < 120) {
      firing.push({ id: "AletheiaRestarted", severity: "ticket", summary: "Aletheia restarted within the last 2 minutes", value: Math.floor(uptime), detail: `uptime ${Math.floor(uptime)}s` });
    }
    if (uptime > 15 * 60 && since(15).length === 0) {
      firing.push({ id: "AletheiaNoTraffic", severity: "ticket", summary: "No HTTP requests to Aletheia in 15 minutes", value: 0, detail: `no requests in the last 15 minutes (uptime ${Math.floor(uptime)}s)` });
    }
    return firing;
  }

  totalRequests(): number {
    let n = 0;
    for (const v of this.requests.values()) n += v;
    return n;
  }

  totalErrors(): number {
    let n = 0;
    for (const v of this.errors.values()) n += v;
    return n;
  }

  uptimeSeconds(): number {
    return Math.floor((Date.now() - this.startedAt.getTime()) / 1000);
  }

  /** p50/p95/max latency for one route template, from the retained samples. */
  latencyStats(routeTemplate: string): { count: number; p50: number | null; p95: number | null; max: number | null } {
    const samples = [...(this.latencies.get(routeTemplate) ?? [])].sort((a, b) => a - b);
    if (samples.length === 0) return { count: 0, p50: null, p95: null, max: null };
    const at = (q: number) => samples[Math.min(samples.length - 1, Math.floor(q * samples.length))] as number;
    return { count: samples.length, p50: at(0.5), p95: at(0.95), max: samples[samples.length - 1] as number };
  }

  snapshot(): Record<string, unknown> {
    const byRoute: Record<string, unknown> = {};
    for (const [template, samples] of this.latencies) byRoute[template] = this.latencyStats(template);
    return {
      uptimeSeconds: this.uptimeSeconds(),
      totalRequests: this.totalRequests(),
      totalErrors: this.totalErrors(),
      startedAt: this.startedAt.toISOString(),
      byRoute,
    };
  }

  renderPrometheus(): string {
    const lines: string[] = [
      "# HELP aletheia_http_requests_total HTTP requests by method, route and status",
      "# TYPE aletheia_http_requests_total counter",
    ];
    for (const [key, value] of [...this.requests.entries()].sort()) {
      const [method, template, status] = key.split(" ");
      lines.push(`aletheia_http_requests_total{method="${method}",route="${template}",status="${status}"} ${value}`);
    }
    lines.push("# HELP aletheia_http_errors_total HTTP 5xx responses by method and route");
    lines.push("# TYPE aletheia_http_errors_total counter");
    for (const [key, value] of [...this.errors.entries()].sort()) {
      const [method, template] = key.split(" ");
      lines.push(`aletheia_http_errors_total{method="${method}",route="${template}"} ${value}`);
    }
    lines.push("# HELP aletheia_http_request_duration_milliseconds_bucket Request latency histogram");
    lines.push("# TYPE aletheia_http_request_duration_milliseconds_bucket histogram");
    for (const [template, samples] of [...this.latencies.entries()].sort()) {
      const sorted = [...samples].sort((a, b) => a - b);
      for (const bucket of LATENCY_BUCKETS_MS) {
        const count = sorted.filter((ms) => ms <= bucket).length;
        lines.push(`aletheia_http_request_duration_milliseconds_bucket{route="${template}",le="${bucket}"} ${count}`);
      }
      lines.push(`aletheia_http_request_duration_milliseconds_bucket{route="${template}",le="+Inf"} ${sorted.length}`);
      const sum = sorted.reduce((a, b) => a + b, 0);
      lines.push(`aletheia_http_request_duration_milliseconds_sum{route="${template}"} ${sum}`);
      lines.push(`aletheia_http_request_duration_milliseconds_count{route="${template}"} ${sorted.length}`);
    }
    lines.push("# HELP aletheia_uptime_seconds Process uptime");
    lines.push("# TYPE aletheia_uptime_seconds gauge");
    lines.push(`aletheia_uptime_seconds ${this.uptimeSeconds()}`);
    return `${lines.join("\n")}\n`;
  }
}
