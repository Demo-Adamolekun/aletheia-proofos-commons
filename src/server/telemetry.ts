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

import { SpanStatusCode, trace, type Attributes, type Span } from "@opentelemetry/api";

const TRACER_NAME = "aletheia.proofos";

export const SPAN_AUTHORIZE = "aletheia.authorize";
export const SPAN_CHAIN_APPEND = "aletheia.chain_append";
export const SPAN_VERIFY = "aletheia.verify";
export const SPAN_SCIENCE_CALL = "aletheia.science_call";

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
  return tracer.startActiveSpan(name, { attributes }, (span) => {
    try {
      const result = fn(span);
      if (isPromise(result)) {
        return result.then(
          (value) => {
            span.end();
            return value;
          },
          (error: unknown) => {
            span.recordException(error instanceof Error ? error : new Error(String(error)));
            span.setStatus({ code: SpanStatusCode.ERROR });
            span.end();
            throw error;
          },
        );
      }
      span.end();
      return result;
    } catch (error) {
      span.recordException(error instanceof Error ? error : new Error(String(error)));
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
      throw error;
    }
  });
}
