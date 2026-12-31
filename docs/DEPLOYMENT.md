# Deployment and operations — Aletheia ProofOS Commons v22

**Status (2026-11-27, v22).** What was run in v21 and stands as v21
evidence: the build, the full test suite (536 pass / 0 fail / 0 skipped
on Postgres), the browser workflow, the CLI, the Docker image build
(via `Dockerfile.cell`, image 38e24bc61497) and the deployment test
(55/55 via containerd). What was **never run anywhere**: `docker
compose up`, the main `Dockerfile` under Docker on a normal host, the
systemd unit, and the Caddy example. GitHub CI **has** run since (runs
#1 and #6 on the public repo, both failed; no green run yet at that date — CI has since gone fully green twice, runs #31 and #37 on 2026-11-29, both 10/10 with the Trivy gate passed), and the main `Dockerfile` **has** built via Podman in the validation environment
(see the update at §5 below). What was never run — until the validator's
2026-11-27 runs — is any v22 command in this environment (the phase
agents had no node, no Docker, no psql here; the validator installed
them and ran `npm ci`, build, typecheck, lint, and the full suite — see
`BUILD_VALIDATION.json`).
Treat the systemd unit, the Caddy example, and the compose file as
reviewed templates, not tested artifacts, until the §8 checklist is
executed on a normal host.

**v22 rewrite note.** This file was rewritten for v22. The v21 file
carried SQLite-era statements that contradicted the v21 Postgres
cutover — §2 quoted a 187-test suite, §7 backed up and restored an
`aletheia.db` file, §9 called PostgreSQL "adapter tooling only — the
gate still runs on SQLite" and cited `migrations/pg/001–004`. All of
that is purged below. PostgreSQL 16 is the system of record; there is
no SQLite runtime path. The only SQLite that remains is the test-only
`SqliteStore`, built directly by the test harness and never by a
production path.

This is a pilot-grade single-institution deployment. Read
`docs/LIMITATIONS.md` before putting real client data in it — and do
not put real client data in it at all until the Tier A gate in
`docs/VERIFICATION.md` is green and Tier B human sign-off exists.

## 1. Requirements

- Node.js 22.13 or later (tested on 22.23.5 and 24.22.3 in v20/v21).
- PostgreSQL 16 (system of record). The app connects as
  `aletheia_app`; migrations run as `aletheia_migrator`; verification
  reads as `aletheia_auditor` (see §3).
- Python 3.11 or later, only for the independent verifier (standard
  library only; tested on 3.11.18, 3.12.3 and 3.13.18).
- A key service backed by a PKCS#11 token (SoftHSM2 or an HSM) in
  production — the app refuses a file matter-event keystore when
  `NODE_ENV=production` (see §4).
- A TLS-terminating reverse proxy for any non-localhost use.
- A backup destination for the database (via `pg_dump` / PITR — see
  §7) and, separately, for the key directory. `aletheia backup` does
  NOT back up PostgreSQL: it fails closed with exact `pg_dump`
  instructions (the SQLite `VACUUM INTO` branch was deleted with the
  cutover).

## 2. Build

```sh
npm ci --no-audit --no-fund   # frozen lockfile; never `npm install` for a release build
npm run build                 # strict type-check, compile, bundle the web app and the downloadable verifier
npm run validate              # lint + typecheck + build + full suite + Python verifier + security tests
```

`npm run build` type-checks server + React web client and fails loudly
if any bundle artifact is missing. The v21 final tree ran
**536 tests, 536 pass / 0 fail / 0 skipped** on Postgres
(`evidence/v21/full-suite-final-pg.log`); no v22 suite run exists yet.

## 3. Install on a Linux host (systemd)

```sh
sudo useradd --system --home /opt/aletheia-proofos --shell /usr/sbin/nologin aletheia
sudo mkdir -p /opt/aletheia-proofos /var/lib/aletheia /etc/aletheia
sudo cp -r package.json dist migrations core verifier /opt/aletheia-proofos/
sudo cp .env.example /etc/aletheia/aletheia.env      # then edit it; chmod 600
sudo chown -R aletheia:aletheia /var/lib/aletheia && sudo chmod 700 /var/lib/aletheia
# PostgreSQL roles (two passes — the GRANT block assumes the tables exist):
sudo -u postgres psql -v ON_ERROR_STOP=1 \
  -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
  -f migrations/pg/roles.sql
ALETHEIA_POSTGRES_MIGRATOR_URL=postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia \
  npm run db:migrate
sudo -u postgres psql -v ON_ERROR_STOP=1 \
  -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
  -f migrations/pg/roles.sql
# Start the key service first (see §4), then initialise:
sudo -u aletheia env $(grep -v '^#' /etc/aletheia/aletheia.env | xargs) \
     node /opt/aletheia-proofos/dist/src/server/cli.js init --admin-email you@your-org.example
sudo cp deploy/systemd/aletheia.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now aletheia
```

`init` prints the administrator's initial password once (unless you supplied it in
`ALETHEIA_ADMIN_PASSWORD`). At the first sign-in the administrator must choose a new password before
anything else; the same applies to every account created by `aletheia users add`, to accounts created on
the Administration page, and after any password reset by an administrator (`POST
/api/admin/users/:id/password`, also available as "Reset password" on the Administration page —
People and roles tab; the reset is a two-person pending change, so a second administrator must approve
it on the "Pending approvals" tab before it takes effect). Anyone can change their own password from
"Change password" in the top bar, or use "Forgot your password?" on the sign-in page when SMTP is
configured (see §9).

**The systemd unit was validated by lint / YAML parse only — never run.**
Verify it on the target host before relying on it (`systemctl status
aletheia`, plus a reboot test).

## 4. Container

See `Dockerfile` and `docker-compose.yml`. The image is multi-stage,
base-pinned by digest, runs as the non-root `aletheia` user, carries no
private keys or secrets, and healthchecks `GET /api/health`.

```sh
cp .env.example .env        # then set ALETHEIA_PG_APP_PASSWORD, KEY_SERVICE_TOKEN, KEY_SERVICE_KEY_ID
docker compose config --quiet
docker compose up -d --build
curl -fsS http://127.0.0.1:8080/api/health
```

v22 compose notes:
- `postgres` is in the **default stack** (it was profile-gated in
  v21, so a plain `up` started the app without its database). Keycloak
  and Mailpit remain opt-in profiles
  (`--profile keycloak --profile mailpit`).
- The app-facing secrets (`ALETHEIA_PG_APP_PASSWORD`,
  `KEY_SERVICE_TOKEN`, `KEY_SERVICE_KEY_ID`) have **no defaults**:
  compose fails closed with an error if they are unset. Only the
  disposable local postgres/keycloak bootstrap passwords keep dev-only
  `change-me` defaults (ports bound to 127.0.0.1).
- **The key service is host-side, not a compose service.** Start it
  before the app (persistent SoftHSM token; the proven launcher is
  `evidence/v21/deploy-key-service.mjs` for a fresh token per run — for
  a real deployment provision a persistent token once and start the
  service from `src/server/crypto/key-service.ts` `startKeyService`
  against it; the demo's launcher is `deploy/demo-key-service.mjs`).
  The service binds 127.0.0.1 by default, and a socket bound there
  refuses connections addressed to any other local address — so a
  container reaching the host as `host.docker.internal` (the bridge
  gateway IP) can never connect unless the service is started with
  host `0.0.0.0` (`startKeyService` takes an optional host; the CI
  launcher and the demo launcher do this, bearer token still
  required). With the 127.0.0.1 default it must share the app's
  network namespace (host process, or a container with
  `network_mode: "service:aletheia"` — see the commented service in
  the compose file; its image is not built in this repo).
- **First run (on a host where compose works):**
  1. Start Postgres, create the roles and apply `migrations/pg/*` as
     the migrator (`npm run db:migrate`; the app itself does not
     migrate as the app role — `ALETHEIA_PG_AUTO_MIGRATE=0` in the
     compose file).
  2. Start the key service on the host (persistent SoftHSM token) and
     note its URL, bearer token and key id.
  3. `docker compose run --rm aletheia init --admin-email you@your-org.example`
     (KEY_SERVICE_URL/TOKEN/KEY_ID must be in the environment for init;
     the `keys.initialized` system event is signed by the key service.)
  4. `docker compose run --rm aletheia keys export-trusted > trusted-keys.json` — publish this.
  5. `docker compose up -d`

`docker compose up` has **never run** (v21: libnetwork `setns(2)`
blocked in the validation environment; v22: Docker is kernel-blocked in the validation environment — `docker
build` attempted 4 ways, all denied). The deployment test passed 55/55
via containerd instead — same image, same entrypoint, same `/data`
volume semantics — but that does not prove compose-managed networking.
**Update 2026-11-27:** the main `Dockerfile` did build and run in this
VM via Podman (image `aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`,
246 MB; health/smoke passed; ZAP baseline ran against it) — see
`docs/LIMITATIONS.md` §4 and `START_HERE.md` for the exact Podman
route. That proves the Dockerfile and the image, not compose. Run the
procedure above on a normal host before relying on it.

## 5. First-day checklist

1. `aletheia keys export-trusted --out trusted-keys.json`, then publish it, or at least the fingerprints,
   somewhere your verifiers already trust (your website over HTTPS, a signed letter). Without this,
   third parties cannot establish that your evidence came from you.
2. Review the default release policy (Release policy page). Create and activate your own version.
3. Create accounts with the narrowest roles that work. The administrator role cannot be combined with any
   other role and can never approve or review; give people who also do case work a separate account.
   Administrators can still create accounts and reset passwords, so treat the administrator account as the
   most sensitive one: few people, a strong unique password, and review of the system chain
   (`user.created`, `user.roles_changed`, `user.password_set` events on the Audit page).
4. Decide on delivery: `file` (an operator collects JSON files) or `webhook` (your mail or document
   system must honor `Idempotency-Key` and check `X-Aletheia-Signature`).
5. Keep `ALETHEIA_ADVISOR=template` unless your institution has approved sending client data to Anthropic.
6. Behind a reverse proxy, set `ALETHEIA_TRUST_PROXY=true` so sign-in throttling counts failures per client
   address. Without it every client shares the proxy's address, and repeated failures from anyone would
   briefly block sign-in for everyone. Configure per-address rate limits in the proxy as well.

## 6. Turning on the AI advisor

Set `ALETHEIA_ADVISOR=anthropic` and `ANTHROPIC_API_KEY`. Optionally set `ALETHEIA_ANTHROPIC_MODEL` and
`ALETHEIA_ANTHROPIC_VERSION`. The adapter was tested only against a local stub — it has never been
exercised against the live Anthropic API. Before relying on it:

1. Open a synthetic matter, click "Ask the AI advisor", and confirm a suggestion appears labelled with
   the model name.
2. If it fails with `ADVISOR_OUTPUT_INVALID` or `ADVISOR_ERROR`, check the server log. No recommendation is
   recorded on failure.

**Rotating the API key.** The key is read from the environment at startup and appears nowhere in
the source, so rotation is a secret change plus a restart: put the replacement key in
`ANTHROPIC_API_KEY` in the deployment's secret store and restart (republish). No code or
configuration change is needed, and the model, base URL and API version rotate the same way
(`ALETHEIA_ANTHROPIC_MODEL`, `ALETHEIA_ANTHROPIC_BASE_URL`, `ALETHEIA_ANTHROPIC_VERSION`). If the
key is absent at startup the process refuses to start with `ANTHROPIC_API_KEY is required when
ALETHEIA_ADVISOR=anthropic` — a clear failure, not a silent fall-back to another advisor. If a key
expires or is revoked while running, recommendations fail per-request with `ADVISOR_ERROR` (the
upstream status and error type are in the server log; the key never is) and nothing is recorded;
the rest of the deployment is unaffected. `GET /api/health` reports the advisor separately as
`advisor: "ok" | "unavailable" | "not_configured"` — the advisor probes the upstream's model list
with the configured key (result cached for 60 seconds) — so a dead key is visible there before it
fails a user. The advisor field never changes the health status itself: the advisor is
advisory-only, and its outage must not read as the deployment being down.

The advisor is advisory only: its output is an immutable `advisoryOnly`
recommendation and there is no path from advisor output to execution
("Brain may improve; Proof Spine must authorize").

## 7. Operations

| Task | Command or procedure |
|---|---|
| Health | `GET /api/health` returns 503 if the database, signing key or policy is unavailable |
| Back up the database | `pg_dump` the `aletheia` database (see `aletheia backup`, which prints the exact command and exits instead of backing up anything itself). PITR: WAL archiving + `pg_basebackup`; see `docs/runbooks/restore.md` (drill PASSED run 13 in v21) |
| Back up keys | Copy the key directory to encrypted, offline storage. Keep it separate from database backups. For key-service keys, back up the SoftHSM/HSM token per its own procedure — the app never holds those private keys |
| Restore | Stop the service; restore the Postgres database from `pg_dump` or PITR; start; run `aletheia verify-chains`. **v22 (audit D2, HIGH — FIXED in code):** `verify-chains` now requires a valid attestation for every non-legacy event (`verifyAuthenticatedChain`, `src/server/events.ts`) and anchors each matter chain's head to the latest signed ledger record (`src/server/cli.ts`). The CLI path itself has not yet been executed end to end (needs a live server/DB; exercised by `tests/integration/cli.test.ts` in CI) — treat a pass as attested only after that run |
| Rotate the signing key (routine, e.g. yearly) | `aletheia keys rotate`, then republish trusted keys. Old evidence stays verifiable |
| Suspected key compromise | `aletheia keys revoke <keyId> --reason "..."`, then `aletheia keys rotate`, then republish. Every record the revoked key signed now fails verification; re-export affected matters and tell recipients |
| Check every hash chain | `aletheia verify-chains` (exit status 1 if any chain fails) — v22 attestation-checking (audit D2 FIXED in code; CLI path not yet executed end to end, see Restore row) |
| Run delivery separately | Set `ALETHEIA_RUN_WORKER=false` on web processes and run `aletheia worker`. Several workers are safe (leases) |
| Add a user from the shell | `ALETHEIA_NEW_USER_PASSWORD=... aletheia users add --email E --name N --roles reviewer` |
| Demo data | `ALETHEIA_DEMO_PASSWORD=... aletheia seed-demo` (all records flagged and labelled synthetic). **Warning (audit D15):** `seed-demo` has no production guard — it creates users with printed passwords against whatever Postgres URL is configured. Run it only against a disposable demo database, never against production data |
| Metrics (Prometheus) | `GET /api/metrics` as an auditor (disabled → 503 `METRICS_DISABLED`); alert rules in `deploy/alerts.yml` |
| Mail delivery | `GET /api/metrics` will not tell you; check `mail_log` (`status = 'sent'`) and your SMTP server. Password-reset request without SMTP returns 503 `MAIL_NOT_CONFIGURED` |
| Retention and holds | Administration page → "Retention and holds": policy (default 7 years), place/release legal holds. A hold blocks any future purge; purge destroys content + envelope rows (retention drill PASSED run 12 in v21). Post-purge full export does NOT verify by design (ADR 014) |
| Postgres proof | `ALETHEIA_TEST_POSTGRES_URL=postgres://aletheia_migrator@127.0.0.1:5432/aletheia_test node scripts/postgres-check.mjs` (roles via `migrations/pg/roles.sql` first). **Note:** `postgres-check.mjs` seeds gate-pattern rows into its target DB by design — do not run it against a DB you then want to migrate into; use `npm run db:migrate` (no seeding) for clean targets. Its header mentions a `--bootstrap-roles` flag; the script body has no such handling — create roles with `psql` + `roles.sql` directly (see §3) |

Logs are JSON lines on stdout (request ID, route, status, latency, user ID). They never include tokens,
passwords or document text.

## 8. v22 deployment checklist (run on a normal host, in order)

1. `npm ci --no-audit --no-fund` succeeds from the committed lockfile.
2. `npm run validate` green (lint + typecheck + build + full suite + Python verifier + security tests).
3. `docker compose config --quiet` passes (v22 compose file, postgres in the default stack).
4. `docker build -t aletheia-proofos-commons:22.0.0 .` on a normal host (NOT `Dockerfile.cell`).
5. `docker compose up -d --build` + `curl -fsS http://127.0.0.1:8080/api/health` — first ever compose-up of this repo.
6. `trivy image aletheia-proofos-commons:22.0.0` — fresh scan (CI fails on any unresolved CRITICAL/HIGH).
7. `npm run db:migrate` against a scratch Postgres (roles from `migrations/pg/roles.sql`, two passes).
8. Push to GitHub; `.github/workflows/production-ci.yml` runs green for the first time.

Record the outputs; until then the v22 deployment story is a procedure, not a proof.

## 9. PostgreSQL, mail, metrics, retention

**PostgreSQL (system of record since v21).** Install PostgreSQL 16, create the
roles with `migrations/pg/roles.sql` (run with `psql`; it needs the `app_password`,
`migrator_password`, `auditor_password` psql variables — and run it in two
passes on an empty database: CREATE ROLE first, then migrations as migrator,
then the GRANT block again), then run `npm run db:migrate`
(`scripts/db-migrate.mjs`, migrator role, no seeding) or
`scripts/postgres-check.mjs` (migrates + proves the three roles + runs a
SERIALIZABLE gate transaction + seeds gate-pattern rows into a disposable
test DB). Migrations live in `migrations/pg/001–010` plus `roles.sql`
(there is no pg `005` — `005_v19_evidence.sql` exists only in the SQLite
test tree; `postgres-check` reports 9 migrations 001–010). The `pg` driver
(`pg@8.16.3`) is an optional dependency, loaded via dynamic import.
Environment: `ALETHEIA_POSTGRES_URL` (app role),
`ALETHEIA_POSTGRES_MIGRATOR_URL` (migrator role, used by `db:migrate`),
`ALETHEIA_TEST_POSTGRES_URL` / `ALETHEIA_TEST_POSTGRES_APP_URL` (tests).
The app auto-migrates on startup unless `ALETHEIA_PG_AUTO_MIGRATE=0`, in
which case it refuses to start on an unmigrated database.

**Mail (SMTP).** Set `ALETHEIA_SMTP_HOST`, `ALETHEIA_SMTP_PORT`, `ALETHEIA_SMTP_TLS` (`off` |
`starttls` | `implicit`), `ALETHEIA_SMTP_FROM`, and `ALETHEIA_SMTP_USER` / `ALETHEIA_SMTP_PASSWORD`
when credentials are needed; `ALETHEIA_PUBLIC_URL` is the base of the reset link. Without SMTP the
server uses the log-only mailer and password-reset requests fail loudly with 503 `MAIL_NOT_CONFIGURED`
instead of pretending an email was sent. Test delivery against Mailpit with
`node scripts/mailpit-delivery-check.mjs` (Mailpit SMTP on 1025, UI/API on 8025).
Real Mailpit delivery was verified in v19; **not re-run in v21** (audit D29).

**Metrics and alerts.** `GET /api/metrics` (auditors) serves Prometheus text; disable with
`ALETHEIA_METRICS_ENABLED=false`. Load the rules in `deploy/alerts.yml` into your Prometheus; no
Alertmanager pipeline was exercised here. Observability check PASSED in v21 (run 2). Measured smoke baselines (single-VM, test harness):
200 requests at concurrency 10 — 0 errors, overall p95 96.6ms; 500 requests at concurrency 20 —
0 errors, overall p95 188.4ms, but `POST /api/matters` p95 545.6ms at that concurrency (SQLite
single-writer serialization in the test environment — a v19 measurement on the test-only store, not on Postgres).

**Envelope encryption.** Set `ALETHEIA_CONTENT_KEK_BASE64` (base64 of 32 random bytes) or
`ALETHEIA_CONTENT_KEK_FILE` to enable it (`ALETHEIA_CONTENT_ENCRYPTION=envelope`). The KEK identifies
itself as `kek:<sha256[:16]>` and never leaves the host in logs. Partial by design: the plaintext
`contents` row is still written (see ARCHITECTURE.md). TOTP secrets use a
separate KEK (`ALETHEIA_TOTP_KEK_BASE64` / `_FILE`); **caveat (audit D4,
MED):** the TOTP envelope AAD is a constant not bound to the owner, so a
copied envelope mints another user's codes — fix pending.

**Retention.** Default 7 years for closed matters; change it on the Administration page. Legal holds
are placed/released there too. A hold blocks any future purge (409); purge is a real path in v21
(retention drill PASSED run 12: purge deleted content + envelope rows, chains stayed valid).

## 10. Upgrades and migrations

Migrations in `migrations/pg/` are applied by the migrator (or by the app on
startup unless `ALETHEIA_PG_AUTO_MIGRATE=0`), inside a transaction, and each
file's SHA-256 is recorded in `schema_migrations`. If an applied migration
file later changes, the server refuses to start. Add new numbered files;
never edit applied ones. The SQLite `migrations/001–008` tree is for the
test harness and the SQLite→Postgres migration tool only; it is not a
production schema.
