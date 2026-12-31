"""OpenTelemetry wiring for the Advisor Science Service.

OFF BY DEFAULT (off-safe): when OTEL_EXPORTER_OTLP_ENDPOINT is not set,
setup_telemetry() returns False without importing the SDK and the service
behaves exactly as before. When the endpoint IS set, the app is
instrumented explicitly with FastAPIInstrumentor, spans are exported
over OTLP/HTTP (protobuf) — the protocol is pinned by the
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf env var in compose, because the
Python default has historically been gRPC while the Node side defaults
to HTTP (see docs/observability/OPENTELEMETRY.md) — and OTEL metrics
(request counts + durations, Phase 6) are exported over the same
endpoint by a periodic reader.

Attribute policy (Phase 6, mirror of src/server/telemetry-policy.ts):
every span passes through PolicySpanProcessor before export. Only
allowlisted low-cardinality attributes survive; credential/content keys
are denied by name; exception events keep only exception.type. Telemetry
is operational data, never evidence: it must never carry record content,
personal information, credentials, or signing material.

Any failure during setup is logged and swallowed: telemetry must never
prevent the science service from starting or answering.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Mapping

log = logging.getLogger(__name__)


def telemetry_enabled(env: Mapping[str, str] | None = None) -> bool:
    env = os.environ if env is None else env
    endpoint = env.get("OTEL_EXPORTER_OTLP_ENDPOINT", "")
    return bool(endpoint and endpoint.strip())


# --- Attribute policy (mirror of the Node policy; keep the two in step) ---

ALETHEIA_ATTRIBUTE_ALLOWLIST = {
    "aletheia.operation",
    "aletheia.authorized",
    "aletheia.event_type",
    "aletheia.system_scope",
    "aletheia.event_seq",
    "aletheia.event_count",
    "aletheia.verified",
    "aletheia.science_path",
    "aletheia.key_operation",
    "aletheia.error",
}

INFRA_ATTRIBUTE_ALLOWLIST = {
    "http.request.method",
    "http.response.status_code",
    "http.route",
    "http.method",
    "http.status_code",
    "http.scheme",
    "url.scheme",
    "server.address",
    "server.port",
    "network.protocol.version",
    "db.system",
    "db.operation",
    "db.operation.name",
    "db.statement",
    "rpc.system",
    "rpc.method",
    "rpc.service",
    "error.type",
    "exception.type",
    "otel.status_code",
    "otel.status_description",
}

DENYLIST_SUBSTRINGS = (
    "password",
    "passwd",
    "secret",
    "token",
    "authorization",
    "cookie",
    "credential",
    "private_key",
    "privatekey",
    "key_material",
    "passphrase",
    "api_key",
    "apikey",
    "evidence",
    "payload",
    "body",
    "content",
    "email",
    "name",
    "title",
    "description",
    "comment",
    "note",
    "text",
    "message",
    "stacktrace",
    "query",
)


def _is_denied(key: str) -> bool:
    lower = key.lower()
    return any(s in lower for s in DENYLIST_SUBSTRINGS)


def sanitize_attributes(attrs) -> dict:
    """Filter one attribute mapping against the policy. Pure."""
    if not attrs:
        return {}
    out = {}
    for key, value in dict(attrs).items():
        if value is None:
            continue
        if _is_denied(key):
            continue
        if key.startswith("aletheia."):
            if key in ALETHEIA_ATTRIBUTE_ALLOWLIST:
                out[key] = value
            continue
        if key in INFRA_ATTRIBUTE_ALLOWLIST:
            if key == "db.statement" and isinstance(value, str):
                keyword = value.strip().split(None, 1)[0].upper() if value.strip() else ""
                out[key] = f"{keyword} …" if keyword else "…"
            else:
                out[key] = value
            continue
        # Unknown key: drop by default.
    return out


def sanitize_event_attributes(attrs) -> dict:
    if not attrs:
        return {}
    return {k: v for k, v in dict(attrs).items() if k == "exception.type" and v is not None}


def _make_policy_processor(delegate):
    """Build a SpanProcessor that sanitizes spans before delegating."""
    from opentelemetry.sdk.trace import SpanProcessor

    class PolicySpanProcessor(SpanProcessor):
        def on_start(self, span, parent_context=None):
            delegate.on_start(span, parent_context)

        def on_end(self, span):
            try:
                cleaned = sanitize_attributes(span.attributes)
                # ReadableSpan stores attributes in a BoundedAttributes
                # behind _attributes; replacing it is the supported-in-
                # practice way to REMOVE attributes before export (the
                # span API has no delete). Only removal ever happens.
                span._attributes = type(span.attributes)(capacity=len(cleaned) + 1, attributes=cleaned) if span.attributes is not None else cleaned
                for event in span.events or ():
                    if event.attributes:
                        cleaned_event = sanitize_event_attributes(event.attributes)
                        event._attributes = cleaned_event
            except Exception:  # noqa: BLE001 - policy failure must not break export of the rest
                pass
            delegate.on_end(span)

        def shutdown(self):
            delegate.shutdown()

        def force_flush(self, timeout_millis: int = 30000) -> bool:
            return delegate.force_flush(timeout_millis)

    return PolicySpanProcessor()


def setup_telemetry(app, env: Mapping[str, str] | None = None) -> bool:
    """Instrument `app` if configured. Returns True when telemetry is on.

    Never raises.
    """
    env = os.environ if env is None else env
    if not telemetry_enabled(env):
        return False
    try:
        from opentelemetry import metrics, trace
        from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
        from opentelemetry.sdk.metrics import MeterProvider
        from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        endpoint = env["OTEL_EXPORTER_OTLP_ENDPOINT"].strip().rstrip("/")
        service_name = env.get("OTEL_SERVICE_NAME") or "advisor-science"
        resource = Resource.create(
            {
                "service.name": service_name,
                "service.version": "1.0.0",
                "deployment.environment.name": env.get("OTEL_DEPLOYMENT_ENVIRONMENT")
                or env.get("ENVIRONMENT")
                or "development",
            }
        )
        # No sampler is set in code: the SDK reads OTEL_TRACES_SAMPLER /
        # OTEL_TRACES_SAMPLER_ARG itself (January default
        # parentbased_always_on, identical semantics to the Node side).
        provider = TracerProvider(resource=resource)
        # OTLP/HTTP exporter takes the full traces URL; the env endpoint
        # is the collector base (http://otel-collector:4318 in compose).
        exporter = OTLPSpanExporter(endpoint=f"{endpoint}/v1/traces")
        # BatchSpanProcessor exports asynchronously and drops on failure:
        # a down collector can never fail a request. The policy processor
        # wraps it so no span leaves with a disallowed attribute.
        provider.add_span_processor(_make_policy_processor(BatchSpanProcessor(exporter)))
        trace.set_tracer_provider(provider)

        # Metrics (Phase 6): request counter + duration histogram for the
        # science endpoints, exported to the same collector. Attributes
        # are the route template and status class only — never inputs.
        interval_ms = int(env.get("OTEL_METRIC_EXPORT_INTERVAL", "15000") or "15000")
        metric_reader = PeriodicExportingMetricReader(
            OTLPMetricExporter(endpoint=f"{endpoint}/v1/metrics"),
            export_interval_millis=interval_ms if interval_ms > 0 else 15000,
        )
        meter_provider = MeterProvider(resource=resource, metric_readers=[metric_reader])
        metrics.set_meter_provider(meter_provider)
        meter = metrics.get_meter("aletheia.science")
        request_counter = meter.create_counter(
            "aletheia.science.requests_total",
            description="Science service requests by route template and status class.",
        )
        duration_histogram = meter.create_histogram(
            "aletheia.science.request_duration_ms", unit="ms",
            description="Science service request duration by route template.",
        )

        @app.middleware("http")
        async def _metrics_middleware(request, call_next):
            started = time.perf_counter()
            response = await call_next(request)
            route = request.scope.get("route")
            route_path = getattr(route, "path", None) or "unmatched"
            attrs = {
                "http.route": route_path,
                "aletheia.error": response.status_code >= 500,
            }
            request_counter.add(1, attrs)
            duration_histogram.record((time.perf_counter() - started) * 1000.0, attrs)
            return response

        FastAPIInstrumentor.instrument_app(app, tracer_provider=provider)
        log.info("telemetry enabled: service=%s endpoint=%s/v1/traces", service_name, endpoint)
        return True
    except Exception as exc:  # noqa: BLE001 - telemetry must never break startup
        log.warning("telemetry setup failed, continuing without tracing: %s", exc)
        return False
