"""OpenTelemetry wiring for the Advisor Science Service.

OFF BY DEFAULT (off-safe): when OTEL_EXPORTER_OTLP_ENDPOINT is not set,
setup_telemetry() returns False without importing the SDK and the service
behaves exactly as before. When the endpoint IS set, the app is
instrumented explicitly with FastAPIInstrumentor and spans are exported
over OTLP/HTTP (protobuf) — the protocol is pinned by the
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf env var in compose, because the
Python default has historically been gRPC while the Node side defaults
to HTTP (see docs/observability/OPENTELEMETRY.md).

Any failure during setup is logged and swallowed: telemetry must never
prevent the science service from starting or answering.
"""

from __future__ import annotations

import logging
import os
from typing import Mapping

log = logging.getLogger(__name__)


def telemetry_enabled(env: Mapping[str, str] | None = None) -> bool:
    env = os.environ if env is None else env
    endpoint = env.get("OTEL_EXPORTER_OTLP_ENDPOINT", "")
    return bool(endpoint and endpoint.strip())


def setup_telemetry(app, env: Mapping[str, str] | None = None) -> bool:
    """Instrument `app` if configured. Returns True when telemetry is on.

    Never raises.
    """
    env = os.environ if env is None else env
    if not telemetry_enabled(env):
        return False
    try:
        from opentelemetry import trace
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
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
        # a down collector can never fail a request.
        provider.add_span_processor(BatchSpanProcessor(exporter))
        trace.set_tracer_provider(provider)
        FastAPIInstrumentor.instrument_app(app, tracer_provider=provider)
        log.info("telemetry enabled: service=%s endpoint=%s/v1/traces", service_name, endpoint)
        return True
    except Exception as exc:  # noqa: BLE001 - telemetry must never break startup
        log.warning("telemetry setup failed, continuing without tracing: %s", exc)
        return False
