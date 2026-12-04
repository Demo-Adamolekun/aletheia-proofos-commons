# V21 → v22 Engineering Audit — Aletheia ProofOS Commons

**Date:** 2026-11-27. **Validator:** validation + packaging agent (final step).
**Scope:** the v22 working tree at `~/workspace/work/v22-build/aletheia-proofos-commons-v22/`
against the v21 baseline in `docs/V21_FINAL_REPORT.md` and the phase-agent notes in
`~/workspace/work/v22-build/_coord/` (agent-a-baseline, agent-b-notes, agent-c-notes,
agent-d-notes). The v21 source package and zip were not modified. **Update
2026-11-28:** this audit has since been validated (see `BUILD_VALIDATION.json`
and `docs/VERIFICATION.md`), and the v22 build **was** published to GitHub
2026-11-28 (public repo `github.com/ewhisktennesse/aletheia-proofos-commons`);
nothing has been submitted to Mozilla. Every result below was executed in this
environment unless explicitly marked NOT RUN / BLOCKED.

## 1. Original assessment (v21, as delivered 2026-11-24)

v21 scored 8/10 in all eight dimensions (production average 8.0, overall 8.5).
536 tests passed / 0 failed / 0 skipped on Postgres; mutation 55/55 killed;
server coverage 95.32% line / 85.45% branch; client 73.0% line / 65.8% branch
(80% target NOT met); Docker image `aletheia-proofos:21.0.0` (38e24bc61497,
240 MB) built via `Dockerfile.cell` with deployment test 55/55. Verdict: **NOT
production-ready, NO-GO** — Tier A open: client coverage, Trivy 48 CRITICAL/HIGH,
`docker compose up` never ran; ZAP ran 2026-11-27 and the 20-repeat run closed 2026-11-28 (see `BUILD_VALIDATION.json`); Tier B human gates
(pen test, screen-reader audit, crypto review) pending. Pilot / synthetic-data
only.

## 2. Baseline (Agent A, docs/archive/V21_BASELINE_AUDIT.md)

77 capabilities classified: 35 verified, 8 unverified, 20 partial, 1 simulated,
0 placeholder, 6 planned, 5 defective, 2 unsupported-claim-absent.
Top defects: **D1** revocation-list stale downgrade; **D2** verify-chains
ignores attestations; **D4** TOTP envelope not owner-bound; **D5** step-up
gaps; **D6** login doesn't revoke sessions; **D7** OIDC `email_verified`
omission; **D8** consent-revoke authorship; **D9** client coverage 65.8%
branch vs 80%; **D10** compose never ran / main Dockerfile never built.
Agent C added **D11** (admin e2e: TOTP still enabled at sign-in → 401
MFA_REQUIRED) and **D15** (seed-demo had no production guard).
The validator added **D31** (see §3.3) — the next free ID in the baseline
series D1–D30 — for the SIGNED_IN_FUTURE / chain-clock defect found in the
v22 tree as delivered.

## 3. Defects found by the validator in the v22 tree as delivered

The phase agents' work was real, but the v22 tree as delivered did not pass
its own checks. The validator found and fixed the following (details in
`~/workspace/work/v22-build/_coord/validation-notes.md`):

1. **Typecheck failed on arrival — 30 errors, server `tsc` exit 2** (web exit 0).
   No v22 agent had run typecheck. Worst: `src/server/cli.ts` had dropped the
   `auth/users.js` import, so `aletheia users` and `aletheia seed-demo` would
   have thrown ReferenceError at runtime (esbuild does not check names).
   Other errors: transition-table typing, JSDoc types in `core/verify-core.js`,
   `KeyMetadata` annotations in three test files, a missing required 3rd arg
   (`nowIso`) in `tests/unit/authorization-v22.test.ts` (runtime left
   issuedAt/expiresAt/createdAt undefined), a `??` fallback in dispatcher-pg.
   **Fixed; typecheck now server exit 0, web exit 0.**
2. **Advisor-boundary test failed under node** — repo root was a fixed 2-level
   climb, correct from source under bun but wrong from `dist/` under node
   (found 0 advisor sources). **Fixed** (walk up to package.json); 4/4 pass.
3. **Full suite on Postgres: 5 failures (568/574) — all fixed:**
   - §9 idempotency / cross-action evaluation (2) and multiprocess 20-way race
     (1): **D6** — a second login as the same user revokes the first session,
     so tests logging the same caseworker in twice got 401 on execute. Test-side
     fixes (second caseworker user `caseworker2` / `cw2@test.invalid`). The
     403-vs-400 in §9 subtest 3 was a consequence of the same 401 (no
     evaluationId was ever minted), not a contract change.
   - Dispatcher "recheck fails closed" (1): v22 migration 011 FK
     `release_authorizations.evaluation_id → gate_evaluations(id)` blocks the
     test's DELETE (23503); the test's `finally` re-INSERT then threw 23505
     duplicate key, masking the real error. Test-side fix (drop/re-add the FK
     around the DELETE).
   - Review-findings §3 "a rejection stands until withdrawn" (1): **D31 —
     SIGNED_IN_FUTURE / chain-clock (HIGH, a real v22 source defect).**
     `verifyEnvelope` rejects signatures >5 min in the future
     against the wall clock by default — contrary to Agent B's notes ("without
     a clock the check is skipped"). The PG release path
     (`requireAuthenticatedChainPg`, events-pg.ts — a duplicate of the events.ts
     check that Agent B did not update) verified attestations against the wall
     clock, so a legitimate approval attestation signed at harness-manual-clock
     time (+3600 s) was rejected as SIGNED_IN_FUTURE → 503
     MATTER_EVENT_BAD_SIGNATURE on execute. **Fixed in both chain checkers:**
     each attestation is now verified as of its event's own `occurredAt`
     (the signedAt === occurredAt field check already pins the time).
     The signing.ts doc comment was corrected the same way.
4. **Bun sweep vs node suite divergence (explained, not a defect).** Bun sweep
   re-run: 365 pass / 141 skip / 14 fail / 7 errors — the same 14 failures
   Agent B reported (9 distinct pre-existing/environmental: key-service needs
   `dist/`, 2 integration files compute repo root wrong from source,
   percent-encoding 404-vs-400 under bun). Under node (the real pipeline)
   those bun-only failures do not occur; the node suite is the authority.

## 4. Corrections (what v22 changed vs v21, verified by execution where stated)

| Area | Change | Evidence |
|---|---|---|
| D1 | Revocation-list staleness now fails closed (stale list rejects, not downgrades) | PG suite green; verifier demo (see §5) |
| D2 | verify-chains now checks attestations (fully recomputed tampered chain fails) | CLI test ok 51, "FIXED-IN-v22, D2" |
| D31 | Chain-clock: each attestation now verified as of its event's own `occurredAt`, in both chain checkers (events.ts and events-pg.ts); signing.ts doc comment corrected | Full suite on Postgres green (574/574, §5); the §3.3 review-findings test that failed with 503 MATTER_EVENT_BAD_SIGNATURE now passes |
| D4 | TOTP envelopes owner-bound | Auth-adversarial suites pass (Agent B); PG suite green |
| D5 | Step-up gaps closed | Auth-adversarial suites pass (Agent B); PG suite green |
| D6 | Login revokes prior sessions | §9 / multiprocess tests now pass *because* the revocation is real (tests had to use a second user) |
| D7 | OIDC `email_verified` honoured | Auth-adversarial suites pass (Agent B) |
| D8 | Consent-revoke authorship enforced | Auth-adversarial suites pass (Agent B) |
| D11 | Admin e2e TOTP root cause fixed | Code fix in tree; e2e green in the PG-mode harness (27 steps, 0 console errors); Playwright multibrowser e2e NOT RUN (no browsers) |
| D15 | seed-demo production guard | `NODE_ENV=production` refuses unless `ALETHEIA_ALLOW_DEMO_SEED=1`; CLI test ok 100 exercises seed-demo |
| Licensing | `licensing` matter category + seed matter + labels | CLI test ok 100; category in MATTER_CATEGORIES |
| State machine | Authorization lifecycle + binding validation + PG persistence (migrations 011/009) | PG suite green incl. dispatcher, execution-pg, roles tests |
| RLS | Tenant foundation + RLS (defence-in-depth, not FORCE) | Roles test 3/3 pass after roles.sql pass 2 |
| Verifier | Claim reporting; Python + JS verifiers agree on valid and tampered packages | docs/VERIFICATION_DEMO.md (executed) |
| Docs | README refreshed to v22; CHANGELOG; 15 docs; D-status updates; Dockerfile/VERIFICATION/DEPLOYMENT corrected to the validator's executed record | Files in tree |
| Packaging | `aletheia-proofos-commons` 22.0.0, MPL-2.0 LICENSE at root, `private: true` kept; compose postgres out of profile; secrets fail-closed | package.json, LICENSE, secret scan |

## 5. Regression protections (executed)

- **Full node suite on Postgres: 574 tests, 573 pass, 0 fail, 1 skipped, exit 0**
  (~213 s). The 1 skip (postgres-roles test, needs `ALETHEIA_TEST_POSTGRES_APP_URL`)
  was executed separately after `roles.sql` pass 2: **3/3 pass**. Effectively 574/574.
- **Typecheck:** server exit 0, web exit 0. **Build:** `npm run build` exit 0.
- **Lint:** `lint:security` exit 0 (99 files); `lint:boundaries` exit 0 (0 errors,
  11 no-circular warnings). **`npm audit --omit=dev`:** 0 vulnerabilities.
- **Python verifier:** 15 tests OK (skipped=1); `--self-test` passed.
- **Independent verification demo (docs/VERIFICATION_DEMO.md):** valid v2 package
  verifies exit 0 under both JS and Python verifiers (14 verified / 0 unverified
  claims, identical); tampered copy (PERMIT→DENY) fails exit 1 under both
  (unverified: manifest.coverage, signatures, attestation, evaluations, receipts;
  identical). Original untouched.
- **Secret scan:** no `BEGIN * PRIVATE KEY` content; no `.env`; 7 `.pem` all public
  TSA certs; prodops `keys/private/` dirs empty.
- **Bun sweep:** 365/141/14/7 — same 14 pre-existing/environmental failures as v21-era.
- **Docker build:** attempted 4 ways, BLOCKED by kernel permissions (see §7) —
  not a tree defect.

## 6. Final assessment — weighted scores (directive framework)

Weights: Architecture 12%, Code quality 10%, Authorization+security 15%,
Crypto+verification 10%, Functional completeness 10%, Deployment 12%,
Testing 12%, Database 6%, UX+accessibility 5%, Open-source governance 5%,
Public interest 3%. Computed exactly (script); no category is 10/10 — every
category has material unresolved deficiencies (see §7).

| Category | v21 | v22 | v22 evidence / limiter |
|---|---:|---:|---|
| Architecture | 8.0 | 8.5 | State machine + PG persistence + tenant foundation; residual: two duplicated chain checkers (events.ts / events-pg.ts) can diverge again |
| Code quality | 8.0 | 8.5 | Typecheck + lint green after validator fixes; residual: the 30-error typecheck failure and the missing cli.ts import shipped in the delivered tree |
| Authorization + security | 7.0 | 8.5 | D1/D2/D4–D8 fixed and executed on PG; residual: dispatcher TOCTOU narrowed not closed; RLS not FORCE; legacy unbound revocation lists; pre-v22 TOTP envelopes unbound until re-enrollment |
| Crypto + verification | 7.0 | 8.5 | Verifier demo executed, both verifiers agree; D31 chain-clock fix; residual: human crypto review pending; legacy unbound revocation lists warn |
| Functional completeness | 8.0 | 8.5 | Licensing category + seed-demo guard; residual: template advisor has no licensing text; `released`/`verified` states not wired end-to-end |
| Deployment | 7.0 | 8.0 | Main Dockerfile built via Podman (image `aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, 246 MB); Trivy freshly scanned the built image (49 CRITICAL/HIGH, see `docs/TRIVY_EXCEPTIONS.md`); ZAP baseline ran; residual: `docker compose up` never ran; `docker build` kernel-blocked in this VM |
| Testing | 8.0 | 8.5 | Full suite 574/574 executed green on PG; mutation re-run 55/55 killed; server coverage re-run (Node 95.15%/85.11%, c8 95.4%/83.6%); 20-repeat closed 20/20 clean; residual: client coverage 75.0% branch vs 80% (D9 open); Playwright e2e NOT RUN |
| Database | 8.0 | 8.5 | Migrations 011/009 executed; roles test 3/3; residual: RLS not FORCE; SQLite has no RLS |
| UX + accessibility | 7.0 | 7.5 | Demo page, ARIA tabs, i18n parity; residual: e2e NOT RUN; screen-reader audit pending |
| Open-source governance | 7.0 | 8.5 | MPL-2.0 LICENSE, package renamed, `private: true`; residual: SBOM is an inventory only (no CycloneDX, no provenance); CI never ran |
| Public interest | 8.0 | 8.5 | Licensing + public-benefits examples, demo page; residual: no real-world deployment evidence |
| **Weighted overall** | **7.53** | **8.39** | **Δ +0.86** |

## 7. Residual limitations — what is NOT closed

- **Classification: C — development-only / pilot with synthetic data only. NO-GO
  for production.** The v21 NO-GO verdict stands: Trivy 49 CRITICAL/HIGH on the
  last scanned image (Dockerfile fix applied 2026-11-28, unverified until the CI
  rescan); `docker compose up` never ran; human Tier B gates (pen test,
  screen-reader audit, auth/crypto review) pending; GitHub CI run twice and
  failed (no green run yet). Closed since this audit was written: ZAP baseline
  ran (0/1/61), the 20-repeat run closed 20/20 clean, mutation and server
  coverage were re-run in v22 (see `BUILD_VALIDATION.json`).
- **Docker build BLOCKED (environment):** daemon 29.1.3 runs; attempts —
  (1) default daemon: iptables NAT `Permission denied` (no NET_ADMIN);
  (2) `--iptables=false --bridge=none` + overlayfs: overlay mount `invalid argument`;
  (3) + vfs driver: "network bridge not found" on RUN steps;
  (4) + `--network=host`: runc `setns: operation not permitted` — no container
  process can start in this VM. Same class of block as v21's libnetwork setns.
  Procedure on a normal host: `docker build -t aletheia-proofos-commons:22.0.0 .`
  then `trivy image aletheia-proofos-commons:22.0.0` then `docker compose up -d --build`.
- **Not executed:** Playwright e2e (no browsers),
  `npm run validate` as a single command (its components were executed individually),
  GitHub CI green run (runs #1 and #6 failed), human Tier B gates.
  Executed since this audit was written: Trivy scan (49), ZAP baseline,
  20-repeat run (closed 20/20), mutation re-run (55/55), server coverage
  re-run (Node 95.15%/85.11%) — see `BUILD_VALIDATION.json`.
- **Open items:** template advisor licensing text; `released`/`verified` states
  unwired; multi-tenancy foundation only (no membership provisioning UI/API, no
  per-request tenant selection); legacy v21 v2 exports carry unbound revocation
  lists; dispatcher TOCTOU narrowed not closed; RLS defence-in-depth only;
  dev-only compose passwords keep defaults; SBOM inventory only.
- **Environment note:** the validator's host was reset mid-session (VM reset
  ~15:02 UTC 2026-11-27): Postgres, Docker, SoftHSM2, and `/tmp` contents were
  lost and had to be reinstalled from the local apt cache / re-downloaded.
  `/tmp` is ephemeral — do not rely on it across turns. The test Postgres
  (`aletheia_test`, disposable, local-only) and the roles were created by the
  validator; they are not part of the deliverable.

## 8. Invariants A–J (final status)

A, B, C, D, E, F, G, I, J enforced — now with the PG paths executed (full suite
green on Postgres, including the dispatcher, execution-pg, and roles tests).
H partial (unchanged). **D31** — the SIGNED_IN_FUTURE / chain-clock issue
(§3.3) — was a validator-found defect in the v22 tree, not an invariant
violation in the final tree. It is fixed in v22 (see §4, D31).
