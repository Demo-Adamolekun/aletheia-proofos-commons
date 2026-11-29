# Penetration-test brief — Aletheia ProofOS Commons v22 (Tier B, human gate B1)

**Status: PENDING — HUMAN GATE NOT RUN. No independent penetration test has been performed on v22 (or on any version).**
**Date prepared:** 2026-11-27. **Prepared by:** agent (not a human tester).
**Code under review:** `aletheia-proofos-commons` v22.0.0, public repo `github.com/Demo-Adamolekun/aletheia-proofos-commons`, main branch (`package.json`: name `aletheia-proofos-commons`, version `22.0.0`, `private: true`, MPL-2.0).
**Overall verdict on the build:** NOT production-ready, NO-GO — see `docs/VERIFICATION.md` and `docs/LIMITATIONS.md` §1. This brief does not change that verdict. A clean pen test closes only this one Tier B gate; the open Tier A items (A4 client coverage, A6 Trivy **49** CRITICAL/HIGH + `docker compose up` never run, A11 20-repeat closed 2026-11-28 (20 clean data points)) remain open regardless. **A18 (ZAP baseline) closed 2026-11-27** (0 fail, 1 informational warn, 61 pass).
**Predecessor:** `docs/SECURITY_REVIEW_PACK.md` (v21 handoff, also PREPARED ONLY, no human report filed). This brief supersedes it for v22 — read it as background, not as evidence.

## 1. What this gate is — and is not

- This is the **independent human penetration test** (Tier B, B1 in `docs/SECURITY_REVIEW_PACK.md` / `docs/PRODUCTION_READINESS.md`). It is distinct from the automated proxies that already ran: Trivy, `npm audit`, osv-scanner, the ASVS mapping (`docs/ASVS_MAPPING.md`), and the adversarial agent test suites under `tests/adversarial/` (including `tests/adversarial/release-gate-v22.test.ts` and `advisor-boundary-v22.test.ts`). None of those substitutes for a human tester.
- The tester must be a person who was **not an author of this code**.
- **Synthetic data only.** Never test against a deployment holding real client data. There is no such deployment; if you find one, it is not ours to test (`docs/SECURITY.md`).
- Do not exfiltrate, retain, or publish data from any deployment you probe. Report the vulnerability, not the data (`docs/SECURITY.md`).

## 2. Scope

### 2.1 In scope

From `docs/SECURITY.md` ("Scope") and `docs/THREAT_MODEL.md`:

- The application server and its HTTP API — all 83 routes in `src/server/routes.ts` (authoritative list in `docs/API.md`; if `docs/API.md` and `routes.ts` disagree, `routes.ts` wins).
- The release gate and Proof Spine — `core/`, `src/server/proofspine/` (including the new v22 `authorization.ts` / `authorization-pg.ts` state machine and `dispatcher-pg.ts` freshness recheck).
- The offline verifiers — `verifier/` (Node `verifier/aletheia-verify.mjs` + `core/verify-core.js`, Python `verifier/python/aletheia_verify.py`).
- The web client — `web/`.
- The key service — `src/server/crypto/key-service.ts` (SoftHSM2/HSM-backed, localhost HTTP).
- The container and compose files — `Dockerfile`, `docker-compose.yml`.
- The CI workflows — `.github/workflows/production-ci.yml`.
- Sign-in (local, OIDC, TOTP, WebAuthn) and local-account administration; all role and matter access checks including per-matter ACLs and the new v22 tenant binding (`migrations/pg/011_v22_authorization_tenant.sql`, `core/gate-decision.js` check 7 `REQUESTER_TENANT_MISMATCH`); release and dispatch race boundaries; database event attestations; evidence exports; receipt and replay paths; the Security page and ACL UI; the step-up freshness check on protected changes.

### 2.2 Out of scope

Per `docs/SECURITY.md`: the host OS, the Docker daemon itself, the PostgreSQL server's own vulnerabilities (report upstream), Keycloak's own vulnerabilities (report upstream), and the public TSA PKI.

### 2.3 Explicitly NOT defended — do not file these as findings

From `docs/THREAT_MODEL.md` ("Not defended"). A successful attack in one of these categories confirms a documented limitation; record it as **confirmed limitation**, not as a new finding, unless you demonstrate something beyond what the document states:

- A malicious or compromised server operator (root on the host can read the private key unless it is in an HSM, modify code, or rewrite the database, including rebuilding hash chains).
- Dishonest users acting within their authority (a reviewer who approves something wrong produces a valid approval).
- A dishonest administrator (can create an account for a person who does not exist, or take over a real person's account; v17/v19 make this visible and two-person-gated, not impossible — `docs/AUTHORIZATION.md` §5).
- Anyone with database write access (the chain-attestation check is a consistency check; the chain has no secret).
- Deliberate disguise of identifiers (the redaction scan catches common formats only; human review is the control).
- False facts (consent "evidence references" and matter descriptions are typed by people).
- Network attacker against an HTTP deployment (production must run behind TLS).
- Denial of service beyond basic login throttling (no per-IP rate limiting; a reverse proxy must supply it).
- The residual dispatch window (`docs/AUTHORIZATION.md` §6): a revocation that commits during the send itself cannot recall a message already in flight.

## 3. Demo environment — how to reach it

**Important: Docker cannot run in the validation environment.** `docker build` was attempted four ways by the v22 validator and blocked every time by kernel permissions (iptables NAT denied, overlayfs mount invalid argument, "network bridge not found", runc `setns: operation not permitted` — see `BUILD_VALIDATION.json` and `docs/VERIFICATION.md` §4). `docker compose up` has **never run anywhere** (v21 or v22). **Update 2026-11-27:** the container route *did* work in the validation environment via **Podman** — the main `Dockerfile` built (image `aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, 246 MB) and the image ran with health/smoke passing; see `START_HERE.md` for the exact Podman route and `docs/VERIFICATION.md` §4. A tester on a normal host should still prefer the Docker/compose route (Option A); a tester in the validation environment should use the Podman route; Docker's failure there is an environment block, already recorded, not a product finding.

### 3.1 Option A — container route (preferred for fidelity; UNVERIFIED — first-ever run)

Source: `docs/DEPLOYMENT.md` §4 and `docker-compose.yml` header. All steps on a normal Docker host:

```sh
cp .env.example .env        # then set ALETHEIA_PG_APP_PASSWORD, KEY_SERVICE_TOKEN, KEY_SERVICE_KEY_ID
docker compose config --quiet
docker compose up -d --build
curl -fsS http://127.0.0.1:8080/api/health
```

v22 compose notes (from `docker-compose.yml`):
- `postgres` is in the **default stack** (it was profile-gated in v21). Keycloak and Mailpit remain opt-in profiles (`docker compose --profile keycloak --profile mailpit up -d`; Keycloak admin console `http://127.0.0.1:8081/`, Mailpit UI `http://127.0.0.1:8025/`, SMTP `127.0.0.1:1025`).
- The app-facing secrets (`ALETHEIA_PG_APP_PASSWORD`, `KEY_SERVICE_TOKEN`, `KEY_SERVICE_KEY_ID`) have **no defaults**: compose fails closed if they are unset. Only the disposable local postgres/keycloak bootstrap passwords keep dev-only `change-me` defaults (ports bound to `127.0.0.1`).
- **The key service is host-side, not a compose service.** Start it before the app (persistent SoftHSM token; the proven launcher is `evidence/v21/deploy-key-service.mjs` for a fresh token per run — for a real deployment provision a persistent token once and start the service from `src/server/crypto/key-service.ts` `startKeyService` against it; the demo's launcher is `deploy/demo-key-service.mjs`). It binds `127.0.0.1` by default, and a socket bound there refuses connections addressed to any other local address — so a container reaching the host as `host.docker.internal` (the bridge gateway IP) can never connect unless the service is started with host `0.0.0.0` (`startKeyService` takes an optional host; the CI launcher and the demo launcher do this, bearer token still required). With the `127.0.0.1` default it must share the app's network namespace (host process, or a container with `network_mode: "service:aletheia"` — see the commented service in the compose file; its image is not built in this repo).
- First run, in order (`docs/DEPLOYMENT.md` §4):
  1. Start Postgres, create the roles and apply `migrations/pg/*` as the migrator (`npm run db:migrate`; the app itself does not migrate as the app role — `ALETHEIA_PG_AUTO_MIGRATE=0` in the compose file).
  2. Start the key service on the host (persistent SoftHSM token) and note its URL, bearer token and key id.
  3. `docker compose run --rm aletheia init --admin-email you@your-org.example` (KEY_SERVICE_URL/TOKEN/KEY_ID must be in the environment for init; the `keys.initialized` system event is signed by the key service.)
  4. `docker compose run --rm aletheia keys export-trusted > trusted-keys.json` — publish this.
  5. `docker compose up -d`

The app listens on `http://127.0.0.1:8080` (port mapped `127.0.0.1:8080:8080`). Health: `GET /api/health` returns 200 `{status: "ok", version, database, signing, policy}` or 503 `degraded`.

### 3.2 Option B — direct host route (from `START_HERE.md`)

Prerequisites: Node.js ≥ 22.13.0, PostgreSQL 16, Python 3.11+ (verifier only).

```sh
cp .env.example .env        # then edit it: set the Postgres URLs and secrets
npm ci --no-audit --no-fund
npm run build
# Roles first, then migrations (app never migrates as the app role):
psql "$ALETHEIA_POSTGRES_SUPER_URL" -v ON_ERROR_STOP=1 \
  -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
  -f migrations/pg/roles.sql
npm run db:migrate
psql "$ALETHEIA_POSTGRES_SUPER_URL" -v ON_ERROR_STOP=1 \
  -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
  -f migrations/pg/roles.sql
# Start the key service first (required in production; app refuses a file
# matter-event keystore when NODE_ENV=production). See docs/DEPLOYMENT.md §4.
node --disable-warning=ExperimentalWarning dist/src/server/cli.js init --admin-email you@your-org.example
npm run dev                 # build + serve on http://127.0.0.1:8080
npm run db:seed             # synthetic demo users + matters (labelled synthetic)
```

**Record in your report:** exact host/OS, Node version, Postgres version, Docker version (if used), Keycloak version (if used), image id or archive SHA256, commit, and which option (A or B) you used. If any required service (Keycloak, HSM/KMS, production TSA, Docker) is unavailable in your environment, record it as a **scoping limit** rather than substituting a mock and claiming coverage (`docs/SECURITY_REVIEW_PACK.md`).

## 4. Demo credentials — only what already exists in the tree

**No fixed demo password exists in this tree, and none is invented here.** The tester (or the operator who provisions the demo) must set the password at seed time and record how:

- **Demo accounts** are created by `aletheia seed-demo` (`src/server/cli.ts`, `npm run db:seed`):
  - `caseworker@demo.invalid` — Casey Caseworker (demo), role `caseworker`
  - `reviewer1@demo.invalid` — Riley Reviewer (demo), role `reviewer`
  - `reviewer2@demo.invalid` — Robin Reviewer (demo), role `reviewer`
  - `auditor@demo.invalid` — Avery Auditor (demo), role `auditor`
  - Password: if `ALETHEIA_DEMO_PASSWORD` is set in the environment, all four accounts use that value; otherwise the CLI generates a random password per account and **prints it once** to stdout (`password: <value>`). Accounts are created with `passwordChangeRequired: false` so a demo can start at once. **Set `ALETHEIA_DEMO_PASSWORD` yourself before seeding** (e.g. from your secret store) and treat the printed passwords as demo-only credentials; never reuse them anywhere else.
  - Seeded matters (all flagged synthetic, `isSynthetic: true`): "SYNTHETIC: Notice to quit — habitability dispute" (client Jordan Example), "SYNTHETIC: SNAP benefits reduction" (Taylor Sample), "SYNTHETIC: Professional licensing — accommodation decision" (Alexandra Fictional).
  - **Guard (v22, audit D15, `src/server/cli.ts`):** `seed-demo` refuses to run when `NODE_ENV=production` unless `ALETHEIA_ALLOW_DEMO_SEED=1` is set. Set that only on a disposable demo deployment, never in production. Never run `seed-demo` against a database holding real data.
- **Administrator account:** created by `aletheia init --admin-email you@your-org.example`. `init` prints the administrator's initial password **once** (unless supplied via `ALETHEIA_ADMIN_PASSWORD`). At first sign-in the administrator must choose a new password before anything else. There is no default admin password in the tree.
- **Additional accounts for testing:** create a second administrator (admin B), an unassigned staff member, and extra reviewers via the Administration page or `aletheia users add` (`ALETHEIA_NEW_USER_PASSWORD=... aletheia users add --email E --name N --roles reviewer`). Every account created by `aletheia users add` or on the Administration page must change its password at first sign-in.
- **Dev-only placeholders that are NOT credentials:** `.env.example` and `docker-compose.yml` contain `change-me` defaults only for the disposable local postgres/keycloak bootstrap passwords (ports bound to `127.0.0.1`). The app-facing secrets have no defaults in v22. `change-me` is not a login credential, and a "default password `change-me`" is not a finding against the app — it guards only disposable local containers.
- **No production secret is included in this brief, and none exists in the tree to include.** The v22 secret scan (`docs/VERIFICATION.md` §3.1) found no `.env` file, no `BEGIN * PRIVATE KEY` block anywhere in the tree, and only public test certificates under `tests/fixtures/tsa/`.

## 5. Endpoints and attack surfaces to probe

Authoritative route list: `docs/API.md` (83 routes, extracted from `src/server/routes.ts`). Key surfaces, grouped:

| Surface | Routes / code | Why it matters |
|---|---|---|
| Health / meta / metrics | `GET /api/health` (public), `GET /api/meta`, `GET /api/metrics` (`audit.read`; 503 `METRICS_DISABLED` when disabled) | Info disclosure (metrics expose route templates + counts only, never paths with identifiers — verify that claim); health 503 `degraded` behaviour |
| Local auth | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session`, `POST /api/auth/password` | Session theft, CSRF (HttpOnly `SameSite=Strict` cookie + per-session CSRF token on every mutating call), lockout, uniform errors |
| Password reset | `POST /api/auth/password-reset/request` (public, generic response; 503 `MAIL_NOT_CONFIGURED` without SMTP), `POST /api/auth/password-reset/reset` (token hashed SHA-256, 60-min expiry, single-use) | Enumeration, token theft/replay, supersede-on-reissue, SMTP TLS dependence (`ALETHEIA_SMTP_TLS`; `off` is localhost/Mailpit only) |
| Step-up | `POST /api/auth/step-up` (server-enforced < 5 min freshness) | Forged/stale step-up claims; step-up with wrong password / stale TOTP |
| TOTP | `POST /api/auth/totp/setup`, `POST /api/auth/totp/verify`, `GET /api/auth/totp/status`, `POST /api/auth/totp/disable` | Setup without step-up; verify a code for another user; replay; envelope owner binding (v22 D4 fix — see §6) |
| OIDC | `GET /api/auth/oidc/start`, `GET /api/auth/oidc/callback` | Missing/invalid/replayed `code`/`state`; `id_token` from wrong issuer/audience; token omitting `email_verified` (v22 D7 fix — see §6); linking an already-linked provider account to a second user |
| WebAuthn | `POST /api/auth/webauthn/register/begin|finish`, `GET /api/auth/webauthn/credentials`, `POST /api/auth/webauthn/auth/begin|finish` | Replay a used challenge; assertion with non-advancing signature counter; register same credential twice; auth with unknown credential id. Known limits: software P-256 only, attestation `none` / `packed`-self only, origin check skipped when `ALETHEIA_WEBAUTHN_ORIGIN` is unset; sign-in uses discoverable credentials only (no `allowCredentials` list) |
| Matters / ACLs / tenant | `GET/POST /api/matters`, `GET/PATCH /api/matters/:id`, `POST /api/matters/:id/finalize`, `GET/POST /api/matters/:id/acl`, `.../acl/grant`, `.../acl/revoke` | Cross-matter access; walled-matter access (expect 404, never 200 with data); revoke the matter creator's access (server must refuse); tenant mismatch (`REQUESTER_TENANT_MISMATCH`, new in v22 — unexecuted) |
| Actions / gate | `POST /api/matters/:id/actions`, `GET/PATCH /api/actions/:id`, `.../submit`, `.../withdraw`, `.../cancel`, `.../apply-redactions`, `.../redaction-reviews`, `.../approvals`, `POST /api/actions/:id/gate-preview` (records nothing, authorizes nothing), `POST /api/actions/:id/execute` (`actions.execute`), `POST /api/actions/:id/schedule`, `POST /api/admin/actions/:id/execute` (`admin.execute`) | The protected execution route; self-approval refusal; approvals bound to revision/payload hash/policy version/expiry; client-asserted authorization fields (`humanApprovalValid`, `approved`, `roles`, `decision`, …) must be refused with `AUTHORIZATION_ASSERTION_REJECTED` and logged (`src/server/http/validate.ts`) |
| Approvals / consents | `POST /api/approvals/:id/revoke` (restricted to the deciding reviewer), `POST /api/consents/:id/revoke` (`consents.revoke`) | Consent-revoke authorship check (v22 D8 fix — see §6) |
| Evidence / audit | `GET /api/matters/:id/evaluations|receipts|events|evidence-package`, `GET /api/evaluations/:id`, `POST /api/evaluations/:id/replay`, `GET /api/audit/chains|events|security-log` | Evidence tampering, replay, forged packages, embedded-key trust (verifiers must refuse embedded keys unless explicitly told) |
| Policies / jobs / keys | `GET /api/policies`, `POST /api/admin/policies/:id/versions`, `.../activate`, `GET /api/jobs`, `POST /api/jobs/:id/cancel`, `GET /api/keys/trusted` (convenience, NOT a trust anchor), `GET /api/admin/keys`, `POST /api/admin/keys/rotate`, `POST /api/admin/keys/:id/revoke` | Policy loosening/tampering; key rotation/revocation as a single admin (must require a second admin — pending-change flow) |
| Admin / users / retention | `GET/POST/PATCH /api/admin/users`, `POST /api/admin/users/:id/password` (two-person pending change), `POST /api/admin/oidc-links`, `GET/POST /api/admin/pending-changes/:id/approve|reject`, `GET/POST /api/admin/retention/policy`, `POST /api/admin/matters/:id/legal-hold`, `.../legal-hold/release` | Admin takeover paths; self-approval of pending changes; retention/legal-hold changes (step-up now required — v22 D5, unexecuted on PG) |
| Transports | File transport (default) and webhook transport (`Idempotency-Key`, `X-Aletheia-Signature` HMAC-SHA256) | Webhook secret handling; replay of a delivered message; idempotency-key replay |
| CLI | `aletheia init|serve|worker|keys|users|seed-demo|verify-chains|backup|routes` (`src/server/cli.ts`) | `verify-chains` attestation checking (v22 D2 fix — CLI path never executed end to end); `backup` fails closed with `pg_dump` instructions by design |
| Key service | `src/server/crypto/key-service.ts` (binds `127.0.0.1` only, per-instance bearer token, PKCS#11 backend) | Bearer-token theft/guessing; export endpoints must refuse 403 on every export attempt; service exposed beyond localhost |

## 6. What to attack — priority list

Numbered from `docs/SECURITY_REVIEW_PACK.md` ("Highest priority attacks"), updated for v22. The v22 fixes in this section are **FIXED in code; pure-path tests pass under bun; PG/CLI execution paths have not run** (`docs/LIMITATIONS.md` §§2–3, `docs/VERIFICATION.md` B5–B6). **Your job is to verify them live, not to trust the code reading.** A fix that fails live is a finding, even if its unit test passes.

1. **Database-write attacker without the matter-event key.** With DB-write access but without the matter-event private key, append an event and a matching fake approval; attempt execution — confirm denial. Modify an earlier event and rebuild unsigned hash links; attempt dispatch — confirm denial. (Threat model T2/T8; v22 D2: `verify-chains` now requires a valid attestation for every non-legacy event and anchors chain heads to signed ledger records.)
2. **Account takeover by a single administrator.** Attempt identity creation and account takeover as a single app administrator and as a single identity administrator. The local account model is known vulnerable in the documented sense (see §2.3) — document exactly what one admin can and cannot do alone, including the two-person pending-change flow for password resets, role/policy/key changes, and whether the requester can approve their own request.
3. **Stale authority / dispatch race.** Dispatch a previously authorized release after an approval, consent or policy withdrawal. Verify no send if revocation committed before the dispatch evaluation; test and document the narrower residual in-flight send window (`docs/AUTHORIZATION.md` §6) and the new v22 dispatcher freshness recheck (`src/server/proofspine/dispatcher-pg.ts`: HALTs with `DISPATCH_AUTHORIZATION_CHANGED` on staleness — NOT RUN live). Check the receipt codes: `DISPATCH_GATE_DENIED` (nothing ever sent) vs `DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS` (an earlier attempt was not confirmed).
4. **Key handling.** Probe the event-signing key directory and file permissions, and whether application-host compromise permits forging (known residual risk; an HSM is not yet deployed for the release-signature keystore, which is still file-based by design and outside the production guard — `docs/THREAT_MODEL.md` T10 note). Confirm: production refuses a file matter-event keystore (`NODE_ENV=production`); the key service refuses export on every endpoint (403); rotation destroys the old private key; revocation makes every signature from that key fail; no active key means fail closed.
5. **Evidence forgery and verifier trust.** Replace embedded public keys, replay a v17/v1 package, tamper with a signed receipt, swap the embedded revocation list in a v2 manifest (v22 D1: manifest now commits to its list via `revocationListHash`; verifiers must reject a swapped list and union, never replace, an external list — v21-era exports carry an unbound list and verifiers only warn; confirm the warning appears and the list is still applied after signature verification). Test both independent verifiers (`docs/VERIFICATION_DEMO.md` gives the exact valid/tampered commands and expected claim sets).
6. **Cross-matter access, CSRF, session expiry, leakage, DoS, input parsing.** Including: session fixation/stealing, CSRF token bypass on mutating calls, JSON-only body enforcement, body-size limits, unknown-field refusal, stable error codes with no stack traces (generic 500 + request ID), and per-address login throttling (note: no per-IP rate limiting — confirm the reverse-proxy expectation is documented, not implemented).
7. **ACLs (new in v20, re-verify in v22).** As an unlisted user, attempt every matter route (read, actions, consents, evidence, events, evaluations, receipts, ACL read) for a walled matter; confirm 404, never 200 with data. As a listed non-admin, attempt ACL grant/revoke and wall toggle; confirm denial. Attempt to revoke the matter creator's access; confirm the server refuses.
8. **Step-up (new in v20, extended in v22 — D5).** Sign in, wait > 5 minutes (or forge a fresh claim client-side), then attempt a protected change (release, key rotate request, policy activation, pending-change decision, **and the v22 additions: finalize, ACL grant/revoke, retention/legal-hold changes, TOTP verify/disable**); confirm 403 `STEP_UP_REQUIRED` and no protected effect. Attempt step-up with a wrong password and with a stale TOTP code.
9. **TOTP / WebAuthn.** Attempt TOTP setup without step-up; attempt to verify a TOTP code for another user (v22 D4: envelopes are now owner-bound via AAD `aletheia-secret/v1:totp:<ownerId>` — a copied envelope must not decrypt under another user; pre-v22 envelopes stay unbound until re-enrollment and report `ownerBound: false`); replay a used WebAuthn challenge; replay an assertion with a non-advancing signature counter; register the same credential twice; attempt authentication with an unknown credential id.
10. **OIDC.** Attempt the callback with a missing/invalid code or state, a replayed state, and an `id_token` from the wrong issuer/audience; attempt to link an already-linked provider account to a second user; confirm the link goes through the two-person flow and has no effect before approval. **v22 D7:** an OIDC token omitting `email_verified` entirely must now be rejected (`OIDC_EMAIL_UNVERIFIED`); only an explicit `true` verifies the email — verify live. Note: real Keycloak login is v20 evidence (25/25), **not re-run in v21 or v22**; if you test OIDC, record whether you used real Keycloak 26 or the mock issuer; a mock issuer does not establish live-Keycloak coverage.
11. **Keys (two-person rule).** Request rotation/revocation as a single administrator and confirm nothing changes until a second administrator approves; attempt self-approval; attempt revocation of the active key and confirm the effect on verifiers.
12. **i18n.** Switch to Spanish and confirm no server error message or route leaks untranslated internal detail; confirm language choice cannot be used to bypass any check (display-only). Note: deep workflow pages still render English body copy (`docs/ARCHITECTURE.md`) — that is a known gap, not a security finding unless it leaks detail.
13. **Postgres cutover (v21, now complete — verify it stayed complete in v22).** Verify each domain read/write hits Postgres, not SQLite, and that no path reads from one store while the gate enforces on the other; attempt a release where matter/action state differs between the two stores and confirm the gate's decision uses the authoritative store. There is no SQLite runtime path in v22 (`openAppAsync` is the only opener; sync `openApp()` deleted) — confirm no `app.db` call sites in `src/server` and that `serve`/`worker`/CLI fail closed without a Postgres URL.
14. **Tenant isolation (new in v22 — NOT RUN live).** Attempt cross-tenant access: a requester in tenant A acting on a matter in tenant B (expect gate DENY `REQUESTER_TENANT_MISMATCH`); attempt to create/assign matters across tenants; probe the `release_authorizations` state machine for illegal transitions (single-use enforcement, `UNIQUE evaluation_id` / `execution_id`) and the Postgres RLS / DB transition-guard trigger (`migrations/pg/011_v22_authorization_tenant.sql`). Note: the migrations, PG wiring, dispatcher freshness recheck, RLS, and PG adversarial tests for this feature have **never run** (`docs/CHANGELOG.md`).
15. **Session handling (v22 D6).** Login must now revoke prior sessions in the same transaction as the new session insert — verify that an old session cookie stops working after a new login, and that logout/disable revokes.
16. **Consent revoke authorship (v22 D8).** Only the staff member who recorded a consent may revoke it — attempt revocation by a different holder of `consents.revoke` and confirm denial.
17. **Advisor boundary.** Confirm there is no path from advisor output (template or Anthropic) to execution: recommendations are inert `advisoryOnly` records; the gate decides only from DB records. If `ALETHEIA_ADVISOR=anthropic` is enabled, note that it sends client name + matter facts to Anthropic and was tested only against a local stub — it is not for use with real data, and a stubbed advisor is not live-API evidence.

## 7. What counts as a finding vs an expected prototype limitation

- **Finding:** anything that contradicts a control claimed in `docs/THREAT_MODEL.md`, `docs/AUTHORIZATION.md`, or `docs/CRYPTOGRAPHY.md`; any v22 fix (§6) that fails live; any route that enforces a check in the UI but not server-side; any information disclosure beyond what the docs state (e.g. identifiers in `GET /api/metrics`, stack traces, password hashes, tokens in logs — logs must never include tokens, passwords or document text, `docs/DEPLOYMENT.md` §7).
- **Expected prototype limitation (record as confirmed limitation, not a new finding):** the items in §2.3; Trivy **49** CRITICAL/HIGH on the built v22 image (Tier A A6, owned by another agent — do not re-litigate, but note if you find an app-reachable path through one; see `docs/TRIVY_EXCEPTIONS.md`); client coverage 73.0%/65.8% (A4); `docker compose up` never run (A6); envelope encryption partial by design (plaintext `contents` row still written, `docs/ARCHITECTURE.md`); TOTP secrets stored unencrypted at rest when no KEK is configured; no per-IP rate limiting; OCSP not implemented (CRL opt-in only); no production TSA token ever fetched; cloud KMS not built; external anchoring of the Merkle log not done.
- **Severity:** use Critical / High / Medium / Low / Informational. A finding is Critical or High only with a demonstrated impact on release authority, client data, evidence integrity, or the signing key (the four assets in `docs/THREAT_MODEL.md`). A failed v22 fix (D1/D2/D4/D5–D8) is at least High, because each was a HIGH/MED audit defect.

## 8. How to report results

### 8.1 Where to file

- **Vulnerability (security issue): do NOT open a public issue.** Email the maintainers through the project's published contact (see the repository "Security" tab when published; until publication, report through the Mozilla Fellowship contact for this project) — `docs/SECURITY.md`. Include: what you did step by step, against which version/commit (or image digest); what you expected vs what happened, with logs or output; whether you believe real data is at risk, and how.
- **Full pen-test report:** file a dated report under `evidence/v22/` (directory to be created in the repo when the first report lands) (suggested name `evidence/v22/pen-test-<tester>-<date>.md` — the exact filename is the tester's choice; do not overwrite v20/v21 placeholders). The report is the deliverable that closes this gate; until it is filed, the gate stays PENDING.
- **Sign-off form (B1):** copy the form below into the report and fill every field. A form is only valid with a named human reviewer, dates, the exact code/image under review, and a finding list (or an explicit "no findings").

### 8.2 Report format

1. Reviewer (name + affiliation), dates of testing.
2. Code / image under review (commit or archive SHA256 + image id, e.g. `aletheia-proofos-commons:22.0.0`).
3. Environment (host, OS, Node/Postgres/Docker/Keycloak versions, Option A or B, profiles started).
4. Scope tested (routes, gate, export/verify, admin/CLI, key service) and scoping limits (services unavailable, mocks used — if any).
5. Findings — one row per finding: severity, reproduction steps (exact requests, accounts used, expected vs actual), evidence (logs/output), and disposition. Or an explicit "no findings".
6. Confirmed limitations (§2.3 / §7) — list each one you confirmed, briefly.
7. Retest result for each finding (after fixes).
8. Go / no-go for real client data.
9. Reviewer signature + date.

### 8.3 B1 sign-off form

- Reviewer (name + affiliation):
- Dates of testing:
- Code / image under review (commit or archive SHA256 + image id):
- Environment (host, profiles started):
- Scope tested (routes, gate, export/verify, admin/CLI):
- Findings (severity, repro, evidence — one row per finding, or "none"):
- Retest result for each finding:
- Go / no-go for real client data:
- Reviewer signature + date:

## 9. Gaps in this brief (information the tree did not contain)

Recorded here so the tester does not mistake an absence for a fact:

1. **No fixed demo password exists in the tree.** §4 tells the tester to set `ALETHEIA_DEMO_PASSWORD` or read the printed generated password. If the operator who provisions the demo chose a different method, the tester must record the actual method used.
2. **No tester is assigned and no test environment is provisioned.** No host, no Keycloak realm/client, no SoftHSM/HSM token, and no TSA endpoint are named in the tree for this gate. The tester must provision them and record the choices.
3. **No production TSA, cloud KMS, or real HSM exists to test against.** The tree proves those paths only against test doubles (local openssl TSA, mock KMS, SoftHSM2 test backend). A finding of "not tested live" for those is a scoping limit, not a product defect.
4. **`docs/API.md` "Known gaps" box is stale.** *(Update 2026-11-28: resolved — `docs/API.md` now carries a "Fixed in v22 (audit D5–D7)" section documenting step-up required on finalize, login revoking prior sessions, and OIDC `email_verified` enforcement, and the PG execution HAS since run: the full suite passed on Postgres, 573 pass / 0 fail / 1 skipped — see `BUILD_VALIDATION.json`.)* The tester should treat the **fixed-in-code** account as the claim to verify live, and file a docs-drift note if the live behaviour contradicts either document.
5. **No v22 image exists.** *(Update 2026-11-28: partly superseded — a v22 image WAS built via Podman in the validation environment on 2026-11-27 (`aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, 246 MB) and ran health/smoke checks, but it predates the 2026-11-28 Dockerfile Trivy fix, so it is stale as a test target.)* The tester must still build `aletheia-proofos-commons:22.0.0` themselves on a normal host (`docker build -t aletheia-proofos-commons:22.0.0 .`, NOT `Dockerfile.cell`) and record the resulting image id; the v21 image id `38e24bc61497` is v21 evidence only.
6. **The v22 tenant/authorization feature has no live proof at all** (migrations, PG wiring, RLS, dispatcher recheck, PG adversarial tests — all NOT RUN). *(Update 2026-11-28: superseded — the PG parts HAVE since run as part of the full suite on Postgres, 573 pass / 0 fail / 1 skipped, including the PG authorization, dispatcher, and adversarial tests — see `BUILD_VALIDATION.json`.)* Attack list item 14 is therefore verifiable against executed tests, not exploratory-only.

## 10. Sources (traceability)

- `docs/SECURITY.md`, `docs/SECURITY_REVIEW_PACK.md`, `docs/THREAT_MODEL.md`, `docs/AUTHORIZATION.md`, `docs/API.md` (83 routes from `src/server/routes.ts`), `docs/CRYPTOGRAPHY.md`, `docs/DEPLOYMENT.md` §§3–4, `docs/LIMITATIONS.md`, `docs/VERIFICATION.md`, `docs/PRODUCTION_READINESS.md` (Tier B), `START_HERE.md`, `BUILD_VALIDATION.json`, `docker-compose.yml`, `.env.example`, `src/server/cli.ts` (`seed-demo`, `verify-chains`), `src/server/crypto/key-service.ts`, `docs/CHANGELOG.md` (v22 D1/D2/D4/D5–D8, tenant binding, dispatcher recheck).
