# OpenTelemetry span-flow evidence (2026-12-26)

What was run, on this machine, as processes (the Docker daemon's
container networking is restricted in this VM, so the Collector ran as
the standalone `otelcol-contrib` 0.166.0 binary — the same version the
demo overlay pins as an image — with the committed
`deploy/otel/collector.yaml` unmodified):

1. Collector (contrib 0.166.0) with `deploy/otel/collector.yaml`:
   OTLP receiver on :4317/:4318, pipelines memory_limiter → batch →
   debug + file (`/var/lib/otel/traces.json`).
2. Advisor Science Service (uvicorn, port 18080) with
   `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318`,
   `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`,
   `OTEL_SERVICE_NAME=advisor-science`.
3. A Node driver using the built ProofOS code: `initTelemetry()` with
   `OTEL_SERVICE_NAME=aletheia-proofos`, then
   `AdvisorScienceClient.resolutionOptimize()` against the science
   service, then `verifyChain([])`.

## What the capture shows

- `traces.jsonl` — the Collector file exporter's output. One trace,
  `dcad4d162d76224587d396906eaaa7e2`, contains spans from **both**
  services:
  - `aletheia-proofos`: `aletheia.science_call`
    (attribute `aletheia.science_path=/v1/resolution/optimize`) and the
    auto-instrumented HTTP `POST` client span;
  - `advisor-science`: `POST /v1/resolution/optimize` server span whose
    parent is the Node client span — i.e. W3C `traceparent` propagation
    across the TS → HTTP → Python boundary worked end to end, verified
    from the captured spans, not assumed.
- The same file holds a second trace with the manual span
  `aletheia.verify` (`aletheia.event_count=0`, `aletheia.verified=true`)
  from the `verifyChain([])` call, under service `aletheia-proofos`.
- `collector-debug-excerpt.log` — the matching debug-exporter lines
  (service names, trace IDs, span names) from the Collector log.

## What was NOT exercised

- The full ProofOS server (`serve`) was not booted for this capture
  (it requires Postgres + a key service); the Node side was exercised
  through its built SDK wiring, science client, and verification
  function — the same code paths the server uses.
- The `aletheia.authorize` and `aletheia.chain_append` manual spans were
  not captured live: authorize is covered by the unit suite
  (`tests/unit/authorization-v22.test.ts`, unchanged results) and
  chain-append requires a database-backed app instance. Both go through
  the same `withSpan` helper proven live by `aletheia.science_call` and
  `aletheia.verify`.
- `docker compose up` was not run (daemon networking restriction);
  the compose stack is validated with `docker compose config` only.
