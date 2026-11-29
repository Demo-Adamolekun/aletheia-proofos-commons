# Aletheia ProofOS — v21 Baseline Audit (for the v22 rebuild)

**Auditor:** Agent A (baseline audit). **Date:** 2026-11-27.
**Tree audited:** this repository
(a copy of cleaned GitHub-ready v21; 3,810 files; `package.json` 21.0.0, MPL-2.0).
**Verdict carried forward from v21, confirmed by this audit: NOT production-ready, NO-GO.**
The v21 prototype is strong on its tested core (gate, signed chains, verifiers, Postgres
cutover) and honestly documented — but it still carries two characterised crypto
vulnerabilities with tests asserting the vulnerable behaviour, five open auth gaps,
48 unresolved base-image vulnerabilities, an unrun compose stack, client coverage
below target, and a stale evidence matrix. Nothing in this audit changes the NO-GO;
several findings sharpen what v22 must fix first (§6–§7).

## 0. Scope and method

### 0.1 What was read

- `docs/V21_FINAL_REPORT.md`, `docs/PRODUCTION_READINESS.md`, `README.md`,
  `package.json`, `docs/V21_EVIDENCE_MATRIX.md`, `docs/CLAIMS_AND_EVIDENCE.md`,
  `docs/KNOWN_LIMITATIONS.md`, `docs/CRYPTOGRAPHY.md`, `docs/GAP_ANALYSIS.md`,
  `docs/ASVS_MAPPING.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`,
  `docs/THREAT_MODEL.md`, `docs/DEPLOYMENT.md`, `docs/ENVIRONMENT.md`,
  `docs/EVIDENCE_FORMAT.md`, `docs/SECURITY_REVIEW_PACK.md`, `docs/AUTHORIZATION.md`.
- Full source inventory: `src/server` (77 files), `core/` (7 files), `verifier/`
  (JS + Python), `web/src` (18 files), `scripts/` (38 `.mjs` + `verify-all.sh`),
  `migrations/` + `migrations/pg/` (8 + 10 files), `tests/` (unit/integration/
  adversarial/e2e), `Dockerfile`, `Dockerfile.cell`, `docker-compose.yml`,
  `.github/workflows/` (2 files), `knip.json`, `.dependency-cruiser.cjs`,
  `.env.example`, `deploy/`.
- Evidence spot-checked by reading the files, not by trusting summaries:
  `evidence/v21/full-suite-final-pg.log` (tail: 536 pass / 0 fail / 0 skipped),
  `evidence/v21/mutation-report.md` + `mutation-run.log` (55/55),
  `evidence/v21/coverage-summary.md`, `evidence/v21/client-coverage-branch-summary.json`
  (73.0% line / 65.8% branch, web/src deduped), `evidence/v21/gate-invariant-pg.json`
  (11,877 ops / 0 violations), `evidence/v21/tsa-live-verify.json` (16/16, local test TSA),
  `evidence/v21/trivy-analysis.md` + `trivy-carryforward.log` (48 findings),
  `evidence/v21/docker-deployment-test.log` (55/55, cited), `evidence/v21/prodops.log`
  + `evidence/v21/prodops/` drills, `evidence/v21/load-report-pg.json`,
  `evidence/v21/postgres-check.json`, `evidence/v21/npm-audit.log`, `osv-scan.json`,
  `evidence/v21/interface-a11y-v21.log` (cited), `evidence/v20/quality-dead-code-triage.txt`.
- Adversarial suites read in full for their pinned gaps:
  `tests/adversarial/crypto-adversarial-v21.test.ts` (1,186 lines),
  `tests/adversarial/auth-adversarial-v21.test.ts`.

### 0.2 What was actually executed in this audit

Exactly one live run: `python3 -I verifier/python/test_aletheia_verify.py` in this
shell → **15 tests, OK (skipped=1)**. That re-proves the Python verifier's own
self-tests in this tree; it does not re-prove the server, the JS verifier, or any
deployment claim.

### 0.3 Environment limits (nothing faked around them)

This shell has **no `node` binary, no Docker daemon, no `psql` binary**;
`bun 1.4.4` and `python3 3.12.3` exist. Therefore **NOT RUN in this audit**:
`npm run build`, `npm run typecheck`, `npm test`, `npm run test:python` beyond the
one Python self-test above, all `scripts/*.mjs` checks, `docker build`,
`docker compose up`, Postgres checks, Trivy/ZAP scans, Playwright/axe runs.
Every classification below that cites a v21 run says so explicitly with its
evidence file; classifications rest on executed evidence in `evidence/` and
`docs/` plus code reads, never on the mere presence of a class or endpoint.
Where a v21 evidence file and a v21 doc disagree, both are quoted (§5, D12/D23).

### 0.4 Classification classes (exactly as tasked)

Implemented and verified / Implemented but unverified / Partially implemented /
Simulated / Placeholder / Planned / Defective / Unsupported claim.
"Implemented but unverified" means: the code exists and v19/v20 evidence stands,
but it was **not re-verified in v21** (the v21 matrix is slice-scoped — see D12).
"Simulated" is used once, for test doubles standing in for external services.
"Unsupported claim" is used for the two grand claims (zero-knowledge/blockchain/
formal verification; "trustless") that the tree correctly does **not** make.

## 1. Dependency and execution model

### 1.1 Runtime (what actually runs in production)

| Component | Runs at runtime | Notes |
|---|---|---|
| Node 22 HTTP server (`src/server/cli.ts serve`, `src/server/http/server.ts`, `router.ts`, `routes.ts`) | Yes | Single entry point; `dist/src/server/cli.js`. Serves API + static `dist/web`. CSP + HSTS (when Secure) set in `server.ts:26-38`. |
| PostgreSQL 16 (`src/server/db/store.ts` → `PostgresStore` → `pg` Pool) | Yes — system of record | Only runtime DB. `openStore()` fails closed with no Postgres URL; sync `openApp()` deleted; 0 real `app.db` call sites in `src/server` (13 grep hits, all comment-only). Migrations `migrations/pg/001–010` + `roles.sql` (app/migrator/auditor). |
| Release gate, Postgres-only (`src/server/db/pg-gate.ts`, `src/server/proofspine/execution-pg.ts`, `dispatcher-pg.ts`, `events-pg.ts`, `records-pg.ts`, `snapshot-pg.ts`) | Yes | SERIALIZABLE transactions; PERMIT-gated `executions`/`outbox` inserts enforced by DB triggers; 503 `POSTGRES_GATE_UNAVAILABLE` with no gate attached. |
| Pure gate decision (`core/gate-decision.js`) + policy (`core/policy.js`) + redaction scan (`core/redaction-scan.js`) + canonical JSON (`core/canonical.js`) | Yes (server + client bundle) | Shared by server and web client; decision is pure function of DB-built snapshot. |
| Key service (`src/server/crypto/key-service.ts`, `KeyServiceSigner`) backed by SoftHSM2 via `pkcs11-cli-provider.ts` | Yes, when `KEY_SERVICE_URL` set | Matter-event signer at runtime in production; `signerFromConfig()` refuses a file keystore when `NODE_ENV=production`. Host-side service, binds 127.0.0.1 only. |
| File keystore (`src/server/crypto/keystore.ts`) | Yes — release-signature keystore only | Still file-based by design for release signatures; matter-event file keystore is skipped when the key service is configured (ADR 021 fix). |
| CMS/X.509 TSA client (`src/server/crypto/tsa.ts` + `core/cms.js`) | Yes | Native verification (no openssl subprocess); CRL check opt-in; OCSP not implemented. Live use proven only against a local openssl TSA. |
| Local auth + TOTP (`src/server/auth/users.ts`, `totp.ts`, `totp-store.ts`, `stepup.ts`, `password-reset.ts`) | Yes | scrypt passwords; TOTP replay guard + lockout fixed in v21; step-up <5 min server-enforced on covered routes only. |
| OIDC (`src/server/auth/oidc.ts`) + WebAuthn (`webauthn.ts`) | Yes (optional / partial) | OIDC generic discovery + JWKS + RS256; WebAuthn software P-256 only, attestation fmt `none` / `packed`-self only. |
| Template advisor (`src/server/advisor/template-advisor.ts`) | Yes (default) | Deterministic, labelled not-AI; sends no data anywhere. Default `ALETHEIA_ADVISOR=template`. |
| Anthropic advisor (`anthropic-advisor.ts`) | Yes, only if opted in | Requires `ALETHEIA_ADVISOR=anthropic` + API key; sends client name + matter facts to Anthropic. Never exercised against the live API. |
| Dispatcher/worker (`proofspine/dispatcher.ts` → `dispatcher-pg.ts`, `jobs.ts`) | Yes | Outbox leases via SKIP LOCKED; pre-send gate re-check; signed receipts. |
| Transports (`transports/transports.ts`) | Yes | `file` (default) writes JSON delivery files; `webhook` POSTs with Idempotency-Key + HMAC-SHA256 (shared secret, receiver-auth only — by design, not evidence). SMTP via `mail/smtp.ts` + `mailer.ts` when transport is SMTP. |
| Offline verifiers (`verifier/aletheia-verify.mjs`, `verifier/python/`) + `core/verify-core.js`, `core/merkle-log.js` | Yes (offline, downloadable) | JS + Python agree on conformance corpora; single-file esbuild bundle built by `scripts/build.mjs`. |
| Reverse proxy / TLS | No (operator-provided) | `deploy/Caddyfile.example` + systemd unit validated by lint/YAML parse only — never run. TLS termination is the proxy's job. |

### 1.2 Build-time / tooling only (never in the request path)

`scripts/build.mjs` (tsc strict server+web, esbuild bundle, verifier bundle),
`scripts/security-lint.mjs`, `scripts/sbom.mjs`, `scripts/mutation-check.mjs`,
`scripts/coverage-server.mjs`, `scripts/generate-evidence-matrix.mjs`,
`scripts/model-check-*.mjs`, `scripts/differential-check.mjs`, `scripts/fuzz-gate.mjs`,
`scripts/migrate-sqlite-to-postgres.mjs`, `scripts/postgres-check.mjs`,
`scripts/tsa-live-verify.mjs`, `scripts/load-test.mjs`, prod-ops drill scripts,
`scripts/a11y-check-v21.mjs`, `scripts/walkthrough-v21.mjs`, `.github/workflows/`
(CI definitions, never run on GitHub — no git remote exists in this tree;
`git status` reports "not a git repository").

### 1.3 Test-only (must never be mistaken for production paths)

- `SqliteStore` + `src/server/db/database.ts` (`node:sqlite`): the test harness
  constructs it directly and passes it as `storeOverride` to `openAppAsync`
  (`src/server/app.ts:56-61,130-133`). No production path builds it — but it is
  load-bearing for tests: **5 tests deliberately left in SQLite mode**
  (final report §5) and most of `tests/adversarial/auth-adversarial-v21.test.ts`
  runs in SQLite mode (its header: only the 3 protected-action tests run in
  Postgres mode; the rest "stays in SQLite mode"). The e2e harness
  (`tests/helpers/harness.ts`, `tests/e2e/*.mjs`) also builds a SQLite `Database`
  directly. Consequence: a large share of the green suite exercises a backend
  the production gate never uses. The dev/test dispatcher loop and the
  plaintext-only `snapshot.ts` are likewise non-production paths; the production
  paths are the `-pg` modules.
- `src/server/crypto/mock-kms-server.ts`: test-only mock cloud KMS (imported only
  by `tests/unit/crypto-v19.test.ts`). Never a production path.
- `SoftHsmTestBackend` (in-memory Ed25519, in `signer.ts` area): test-only; the
  v21 key-service evidence used a **real** SoftHSM2 token instead (9/9 + 5/5).
- Local mock OIDC issuer (in `tests/integration/identity-v19.test.ts`): signs its
  own tokens; the only OIDC issuer exercised in v21 tests. Real Keycloak 26.4.7
  login (25/25) is v20 evidence, not re-run in v21.
- Local HTTP stub for the Anthropic advisor (`tests/unit/advisor.test.ts`):
  returns the documented Messages API shape; live API never called.
- Local openssl TSA test PKI (`scripts/tsa-live-verify.mjs`, fresh PKI per run;
  `tests/fixtures/tsa/`): the only TSA ever minted against. No production TSA
  token (e.g. freetsa) was ever fetched.
- `seed-demo` (`src/server/cli.ts:193-236`): creates demo users + synthetic
  matters. No production guard was found in the branch as read; demo accounts
  keep printed passwords (`passwordChangeRequired: false`) and passwords are
  printed to stdout. Demo-only by convention, not by enforcement (D15).
- `pg-gate-fixture.ts`: test fixture helper (random suffix via `Math.random`).

### 1.4 Dead, dormant, or duplicated code found by tracing imports

- Sync SQLite proofspine modules are **not** dead: `dispatcher.ts`,
  `snapshot.ts`, `records.ts`, `execution.ts` are the Async wrappers/delegators
  over the `-pg` modules and are imported by `routes.ts`/`app.ts` and tests.
  The genuinely deleted things (sync `openApp`, sync domain functions, SQLite
  gate fallback, user-mirror bridge) are gone — verified by grep (0 real
  `app.db` call sites).
- `src/server/db/database.ts` (195 lines, SQLite `Database`) survives **only**
  because the test harness needs it. It is the largest piece of
  production-tree code that production never executes.
- `migrations/001–008` (SQLite migrations) vs `migrations/pg/001–010`: two
  parallel trees. The SQLite tree exists for the test harness + the migration
  tool's source side. The pg tree has **no 005** (005 is `005_v19_evidence.sql`
  in the SQLite tree only); `postgres-check` reports "9 migrations 001–010",
  consistent — but nothing in-tree documents why pg skips 005. Minor.
- Knip dead-code state: v20 triage (`evidence/v20/quality-dead-code-triage.txt`)
  flagged **139 exports** (44 false positives, 69 over-exported-but-live,
  **26 truly-dead**). No knip/depcruise evidence exists under `evidence/v21/`
  (only `workflow-actionlint-v21.log`, `workflow-yamllint-v21.log`), and the v21
  matrix row V18-QUALITY-003 is NOT RUN. Whether the 26 truly-dead exports
  were removed in v21 is **unverified** (D18).
- `src/server/crypto/pkcs11-cli-provider.ts` is the single named exception to
  the no-`child_process` security-lint rule (shells out to `pkcs11-tool`;
  PIN-on-argv limitation documented in `scripts/security-lint.mjs:72-86`).
- No broken imports were found by inspection, and the v21 final build passed
  strict `tsc` for server + web (evidence `evidence/v21/build-final.log`) —
  but this audit could **not** re-run the build (no node), so import health in
  this exact tree is NOT RUN here.
- No hardcoded success responses were found in `web/src`: `web/src/api.ts`
  calls the real server for every operation ("Every call goes to the real
  server; nothing is simulated", `api.ts:1`) and surfaces real 403 gate DENYs
  as data. The web client's gaps are coverage and the red admin e2e, not
  simulation (§4, rows 53–54).

## 2. Capability classification (77 capabilities)

Classes: **V** = Implemented and verified · **U** = Implemented but unverified
(in v21) · **P** = Partially implemented · **S** = Simulated · **Pl** = Planned ·
**D** = Defective · **X** = Unsupported claim (correctly absent).

| # | Capability | Class | Evidence (executed, in-tree) | File refs |
|---|---|---|---|---|
| 1 | Postgres 16 system of record; PG-only gate | V | Full suite 536/536 on Postgres; gate invariant 11,877 ops / 0 violations; 41-table migration hash-verified | `evidence/v21/full-suite-final-pg.log`, `gate-invariant-pg.json`, `sqlite-to-pg.json`; `src/server/db/store.ts`, `db/pg-gate.ts` |
| 2 | Release-gate decision (pure core) | V | Mutation 55/55 incl. gate mutants; differential 10,000 PASS; fuzz 10,000 / 0 violations | `evidence/v21/mutation-report.md`, `differential-report.json`, `fuzz-report.json`; `core/gate-decision.js` |
| 3 | Signed hash-chained matter + system event log | V | Tamper tests green in final suite; deployment test 55/55 incl. tamper rejection + verify-chains on restored copy | `src/server/events.ts`, `core/` ; `evidence/v21/docker-deployment-test.log` |
| 4 | Evidence format v2 export + offline verifiers (JS + Python) | V | 100/100 conformance vectors both verifiers (v19 corpus, re-run in v20; v21 CMS conformance 13/13 both verifiers in `evidence/v21/cms-conformance-*.json`); Python self-test re-run in this audit: 15 tests OK (1 skipped) | `src/server/proofspine/export-v2.ts`, `core/verify-core.js`, `verifier/`; `evidence/v21/cms-conformance.log` |
| 5 | Signed Merkle transparency log (RFC 9162-style, inclusion/consistency proofs) | V | 100-vector conformance 100/100 both verifiers; tamper tests green | `core/merkle-log.js`, `src/server/proofspine/transparency-log.ts` |
| 6 | External anchoring of the Merkle log (outside the log itself) | P | No external anchoring beyond the log; v21 live TSA timestamps a tree head locally only. Final report §9 / matrix V18-EVID-002 PARTIAL | `docs/CRYPTOGRAPHY.md` §9; `scripts/tsa-live-verify.mjs` |
| 7 | Native CMS/X.509 TSA verification (no openssl subprocess) | V | 12/12 JS + 4/4 Python TSA-CMS tests; every negative case rejected with exact reason code; CMS conformance 13/13 both verifiers | `core/cms.js`, `src/server/crypto/tsa.ts`; `evidence/v21/cms-conformance-js.json` |
| 8 | Live TSA mint + verify | V | 16/16 (JS + Python + `openssl ts -verify`, CRL OK, revoked-leaf control rejected) — **local openssl TSA, TEST ONLY PKI** | `evidence/v21/tsa-live-verify.json` (note field states this explicitly) |
| 9 | CRL revocation checking for TSA chains (opt-in) | V | 2/2 JS+Python revocation tests; live revoked-leaf control rejected | `core/cms.js`, `src/server/crypto/tsa.ts:142-222`; `tests/unit/tsa-revocation.test.ts` |
| 10 | OCSP revocation checking | Pl | No OCSP client implemented; responder URLs reported with an out-of-band `openssl ocsp` command only | `src/server/crypto/tsa.ts:221-222`; `docs/CRYPTOGRAPHY.md` §9 |
| 11 | Separate key service + SoftHSM2 (keys never in app memory) | V | Key service 5/5 on real SoftHSM2 (tamper rejected, export refused 403, rotation + revocation E2E); SoftHSM 9/9 re-run; deployment test 55/55 with host key service | `src/server/crypto/key-service.ts`; `evidence/v21/tsa-keyservice.log`, `docker-deployment-test.log` |
| 12 | File keystore + production refusal guard | V | Guard throws in production with file backend; deployment test initially blocked by it, then passed once wired | `src/server/crypto/signer.ts:351-376`; `tests/unit/key-service.test.ts` |
| 13 | Release-signature keystore (distinct from matter-event signer) | P | Still file-based by design; NOT covered by the production guard, which bites only at the matter-event signer seam | `src/server/crypto/signer.ts`, `src/server/app.ts:337`; `docs/CRYPTOGRAPHY.md` §9 |
| 14 | Cloud KMS adapter | P | `CloudKmsSigner` + test-only mock KMS server exist and are tested over real HTTP against the mock; **no real KMS ever used; final report §7: "cloud KMS NOT BUILT"** (deployment adapter) | `src/server/crypto/signer.ts`, `mock-kms-server.ts`; `tests/unit/crypto-v19.test.ts` |
| 15 | PKCS#11 CLI provider (`pkcs11-tool`) | V | Exercised via real SoftHSM2 (9/9); named security-lint exception; PIN-on-argv limitation documented | `src/server/crypto/pkcs11-cli-provider.ts`; `scripts/security-lint.mjs:72-86` |
| 16 | TOTP MFA + replay guard + lockout | V | F3 (replay) + F5 (lockout) fixed in v21; 28/28 auth-adversarial regression tests; TOTP envelope checks 15/15 (v20) | `src/server/auth/totp-store.ts`, `totp.ts`; `tests/adversarial/auth-adversarial-v21.test.ts` |
| 17 | TOTP secrets encrypted at rest (KEK envelope) | P | Works when a KEK is configured; legacy plaintext rows persist (never silently rewritten); envelope AAD is a constant, **not bound to owner** — finding C (D4) | `src/server/crypto/envelope.ts: SECRET_AAD="aletheia-secret/v1:totp"`; `src/server/auth/totp-store.ts` |
| 18 | Content envelope encryption (AES-256-GCM, per-item DEK) | P | Mechanism sound (hash-bound AAD, GCM tag, fail-closed decrypt); **plaintext `contents` row still written**, so it adds no at-rest protection for a DB copy; off by default (`ALETHEIA_CONTENT_ENCRYPTION=off`); envelope-only payloads fail closed in the dev snapshot path | `src/server/crypto/envelope.ts:1-27` (scope honesty stated in-file); `src/server/config.ts:160-166` |
| 19 | OIDC login (generic, Keycloak-compatible) | U | Real Keycloak 26.4.7 login 25/25 is **v20 evidence only**; v21 tests use a local mock issuer only; v21 matrix V18-ID-001 NOT RUN | `src/server/auth/oidc.ts`; `evidence/v20/identity-keycloak-reverify.log` |
| 20 | WebAuthn / passkeys | P | Challenge + ES256 + counter enforcement real; **software P-256 only, no hardware ever used**; attestation fmt `none` / `packed`-self only, no MDS; **origin check skipped when `ALETHEIA_WEBAUTHN_ORIGIN` unset** | `src/server/auth/webauthn.ts:1-31`; `evidence/v19/identity-limits.md` |
| 21 | Step-up authentication (<5 min, server-enforced) | P | Enforced on covered routes (pending-change decisions, etc.); **scope gaps OPEN**: finalize, ACL grant, retention/legal-hold changes, TOTP verify/disable need no step-up | `src/server/auth/stepup.ts`; `tests/adversarial/auth-adversarial-v21.test.ts:389-433` (OPEN GAP tests) |
| 22 | Two-person approval for admin/key/policy changes | V | Gate invariant 11,877 ops exercises it; pending-approvals UI; interface-coverage 3/3 | `src/server/domain/pending-changes.ts`, `approvals.ts` |
| 23 | Per-matter ethical walls / ACLs | V | F1 (audit events) + F2 (retention) fixed in v21; ACL routes covered; creator-revoke refused server-side | `src/server/domain/matters.ts:97-98`; `tests/adversarial/auth-adversarial-v21.test.ts:679-715` |
| 24 | Session management | P | **Login does not revoke prior sessions** (OPEN, pinned by test); per-process login rate-limit/lockout only (see row 57) | `src/server/auth/users.ts:83-86,313-435`; `tests/adversarial/auth-adversarial-v21.test.ts:469-485` |
| 25 | Password hashing (scrypt N=2^17) | V | Mutation "sync password comparison always passes" + "short passwords accepted" both killed | `src/server/crypto/passwords.ts`; `evidence/v21/mutation-report.md` |
| 26 | Password-reset flow (UI + routes) | U | Built and covered in v20 (interface-coverage 3/3); **not re-run in v21** (matrix NOT RUN) | `src/server/auth/password-reset.ts`, `web/src/pages/PasswordReset.tsx` |
| 27 | Consent record / revoke | P | Record/revoke + gate re-check real; **revoke has no authorship check** (observed in adversarial test — any holder of `consents.revoke` can revoke any consent) | `src/server/domain/consents.ts:117-160`; `tests/adversarial/auth-adversarial-v21.test.ts:733-751` |
| 28 | Template advisor (deterministic, not AI) | V | Labelled not-AI everywhere; same input → same output; tests green | `src/server/advisor/template-advisor.ts`; `tests/unit/advisor.test.ts` |
| 29 | Anthropic advisor (Claude via Messages API) | U | Code complete with output validation (`checkAdvisorOutput`, fail-closed 502s); **tested only against a local HTTP stub; never exercised against the live API**; sends client name + matter facts to a third party when enabled | `src/server/advisor/anthropic-advisor.ts:1-14`; `tests/unit/advisor.test.ts` |
| 30 | "Brain may improve; Proof Spine must authorize" (advisor cannot authorize) | V | Advisor output is `advisoryOnly`; gate decides only from DB records in a SERIALIZABLE tx; architecture tests forbid other `executions`/`outbox` inserts; strict validation rejects client-asserted approval fields | `src/server/advisor/types.ts`, `src/server/proofspine/execution.ts`, `src/server/http/validate.ts:9-33` |
| 31 | Dispatcher / outbox / leases | V | SKIP LOCKED drill PASSED (0 double-claims, 20 unique claims × 2 rounds); load Phase C exactly 1 permit / 9 deny; halted-receipt semantics mutation-killed | `src/server/proofspine/dispatcher-pg.ts`; `evidence/v21/prodops/lease-drill/`, `load-report-pg.json` |
| 32 | Retention / legal hold / crypto-shredding purge | V | Drill PASSED run 12: hold → purge refused 409; purge destroys content + envelope rows, chains stay valid; app-role purge refused 42501 | `src/server/domain/retention.ts`; `evidence/v21/prodops/retention-drill/`, `prodops.log` |
| 33 | Post-purge full export verifies | P | **Does not verify by design** — verifiers have no "purged" state (ADR 014); pre-purge package verifies, post-purge export does not | `docs/V21_FINAL_REPORT.md` §7; `docs/DECISIONS.md` (ADR 014) |
| 34 | PITR / restore drill | V | PASSED run 13: genuine PITR with WAL archiving, DB destroyed + restored to target time, identical row counts on all 10 tables, chains valid | `evidence/v21/prodops/restore-drill/`, `prodops.log` |
| 35 | Failover drill | V | PASSED run 3, 0 gate decisions lost | `evidence/v21/prodops/failover-drill/`, `prodops.log` |
| 36 | Observability (health/metrics/alerts) | V | Check PASSED run 2: metrics 200 auditor / 403 caseworker, alerts fire, forced failure → 503 + alert; **Alertmanager paging NOT RUN** | `src/server/http/metrics.ts`, `deploy/alerts.yml`; `evidence/v21/prodops/observability/` |
| 37 | Docker image build + deployment test | V | Image `38e24bc61497`, 240 MB, built via `Dockerfile.cell`; deployment test **55/55** via standalone containerd (key service on host, Postgres, full workflow, tamper rejection, SIGTERM, backup+restore) | `evidence/v21/docker-build.log`, `docker-deployment-test.log` |
| 38 | `docker compose up` (compose-managed stack) | U | Compose file validates (`docker compose config` rc=0); **the command itself NEVER RAN** (libnetwork `setns(2)` blocked in the VM). Default stack also depends on the profile-gated `postgres` service — composition on a real host is unproven (D10) | `docker-compose.yml:132-134,156`; `evidence/v21/docker-compose-config.log` |
| 39 | Main `Dockerfile` (not `.cell`) | U | **Never built on a normal host** — only `Dockerfile.cell` was built, and the two differ (npm-cache tarball, user creation, `/data` 0777, `chmod -R a+rX`). Header also carries a **stale SQLite paragraph** (§5) | `Dockerfile:1-29`; `Dockerfile.cell`; `docs/V21_FINAL_REPORT.md` §8 |
| 40 | GitHub production CI (`production-ci.yml`) | U | Validated locally (actionlint 1.7.7 exit 0, yamllint exit 0); **NEVER run on GitHub — no git remote exists** in this tree | `.github/workflows/production-ci.yml:1-24`; `evidence/v21/workflow-actionlint-v21.log` |
| 41 | SBOM + app-dependency audit | V | CycloneDX SBOM 305 components; `npm audit` 0; `osv-scanner` 0 in 156 packages (re-verified 2026-11-24) | `evidence/v21/npm-audit.log`, `osv-scan.json`, `trivy-analysis.md` |
| 42 | Base-image vulnerability state | D | **Trivy 48 CRITICAL/HIGH unresolved**: 1 CRITICAL zlib CVE-2023-45853 (no bookworm fix), 37 Debian HIGH (no bookworm fix), 10 Node HIGH in bundled npm (not app-reachable). Fresh Trivy scan of the final image NOT RUN; 48 carried forward by package-by-package re-verification | `evidence/v21/trivy-analysis.md`, `trivy-carryforward.log`, `trivy-image.json` |
| 43 | Deterministic double build | U | Byte-identical double build is **v20 evidence only**; v21 matrix V18-DEP-004 NOT RUN; newer base digest exists and was deliberately NOT adopted (would invalidate the deployment-tested image) | `evidence/v20/deploy-double-build-diff.txt`; `docs/V21_FINAL_REPORT.md` §7 |
| 44 | Accessibility: axe + keyboard + walkthrough | V | Axe **50 runs, 0 violations** on final build (1280px + 360px, incl. Spanish); keyboard PASS; walkthrough **14/14**; 360px overflow fixed in CSS | `evidence/v21/interface-a11y-v21.log`, `walkthrough/interface-walkthrough-v21.log` |
| 45 | Human screen-reader audit (NVDA/VoiceOver) | Pl | Checklist prepared only (`docs/ACCESSIBILITY_AUDIT_CHECKLIST.md`); no audit run; Tier B | `docs/SECURITY_REVIEW_PACK.md`; `evidence/v20/interface-screen-reader-audit-PLACEHOLDER.md` |
| 46 | Independent penetration test | Pl | Placeholder file only, not a report; Tier B; ZAP baseline also not run (row 48) | `evidence/v20/interface-pen-test-PLACEHOLDER.md`; `docs/PRODUCTION_READINESS.md` |
| 47 | Separate human auth/crypto review | Pl | Review packs complete (scope, threat model, test accounts, sign-off forms); **no sign-off exists**; Tier B | `docs/SECURITY_REVIEW_PACK.md` |
| 48 | ZAP baseline scan | Pl | **NOT RUN** — tool unavailable in the VM; command documented in PRODUCTION_READINESS.md A18 | `docs/PRODUCTION_READINESS.md` (A18) |
| 49 | 20-repeat full-suite run (flakiness) | Pl | **NOT RUN** — script exists (`evidence/v20/testing-repeat-20.sh`), no v21 runs; each run ~3.5 min, 20× ≈ 70 min | `docs/PRODUCTION_READINESS.md` (A11) |
| 50 | Client coverage ≥80% branch | P | web/src **73.0% line / 65.8% branch** (deduped 559/850) vs 80% target; server/shared passes both tools (Node 95.32/85.45, c8 95.58/83.81). Worst web files include `Audit.tsx` (~37.5% line) and `Matter.tsx` (53.4% line, up from 21.7%) | `evidence/v21/client-coverage-branch-summary.json`, `coverage-summary.md` |
| 51 | `aletheia verify-chains` CLI (operator check after restore) | D | **Ignores attestations**: recomputes unkeyed hashes only; a fully recomputed tampered chain with NO attestations passes. Characterisation test asserts the vulnerable outcome ("KNOWN OPEN GAP") | `src/server/cli.ts:242-258` (calls `verifyChain` only); `tests/adversarial/crypto-adversarial-v21.test.ts:1069-1095` |
| 52 | Revocation-list binding (manifest commits to list / freshness) | D | **HIGH — KNOWN OPEN VULN**: manifest does not commit to the revocation list; a stale genuinely-signed empty list downgrades a revoked key back to valid in **both** verifiers. Test asserts the vulnerable outcome | `core/verify-core.js:477-498`, `verifier/python/aletheia_verify.py:1836-1853`; `tests/adversarial/crypto-adversarial-v21.test.ts:593-620` |
| 53 | Web client (React, all pages) | P | Walkthrough 14/14 + axe 0 violations; but **admin e2e `tests/e2e/v21-client-admin.e2e.mjs` NOT green** — fails at the final voluntary-password-change sign-in; sections I (Verify) and J (Audit) never reached | `web/src/`; `docs/V21_FINAL_REPORT.md` §7; `tests/e2e/v21-client-admin.e2e.mjs` |
| 54 | i18n (English/Spanish) | V | Parity 2/2 re-run in v21; live Spanish browser pass clean (no English leaks); **deep pages still English** (documented) | `web/src/i18n.tsx`, `messages.ts`; `evidence/v21/interface-targeted-tests-v21.log` |
| 55 | Mail / SMTP delivery | U | Real Mailpit delivery verified in **v19**; SMTP transport + TLS flag exist; **not re-run in v21** (matrix V18-OPS-007 NOT RUN); no TLS-SMTP test | `src/server/mail/`; `docker-compose.yml` (mailpit profile) |
| 56 | Webhook transport HMAC (shared-secret) | V | HMAC-SHA256 present and fail-closed tested; correctly scoped — authenticates this server to **one** receiver; third parties cannot verify it, by design; evidence uses Ed25519, not HMAC | `src/server/transports/transports.ts`; `docs/CRYPTOGRAPHY.md` §1; `tests/integration/fail-closed.test.ts` |
| 57 | Rate limiting | P | Per-process login failure counting + account lockout real; **not distributed** — per-process only, no shared limiter | `src/server/auth/users.ts:83-86`; `docs/GAP_ANALYSIS.md` (matrix V18-OPS-009 NOT RUN) |
| 58 | Backup CLI (`aletheia backup`) | P | SQLite `VACUUM INTO` branch deleted with the cutover; command now **fails closed** with exact `pg_dump` instructions instead of silently backing up nothing. Deliberate and documented — but there is no in-app Postgres backup path | `src/server/cli.ts:259-276`; `docs/runbooks/restore.md` |
| 59 | `seed-demo` (synthetic demo data) | P | Works as designed for demos (synthetic-flagged, labelled in UI + exports); **no production guard found** in the branch as read; demo passwords printed to stdout, `passwordChangeRequired: false` | `src/server/cli.ts:193-236` |
| 60 | Zero-knowledge proofs / blockchain / formal verification | X | **Correctly absent.** v16 ZK modules removed (see `docs/MATH_MODULE_DISPOSITIONS.md`); no v17+ code or doc claims ZK, differential privacy, formal verification, or sheaf/category theory; architecture test enforces absence | `tests/integration/architecture.test.ts:100`; `docs/CRYPTOGRAPHY.md` §2 |
| 61 | "Immutable" / append-only records (policy versions, action revisions, chains) | V | DB triggers enforce append-only; **scoped honestly**: docs state a hash chain alone is not a boundary against the DB operator — tamper-evidence to outsiders comes from signed chain heads, not from "immutability" | `docs/CRYPTOGRAPHY.md` §3; `src/server/domain/policies.ts`, `actions.ts` |
| 62 | "Trustless" verification | X | **No such claim.** Verification requires out-of-band trusted-keys distribution; the server's `/api/keys/trusted` endpoint is documented as a convenience, not a trust anchor; a host compromise can still sign apparently-valid evidence | `docs/CRYPTOGRAPHY.md` §§4,6; `docs/KNOWN_LIMITATIONS.md` |
| 63 | SQLite test-only store (`SqliteStore`) | V | As a **test harness** it is implemented and exercised (full suite green in SQLite mode for non-gate tests); production has no SQLite path. The risk is divergence, not the store itself (D28) | `src/server/db/store.ts:23-39`, `src/server/app.ts:56-61` |
| 64 | Migration tool (SQLite → Postgres) | V | **41 tables hash-verified, ok=true; idempotent re-run ok; dry-run ok** on the final tree | `scripts/migrate-sqlite-to-postgres.mjs`; `evidence/v21/sqlite-to-pg*.json` |
| 65 | Postgres migrations 001–010 + separate DB roles | V | `postgres-check.mjs` rc=0, ok=true on a fresh cluster (9 migrations 001–010, all 3 roles, SERIALIZABLE gate committed); app-role UPDATE/DELETE on append-only tables refused 42501 | `migrations/pg/`; `evidence/v21/postgres-check.json` |
| 66 | HTTP request validation | V | Strict per-route schemas; unknown fields rejected; client-asserted authorization fields (`humanApprovalValid`, `approved`, `roles`, `decision`, …) get their own error code; body limits enforced | `src/server/http/validate.ts`, `router.ts`; `tests/integration/security.test.ts` |
| 67 | CSRF / session cookies / HSTS / CSP | V | CSRF tokens enforced on mutating calls (cross-session token rejected); Secure cookies + HSTS when configured; CSP header set; WebKit CSP console gate flaked once in v20 with 2 clean re-runs (not re-proven in v21 — multibrowser NOT RUN in v21) | `src/server/http/server.ts:26-38`, `web/src/api.ts`; `tests/adversarial/auth-adversarial-v21.test.ts:433-498` |
| 68 | File-transport delivery | V | Deployment test covers file transport end to end (matter → release → delivery → export); DELIVERED receipt means file written (documented, not overstated) | `src/server/transports/transports.ts`; `evidence/v21/docker-deployment-test.log` |
| 69 | Test doubles standing in for external services | S | Mock OIDC issuer, mock KMS server, Anthropic HTTP stub, local openssl test TSA, in-memory SoftHSM test backend — each labelled test-only in code/docs; each substitutes for a real external service that v21 did **not** exercise (Keycloak, real KMS, live Anthropic, production TSA) | See §1.3; `src/server/crypto/mock-kms-server.ts`, `src/server/auth/oidc.ts:13`, `src/server/advisor/anthropic-advisor.ts:1-14` |
| 70 | Key rotation + revocation (keystore) | V | Rotation destroys the retired private key (mutation-killed); revocation rejects every signature the key ever made; no active key → fail closed | `src/server/crypto/keystore.ts`; `evidence/v21/mutation-report.md` |
| 71 | Gate attestations signed inside the SERIALIZABLE gate transaction | P | Works (deployment test 55/55); documented residual (ADR 020) — attestation signing inside the tx is a known wart, not a proven defect | `src/server/db/pg-gate.ts`; `docs/V21_FINAL_REPORT.md` §7 |
| 72 | Key-service signer cache | P | Cached per URL\|keyId\|token-hash; rotation mid-process uses the cached signer until restart (documented quirk) | `docs/V21_FINAL_REPORT.md` §7 |
| 73 | `installDefaultPolicyAsync` policy-version quirk | P | Creates MAX+1 version, activates v1 (ADR 012 quirk preserved, documented) | `docs/V21_FINAL_REPORT.md` §7 |
| 74 | Auditor job metadata vs ethical walls | P | Final report §7 lists as open: "auditor job metadata lists walled matters' `matter_id`/timing". Traced only to the query shape — `listJobs` selects `matter_id, action_id, …` (`jobs.ts:218-224`); whether the route filters by wall was **not verified in this audit** | `src/server/proofspine/jobs.ts:218`; `docs/V21_FINAL_REPORT.md` §7 |
| 75 | OIDC token omitting `email_verified` | D | Only an **explicit `false`** is rejected (`oidc.ts:273`); a token that **omits** the claim entirely is accepted and can link/JIT-provision. F4 fixed only the explicit-false case | `src/server/auth/oidc.ts:273-290`; `docs/V21_FINAL_REPORT.md` §7 |
| 76 | Consent-revoke authorship | P | No check that the revoker is the granter/owner (contrast: approval-revoke is restricted to the deciding reviewer). Pinned as observed behaviour in the adversarial suite | `src/server/domain/consents.ts:117-160`; `tests/adversarial/auth-adversarial-v21.test.ts:733` |
| 77 | V21 evidence matrix currency | D | Matrix file claims regeneration with `--check` clean, yet its "Full-suite runs" section still cites the **325-test baseline** (`baseline-node-coverage.log`), not the final **536-test** run; **41 of 67 rows read NOT RUN** because the matrix is slice-scoped, not because the work is undone. The headline "16 DONE / 10 PARTIAL / 41 NOT RUN" understates v21 and must not be quoted without that caveat | `docs/V21_EVIDENCE_MATRIX.md` (header + row counts verified by parsing: 67 rows = 16 DONE / 10 PARTIAL / 41 NOT RUN); `evidence/v21/full-suite-final-pg.log` |

### 2.1 Classification counts (from the table above — recountable)

| Class | Count |
|---|---|
| Implemented and verified | **35** |
| Implemented but unverified (in v21) | **8** |
| Partially implemented | **20** |
| Simulated | **1** |
| Placeholder | **0** |
| Planned | **6** |
| Defective | **5** |
| Unsupported claim | **2** |
| **Total** | **77** |

Notes on the counts: "Placeholder" is 0 because the only placeholder artefacts
(pen-test and screen-reader placeholder files) are counted under their Planned
rows (46, 45), not double-counted. "Unsupported claim" (2) counts capabilities
the tree correctly does **not** claim — ZK/blockchain/formal verification and
"trustless" — verified absent by code + architecture test, so they are not
live misrepresentations. The honest headline is: **35/77 fully verified,
20 partial, 5 defective, 6 planned, 8 not re-verified in v21**.

## 3. Dependency / execution model — the picture for v22

- **The production spine is real and narrow:** HTTP → strict validation →
  Postgres (`Store`) → PG gate (SERIALIZABLE, signed attestations via the key
  service) → dispatcher → file/webhook transport → offline verifiers. The
  "Brain" (advisors) sits strictly outside authorisation: it can only write
  `advisoryOnly` recommendations; the gate re-reads authorisation from the DB
  at execution time. That separation is verified, not aspirational (row 30).
- **There are two execution worlds and only one is production:** the `-pg`
  modules (production) and the SQLite-backed dev/test path (`SqliteStore`,
  `snapshot.ts` plaintext-only, dispatcher store loop). Tests mostly exercise
  the second world for non-gate code. Any v22 change that is "proven" only by
  the SQLite-mode suite has not proven the production path.
- **Four external dependencies are simulated in tests and unproven live:**
  Keycloak (mock issuer in v21), cloud KMS (mock server), Anthropic (HTTP
  stub), production TSA (local openssl only). The key service / SoftHSM2 is
  the exception — it was proven against real hardware-backed-equivalent
  (SoftHSM2 token) and in the deployment test.
- **The deployment story is the weakest verified link:** the image was built
  and deployment-tested through containerd, but `docker compose up`, the main
  `Dockerfile`, the systemd unit, the Caddy example, and GitHub CI have all
  **never run**. The compose file is validated syntax only.
- **Documentation is the second-weakest link:** at least five files carry
  v19/v20-era statements that contradict the v21 cutover (§5, D12/D23).

## 4. What the hunt specifically found

### 4.1 Unsupported crypto claims — none live, two correctly absent

- No zero-knowledge, blockchain, formal-verification, or "trustless" claim
  exists in current code or docs (rows 60, 62). The v16 ZK modules were
  removed; `docs/CRYPTOGRAPHY.md` §2 and `MATH_MODULE_DISPOSITIONS.md`
  disclaim them explicitly; `tests/integration/architecture.test.ts:100`
  enforces their absence.
- "Immutable" is used only for append-only DB records (policy versions,
  action revisions, chains) and is scoped honestly: `CRYPTOGRAPHY.md` §3
  states a hash chain alone is **not** a boundary against the DB operator;
  tamper-evidence to outsiders comes from signed chain heads.
- Shared-secret-only verification: the **only** shared-secret mechanism is
  webhook HMAC, correctly scoped to receiver authentication; evidence that
  third parties must check uses Ed25519 (row 56). No evidence claim rests on
  a shared secret.

### 4.2 Mock-substituting tests (row 69)

Mock OIDC issuer (identity tests), mock KMS server (crypto tests), Anthropic
HTTP stub (advisor tests), local openssl TSA test PKI (TSA tests), in-memory
SoftHSM test backend (unit tests). Each is labelled test-only. The risk is
not the mocks themselves — it is that four of the five stand in for services
v21 never exercised live (Keycloak, real KMS, live Anthropic, production TSA).
The SoftHSM test backend is **not** a live risk: v21 evidence used a real
SoftHSM2 token.

### 4.3 Dead code / broken imports / hardcoded success

- Dead code: no dead production module was proven by import tracing; the
  open item is the **unre-run knip triage** — 26 truly-dead exports from v20
  have unknown status in v21 (D18).
- Broken imports: none found by inspection; build passed strict `tsc` in v21
  — but **not re-runnable in this audit** (no node), so this is NOT RUN here.
- Hardcoded success in `web/`: **none found**. `web/src/api.ts` hits the real
  server for every call and surfaces real gate DENYs.

### 4.4 Missing validation / authz bypass paths

- Validation is a strength: strict schemas, unknown-field rejection, and a
  dedicated error code for client-asserted authorisation fields (row 66).
  No authz bypass path was found by code reading; the adversarial suite's
  role/permission tests assert the fixed behaviour (F1/F2 fixed in v21).
- The remaining authz holes are **scope gaps, not bypasses**: step-up not
  required on some protected changes (D5), sessions not revoked on login
  (D6), OIDC omitted-`email_verified` accepted (D7), consent-revoke authorship
  unchecked (D8), auditor job metadata (D21, partially traced).

### 4.5 Secret exposure — verified clean in this tree

- `grep -r "BEGIN.*PRIVATE KEY"` across the whole tree: **0 hits**.
- `.pem` files present: **7**, all under `tests/fixtures/tsa/`, all public
  certificates (`-----BEGIN CERTIFICATE-----`, six files) or a public
  certificate text dump (`tsa-expired-cert.pem`, starts `Certificate:`).
  No private key material. `.gitignore` excludes `*.pem` and `keys/` with an
  explicit exception for the TSA fixtures.
- The 4 drill private keys flagged before this audit are **confirmed removed**:
  `evidence/v21/prodops/{restore,failover,lease,retention}-drill/keys/private/`
  (and `retention-drill/keys-pg/private/`) exist as directories but contain
  **0 files** each. The accompanying `keyset.json` / `trusted-keys.json`
  files contain public keys only (checked: `ed25519:` ids, base64url public
  keys, fingerprints, statuses — no secrets).
- No API keys / tokens / `sk-ant-` / `AKIA` patterns in `src/`, `scripts/`,
  `web/`, `core/`, `verifier/`, `docker-compose.yml`, or `.env.example`
  (grep, values not reproduced here). `docker-compose.yml` and `.env.example`
  carry **documented dev-only placeholder defaults** (`change-me`) with
  header warnings to set real values from a secret store; the header itself
  says so (`docker-compose.yml:83-84`). Those placeholders are a
  footgun for a careless `up`, not a leak — but v22 should fail closed on
  `change-me` in any non-dev compose path (D10).
- One hygiene note: `seed-demo` prints demo passwords to stdout by design
  (D15); that is acceptable for a demo command only if it can never run
  against production data — currently unenforced.

## 5. Deficiency register (ranked by severity / exploitability / architectural significance / deployability impact)

| # | Deficiency | Sev | Class | Evidence |
|---|---|---|---|---|
| D1 | **Revocation-list stale downgrade (HIGH).** Manifest does not commit to the revocation list; a stale genuinely-signed empty list re-validates a revoked key in both verifiers. Test asserts the vulnerable outcome. | HIGH | Defective (row 52) | `tests/adversarial/crypto-adversarial-v21.test.ts:593-620`; `core/verify-core.js:477-498` |
| D2 | **`verify-chains` ignores attestations (HIGH for the restore workflow).** Recomputed tampered chain with no attestations passes the operator's post-restore check. Test asserts the gap. | HIGH | Defective (row 51) | `src/server/cli.ts:242-258`; `tests/adversarial/crypto-adversarial-v21.test.ts:1069-1095` |
| D3 | **Trivy 48 CRITICAL/HIGH unresolved** (1 CRITICAL zlib CVE-2023-45853, no bookworm fix; 37 Debian HIGH, no fix; 10 bundled-npm HIGH, not app-reachable). Fresh scan of final image NOT RUN. | HIGH | Defective (row 42) | `evidence/v21/trivy-analysis.md`, `trivy-carryforward.log` |
| D4 | **TOTP envelope not bound to owner (MED).** Constant AAD; copying Alice's `secret_envelope` into Bob's row lets Alice's secret mint Bob's codes without the KEK. Test asserts the swap succeeds. | MED | Partial (row 17) | `src/server/crypto/envelope.ts` (`SECRET_AAD`); `tests/adversarial/crypto-adversarial-v21.test.ts:1122-1165` |
| D5 | **Step-up scope gaps (MED).** Stale sessions can finalize matters, grant ACL access, change retention/legal holds, and verify/disable TOTP without step-up. Pinned by OPEN GAP tests. | MED | Partial (row 21) | `tests/adversarial/auth-adversarial-v21.test.ts:389-433,583-601` |
| D6 | **Login does not revoke prior sessions (MED).** A stolen session survives a legitimate re-login. Pinned by OPEN test. | MED | Partial (row 24) | `tests/adversarial/auth-adversarial-v21.test.ts:469-485` |
| D7 | **OIDC token omitting `email_verified` accepted (MED).** Only explicit `false` is rejected; omission links/JIT-provisions. F4 fixed only the explicit case. | MED | Defective (row 75) | `src/server/auth/oidc.ts:273`; `docs/V21_FINAL_REPORT.md` §7 |
| D8 | **Consent revoke has no authorship check (MED/LOW).** Any `consents.revoke` holder can revoke any consent. | MED | Partial (rows 27, 76) | `src/server/domain/consents.ts:117-160`; `tests/adversarial/auth-adversarial-v21.test.ts:733` |
| D9 | **Client coverage 65.8% branch vs 80% target** (73.0% line; ~427 more covered branch paths needed per final report). Admin e2e also red (D11). | MED | Partial (row 50) | `evidence/v21/client-coverage-branch-summary.json` |
| D10 | **Compose stack never ran; main Dockerfile never built.** `docker compose up` NOT RUN (setns blocked); `Dockerfile` (not `.cell`) unbuilt on a normal host; `aletheia` depends on profile-gated `postgres` service; `change-me` placeholder secrets in compose defaults. | HIGH (deployability) | Unverified (rows 38, 39) | `docker-compose.yml:108-115,132-134,156`; `Dockerfile:1-29`; `docs/V21_FINAL_REPORT.md` §8 |
| D11 | **Admin e2e NOT green.** `v21-client-admin.e2e.mjs` fails at final voluntary-password-change sign-in; Verify + Audit sections never reached. Walkthrough 14/14 passing does not cover this path. | MED | Partial (row 53) | `docs/V21_FINAL_REPORT.md` §7; `tests/e2e/v21-client-admin.e2e.mjs` |
| D12 | **Evidence matrix stale + slice-scoped (docs integrity).** Cites 325-test baseline, not the final 536-test run; 41/67 rows NOT RUN; headline "16/10/41" understates v21. The matrix is CI-generated with `--check` clean, so the staleness is in the generator's row table / cited files, not a hand edit. | MED | Defective (row 77) | `docs/V21_EVIDENCE_MATRIX.md` vs `evidence/v21/full-suite-final-pg.log` |
| D13 | **Envelope encryption is defence-in-depth only.** Plaintext `contents` row still written; encryption off by default; envelope-only payloads fail closed in the dev snapshot path (production path is envelope-aware, dev path is not — a path split, not just a flag). | MED | Partial (row 18) | `src/server/crypto/envelope.ts:1-27`; `src/server/proofspine/snapshot.ts:22-25` |
| D14 | **Key-service residuals.** Gate attestations signed inside the SERIALIZABLE tx (ADR 020); signer cache survives rotation until restart; release-signature keystore still file-based and outside the production guard. | MED/LOW | Partial (rows 13, 71, 72) | `docs/V21_FINAL_REPORT.md` §7 |
| D15 | **`seed-demo` has no production guard.** Creates users with printed passwords and `passwordChangeRequired: false` against whatever Postgres URL is configured. | MED | Partial (row 59) | `src/server/cli.ts:193-236` |
| D16 | **Production crypto dependencies unproven.** No production TSA token ever fetched; OCSP not implemented; cloud KMS adapter not built (mock only). Each is honestly documented, but each is a live claim gap for a public reference implementation. | MED | Planned/Partial (rows 10, 14) | `docs/CRYPTOGRAPHY.md` §§8–9; `evidence/v21/tsa-live-verify.json` note |
| D17 | **Rate limiting is per-process only.** No distributed limiter; multi-instance deployments do not share failure counts. | LOW/MED | Partial (row 57) | `src/server/auth/users.ts:83-86` |
| D18 | **Dead-code / boundary lint not re-run in v21.** No knip/depcruise evidence under `evidence/v21/`; v20 triage's 26 truly-dead exports have unknown status. | LOW | Unverified | `evidence/v20/quality-dead-code-triage.txt`; matrix V18-QUALITY-003 NOT RUN |
| D19 | **WebAuthn is a skeleton in production terms.** Software P-256 only, no hardware ever used; attestation fmt `none`/`packed`-self only; origin check skipped when env unset. | MED/LOW | Partial (row 20) | `src/server/auth/webauthn.ts:1-31` |
| D20 | **Flakiness + external scanning never run.** 20-repeat NOT RUN; ZAP NOT RUN; GitHub CI never run; no soak test; Alertmanager paging NOT RUN; deterministic double build not re-run in v21. | MED (deployability) | Planned/Unverified (rows 40, 43, 48, 49) | `docs/PRODUCTION_READINESS.md` A11/A18; `evidence/v20/testing-repeat-20.sh` |
| D21 | **Auditor job metadata vs ethical walls (reported, partially traced).** Final report lists walled `matter_id`/timing visible to auditors; traced only to the unfiltered `listJobs` query shape; route-level filtering not verified in this audit. | LOW/MED | Partial (row 74) | `src/server/proofspine/jobs.ts:218-224`; `docs/V21_FINAL_REPORT.md` §7 |
| D22 | **Quirks preserved without a fix plan.** `installDefaultPolicyAsync` MAX+1 version quirk (ADR 012); post-purge full export does not verify by design (ADR 014). | LOW | Partial (rows 33, 73) | `docs/V21_FINAL_REPORT.md` §7 |
| D23 | **Stale v19/v20-era statements contradict the cutover.** `Dockerfile:27-29` ("default database is SQLite… gate still runs on SQLite"); `docs/DEPLOYMENT.md:108`; `docs/ASVS_MAPPING.md:68` (key-service cutover "NOT DONE", citing ADR 009); `docs/DECISIONS.md:38,44` (ADR 009, historical but cited as current by ASVS); `.env.example` (SQLite `aletheia.db`, `ALETHEIA_DB_PATH`). A reviewer reading any one of these alone would conclude the gate runs on SQLite. | MED (docs) | — (see rows 39, 77) | Grep hits listed; `docs/ASVS_MAPPING.md:68,120` |
| D24 | **No in-app Postgres backup path.** `aletheia backup` fails closed with `pg_dump` instructions by design; backup therefore depends entirely on operator runbooks (which exist but were exercised only in drills). | LOW | Partial (row 58) | `src/server/cli.ts:259-276`; `docs/runbooks/restore.md` |
| D25 | **Anthropic advisor never live-tested; sends PII to a third party.** Opt-in only, but the live contract (real API shape, error modes, output validation against real model output) is unproven. | LOW/MED | Unverified (row 29) | `src/server/advisor/anthropic-advisor.ts:1-14` |
| D26 | **i18n is shell-deep.** Deep pages still English; Spanish templates only. | LOW | Verified w/ limit (row 54) | `README.md`; `web/src/i18n.tsx` |
| D27 | **Multibrowser not re-proven in v21.** Chromium/Firefox/WebKit 14/14 is v20 evidence; v21 matrix V18-UI-002 NOT RUN. WebKit CSP console gate flaked once in v20 (2 clean re-runs) — root cause undetermined then, unrevisited now. | LOW | Unverified | `docs/V21_EVIDENCE_MATRIX.md` V18-UI-002; `README.md` |
| D28 | **Test/production backend divergence.** 5 tests deliberately in SQLite mode; most auth-adversarial tests in SQLite mode; e2e harness builds SQLite directly. Green in SQLite mode does not prove the PG path for those tests. | MED (method) | Verified harness (row 63) | `src/server/app.ts:56-61`; `tests/adversarial/auth-adversarial-v21.test.ts` header; `tests/helpers/harness.ts` |
| D29 | **OIDC/Keycloak + password-reset + Mailpit not re-run in v21.** Each is v19/v20 evidence carried forward silently by the matrix's NOT RUN rows — the code is present, the v21 proof is absent. | LOW/MED | Unverified (rows 19, 26, 55) | Matrix V18-ID-001, V18-OPS-007 |
| D30 | **Evidence-file provenance wrinkles.** `full-suite-final-pg.log` and `build-final.log` headers still read `aletheia-proofos@20.0.0` (version bump to 21.0.0 landed after the final runs); `gate-invariant-pg.json` carries a stale v20 parenthetical ("HTTP invariant on Postgres is blocked on domain dual-write"). Neither changes the results, but both weaken provenance for a public reference implementation. | LOW | — | `evidence/v21/full-suite-final-pg.log:1-8`; `evidence/v21/gate-invariant-pg.json` (`backend` field) |
| D32 | **`dispatcher-pg.ts` dropped the `beforeSend` test seam.** `Dispatcher.runOnce()` delegates to `runPgOutbox()` when the PG gate is attached, and `runPgOutbox` never received the dispatcher's hooks, so crash simulation silently did nothing and the send succeeded. Fixed in the ADR 020 slice: `runPgOutbox` / `processPgOutbox` now take an optional `hooks` argument (same shape as the SQLite path) and `runOnce` passes `this.hooks` through; default is `{}` — no production behaviour change. Surfaced during the ADR 020 full-suite PG conversion; recorded here 2026-11-29 when ADR 020 was split (the defect text was previously in ADR 020's addendum). | MED | Fixed in v21 | `docs/DECISIONS.md` ADR 027 (split out of ADR 020) |
| D33 | **Execute gate returned 500 for a contended database.** `executeProtectedActionPg` runs on `PostgresDatabase` directly, so a lock timeout (55P03) bypassed the store's `wrapUnavailable` mapping. Fixed in the ADR 020 slice: new shared helper `isDatabaseUnavailableError` in `src/server/util.ts` (used by the store and the adapter); `PostgresDatabase.query()` and `transaction()` now map connection-loss / lock-timeout / closed-pool errors to `DATABASE_UNAVAILABLE` (503). A lock timeout is the Postgres equivalent of `SQLITE_BUSY`: it fails closed and is NOT retried (ADR 010 covers 40001/40P01/23505 only). Surfaced during the ADR 020 full-suite PG conversion; recorded here 2026-11-29 when ADR 020 was split. | MED | Fixed in v21 | `docs/DECISIONS.md` ADR 027 (split out of ADR 020); `src/server/util.ts` |
| D34 | **`migrations/pg/003_identity_v19.sql` mistranscribed the pending-change status guard.** It allowed `pending -> approved/rejected/expired` and `approved -> applied` but NOT `pending -> applied`, while the SQLite guard and `decidePendingChangeAsync` (approve + apply in one UPDATE) allow it — every two-person approval 500'd in Postgres. Fixed by new migration `migrations/pg/010_v21_pending_change_applied.sql` (`CREATE OR REPLACE FUNCTION pending_changes_status_guard`), restoring the SQLite transition set; the 003 file itself is untouched (checksum guard) and the SQLite migration needed no change. Surfaced during the ADR 020 full-suite PG conversion; recorded here 2026-11-29 when ADR 020 was split. | HIGH | Fixed in v21 | `migrations/pg/010_v21_pending_change_applied.sql`; `docs/DECISIONS.md` ADR 027 (split out of ADR 020) |

### 5.1 What is NOT a deficiency (checked and cleared)

- No live ZK/blockchain/formal-verification/"trustless" misrepresentation.
- No private keys, API keys, or tokens committed in this tree (0 `BEGIN.*PRIVATE KEY`
  hits; 4 drill private keys confirmed removed — empty `keys/private/` dirs).
- No hardcoded success responses in `web/src`; no mock of the authorisation
  code in the adversarial suites (only the OIDC issuer is mocked, and it is
  labelled as such).
- No authz bypass path found in code reading; validation is strict.
- The 536-test / 55-mutant / 55-deployment-check headline numbers are backed
  by readable evidence files in this tree (with the D30 header caveat).

## 6. Release blockers (v22 must close these before any production- or pilot-ready claim)

**Carried from v21 Tier A (still open):**
- **B1.** Trivy 48 CRITICAL/HIGH unresolved + fresh scan of the rebuilt image
  (D3); `docker compose up` actually run on a real host (D10); main
  `Dockerfile` built on a normal host (D10).
- **B2.** Client coverage ≥80% branch — 65.8% → 80% (D9); admin e2e green (D11).
- **B3.** 20-repeat suite run green (D20); ZAP baseline run (D20).
- **B4.** Human Tier B gates: independent pen test, human screen-reader audit,
  separate human auth/crypto review (rows 45–47).

**Added by this audit (must join the blocker list — these are live defects, not gaps):**
- **B5.** Fix the three characterised crypto findings and flip their tests to
  expect rejection: revocation-list binding/freshness (D1, HIGH), `verify-chains`
  attestation + signed-head anchoring (D2, HIGH), TOTP envelope owner binding
  (D4, MED). Until then the offline verifiers and the operator's restore check
  accept forgeries the docs say they reject.
- **B6.** Close the auth scope gaps: step-up on finalize/ACL/retention/legal-hold/
  TOTP disable (D5), revoke prior sessions on login (D6), reject OIDC tokens
  omitting `email_verified` (D7), authorship check on consent revoke (D8).
- **B7.** Regenerate the evidence matrix from the **final** v22 tree and fix the
  generator so slice-scoped NOT RUN rows cannot masquerade as the project state
  (D12); purge stale SQLite-era statements from `Dockerfile`, `DEPLOYMENT.md`,
  `ASVS_MAPPING.md`, `DECISIONS.md` citations, and `.env.example` (D23).
- **B8.** Re-verify in v22 scope what v21 left as v20 evidence: real Keycloak
  login, multibrowser e2e, deterministic double build, knip/depcruise,
  password-reset, Mailpit/TLS-SMTP (D18, D27, D29) — or explicitly downgrade
  those claims to "v20 evidence, not re-verified".

**Not blockers, but must be decided explicitly (not silently carried):**
production TSA token + OCSP position (D16); envelope-plaintext cutover vs
documented defence-in-depth (D13); `seed-demo` production guard (D15);
distributed rate limiting (D17); post-purge export "purged" state (D22).

## 7. What v22 must fix first (ordered)

1. **Crypto correctness (D1, D2, D4).** Bind the revocation list into the
   manifest (hash/issuedAt/entries) with a freshness rule in **both**
   verifiers; make `verify-chains` check stored attestations against trusted
   keys and anchor the head to a signed manifest/ledger record; bind the TOTP
   envelope AAD to its owner (`…:totp:<userId>`). Flip the three
   characterisation tests to expect rejection. These are the only HIGHs that
   are defects in shipped verification logic rather than environment gaps.
2. **Auth scope (D5–D8).** Extend `requireStepUpAsync` to finalize, ACL,
   retention/legal-hold, and TOTP disable; revoke prior sessions on login;
   treat a missing `email_verified` as unverified; add consent-revoke
   authorship. Each already has a pinning test to flip.
3. **Deployability truth (D3, D10, B1).** Upgrade the base image past the
   unfixable bookworm findings (or document a pinned exception with a
   compensating control — not silence); run `docker compose up` and build the
   main `Dockerfile` on a normal host; resolve the profile-gated `postgres`
   dependency; fail closed on `change-me` defaults outside dev.
4. **Evidence hygiene (D12, D23, D30).** Regenerate the matrix from the final
   tree; delete or correct every stale SQLite-era statement; record the
   package version **before** the final runs so log headers match the release.
5. **Client proof (D9, D11).** Close the branch-coverage gap (worst files:
   `Audit.tsx`, `Matter.tsx`) and get the admin e2e green through the
   password-change sign-in, so Verify + Audit sections are actually exercised.
6. **Re-verification sweep (D18, D27, D29, B8).** Re-run Keycloak, multibrowser,
   double build, knip/depcruise, password-reset, and Mailpit in v22 scope;
   run the 20-repeat and ZAP (B3); then, and only then, re-open the Tier A
   verdict. Tier B human gates remain the final bar before real client data.

## 8. Anything that changes the v22 plan

1. **A capability claimed in v21 is actually simulated — four of them.**
   OIDC (mock issuer in v21 tests), cloud KMS (mock server), Anthropic advisor
   (HTTP stub), and production TSA (local openssl test PKI) are all
   test-double-proven only. The v22 plan must schedule **live** proofs for
   each (real Keycloak, real KMS or an explicit "not built" decision,
   live Anthropic contract test, real production TSA token) — or downgrade the
   claims. The key service is the counterexample: it was proven live against
   SoftHSM2 and in the deployment test.
2. **The v21 evidence matrix understates v21.** Its "16 DONE / 10 PARTIAL /
   41 NOT RUN" headline is an artefact of slice-scoping, and its full-suite
   section cites the 325-test baseline instead of the final 536-test run.
   v22 must not carry those counts forward as the baseline; the matrix
   generator needs a final-tree regeneration step, and the audit baseline for
   v22 is this document plus the final-run evidence files, not the matrix
   headline.
3. **Two "open findings" are live vulnerabilities with tests asserting the
   vulnerable outcome** (D1, D2), plus a third (D4). They are not gaps or
   TODOs — the verifiers and the restore check currently accept what they
   must reject. v22's first milestone should be flipping those three tests.
4. **The Dockerfile contradicts the cutover.** Anyone deploying from the
   `Dockerfile` header alone would conclude the gate runs on SQLite. The
   docs-staleness purge (D23) is a first-week task, not polish.
5. **The test suite's centre of gravity is the wrong backend for gate-adjacent
   code.** Most auth-adversarial tests and 5 suite tests run in SQLite mode,
   and the e2e harness builds SQLite directly. v22 should move the
   adversarial and e2e suites to Postgres mode (or mark SQLite-mode results
   as non-production evidence) so green means production-green.
6. **No new grand claims were found to retract** — ZK/blockchain/formal/
   "trustless" are correctly absent, webhook HMAC is correctly scoped, and
   "immutable" is honestly scoped. v22 does not need a claims retraction; it
   needs the fixes in §7 and the re-verification sweep in §6 (B8).

## 9. Method notes / limitations of this audit

- No build, test suite, container, database, or scan was re-executed here
  (no node / docker / psql in this shell) except the Python verifier
  self-test (§0.2). All "verified" classifications inherit v21's executed
  evidence as cited; where that evidence is itself stale or slice-scoped,
  the classification says so (rows 19, 26, 29, 38–40, 43, 55; D12, D29).
- Import tracing was by grep over `src/`, `tests/`, `scripts/`; no
  dependency-cruiser or knip run was possible here.
- The auditor job-metadata finding (D21) is reported from the v21 final
  report and only partially traced; it needs a route-level check in v22.
- Secret scanning was by filename + content-pattern grep (values not
  reproduced); it is not a substitute for a secret scanner run (e.g.
  gitleaks/trufflehog) in v22 CI.
- This audit modified **no** source file. The only files written are this
  document and the progress log (not in this repo).
