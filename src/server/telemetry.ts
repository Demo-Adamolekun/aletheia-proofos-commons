// OpenTelemetry API-only tracing helpers.
//
// Domain code depends ONLY on @opentelemetry/api. When no SDK is
// registered (the default — see instrumentation.ts), the API returns a
// no-op tracer: spans cost ~nothing, go nowhere, and change no behaviour.
// That is the off-safe property the January build requires: telemetry can
// never break authorization, the proof chain, verification, or the
// science client, because those paths run identically with or without it.
//
// Manual spans exist only at the four domain boundaries named in
// docs/observability/OPENTELEMETRY.md: authorize, chain-append, verify,
// and the science-service call. Everything else (HTTP in/out, pg) is
// covered by auto-instrumentation in instrumentation.ts.
//
// Attribute discipline (research §1): ProofOS attributes live in the
// `aletheia.*` namespace and carry only low-cardinality codes/ids needed
// to operate the system — never evidence content, names, or free text.

import { metrics, SpanStatusCode, trace, type Attributes, type Span } from "@opentelemetry/api";

const TRACER_NAME = "aletheia.proofos";

// OTEL metrics (Phase 6): the same domain boundaries that produce spans
// also produce measurements, through the API only — with no MeterProvider
// registered these instruments are no-ops, exactly like the spans.
// Instruments carry ONLY the operation name and an error flag: no ids,
// no record data (see telemetry-policy.ts for the span-side rules).
// The meter and instruments are resolved PER CALL, never cached at
// module load or first use: this module is imported before the SDK
// registers the global MeterProvider, and instruments created on the
// pre-registration proxy meter are not forwarded by the metrics API
// (verified in the Phase 6 demonstration: runtime/http metrics flowed
// while pre-registration instruments silently never appeared). The
// SDK deduplicates instruments by name per meter, so per-call creation
// returns the same underlying instrument once a provider is registered.
function recordOperationMetric(name: string, startedAt: number, failed: boolean): void {
  const meter = metrics.getMeter(TRACER_NAME);
  const attributes = { "aletheia.operation": name, "aletheia.error": failed };
  meter
    .createHistogram("aletheia.operation.duration_ms", {
      description: "Duration of a governed domain operation (authorize, chain append, verify, science call, key sign).",
      unit: "ms",
    })
    .record(Math.max(0, performance.now() - startedAt), attributes);
  if (failed) {
    meter
      .createCounter("aletheia.operation.errors_total", {
        description: "Governed domain operations that threw, by operation.",
      })
      .add(1, attributes);
  }
}

export const SPAN_AUTHORIZE = "aletheia.authorize";
export const SPAN_CHAIN_APPEND = "aletheia.chain_append";
export const SPAN_VERIFY = "aletheia.verify";
export const SPAN_SCIENCE_CALL = "aletheia.science_call";
export const SPAN_KEY_SIGN = "aletheia.key_sign";

function isPromise<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof (value as Promise<T>)?.then === "function";
}

/**
 * Run `fn` inside a span. Synchronous and async callbacks are both
 * supported. On a thrown error / rejection the span is marked Error, the
 * exception is recorded, and the error is rethrown unchanged — tracing
 * never swallows or replaces a domain failure.
 */
export function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: (span: Span) => T | Promise<T>,
): T | Promise<T> {
  const tracer = trace.getTracer(TRACER_NAME);
  const startedAt = performance.now();
  return tracer.startActiveSpan(name, { attributes }, (span) => {
    try {
      const result = fn(span);
      if (isPromise(result)) {
        return result.then(
          (value) => {
            recordOperationMetric(name, startedAt, false);
            span.end();
            return value;
          },
          (error: unknown) => {
            recordOperationMetric(name, startedAt, true);
            span.recordException(error instanceof Error ? error : new Error(String(error)));
            span.setStatus({ code: SpanStatusCode.ERROR });
            span.end();
            throw error;
          },
        );
      }
      recordOperationMetric(name, startedAt, false);
      span.end();
      return result;
    } catch (error) {
      recordOperationMetric(name, startedAt, true);
      span.recordException(error instanceof Error ? error : new Error(String(error)));
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
      throw error;
    }
  });
}
