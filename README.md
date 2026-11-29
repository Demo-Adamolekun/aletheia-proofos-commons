# Aletheia ProofOS Commons v22

Aletheia ProofOS Commons is an open-source reference implementation for verifiable, authorization-bound proof systems, built by the Santa Barbara Legal Clinic. It lets a small organization approve a consequential action — such as releasing a document or a decision — and later prove who approved what, on what evidence, and under which policy, without depending on the original system or a vendor to verify it. AI may recommend; people decide; the Proof Spine enforces the authorization and preserves the evidence.

**Status as of 28 November 2026: DEVELOPMENT BUILD, NOT PRODUCTION READY
(NO-GO — see [docs/VERIFICATION.md](docs/VERIFICATION.md)).**

**Website and live demo.** A public landing site for this project and a live demo of the app are in progress (November 2026). The demo will run on synthetic data only. Links will appear here once they are live.

## How we got here

v22 is the latest in a lineage that runs from the first proof-architecture designs (V1, 2026) through the working software of v17–v22: a Codespaces demo pilot (v16), first working software (v17), an in-progress rebuild (v18), evidence format v2 (v19), an 8.0/10 build (v20), and the full Postgres cutover (v21) came before it. The full lineage, with the verified numbers and the limits each version's own report stated, is in [docs/VERSION_HISTORY.md](docs/VERSION_HISTORY.md). v22 is the current version and the one to run; the earlier versions are the history, not the submission.

## Quickstart

Prerequisites: Node.js >= 22.13.0, PostgreSQL 16, Python 3.11+ (only for the independent verifier). No other runtime dependency.

```sh
cp .env.example .env        # then edit it: set the Postgres URLs and secrets
npm ci --no-audit --no-fund # frozen lockfile; never `npm install` for a release build
npm run build               # strict type-check + React bundle + offline verifiers
```

PostgreSQL setup (roles first, then migrations — the app never migrates as the app role): create the three roles with `migrations/pg/roles.sql` as a superuser (exact command in [`START_HERE.md`](START_HERE.md)), then apply migrations:

```sh
npm run db:migrate
```

Start the demo:

```sh
npm run build && node --disable-warning=ExperimentalWarning dist/src/server/cli.js init --admin-email you@your-org.example
npm run dev                 # serves on http://127.0.0.1:8080
npm run db:seed             # synthetic demo users + matters, labelled synthetic
```

Check it is alive: `curl -fsS http://127.0.0.1:8080/api/health`. For the full verification commands (`npm run validate`, the Python verifier, the offline verifiers), see [`START_HERE.md`](START_HERE.md). The container route (`docker compose up`) has never run anywhere yet — do not treat it as verified.

**Evidence in this repo.** This repository contains the source, the
documentation, and the small evidence sets: `evidence/v19/conformance/` (102 files),
`evidence/v20/` (35 files), and `evidence/v18/` (the two JSONs the v19
tests read). The full v21 and v22 evidence archives are not included
because of their size; the executed results are recorded in
[`BUILD_VALIDATION.json`](BUILD_VALIDATION.json), and the underlying
logs are retained by the maintainer. Some documents in this repository
cite evidence files that are not included here; those citations refer
to that retained validation archive. The 14 binary TSA fixtures
(`tests/fixtures/tsa/*.der`, `*.tsr`) are not committed as
binaries, but they are included as base64 text (`*.b64`) and are
regenerated with SHA-256 verification on every build
(`scripts/decode-tsa-fixtures.mjs`, called first by `scripts/build.mjs`).
v22 is the security-hardening rebuild of the v21 codebase (see
[docs/V21_BASELINE_AUDIT.md](docs/V21_BASELINE_AUDIT.md) for the v21
baseline and [V21_TO_V22_ENGINEERING_AUDIT.md](V21_TO_V22_ENGINEERING_AUDIT.md)
for what v22 changed and what it did not verify). The v21 verdict carries
forward: safe only for pilot / synthetic data, in the configuration actually
tested (single container, local auth + TOTP, Postgres gate, host key service,
file transport). No real client data until Tier A is green and Tier B human
sign-off exists (independent pen test, human screen-reader audit, separate
human auth/crypto review).

## What v22 changed (verified where stated, not assumed)

**Fixed in code (audit D1/D2/D4–D8, D15).** The v2 evidence manifest now
commits to its embedded revocation list (`revocationListHash`); both
verifiers reject a swapped list and union an external list instead of
letting it replace the embedded one. `aletheia verify-chains` now requires
a valid attestation for every non-legacy event and anchors chain heads to
signed ledger records. TOTP envelopes are owner-bound. Step-up is required
on finalize, ACL, retention/legal-hold, and TOTP changes; login revokes
prior sessions; OIDC tokens omitting `email_verified` are rejected; consent
revoke is restricted to the recording staff member. `seed-demo` refuses to
run in production unless `ALETHEIA_ALLOW_DEMO_SEED=1`. The flipped
adversarial tests pass under bun (crypto 42 pass / 1 skip, auth 26 pass /
3 skip, Python verifier 15 tests OK / 1 skipped). **Validated 2026-11-27:**
the Postgres and CLI execution paths for these fixes were exercised — the
full node suite on Postgres is 574 tests, 573 pass / 0 fail / 1 skipped
(the skipped roles test passed 3/3 on a separate run), and the CLI test
exercises seed-demo, verify-chains (D2), key rotation, revocation, and
backup. See [BUILD_VALIDATION.json](BUILD_VALIDATION.json) and the audit.

**New in v22.** Explicit authorization state machine with single-use
consumption persisted in Postgres (`release_authorizations`, migrations
`pg/011` + SQLite `009`), tenant binding (`tenants`, `user_tenants`,
`matters.tenant_id`) with RLS defence-in-depth, dispatcher freshness
recheck, production startup security gate, verifier claim reporting
(`verifiedClaims` / `unverifiedClaims` / `warningClaims`), a public
`#/demo` page with a licensing vertical slice (`examples/licensing-decision`,
`examples/public-benefits-review`), a `licensing` matter category seeded
by `seed-demo`, ARIA tabs / manifest preview / Verify status distinctions,
and rewritten deployment/CI/governance docs (83-route API reference,
41-table data model, `production-ci.yml`, `.devcontainer`).

**What v22 did NOT close.** Client coverage was **75.0% branch
(973/1297)** in the v22 re-measurement (target 80% not met — 65
branches short; the v22 line % is not reported from the 7-input
converter merge); the gap5 e2e test has since closed it locally to **87.0% branch (1,193/1,372)**, not yet CI-verified; Trivy lists **49 CRITICAL/HIGH**
on the built v22 image (was 48 in v21; +1 libzstd HIGH), freshly
scanned 2026-11-27 with Trivy 0.76.2 — see `docs/TRIVY_EXCEPTIONS.md`
for the per-finding exceptions; that scan predates the libzstd pin, and the CI Trivy gate **passed** in run #31 (see below) and again in run #37 — 0 fixable CRITICAL/HIGH in the freshly built image; `docker compose up` has still never
run anywhere; `docker build` could not run in the validation
environment (kernel restrictions), but the
same Dockerfile **was** built via Podman (image
`aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, 246 MB) and the
image ran health/smoke checks; **ZAP baseline ran 2026-11-27** against
that image (0 fail, 1 informational warn, 61 pass); the 20-repeat
suite run closed 2026-11-28 (20 clean data points, 573 pass / 0 fail
each — see `BUILD_VALIDATION.json`). GitHub CI status is tracked on the [Actions page](https://github.com/Demo-Adamolekun/aletheia-proofos-commons/actions). The latest run checked here (#37, 29 November 2026, commit `617aaa94`, ~41m) finished 10 passed / 0 failed — the second fully green CI run (the first was #31). Run #37 tested the fix for the run #32 multiprocess flake (commit `53d486d7`: a post-claim dispatcher throw now re-queues the message with backoff instead of stranding it behind its 120s lease); its Integration job passed, so the multiprocess test is green in CI. The Trivy image scan gate passed (0 fixable CRITICAL/HIGH in the freshly built image; the step fails on fixable CRITICAL/HIGH only, `ignore-unfixed: true`), the runtime smoke test passed in CI again (Docker job green in runs #31, #32, #33, #36 and #37), and mutation and coverage passed (server/core only; exact mutation/coverage counts were not read from the run's logs). Note: no full Trivy scan table was read from the CI log, so unfixed findings, if any, are unconfirmed — run #29's scan had shown exactly 1 finding total (the fixable CVE-2026-124851, now pinned), which is the basis for expecting 0 total. Client coverage is measured locally only — 87.0% branch on web/src (1,193/1,372), not CI-verified. Typecheck, the build, the full suite, and
the Postgres tests ran and passed during validation
(see [BUILD_VALIDATION.json](BUILD_VALIDATION.json)); `docker compose
up` must still run on a standard host before any production
claim. Multi-tenancy is a foundation, not a finished
product (no membership provisioning UI/API, no per-request tenant
selection). Legacy v21 v2 exports carry an unbound revocation list
(verifiers warn); pre-v22 TOTP envelopes stay unbound until
re-enrollment.

## v21 baseline (carried forward)

PostgreSQL 16 is the system of record (ADR 020 full cutover; no SQLite
runtime path). Final v21 verification on the final tree: full suite
**536 tests, 536 pass / 0 fail / 0 skipped** on Postgres; server/shared
coverage Node 95.32% line / 85.45% branch (both pass the 90%/80%
targets); mutation **55/55 killed (100%)**; gate invariant 11,877 ops /
0 violations on Postgres; live TSA 16/16; key service 5/5 on SoftHSM2;
Docker image built and the deployment test passed **55/55** end to end.
Scores, limitations and exact recorded commands are in
[docs/V21_FINAL_REPORT.md](docs/V21_FINAL_REPORT.md). The v21
evidence-matrix headline ("16 DONE / 10 PARTIAL / 41 NOT RUN") is
slice-scoped, and its full-suite section cites the 325-test baseline,
not the final 536-test run (audit D12).

## What v21 adds over v20

**Identity and release gate.** Generic OIDC (Keycloak-compatible discovery + JWKS,
RS256, tested against a local mock issuer — no real Keycloak was run), TOTP MFA
(RFC 6238) and a WebAuthn skeleton (software P-256 only, no hardware), step-up
authentication (< 5 min, server-enforced) for protected changes, two-person approval
for account/role/policy/key changes, and per-matter ethical walls / ACLs.
13,440-state / 116,152-edge bounded identity model check and a 10,000-operation
live-API invariant check (0 violations) against the real HTTP server.

**Evidence and verification.** Evidence format v2 (schema in
`evidence/v19/evidence-package-v2.schema.json`) with 100 signed conformance vectors
(50 positive / 50 negative) verified 100/100 by **both** the JavaScript and Python
verifiers; RFC 9162-style signed Merkle transparency log with inclusion and
consistency proofs; signed key revocation; salted commitments; signed matter **and**
system event chains; a trusted migration checkpoint for legacy v17 matters that
records the observed head and explicitly does **not** re-sign history. HSM/KMS is an
interface with a software test backend and a mock KMS server — **no real HSM,
SoftHSM2, cloud KMS or external TSA was used**; the TSA client handles the local
test token format and reports production CMS tokens as unsupported.

**Build and reproducibility.** `npm install` works from the registry and
`package-lock.json` is committed; `npm run build` type-checks server + React web
client (all 13 web files migrated to TS/TSX) and fails loudly if any bundle artifact
is missing. Security lint, CycloneDX SBOM, hadolint-clean Dockerfile and a
validated compose file (Postgres / Keycloak / Mailpit as opt-in profiles).

## Security limitations that block production

* No independent penetration test, no human screen-reader audit, no separate human
  auth/crypto code review. This has not been independently reviewed.
* File keystores remain the only production signing backend for the release
  key; HSM/KMS adapters are interfaces with test backends. An attacker who controls
  the application host or keys can still create apparently valid evidence.
* The production gate runs on PostgreSQL 16 (v21 full cutover); the only
  SQLite that remains is the test-only `SqliteStore`, built directly by the
  test harness and never by a production path.
* Docker image built (aletheia-proofos:21.0.0, 38e24bc61497, 240 MB) and the
  deployment test passed 55/55 via containerd; `docker compose up` has still never
  run (blocked by libnetwork setns in v21; no Docker daemon in the v22 validation
  environment). Systemd unit and Caddy example were validated by lint / YAML
  parse only — never run.
* In v21, `npm audit` could not run (the registry returned 403 `policy_denied` on
  the audit endpoint), so no high/critical fixes were applied on that basis. Run
  `npm audit` in an environment where the endpoint is reachable before relying
  on it.
* TOTP secrets are stored unencrypted at rest (no KMS/envelope wrapping yet);
  envelope encryption still writes the plaintext `contents` row; no retention
  delete/purge path; rate limiting is per-process, not distributed.
* The TSA client does not verify production CMS SignedData/X.509 tokens; the
  external timestamp in a v2 package comes from the token itself and verifiers
  warn about it — pin TSA keys out of band.
* A verifier cannot establish that recorded statements are factually true or that
  every consequential event was captured.

## Run what is verifiable

```sh
npm ci
npm run build
npm run typecheck
npm test
npm run test:python
node scripts/model-check-gate.mjs
node scripts/differential-check.mjs
node scripts/fuzz-gate.mjs
```

The TypeScript integration tests additionally require the committed lockfile's
dependencies; `npm ci` is the reproducible path. Postgres tests need
`ALETHEIA_TEST_POSTGRES_URL` set to a disposable database (see
`docs/VERIFICATION.md`). See
[docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) and
[docs/LIMITATIONS.md](docs/LIMITATIONS.md).

**Key revocation and tampered evidence.** Revocation is a signed, dated
Ed25519 list (`src/server/crypto/revocation.ts`); revoking a key invalidates
every signature it ever made, because `signedAt` can be backdated by a
compromised key. That is covered by
`tests/integration/evidence-tamper.test.ts:244` (records signed before a
rotation still verify; a revoked key fails everything it signed — both
verifiers reject with `KEY_REVOKED`) and by
`tests/integration/fail-closed.test.ts:87` (revoke the active key as a
simulated compromise, recover by rotating); the admin UI rotation flow,
which needs a second administrator's approval, is exercised in
`tests/e2e/v21-client-admin.e2e.mjs`. Tampered packages are rejected by
both the Node and Python verifiers — see
`tests/integration/evidence-tamper.test.ts:166` and `docs/VERIFICATION.md`
(A10); `docs/REVIEWER_FAST_PATH.md` has the tamper demo steps.

**This development increment is not suitable for real client records.** No real
client data is included. All bundled export fixtures are synthetic. The inherited
v17/v18 source, design and original claims remain available in
[docs/V17_README.md](docs/V17_README.md),
[docs/V17_CLAIMS_AND_EVIDENCE.md](docs/V17_CLAIMS_AND_EVIDENCE.md),
[docs/V17_KNOWN_LIMITATIONS.md](docs/V17_KNOWN_LIMITATIONS.md) and
[docs/V18_FINAL_REPORT.md](docs/V18_FINAL_REPORT.md).
