# V19 requirements-to-evidence matrix (Workstream 5: Interface / Ops / Docs)

Maps the v18 gap IDs in `docs/GAP_ANALYSIS.md` that this workstream owned, plus the
new v19 IDs it introduced, to the test or evidence file that proves the claim. Status
words mean: **DONE** — implemented and verified by the cited run; **PARTIAL** — implemented
with a stated limit, or verified only in part; **NOT RUN** — unverified, even if code
exists. Nothing in this file claims a human pen test, a human screen-reader audit, or
human review: all three remain NOT RUN (see `docs/KNOWN_LIMITATIONS.md`).

Other v19 streams (identity, evidence/crypto, build/quality) own their own IDs and
evidence; their rows are marked as such and are not claimed here.

## Interface (V18-UI)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| V18-UI-001 | WCAG 2.2 AA: axe, keyboard, screen reader | PARTIAL — automated axe (WCAG 2.2 AA tags) 0 violations on login, matters list (1280px and 360px) and admin users tab; keyboard tab order reaches all controls with a visible focus outline; 0px horizontal overflow at 360px. Human screen-reader audit NOT RUN | `scripts/a11y-check.mjs`, `evidence/v19/interface-ws5-a11y.log`, `evidence/v19/a11y-360-login.png`, `evidence/v19/a11y-360-matters.png`. One real finding fixed during the run: login link under the 24px target-size minimum (`web/src/styles.css`, `.login-panel a`) |
| V18-UI-002 | Browser coverage Chromium, Firefox, WebKit desktop/mobile | NOT RUN — Chromium only (cached Chromium 1243 via Playwright). Firefox/WebKit NOT RUN | `evidence/v19/interface-ws5-a11y.log` (Chromium only) |
| V18-UI-003 | Every operation available in the interface | DONE, except documented exceptions | `tests/integration/interface-coverage.test.ts` (3/3 pass): every route in `buildRouter().list()` is called from `web/src` or is a listed exception (health; identity-stream OIDC/TOTP/WebAuthn/step-up UI; key rotate/revoke by operator CLI; ACL with no UI; recommendations/consents lists embedded in matter detail; per-matter retention; single pending-change read). New UI: password-reset pages (`web/src/pages/PasswordReset.tsx`), admin execute, evaluation detail, admin password reset + pending approvals + retention tabs, job cancel, metrics tab |
| V18-UI-004 | Externalized strings, English/Spanish templates | PARTIAL — shell, sign-in, password change/reset, matters list translated; deep workflow pages (matter, action, admin, audit, policy, verify) still render English body copy | `web/src/i18n.tsx`, `tests/unit/i18n.test.ts` (en/es key + placeholder parity, 2/2 pass) |
| V18-UI-005 | 360px, empty/error/loading flows audited | PARTIAL — 360px login + matters pass with screenshots and 0px overflow; empty/error/loading states covered by existing UI tests, not by a dedicated walkthrough | `scripts/a11y-check.mjs`, `evidence/v19/a11y-360-*.png` |

## Ops (V18-OPS)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| V18-OPS-001 | PostgreSQL 16+, SERIALIZABLE, separate DB roles | PARTIAL — real PostgreSQL 16.15 run: adapter, migrations/pg 001–004, roles `aletheia_app`/`aletheia_migrator`/`aletheia_auditor`, SERIALIZABLE gate transaction, role-separation proof. The production gate still runs on SQLite; full cutover NOT DONE | `src/server/db/postgres.ts`, `migrations/pg/*`, `scripts/postgres-check.mjs`, `evidence/v19/ops-ws5-postgres-check.log`, `evidence/v19/postgres-check.json`, `tests/integration/postgres-adapter.test.ts` (1/1 pass against real Postgres) |
| V18-OPS-002 | Two app instances, distinct workers, locks | NOT RUN with PostgreSQL; v17 multi-process SQLite test inherited (other stream) | — |
| V18-OPS-003 | TLS everywhere, encrypted content/backups | PARTIAL — envelope encryption implemented (AES-256-GCM, per-item DEK wrapped by KEK, AAD bound to content hash) and unit-tested; plaintext `contents` row still written, so this is alongside plaintext, not instead of it. TLS termination remains the reverse proxy's job (unchanged) | `src/server/crypto/envelope.ts`, `tests/unit/envelope.test.ts` (7/7 pass) |
| V18-OPS-004 | PITR / restore drill | NOT RUN | — |
| V18-OPS-005 | Logs, tracing, metrics, alerting, SLOs | PARTIAL — metrics endpoint + alert rules + measured smoke SLOs DONE; no Alertmanager pipeline exercised; no tracing | `src/server/http/metrics.ts`, `deploy/alerts.yml`, `scripts/load-smoke.mjs`, `evidence/v19/ops-ws5-load-smoke.log` (200 req, 0 errors, p95 96.6ms; 500 req @ c20, 0 errors, p95 188.4ms, POST /api/matters p95 545.6ms), `tests/integration/metrics.test.ts` (4/4 pass) |
| V18-OPS-006 | Legal retention / deletion, holds | PARTIAL — retention policy (default 7y) + legal holds (one active per matter, release recorded never deleted, `assertNotUnderHold` blocks purge) DONE; no delete/purge path exists, so deletion itself is NOT implemented | `src/server/domain/retention.ts`, `tests/integration/retention.test.ts` (4/4 pass) |
| V18-OPS-007 | TLS SMTP tested with Mailpit | DONE — real `SmtpMailer` → live Mailpit v1.21.1: message received, reset link intact, `mail_log` row `sent` | `src/server/mail/smtp.ts`, `src/server/mail/mailer.ts`, `scripts/mailpit-delivery-check.mjs`, `evidence/v19/ops-ws5-mailpit-delivery.log`, `tests/unit/smtp.test.ts` (4/4 pass, incl. local test SMTP server `tests/helpers/smtp-test-server.ts`) |
| V18-OPS-008 | Real Anthropic contract test | NOT RUN (other stream / no credentials) | — |
| V18-OPS-009 | Distributed rate limiting | NOT IMPLEMENTED (per-process limits only; password-reset limit is per-email, per-process, 5/hour) | `src/server/auth/password-reset.ts` |
| V18-OPS-010 | Idempotence / bounded dispatch risk | Unchanged (other stream) | — |
| V18-OPS-011 | Redaction scanner | Unchanged (other stream) | — |
| V18-OPS-012 | Safe write semantics for audit mutations | Unchanged | — |

## Docs (V18-DOC)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| V18-DOC-001 | Requirement IDs and CI-generated evidence matrix | PARTIAL — this file is the matrix, built by hand from the runs above; it is NOT CI-generated (no CI in this environment) | This file |
| V18-DOC-002 | Reproducible development environment record | PARTIAL — v19 WS5 environment recorded in `docs/ENVIRONMENT.md`; no full production CI | `docs/ENVIRONMENT.md` |

## New v19 IDs (Workstream 5)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| V19-UI-006 | Self-service password reset: request + reset pages, token expiry shown distinctly, no-SMTP failure loud | DONE | `web/src/pages/PasswordReset.tsx`, `src/server/auth/password-reset.ts`, `tests/integration/password-reset.test.ts` (8/8 pass: full flow, single-use, supersede, expiry, unknown-email genericity, rate limit, `mail_log`, `MAIL_NOT_CONFIGURED`) |
| V19-UI-007 | Admin pending-approvals UI (two-person rule visible) | DONE | `web/src/pages/Admin.tsx` (`PendingChanges`), covered by `tests/integration/interface-coverage.test.ts` |
| V19-UI-008 | Retention + legal-hold UI | DONE | `web/src/pages/Admin.tsx` (`Retention`), `tests/integration/retention.test.ts` |
| V19-OPS-016 | Metrics endpoint as Prometheus text, auditor-only | DONE | `tests/integration/metrics.test.ts` |
| V19-OPS-017 | Alert rules file for the metrics the endpoint exports | DONE (rules written, not wired to any Alertmanager) | `deploy/alerts.yml` |
| V19-OPS-018 | Measured SLOs from a real load run, or "not measured" | DONE — measured (see V18-OPS-005) | `scripts/load-smoke.mjs`, `evidence/v19/ops-ws5-load-smoke.log` |
| V19-OPS-019 | Compose services for Postgres + Mailpit proposed | DONE by reference — `docker-compose.yml` already defines `postgres`, `mailpit` (and `keycloak`) profiles; the file was NOT run here (no Docker daemon) and was NOT edited by this stream | `docker-compose.yml` header comment |
| V19-DOC-003 | v19 docs match what was actually built (WS5 scope) | DONE | `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`, `docs/AUTHORIZATION.md`, `docs/THREAT_MODEL.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/ENVIRONMENT.md` (this increment's edits) |

## Explicitly remaining (not claimed)

- Human penetration test, human screen-reader audit, human review — NOT RUN.
- Docker image / compose run, systemd unit run, Caddy example run — NOT RUN (no daemon/systemd here).
- Firefox/WebKit browser runs — NOT RUN.
- Postgres cutover of the release gate (async refactor of `execution.ts`) — NOT DONE.
- Envelope encryption cutover (removing the plaintext `contents` row) — NOT DONE.
- Full Spanish translation of deep workflow pages — NOT DONE.
- Matter ACL UI — NOT DONE (routes exist, no UI).
- OIDC/TOTP/WebAuthn/step-up UI — NOT DONE (identity stream's routes; no UI built).
- Distributed rate limiting, PITR/restore drill, tracing — NOT DONE.
- `pg@8.16.3` **is** in `package.json` as an `optionalDependency` (coordinator correction 2026-11-22; verified in the tree). `@types/pg` is not present — add it before production use if the adapter is type-checked against `pg` types.

## Full-suite result (2026-11-21, end of WS5 session)

`npm test`: **295 tests, 293 pass, 1 fail, 1 skipped** (`evidence/v19/ops-ws5-full-suite.log`).
The skipped test is the Postgres adapter test without `ALETHEIA_TEST_POSTGRES_URL`
(passes 1/1 when set). The one failure is `cli.test.ts` (`seed-demo` →
`EVENT_SIGNING_UNAVAILABLE`): the evidence stream's v19 event-signing requirement
for system events is not provisioned by the CLI `init`/`seed-demo` flow — not WS5
code, left for the coordinator. A `review-findings.test.ts` failure seen once in
an earlier full run did not reproduce (passed in the later full run and 16/16 in
isolation twice); recorded as a flake, not hidden.

## Coordinator update (2026-11-22)

- CLI event-signing failure **FIXED** by the coordinator: `src/server/cli.ts`
  `keys` case now initialises the separate matter-event keystore and calls
  `db.bindMatterEventSigner(eventKeys)` before any `appendEvent`, matching
  `openApp`/`initializeDeployment`. No test was changed to achieve this.
- Coordinator full-suite re-run: **301 tests, 300 pass, 0 fail, 1 skipped**
  (`evidence/v19/coordinator-full-suite.log`). The 1 skipped test is still the
  Postgres adapter test without `ALETHEIA_TEST_POSTGRES_URL`; it passes 1/1
  against real PostgreSQL 16.15 when the URL is set
  (`evidence/v19/coordinator-postgres-adapter.log`,
  `evidence/v19/coordinator-postgres-check.log`).
- Mutation survivors: 6 new unit tests added
  (`tests/unit/v19-mutation-survivors.test.ts`, 6/6 pass) covering duplicated
  records, non-string scanner input, transparency inclusion proof, checkpoint
  note, server non-Ed25519 verification and admin-role combination; the
  fault-injection suite was added to the mutation suite list in
  `scripts/mutation-check.mjs`. Coordinator mutation re-run in progress at
  time of writing — see `evidence/v19/mutation-report-coordinator.md`.
