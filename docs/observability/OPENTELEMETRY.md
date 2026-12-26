# OpenTelemetry in Aletheia ProofOS

January build, workstream 3. Design source:
`~/workspace/work/january-build-2026-12-26/research/opentelemetry.md`
(kept with the build records; the decisions below are the ones it made).

## What is instrumented

| Side | Mechanism | Coverage |
|---|---|---|
| Node backend (`src/`) | `@opentelemetry/sdk-node` + `getNodeAutoInstrumentations()` (`src/server/instrumentation.ts`) | HTTP in/out, `pg` database calls, other auto-detected libraries |
| Node domain code | Manual spans via `@opentelemetry/api` only (`src/server/telemetry.ts`) | Four domain boundaries, below |
| Python science service (`services/advisor-science`) | Explicit `FastAPIInstrumentor.instrument_app(app)` (`app/telemetry.py`) | One server span per FastAPI route |
| Both | OTLP/HTTP (protobuf) export to a local Collector | Traces (metrics pipeline exists in the Collector; services emit SDK/host metrics only where the SDK does so by default) |

Domain code depends only on the OpenTelemetry **API**. The SDK is loaded
only in `instrumentation.ts` / `app/telemetry.py`, and only when
configured (see Off-safe).

## The four manual spans

Auto-instrumentation knows what an HTTP request is; it does not know
what a governed execution is. Manual spans exist only where a trace
should answer a ProofOS question:

| Span | Seam | Answers |
|---|---|---|
| `aletheia.authorize` | `validateAuthorizationBinding` (`src/server/proofspine/authorization.ts`) | Was this execution authorized, and how long did the binding check take? Attributes: `aletheia.operation`, `aletheia.authorized`. |
| `aletheia.chain_append` | `appendEventAsync` (`src/server/events.ts`) | Proof-chain append latency/failures. Attributes: `aletheia.event_type`, `aletheia.system_scope`, `aletheia.event_seq`. |
| `aletheia.verify` | `verifyChain` (`src/server/events.ts`) | Chain/package verification runs and outcomes. Attributes: `aletheia.event_count`, `aletheia.verified`. |
| `aletheia.science_call` | `AdvisorScienceClient.#post` (`src/server/advisor/science-client.ts`) | TS → science-service calls. Attribute: `aletheia.science_path`. Inside this span the client explicitly injects the W3C `traceparent` header, because the client accepts a caller-supplied fetch implementation that auto-instrumentation cannot patch. |

Attribute discipline: ProofOS attributes use the `aletheia.*` namespace
and carry only low-cardinality codes — never evidence content, names,
matter identifiers, digests, or free text (cardinality + sensitivity).
A 4xx is not marked as a span error; thrown exceptions are recorded and
the span is marked `Error`, then rethrown unchanged.

## Configuration (environment only)

| Variable | Node | Python | Meaning |
|---|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | required to enable | required to enable | Collector base URL, e.g. `http://otel-collector:4318`. Unset = telemetry off. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` (pinned in compose) | `http/protobuf` (pinned in compose) | Removes the historical Python-gRPC / JS-HTTP default mismatch. |
| `OTEL_SERVICE_NAME` | default `aletheia-proofos` | default `advisor-science` | `service.name` resource attribute. |
| `OTEL_TRACES_SAMPLER` | SDK-read | SDK-read | January: `parentbased_always_on`. No sampling code in either service. |
| `OTEL_TRACES_SAMPLER_ARG` | SDK-read | SDK-read | Ratio when the sampler is a `*traceidratio` variant. |
| `OTEL_DEPLOYMENT_ENVIRONMENT` | resource attr | resource attr | `deployment.environment.name`. |
| `OTEL_PRELOAD` | `1` only for the preload path | — | See below. |

Node startup paths: `cli.ts` calls `initTelemetry()` first in `main()`.
For the earliest possible auto-instrumentation patching an operator may
instead preload:

```
OTEL_PRELOAD=1 node --import ./dist/src/server/instrumentation.js dist/src/server/cli.js serve
```

## Sampling decision (January rationale)

`parentbased_always_on` (100%), set by environment in the demo stack.
At demo volume whole traces cost negligibly and sampled-out traces
would be a debugging trap: the one trace you need is the one the
sampler dropped. ParentBased means a decision made at the root governs
the whole trace across both services. The volume knob, when it is
needed, is head sampling at the root only —
`OTEL_TRACES_SAMPLER=parentbased_traceidratio` +
`OTEL_TRACES_SAMPLER_ARG=<ratio>`, set identically in both services.
Collector tail sampling (keep all error/slow traces, sample the rest)
is the documented next step; it is a Collector-contrib processor and
needs every span of a trace on one Collector instance.

## Collector topology

```
aletheia (Node) ──OTLP/HTTP :4318──┐
                                     ├─► Collector (contrib 0.166.0)
advisor-science (Python) ──OTLP/HTTP ┘     otlp receiver
                                            → memory_limiter (first)
                                            → batch
                                            → debug + file exporters
```

Services never export to a vendor backend directly; the Collector is
the one place batching, sampling, redaction, or a real backend is added
later. Config: `deploy/otel/collector.yaml` — it lives under `deploy/`
because the Collector is deployment infrastructure alongside the other
deployment assets, not a service this repository builds. The Collector
and the science service are defined in the **demo overlay**
(`deploy/docker-compose.demo.yml`), together with the `OTEL_*` wiring
for both services. The production `docker-compose.yml` sets no `OTEL_*`
variables: its default stays off-safe.

## Off-safe (acceptance property)

- No `OTEL_EXPORTER_OTLP_ENDPOINT` ⇒ the SDK is never imported (Node:
  dynamic import on that branch only; Python: guarded import), spans
  through the API are no-ops, and startup/request behaviour is
  unchanged. Proven by `tests/unit/telemetry.test.ts` (Node) and
  `services/advisor-science/tests/test_telemetry.py` (Python), and by
  both existing suites passing with no OTEL env set.
- Collector down ⇒ export fails asynchronously (`BatchSpanProcessor`
  on both sides) and is dropped/logged; requests are unaffected. SDK
  startup failure is logged and startup continues.
- No Baggage is used for ProofOS data (research decision): baggage
  propagates everywhere and is the wrong place for identifiers.

## Viewing traces locally

```
# demo stack
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml up -d
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml logs -f otel-collector
# spans also persist (JSON lines) in the otel-traces volume at /var/lib/otel/traces.json
```

## Evidence

`evidence/otel/` holds the 2026-12-26 local capture: a single trace
(`dcad4d162d76224587d396906eaaa7e2`) spanning the Node
`aletheia.science_call` span and the Python
`POST /v1/resolution/optimize` server span under one trace ID (W3C
propagation verified from the spans), plus an `aletheia.verify` trace.
See `evidence/otel/README.md` for exactly what was and was not
exercised — in particular, the full server was not booted for the
capture, and the authorize/chain-append spans were not captured live.

## Limitations — what is not yet traced

- No log export or log/trace correlation; logs stay where they were.
- No metrics are defined by ProofOS code; the Collector metrics
  pipeline currently receives only SDK/runtime default metrics.
- No tail sampling, no redaction processor, no persistent trace
  backend or trace UI (debug + file only) — all Collector-side
  follow-ons, in that order of likely value.
- The browser/web client is not instrumented.
- `pg` auto-instrumentation is enabled via
  `getNodeAutoInstrumentations()` but was not exercised in the local
  capture (no Postgres-backed server boot in this environment).
- FastAPI spans use the instrumentation library's current attribute
  set, which still emits some pre-1.23 HTTP attribute names
  (`http.method`, `http.status_code`) alongside route attributes;
  the Node SDK emits the stable names. Attribute-name unification is
  upstream-version dependent and was not hand-patched.
