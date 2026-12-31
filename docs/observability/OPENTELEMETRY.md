# OpenTelemetry in Aletheia ProofOS

January build, workstream 3. Design source:
`~/workspace/work/january-build-2026-12-26/research/opentelemetry.md`
(kept with the build records; the decisions below are the ones it made).

## What is instrumented

| Side | Mechanism | Coverage |
|---|---|---|
| Node backend (`src/`) | `@opentelemetry/sdk-node` + `getNodeAutoInstrumentations()` (`src/server/instrumentation.ts`) | HTTP in/out, `pg` database calls, other auto-detected libraries |
| Node domain code | Manual spans via `@opentelemetry/api` only (`src/server/telemetry.ts`) | Five domain boundaries, below |
| Key service (`src/server/crypto/key-service.ts`) | Own process: dynamic `initTelemetry()` import at startup, `OTEL_SERVICE_NAME=aletheia-key-service` in the launcher | `aletheia.key_sign` spans; W3C context extracted from the caller's headers |
| Python science service (`services/advisor-science`) | Explicit `FastAPIInstrumentor.instrument_app(app)` (`app/telemetry.py`) | One server span per FastAPI route, plus request metrics middleware |
| Both | OTLP/HTTP (protobuf) export to a local Collector | Traces AND metrics: the Node SDK registers an OTLP metric reader (`OTEL_METRIC_EXPORT_INTERVAL`, default 15000 ms) and the Python side a periodic reader; the Collector metrics pipeline exports to debug + file (`/var/lib/otel/metrics.json`) |

Domain code depends only on the OpenTelemetry **API**. The SDK is loaded
only in `instrumentation.ts` / `app/telemetry.py`, and only when
configured (see Off-safe).

## The five manual spans

Auto-instrumentation knows what an HTTP request is; it does not know
what a governed execution is. Manual spans exist only where a trace
should answer a ProofOS question:

| Span | Seam | Answers |
|---|---|---|
| `aletheia.authorize` | `executeProtectedActionAsync` (`src/server/proofspine/execution.ts`) — moved in Phase 6 from `validateAuthorizationBinding`, which is not on the production execution path | Was this execution authorized, and how long did the gate take? Attributes: `aletheia.operation`, `aletheia.authorized` (the PERMIT/DENY outcome). Every execution path (API route, admin route, advisory airlock, scheduled jobs) funnels through this one function. |
| `aletheia.chain_append` | `appendEventAsync` (`src/server/events.ts`) | Proof-chain append latency/failures. Attributes: `aletheia.event_type`, `aletheia.system_scope`, `aletheia.event_seq`. |
| `aletheia.verify` | `verifyChain` (`src/server/events.ts`) | Chain/package verification runs and outcomes. Attributes: `aletheia.event_count`, `aletheia.verified`. |
| `aletheia.science_call` | `AdvisorScienceClient.#post` (`src/server/advisor/science-client.ts`) | TS → science-service calls. Attribute: `aletheia.science_path`. Inside this span the client explicitly injects the W3C `traceparent` header, because the client accepts a caller-supplied fetch implementation that auto-instrumentation cannot patch. |
| `aletheia.key_sign` | Key service `POST /sign` handler (`src/server/crypto/key-service.ts`) | Signing latency/failures at the HSM boundary. Attribute: `aletheia.key_operation`. The handler extracts the caller's W3C context from the request headers, so sign spans join the caller's trace; `KeyServiceSigner.signAsync` injects the header. No key material, digests, or payloads are recorded. |

Attribute discipline: ProofOS attributes use the `aletheia.*` namespace
and carry only low-cardinality codes — never evidence content, names,
matter identifiers, digests, or free text (cardinality + sensitivity).
A 4xx is not marked as a span error; thrown exceptions are recorded and
the span is marked `Error`, then rethrown unchanged.

## Attribute exclusion policy (Phase 6)

Allowlisting in the emitting code is not enough: auto-instrumentations
emit attributes nobody reviewed (SQL text under `db.statement`, URLs,
headers, exception messages carrying record data). Both runtimes
therefore wrap the span exporter in a policy processor —
`PolicySpanProcessor` (`src/server/telemetry-policy.ts`, mirrored in
`services/advisor-science/app/telemetry.py`) — that sanitizes every
span at export:

- Only `aletheia.*` codes and a reviewed infrastructure allowlist
  (HTTP method/route/status, db system/operation, peer service,
  exception TYPE) survive.
- `db.statement` / `db.query.text` are reduced to their operation
  keyword (`SELECT`, `INSERT`, …) — statement text never leaves the
  process.
- Denylisted keys (authorization, cookie, tokens, passwords, keys,
  emails, names, content/body/payload keys) are dropped even if an
  allowlist entry would have matched.
- Span events keep only `exception.type`; exception messages and stack
  traces are dropped.

Operational telemetry stays separate from authoritative evidence
records: telemetry is best-effort, sampled, and export-lossy by design,
and no span or metric is ever an input to a gate decision or an
evidence package.

## Metrics (Phase 6)

- Node: `withSpan` also records `aletheia.operation.duration_ms`
  (histogram) and `aletheia.operation.errors_total` (counter) through
  the OTEL metrics API, with only the operation name and an error flag
  as attributes. Instruments are resolved per call — instruments
  created before the SDK registers the global MeterProvider are
  silently dropped by the API (found in the Phase 6 demonstration).
  Auto-instrumentations add HTTP client/server and `pg` pool metrics;
  the runtime adds Node.js/V8 metrics.
- Python: the science service records `aletheia.science.requests_total`
  and `aletheia.science.request_duration_ms` (route template + error
  flag only) through a MeterProvider with a periodic OTLP reader.
- The pre-existing hand-rolled Prometheus endpoint (`/api/metrics`,
  `src/server/metrics.ts`) is unchanged; it serves the operational
  counters it already served. The two systems coexist: OTEL metrics
  flow to the Collector like traces; the Prometheus endpoint remains
  for direct scraping.

## Configuration (environment only)

| Variable | Node | Python | Meaning |
|---|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | required to enable | required to enable | Collector base URL, e.g. `http://otel-collector:4318`. Unset = telemetry off. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` (pinned in compose) | `http/protobuf` (pinned in compose) | Removes the historical Python-gRPC / JS-HTTP default mismatch. |
| `OTEL_SERVICE_NAME` | default `aletheia-proofos` | default `advisor-science` | `service.name` resource attribute. |
| `OTEL_TRACES_SAMPLER` | SDK-read | SDK-read | January: `parentbased_always_on`. No sampling code in either service. |
| `OTEL_TRACES_SAMPLER_ARG` | SDK-read | SDK-read | Ratio when the sampler is a `*traceidratio` variant. |
| `OTEL_DEPLOYMENT_ENVIRONMENT` | resource attr | resource attr | `deployment.environment.name`. |
| `OTEL_METRIC_EXPORT_INTERVAL` | default `15000` | default `15000` | OTEL metrics export interval (ms) for the periodic readers (Phase 6). |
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

## Replit deployment (Phase 6)

The Reserved VM deployment has no compose file, so the exporter path
there is optional and self-contained: `deploy/replit-run.sh` starts a
Collector sidecar ONLY when `ALETHEIA_OTEL_COLLECTOR_BIN` points at an
`otelcol` executable placed with the deployment; it generates a config
from `deploy/otel/collector.yaml` with storage rewritten under
`$ALETHEIA_OTEL_DIR` (default `./.aletheia-otel`), exports
`OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318` to the app, and
reaps the Collector on exit. With the variable unset — or when an
external endpoint is already configured — the script behaves exactly
as before. Nothing about the deployment changes until an operator
places the binary; no external observability account is involved.

## Evidence

`evidence/otel/` holds the 2026-12-26 local capture: a single trace
(`dcad4d162d76224587d396906eaaa7e2`) spanning the Node
`aletheia.science_call` span and the Python
`POST /v1/resolution/optimize` server span under one trace ID (W3C
propagation verified from the spans), plus an `aletheia.verify` trace.
See `evidence/otel/README.md` for exactly what was and was not
exercised — in particular, the full server was not booted for the
capture, and the authorize/chain-append spans were not captured live.

Phase 6 (2026-12-31) supersedes that gap: a full local stack (app +
key service + science service + PostgreSQL + the repository Collector
config) was booted from the Phase 6 branch and driven through the
governed workflow (sign-in → submit → redaction review → approve →
execute PERMIT, a second execution to a gate DENY, evidence export,
and a science call). The capture shows all five manual spans —
including `aletheia.authorize` at its new seam and
`aletheia.key_sign` from the key-service process — `pg` query spans,
the science call and the Python server span under one trace ID, OTEL
metrics from all three services, and zero matches for the demo
password, account emails, party names, or matter references anywhere
in the exported telemetry. The capture and its summary live with the
Phase 6 lane records (`stack-completion-lane-c-2026-12-31/demo/`).

## Limitations — what is not yet traced

- No log export or log/trace correlation; logs stay where they were.
  (Error MONITORING is span-based: thrown errors mark spans `Error`
  with `exception.type` retained, and `aletheia.operation.errors_total`
  counts them. There is no external error-tracking service — none was
  justified; see the exclusion policy for why raw error payloads are
  not exported.)
- No tail sampling and no persistent trace backend or trace UI
  (debug + file only) — Collector-side follow-ons. Attribute redaction
  now happens in-process (policy processor, above) rather than at the
  Collector.
- The browser/web client is not instrumented.
- The Replit Collector sidecar is shipped but inert until an operator
  places an `otelcol` binary with the deployment (see above); the live
  deployment's telemetry state is unchanged by this work.
- FastAPI spans use the instrumentation library's current attribute
  set, which still emits some pre-1.23 HTTP attribute names
  (`http.method`, `http.status_code`) alongside route attributes;
  the Node SDK emits the stable names. Attribute-name unification is
  upstream-version dependent and was not hand-patched.
