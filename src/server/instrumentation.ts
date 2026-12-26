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
    const [{ NodeSDK }, { getNodeAutoInstrumentations }, { OTLPTraceExporter }, { resourceFromAttributes }, semconv] =
      await Promise.all([
        import("@opentelemetry/sdk-node"),
        import("@opentelemetry/auto-instrumentations-node"),
        import("@opentelemetry/exporter-trace-otlp-http"),
        import("@opentelemetry/resources"),
        import("@opentelemetry/semantic-conventions"),
      ]);
    const endpoint = (env["OTEL_EXPORTER_OTLP_ENDPOINT"] as string).trim().replace(/\/+$/, "");
    const resource = resourceFromAttributes({
      [semconv.ATTR_SERVICE_NAME]: env["OTEL_SERVICE_NAME"] ?? "aletheia-proofos",
      [semconv.ATTR_SERVICE_VERSION]: "22.0.1",
      [semconv.ATTR_DEPLOYMENT_ENVIRONMENT_NAME]:
        env["OTEL_DEPLOYMENT_ENVIRONMENT"] ?? env["NODE_ENV"] ?? "development",
    });
    sdk = new NodeSDK({
      resource,
      // OTLP/HTTP: the exporter takes the full traces URL. The env
      // endpoint is the collector base (research decision 2 pins
      // http/protobuf + :4318), so append the signal path here.
      traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }),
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
