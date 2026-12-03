# Architecture
>
> **v22 note (2026-11-27).** This document describes the v21 full
> cutover and is current for v22: PostgreSQL 16 is the system of record,
> the gate is PG-only, the advisor cannot authorize. The v22 baseline
> audit (`docs/archive/V21_BASELINE_AUDIT.md` §1) confirmed this layering by
> code reading, with two qualifications that belong here: (1) there are
> two execution worlds and only one is production — the `-pg` modules
> (production) and the SQLite-backed dev/test path (`SqliteStore`, the
> plaintext-only dev `snapshot.ts`, the dev dispatcher loop); tests
> mostly exercise the second world for non-gate code, so a green
> SQLite-mode suite does not prove the PG path for those tests
> (audit D28); (2) four external dependencies are simulated in tests
> and unproven live — Keycloak (mock issuer in v21 tests), cloud KMS
> (mock server), the Anthropic advisor (HTTP stub), and a production
> TSA (local openssl test PKI only). The key service is the exception:
> proven live against SoftHSM2 and in the deployment test.

## Layers

| Layer | Name in the product | Responsibility | Code |
|---|---|---|---|
| Advisory intelligence | Aletheia AI | Suggests actions and drafts. Output is an immutable, `advisoryOnly` recommendation. Cannot approve, authorize or release. | `src/server/advisor/` |
| Institutional application | AgentCounselor | People, roles, matters, drafting, consent, redaction review, approvals, evidence presentation | `src/server/domain/`, `src/server/auth/`, `web/` |
| Authorization and verification | Aletheia ProofOS | Release gate, protected execution, dispatch, signed evidence, export, replay, ledger | `core/`, `src/server/proofspine/`, `src/server/crypto/`, `verifier/` |

The advisory layer has no import path to the Proof Spine's execution functions, and the frontend makes no
authorization decisions. The gate preview on the action page calls the server and is labelled
"records nothing and authorizes nothing".

## Runtime

- **One process type**, Node.js ≥ 22.13: HTTP server plus an optional in-process worker. `aletheia worker`
  runs the worker alone; any number of servers and workers can share one database.
- **No third-party server dependencies.** HTTP (`node:http`), PostgreSQL
  (`pg` driver), cryptography (`node:crypto`) and tests (`node:test`) are
  the runtime pieces. SQLite (`node:sqlite`) remains only behind the
  test-only `SqliteStore` (see below). The only npm dependencies are React
  (the bundled UI) and build or test tools. v16 shipped stand-in fakes for
  Fastify and Zod; v17 has nothing to fake.
- **Database (v21 full cutover): PostgreSQL 16 is the system of record.**
  There is no SQLite runtime path any more: `serve`, `worker` and every
  CLI command that touches the database require a Postgres URL and fail
  closed without one (`openStore()` throws; the sync `openApp()` entry
  point was deleted). The store is `src/server/db/store.ts`
  (`PostgresStore`, SERIALIZABLE transactions with retry on 40001/40P01/
  23505, `?` placeholders translated to `$1, $2, ...`); migrations live
  in `migrations/pg/` and are checksum-verified at start. The release
  gate is PG-only (`src/server/db/pg-gate.ts`, `execution-pg.ts`); with
  no gate attached, protected actions return 503
  `POSTGRES_GATE_UNAVAILABLE`. `AppContext.db` survives only as the
  migrated SQLite file behind a test-only `SqliteStore` (or the
  test-assertion surface in Postgres mode) — no production code in
  `src/server` reads `app.db` (enforced by
  `tests/integration/architecture.test.ts`).
- **Test-only `SqliteStore` (the named exception).** `SqliteStore` wraps
  the synchronous SQLite `Database` behind the async `Store` interface
  so the test suite can run domain code without Postgres. It is never
  built by a production path: only the test harness constructs it
  directly and passes it to `openAppAsync` / `initializeDeploymentAsync`
  as a `storeOverride`. `src/server/db/database.ts` (the SQLite access
  layer) is imported only by the store module, `app.ts` and `context.ts`
  (same architecture test).
- **Envelope encryption (v19, Workstream 5 — partial).** `src/server/crypto/envelope.ts` seals stored
  content under a per-item DEK wrapped by a KEK (`ALETHEIA_CONTENT_KEK_BASE64` / `_FILE`, AES-256-GCM,
  AAD bound to the content SHA-256). The plaintext `contents` row is still written — the release gate
  addresses payloads by plaintext hash — so this is envelope encryption alongside plaintext, not a
  replacement for it. Removing the plaintext row is a separate, unmade cutover.
- **Mail (v19, Workstream 5).** `src/server/mail/` — raw SMTP client (`smtp.ts`, no dependencies) and a
  log-only fallback that never claims delivery. Password-reset mail is the only sender so far.
- **Metrics (v19, Workstream 5).** `src/server/http/metrics.ts` — in-memory per-(method, route
  template, status) counters, 5xx counters and latency histograms, exposed as Prometheus text at
  `GET /api/metrics` (audit.read). Alert rules live in `deploy/alerts.yml`.
- **Retention and legal holds (v19, Workstream 5).** `src/server/domain/retention.ts` — one active hold
  per matter (409 on a second), release records `released_at` and never deletes, retention policy
  (default 7 years). There is no matter-deletion path; `purgeEligible` is a decision input only.
- **Interface (v19, Workstream 5).** Self-service password reset (`src/server/auth/password-reset.ts`,
  token hashed with SHA-256, 60-minute expiry, single-use, per-email rate limit, generic responses);
  English/Spanish strings in `web/src/i18n.tsx` (shell, sign-in, password flows, matters list — deep
  workflow pages still render English body copy); every API route reachable from the UI except the
  documented exceptions in `tests/integration/interface-coverage.test.ts`.
- **Identity UI (v20, Workstream H — V18-UI-003 / V20-UI-010).** The Security page
  (`web/src/pages/Security.tsx`, route `#/security`) covers step-up confirmation
  (`POST /api/auth/step-up`), OIDC sign-in (`GET /api/auth/oidc/start` via `oidcStart()` in
  `web/src/webauthn-client.ts`; the callback itself is a browser redirect, not an XHR call), TOTP
  setup/verify/disable/status, WebAuthn registration + credential list, and administrator OIDC
  account linking (`POST /api/admin/oidc-links`). The sign-in page (`web/src/App.tsx`) offers
  password+TOTP login, OIDC, and WebAuthn sign-in (`webauthnSignIn()`, discoverable credentials
  only — the server returns no `allowCredentials` list). A protected change refused with
  `403 STEP_UP_REQUIRED` surfaces a link to `#/security` in the shared `Notice`/`LoadError`
  components (`web/src/ui.tsx`, `NoticeData.code`); step-up freshness itself is enforced
  server-side from the session row, never asserted by the client.

## Module boundaries (v21 full cutover)

| Module | Boundary |
|---|---|
| Store (`src/server/db/store.ts`) | The only database interface. `Store` (`get` / `all` / `run` / `exec` / `transaction`) with two implementations: `PostgresStore` (default, the system of record) and `SqliteStore` (test-only, see above). `openStore()` is Postgres-only and fails closed with no URL or an unreachable server. |
| Domain (`src/server/domain/`) | Async only (`*Async` on `app.store`). No sync domain function remains; the deleted sync names must not appear as exports or calls anywhere in `src/server` (architecture test). Pure view helpers (`matterView`, `actionView`, `normalizeRecipient`, …) stay sync. |
| Routes (`src/server/routes.ts`) | HTTP only: validation, session, then a domain `*Async` call. Routes never call a sync domain function (architecture test). |
| Auth (`src/server/auth/`) | Async only (`*Async` on `app.store`); users, sessions, TOTP, WebAuthn, OIDC, password reset, step-up all live in Postgres natively. The sync legacy functions were deleted in the cutover. |
| Proof Spine (`src/server/proofspine/`) | Async only on the store; the release gate is PG-only (`*-pg.ts`). `executeProtectedActionAsync` / `previewGateAsync` require `app.pgGate` and throw `POSTGRES_GATE_UNAVAILABLE` without it. |
| Events (`src/server/events.ts`) | Async only (`appendEventAsync` signs the attestation *before* the transaction opens — `signPayloadAsync` against the key service when `KEY_SERVICE_URL` is set, else sync `signPayload` with the file event keystore). The gate is the one exception: its event seq is only known inside the SERIALIZABLE gate transaction, so gate attestations are signed with `signPayloadAsync` *inside* the transaction (`events-pg.ts`); a signing failure rolls the transaction back. The sync event functions were deleted in the cutover. |
| App / CLI (`src/server/app.ts`, `cli.ts`) | `openAppAsync` is the only opener. It resolves the store, initialises the key-service signer when configured (fail closed), binds the file matter-event keystore otherwise (refused in production), and attaches the PG gate — handing it the async signer when one exists. `aletheia backup` always throws the `pg_dump` instruction (the `VACUUM INTO` branch was deleted with the SQLite path). |

Enforced by `tests/integration/architecture.test.ts` (grep-based, comments
stripped): no `app.db` call sites in `src/server`; no `better-sqlite3`
import; `db/database.ts` imported only by the store module, `app.ts` and
`context.ts`; routes call domain only via `*Async`; no sync function with
an Async counterpart remains; the sync `openApp` is gone. The existing
rules still hold: only the execution module creates executions/outbox rows,
core modules stay pure, and the snapshot builder never reads the HTTP
request.

## Repository layout

```
core/                 Pure, dependency-free JavaScript shared by server, browser and verifier
  canonical.js          canonical JSON (RFC 8785 subset)
  gate-decision.js      the release gate decision function
  policy.js             policy schema, hard floors, default policy
  redaction-scan.js     automated sensitive-data scan
  verify-core.js        evidence package verification (WebCrypto Ed25519)
src/server/
  app.ts, cli.ts        wiring and the `aletheia` command
  routes.ts             every HTTP endpoint in one table
  http/                 server, router, strict validation
  auth/                 users, sessions, roles, security log
  domain/               matters, recommendations, actions, approvals, consents, redaction, policies
  proofspine/           snapshot, execution, dispatcher, jobs, records, replay, ledger, export
  crypto/               hashing, Ed25519 keystore and signing, password hashing
  advisor/              template advisor, Anthropic Messages API adapter
  transports/           file and webhook delivery
  db/                   Postgres system of record (v21 full cutover); SqliteStore test-only
  mail/                 SMTP client and log-only mailer (v19 WS5)
  http/metrics.ts       Prometheus metrics (v19 WS5)
  domain/retention.ts   retention policy and legal holds (v19 WS5)
  auth/password-reset.ts  self-service password reset (v19 WS5)
migrations/           SQL schema with invariants as triggers (SQLite test schema)
migrations/pg/        PostgreSQL schema (v21 system of record) + roles.sql
verifier/             offline verifiers: Node CLI and independent Python
web/                  React 19 AgentCounselor application
tests/                unit, integration (real HTTP), end-to-end (Chrome), fixtures
scripts/              build, runtime smoke test, mutation check, verify-all.sh
scripts/postgres-check.mjs, load-smoke.mjs, a11y-check.mjs, mailpit-delivery-check.mjs (v19 WS5)
deploy/               systemd unit, reverse proxy example, alerts.yml (v19 WS5)
docs/                 this documentation
evidence/             outputs of the verification runs reported in docs/CLAIMS_AND_EVIDENCE.md
tools/                helpers used for the v16 audit
```

## The five Proof Spine records

| Record | Created when | Signed | Purpose |
|---|---|---|---|
| ReleaseGateEvaluation | Every release attempt and every dispatch re-check, PERMIT or DENY | Yes | The decision, its reasons, and the exact inputs it was made on |
| ExportReceipt | When a release is delivered, halted or fails | Yes | The outcome, bound to the authorizing and dispatch-time evaluations |
| ReplayVerification | When an auditor or reviewer replays an evaluation | Yes | Shows the recorded decision follows deterministically from its recorded inputs |
| MatterLedgerRecord | When a matter is closed | Yes | Seals the matter's hash chain and lists every evaluation and receipt |
| VerificationManifest | Every evidence export | Yes | Lists the hash of every item in the package and the chain head |

Supporting records (approvals, consents, revocations, redaction reviews, action revisions,
recommendations, policy versions) are canonical JSON identified by hash. They are bound into the signed
records by hash and attested by events in the matter's hash chain.

## Request lifecycle

1. `http/server.ts`: security headers, request ID, routing, session from the HttpOnly cookie, CSRF
   check on every non-GET request, refusal of everything but a password change while the user still has a
   password someone else set, role permission check, body size limit, JSON only.
2. Route handler: strict body schema (unknown fields and authorization assertions refused).
3. Domain function: single transaction; writes the record and its chain event together.
4. Errors map to stable codes. Unexpected errors return a generic 500 with a request ID; details go to
   the server log, never to the client.
