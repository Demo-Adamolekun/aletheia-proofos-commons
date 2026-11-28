# OWASP ASVS mapping — Aletheia ProofOS v21

Standard: OWASP Application Security Verification Standard 4.0.3.
Level targeted: **Level 2** (standard; applications handling sensitive data).
Level 3 notes are marked where they apply. Requirement references below are by
chapter and control title; the human reviewer should confirm the numeric IDs
against the published ASVS 4.0.3 text — no ID is asserted here that was not
checked against the standard.

Status words: **Met** (evidence cited), **Partial** (control exists, gap or
unverified part named), **Not assessed** (no evidence in v21), **Gap**
(known missing control). This mapping is an automated-review proxy for the
Tier B human penetration test; it is not a substitute for it.

## V2 — Authentication

| Control (ASVS 4.0.3) | Status | Evidence |
|---|---|---|
| Passwords stored with a strong adaptive hash (scrypt, OWASP 2024 cost N=2^17, r=8, p=1; hashing off the main thread, bounded concurrency) | Met | src/server/config.ts:101, src/server/auth/users.ts; docs/THREAT_MODEL.md T12 |
| Account lockout + per-address failed-sign-in limit, uniform error message, 429 TOO_MANY_SIGN_IN_ATTEMPTS | Met | src/server/auth/users.ts:226–297; docs/THREAT_MODEL.md T12 |
| MFA: TOTP enrolment (setup + verify), login requires the code once enabled, password-alone rejected after enrolment | Met | src/server/auth/totp.ts, totp-store.ts, routes.ts /api/auth/totp/*; deployment test evidence/v21/docker-deployment-test.log (TOTP verify enabled, MFA sign-in ok, password-alone 401) |
| Step-up authentication for sensitive operations (TOTP setup, key operations) | Met | src/server/auth/stepup.ts; routes.ts requireStepUp; adversarial auth review (tests/adversarial/) pending as second check |
| Password reset: hashed single-use tokens, 60-minute expiry, supersede-on-reissue, enumeration blocked by generic responses | Met | src/server/auth/password-reset.ts; docs/THREAT_MODEL.md v19 addendum |
| CLI/admin-issued password must be replaced before any other use (403 PASSWORD_CHANGE_REQUIRED) | Met | src/server/auth/users.ts:88; deployment test log |
| OIDC via Keycloak (roles + MFA from token claims) | Partial | src/server/auth/oidc.ts; real Keycloak 25/25 in v20; OIDC claim-tampering probes are part of the adversarial auth review, not yet reported |
| Breached-password list check on password set | Not assessed | No evidence in v21; name it in the Tier B pen-test scope |

## V3 — Session management

| Control | Status | Evidence |
|---|---|---|
| Session cookie HttpOnly, Secure (production), SameSite=Strict | Met | Deployment test log (cookie flags checked); runtime-smoke.mjs |
| Per-session CSRF token, JSON-only bodies, token required on mutations | Met | src/server/routes.ts (x-csrf-token); docs/THREAT_MODEL.md T11 |
| Idle + absolute session expiry, revocation on logout / disable | Met | docs/THREAT_MODEL.md T11; tests/integration/identity-v19.test.ts |
| Session fixation (rotation on login) | Not assessed | Adversarial auth review probing; no v21 evidence yet |

## V4 — Access control

| Control | Status | Evidence |
|---|---|---|
| Role-based permissions, enforced server-side on every route (identity from session only, role checked at call time) | Met | src/server/auth/users.ts permissionsFor; docs/AUTHORIZATION.md; docs/THREAT_MODEL.md T2/T4 |
| Separation of duties / two-person rule (drafter cannot approve or redaction-review own work; approver ≠ drafter) | Met | Gate decision core/gate-decision.js; deployment test (execute-before-approval DENY 403, approval by reviewer only) |
| Admin cannot impersonate, draft, review or approve (role has no such permissions, cannot be combined) | Met | docs/THREAT_MODEL.md trust boundaries; docs/AUTHORIZATION.md |
| Single execution function; DB triggers require a PERMIT evaluation; route sweep for bypass routes | Met | docs/THREAT_MODEL.md T4; core/gate-decision.js |
| IDOR / cross-matter access | Not assessed | Adversarial auth review probing (tests/adversarial/); no v21 evidence yet |

## V5 — Validation, sanitization and encoding

| Control | Status | Evidence |
|---|---|---|
| Strict body schemas reject assertion fields (gate inputs built only from stored records) | Met | src/server/routes.ts (valibot parsing); docs/THREAT_MODEL.md T1 |
| Parameterized SQL everywhere (no string-built queries) | Met | src/server/db/*, src/server/domain/*; security lint (evidence/v21, 96 files, 0 violations) |
| React escaping + strict CSP (script-src 'self', no unsafe) | Met | Deployment test (CSP header checked); axe/E2E runs; docs/THREAT_MODEL.md T13 |
| Canonical JSON hashing (no ambiguous serializations accepted) | Met | core/canonical.js; core/verify-core.js; evidence-tamper tests |

## V7 — Error handling and logging

| Control | Status | Evidence |
|---|---|---|
| Stable error codes, generic 500 with request ID, no stack traces | Met | docs/THREAT_MODEL.md T14; src/server/routes.ts |
| Security events logged (failed logins, lockouts, resets) without leaking secrets | Met | src/server/auth/security-log.ts |
| Tamper-evident audit log (Merkle-chained, two-person approval, hash chains verified) | Met | core/merkle-log.js; verify-chains CLI (deployment test: 2 scopes valid); evidence/v21/gate-invariant-pg.json |

## V8 — Data protection

| Control | Status | Evidence |
|---|---|---|
| Signing keys via separate key service (SoftHSM2) or file keystore with passphrase; private keys never exported through any API (403 KEY_EXPORT_REFUSED) | Partial | src/server/crypto/key-service.ts, signer.ts; key-service 5/5 tests; matter-event runtime cutover DONE in v21 (ADR 020/021: openAppAsync passes the KeyServiceSigner, init signs via the service, production guard refuses a file keystore; deployment test 55/55 with the host key service). [v22 correction: the earlier text here said the cutover was NOT DONE, citing ADR 009 — that ADR is a v21-slice record written before the cutover landed; it is superseded, not current. See docs/DECISIONS.md ADR 009 v22 note.] Residual: the release-signature keystore is still file-based by design and outside the production guard; gate attestations are signed inside the SERIALIZABLE gate transaction (ADR 020 residual). |
| TOTP secrets encrypted at rest (KEK), legacy rows never silently rewritten | Met | src/server/auth/totp-store.ts |
| Envelope encryption for stored content (KEK held separately) | Partial | src/server/crypto/envelope.ts; plaintext `contents` row still written (docs/THREAT_MODEL.md v19 addendum) — does not yet reduce exposure of a DB copy |
| Key rotation + revocation (revoked key fails every signature; rotation destroys old private keys; no active key = fail closed) | Met | docs/THREAT_MODEL.md T10; tests/unit/key-service.test.ts; fail-closed tests |
| Retention / legal hold blocks purge at the domain layer | Partial | docs/THREAT_MODEL.md v19 addendum (assertNotUnderHold); retention / legal-hold / crypto-shredding drill PASSED in v21 (run 12: hold → purge refused 409; purge destroys content + envelope rows, chains stay valid; evidence/v21/prodops/retention-drill/). [v22 correction: the earlier text here said the drill status was pending — it passed; see docs/V21_FINAL_REPORT.md §4.] Residual: post-purge full export does not verify by design (ADR 014). |

## V9 — Communications

| Control | Status | Evidence |
|---|---|---|
| HSTS when Secure (max-age=31536000; includeSubDomains) | Met | src/server/http/server.ts:38 |
| TLS termination via reverse proxy (Caddyfile.example); Secure cookies in production | Met | deploy/Caddyfile.example; deployment test |
| SMTP transport TLS flag; plaintext SMTP only for localhost/Mailpit | Met | docs/THREAT_MODEL.md v19 addendum; docker-compose.yml mailpit profile |

## V10 — Malicious code

| Control | Status | Evidence |
|---|---|---|
| Dependency scanning (Trivy image scan, npm audit, osv-scanner) with findings listed, not hidden | Partial | Trivy 0.76.2: **49 CRITICAL/HIGH on the built v22 image** (1 CRITICAL zlib, no bookworm fix; 34 Debian HIGH, no bookworm fix; 4 Debian HIGH fixable libpam; 10 Node HIGH in bundled npm, not app-reachable) — per-finding exceptions in `docs/TRIVY_EXCEPTIONS.md`. npm audit 0, osv-scanner 0. Follow-up is a base-image upgrade, not an app change. |
| SBOM (CycloneDX, 305 components) | Met | evidence/v21/sbom.cyclonedx.json |
| Pinned base image by digest; reproducible build from the committed lockfile | Met | Dockerfile (node@sha256:e9f565…); evidence/v21/docker-build.log (npm ci, 91 packages) |
| Security lint as a build step (96 files, 0 violations) | Met | evidence/v21/docker-build.log; scripts/security-lint.mjs |

## V11 — Business logic

| Control | Status | Evidence |
|---|---|---|
| Release gate: no execution without PERMIT; no "delivered" without a signed receipt; fail closed on DB/key/policy unavailability | Met | core/gate-decision.js; docs/THREAT_MODEL.md T16; deployment test (DENY before approval, PERMIT after) |
| Race/duplicate protection (BEGIN IMMEDIATE, unique constraints, idempotency keys, dispatch re-check, SKIP LOCKED leases) | Met | docs/THREAT_MODEL.md T5; load report evidence/v21/load-report.json (duplicate-execution race 1 permit / 9 deny) |
| Redaction review bound to the payload hash; automated scan as a safety net | Met | docs/THREAT_MODEL.md T6; deployment test (phone#1 found, review recorded) |

## V13 — API

| Control | Status | Evidence |
|---|---|---|
| All API input validated server-side; no client-supplied authorization facts trusted | Met | V5 rows above; docs/THREAT_MODEL.md T1/T2 |
| Generic errors, request IDs (no identifier leakage in /api/metrics — route templates and counts only) | Met | docs/THREAT_MODEL.md v19 addendum |

## V14 — Configuration

| Control | Status | Evidence |
|---|---|---|
| No secrets in repo/history; .env and *.pem excluded from the build context and the deliverable | Met | .dockerignore; Dockerfile; repo checks |
| Secrets from a secret store / env file, never committed (POSTGRES_PASSWORD, KC_BOOTSTRAP_ADMIN_PASSWORD, ALETHEIA_KEY_PASSPHRASE) | Met | docker-compose.yml header; docs/ENVIRONMENT.md |
| Non-root runtime user (aletheia, uid 999), read-only-able layout, healthcheck | Met | Dockerfile; docker inspect (user=aletheia, healthcheck present); deployment test |
| Production-host requirements documented (setns, cgroup v2, storage driver) | Met | docs/PRODUCTION_READINESS.md §Tier A (Docker row); evidence/v21/docker-run.log |

## Level 3 notes

ASVS Level 3 (advanced, e.g. for high-value transactions) additionally expects
centralised, tamper-evident logging with external anchoring and formal
verification of critical flows. Status: **not met** — external Merkle
anchoring is NOT DONE (live TSA timestamps a tree head locally only;
see docs/CRYPTOGRAPHY.md §9 and docs/DECISIONS.md ADR 008 — the
earlier citation to ADR 009 here was wrong; ADR 009 is about the key
service, not anchoring), and there is no formal
verification. Level 3 is out of scope for the v21 pilot; it is a Tier B /
future-work item, not a pilot blocker.

## Gaps carried into the Tier B pen-test scope

1. Breached-password list check (V2).
2. Session fixation / rotation on login (V3).
3. IDOR across matters/actions (V4) — adversarial review probing now.
4. OIDC claim-tampering (V2) — adversarial review probing now.
5. Everything marked Not assessed above, plus the open Trivy base-image findings.
