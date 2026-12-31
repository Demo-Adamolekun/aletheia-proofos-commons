// OpenTelemetry SDK wiring (Node backend).
//
// OFF BY DEFAULT. The SDK is loaded only when OTEL_EXPORTER_OTLP_ENDPOINT
// is set in the environment; with it unset this module returns immediately,
// no SDK package is even imported, and startup behaviour is unchanged.
// When the endpoint IS set, SDK startup failure is logged and startup
// continues without telemetry — telemetry must never abort the app.
//
// Configuration is environment-only (see docs/observability/OPENTELEMETRY.md):
//   OTEL_EXPORTER_OTLP_ENDPOINT   e.g. the demo overlay's collector service on port 4318 (required to enable)
//   OTEL_EXPORTER_OTLP_PROTOCOL   pinned to http/protobuf in compose
//   OTEL_SERVICE_NAME             default "aletheia-proofos"
//   OTEL_TRACES_SAMPLER           default (SDK) parentbased_always_on
//   OTEL_TRACES_SAMPLER_ARG      ratio when the sampler is *traceidratio
//   OTEL_DEPLOYMENT_ENVIRONMENT   deployment.environment.name resource attr
//
// Sampling is deliberately NOT set in code: the SDK reads
// OTEL_TRACES_SAMPLER / OTEL_TRACES_SAMPLER_ARG itself, so the January
// default (parentbased_always_on) and the documented volume knob behave
// identically in both services with no code change.
//
// Usage: cli.ts calls initTelemetry() first in main(). It can also be
// preloaded for the earliest possible patching:
//   node --import ./dist/src/server/instrumentation.js dist/src/server/cli.js serve
// (the preload path calls initTelemetry() as a side effect of import).

import type { NodeSDK } from "@opentelemetry/sdk-node";
import type { ReadableSpan, Span, SpanProcessor } from "@opentelemetry/sdk-trace";
import type { Context } from "@opentelemetry/api";

import { sanitizeAttributes, sanitizeEventAttributes } from "./telemetry-policy.js";

/**
 * Export-boundary enforcement of the telemetry attribute policy
 * (telemetry-policy.ts). Wraps the real exporter processor: on span end,
 * attributes and event attributes are replaced by their sanitized form
 * before anything leaves the process. ReadableSpan's attribute bags are
 * plain objects at runtime; the SDK types them read-only, hence the
 * deliberate narrow cast — this processor is the one place that mutates
 * a completed span, and it only ever REMOVES data.
 */
export class PolicySpanProcessor implements SpanProcessor {
  readonly #delegate: SpanProcessor;
  constructor(delegate: SpanProcessor) {
    this.#delegate = delegate;
  }
  onStart(span: Span, parentContext: Context): void {
    this.#delegate.onStart(span, parentContext);
  }
  onEnd(span: ReadableSpan): void {
    const mutable = span as { attributes: Record<string, unknown>; events: Array<{ attributes?: Record<string, unknown> }> };
    mutable.attributes = sanitizeAttributes(span.attributes) as Record<string, unknown>;
    for (const event of mutable.events ?? []) {
      if (event.attributes) event.attributes = sanitizeEventAttributes(event.attributes) as Record<string, unknown>;
    }
    this.#delegate.onEnd(span);
  }
  async forceFlush(): Promise<void> {
    await this.#delegate.forceFlush();
  }
  async shutdown(): Promise<void> {
    await this.#delegate.shutdown();
  }
}

let sdk: NodeSDK | null = null;
let started = false;

export function telemetryEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const endpoint = env["OTEL_EXPORTER_OTLP_ENDPOINT"];
  return typeof endpoint === "string" && endpoint.trim().length > 0;
}

/** Start the SDK if configured. Returns true when telemetry is active.
 *  Never throws: any failure is logged and reported as `false`. */
export async function initTelemetry(
  env: NodeJS.ProcessEnv = process.env,
  log: (message: string) => void = (m) => console.error(m),
): Promise<boolean> {
  if (started) return true;
  if (!telemetryEnabled(env)) return false;
  try {
    // Dynamic imports: the SDK packages are loaded only on this branch,
    // so a plain local run pays no SDK startup cost at all.
    const [
      { NodeSDK },
      { getNodeAutoInstrumentations },
      { OTLPTraceExporter },
      { OTLPMetricExporter },
      { PeriodicExportingMetricReader },
      { BatchSpanProcessor },
      { resourceFromAttributes },
      semconv,
    ] = await Promise.all([
      import("@opentelemetry/sdk-node"),
      import("@opentelemetry/auto-instrumentations-node"),
      import("@opentelemetry/exporter-trace-otlp-http"),
      import("@opentelemetry/exporter-metrics-otlp-http"),
      import("@opentelemetry/sdk-metrics"),
      import("@opentelemetry/sdk-trace"),
      import("@opentelemetry/resources"),
      import("@opentelemetry/semantic-conventions"),
    ]);
    const endpoint = (env["OTEL_EXPORTER_OTLP_ENDPOINT"] as string).trim().replace(/\/+$/, "");
    const resource = resourceFromAttributes({
      [semconv.ATTR_SERVICE_NAME]: env["OTEL_SERVICE_NAME"] ?? "aletheia-proofos",
      [semconv.ATTR_SERVICE_VERSION]: env["npm_package_version"] ?? "23.0.0",
      [semconv.ATTR_DEPLOYMENT_ENVIRONMENT_NAME]:
        env["OTEL_DEPLOYMENT_ENVIRONMENT"] ?? env["NODE_ENV"] ?? "development",
    });
    // Metrics (Phase 6): before this, the Collector's metrics pipeline
    // received only SDK/runtime defaults because no code defined a
    // meter. The same endpoint enables the OTLP metrics exporter; the
    // instruments themselves live in telemetry.ts (API-only call sites).
    const metricExportIntervalMillis = Number(env["OTEL_METRIC_EXPORT_INTERVAL"] ?? "15000");
    sdk = new NodeSDK({
      resource,
      // OTLP/HTTP: the exporter takes the full signal URL. The env
      // endpoint is the collector base (research decision 2 pins
      // http/protobuf + :4318), so append the signal path here.
      // Every span passes the attribute-policy processor before the
      // batch processor may export it (telemetry-policy.ts).
      spanProcessors: [
        new PolicySpanProcessor(
          new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }) }),
        ),
      ],
      metricReaders: [
        new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter({ url: `${endpoint}/v1/metrics` }),
          exportIntervalMillis:
            Number.isFinite(metricExportIntervalMillis) && metricExportIntervalMillis > 0
              ? metricExportIntervalMillis
              : 15000,
        }),
      ],
      instrumentations: [
        getNodeAutoInstrumentations({
          // fs instrumentation is span noise at this scale; HTTP and pg
          // (the two the research names) stay on.
          "@opentelemetry/instrumentation-fs": { enabled: false },
        }),
      ],
    });
    sdk.start();
    started = true;
    log(`[otel] tracing enabled: service=${env["OTEL_SERVICE_NAME"] ?? "aletheia-proofos"} endpoint=${endpoint}/v1/traces`);
    return true;
  } catch (error) {
    // Exporter/SDK failure must not fail startup (research §7).
    sdk = null;
    log(`[otel] telemetry init failed, continuing without tracing: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

export async function shutdownTelemetry(): Promise<void> {
  if (!sdk) return;
  const current = sdk;
  sdk = null;
  started = false;
  await current.shutdown().catch(() => undefined);
}

// Preload support: when this module is loaded via `node --import`, start
// telemetry before the application entry point runs. cli.ts imports are
// hoisted, so the explicit initTelemetry() call in main() is the primary
// path; this side effect only fires on the preload path, detected by the
// endpoint being set AND this module not being the app's own import graph
// root — to keep that distinction simple and safe, the side effect is
// opt-in via OTEL_PRELOAD=1, which the documented preload command sets.
if (process.env["OTEL_PRELOAD"] === "1") {
  void initTelemetry();
}
