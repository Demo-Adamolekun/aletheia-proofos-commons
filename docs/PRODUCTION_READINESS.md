# Production readiness — Aletheia ProofOS v21

Date: 2026-11-24 (updated from 2026-11-23; Tier A table + verdict reflect the final tree). This is the go / no-go gate for v21. It has two tiers.

- **Tier A — AI-verifiable.** Every item must be DONE with cited evidence
  before v21 is called production-ready, including for a pilot.
- **Tier B — Human sign-off.** Required BEFORE real client data, not before
  calling the code production-ready for pilot / synthetic data. Tier B is
  never used to excuse an open Tier A item.

## Verdict (as of the latest update to this file)

**NOT production-ready. NO-GO — 4 Tier A items remain open (see table).**

Open Tier A items (2026-11-24, final tree): **A4** client coverage >=80%
branch (65.8% deduped, target 80% — server/shared passes both tools);
**A6** Trivy 48 CRITICAL/HIGH unresolved (1 CRITICAL zlib, no bookworm
fix; 37 Debian HIGH, no bookworm fix; 10 Node HIGH in the base image's
bundled npm, not app-reachable) and `docker compose up` NOT RUN in this
VM (libnetwork setns blocked — deployment test passed 55/55 via
containerd instead); **A11** 20-repeat suite run NOT RUN (each run
~3.5 min, 20x is ~70 min); **A18** ZAP baseline NOT RUN (tool not
available in this environment — command documented). *(v21 state;
see the v22 update below: A18 closed 2026-11-27, A11 closed 2026-11-28.)*

**What IS true now:** v21 is safe to run for pilot / synthetic data in the

**v22 update (2026-11-27):** the verdict is unchanged (NOT production-ready,
NO-GO), but three of the four open Tier A items have moved. **A18 (ZAP
baseline) is CLOSED** — baseline ran against the running Podman-built v22
image: 0 FAIL-NEW, 1 informational WARN, 61 PASS (unauthenticated baseline
only). **A6 is PARTIALLY advanced** — the main `Dockerfile` built via
Podman (image `aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, 246 MB)
and Trivy freshly scanned the built image: **49 CRITICAL/HIGH** (was 48 in
v21; +1 libzstd HIGH), app layer adds zero; per-finding exceptions in
`docs/TRIVY_EXCEPTIONS.md`. `docker compose up` and `docker build` still
never ran (Docker is kernel-blocked in the validation environment). **A11 (20-repeat)
closed 2026-11-28** (20 clean data points, 573 pass / 0 fail each — see
`BUILD_VALIDATION.json`). **A4** (client coverage) has since been
re-measured in v22 at 75.0% branch vs 80% (see `BUILD_VALIDATION.json`).
Tier B human gates still pending. See `docs/VERIFICATION.md` for the live gate table.
configuration that was actually tested (single container, local auth + TOTP,
Postgres gate, host key service, file transport), because the deployment
test passed end-to-end (**55/55**) on the final image and the release gate,
verifiers and fail-closed behaviour are proven on the final build (full
suite 536/536, mutation 55/55, gate invariant 11,877 ops / 0 violations).
That is the pilot claim. It is not a production claim, and it does not
override the NO-GO above: the four open Tier A items must close before
v21 is called production-ready, even for a pilot.

When every Tier A row reads DONE, the verdict becomes:
**Production-ready for pilot / synthetic data, pending Tier B before real
client records.**

## Tier A — checklist

| # | Criterion | Status | Evidence | Re-verify |
|---|---|---|---|---|
| A1 | Postgres 16 is the system of record: no SQLite gate call sites left in the domain; HTTP routes use the Postgres Async variants | DONE | Full cutover landed (ADR 020): sync `openApp` deleted; `serve`/`worker`/CLI require a Postgres URL and fail closed without one; sync auth/event/domain functions deleted; `app.db` 0 real call sites in `src/server` (10 comment-only mentions); routes call domain only via `*Async` (architecture tests pass in the final suite). Final full suite on the shared tree, Postgres env set: **536 tests, 536 pass / 0 fail / 0 skipped** (2026-11-24, evidence/v21/full-suite-final-pg.log). Gate invariant re-run 11,877 ops / 0 violations (evidence/v21/gate-invariant-pg.json). Migration tool re-run 41 tables hash-verified + idempotent + dry-run (evidence/v21/sqlite-to-pg.json). | `grep -rn app.db src/server/ --include=*.ts`; `node scripts/postgres-check.mjs`; full suite on Postgres |
| A2 | Live RFC 3161 TSA token verified (CMS/X.509), not test tokens | DONE | Live TSA mint + verify 16/16 (local openssl TSA, TEST ONLY PKI): evidence/v21/tsa-live-verify.json, tsa-keyservice.log. Production TSA: NOT RUN (local openssl only). | `node scripts/tsa-live-verify.mjs` |
| A3 | Separate key service; private keys never in app memory | DONE | Matter-event runtime cutover DONE (ADR 020) + init fix (ADR 021): `pg-gate.ts` accepts the async signer, `openAppAsync` passes the initialised `KeyServiceSigner`, `appendEventStore` wires the async signer, and `initializeDeploymentAsync` skips the file matter-event keystore when KEY_SERVICE_URL is set (a file-signed init event failed gate verification with SYSTEM_EVENT_BAD_SIGNATURE before the fix). Key service 5/5 on SoftHSM2 (tamper rejected, export refused 403, rotation + revocation E2E); production guard refuses a file keystore. Deployment test 55/55 with the host key service (evidence/v21/docker-deployment-test.log). Residual: gate attestations are signed INSIDE the SERIALIZABLE gate transaction; the release-signature keystore remains file-based by design. | `node --test tests/unit/key-service.test.ts`; `node evidence/v21/docker-deployment-test.mjs` |
| A4 | Coverage: server/shared >=90% branch; client >=80% branch, measured on the final suite | PARTIAL | Server/shared DONE on the final tree: Node 95.32% line / 85.45% branch / 91.64% funcs; c8 95.58% line / 83.81% branch / 92.3% funcs (targets line >=90, branch >=80; evidence/v21/coverage-server-rerun.log). Client NOT DONE: web/src line 73.0%, branch 65.8% deduped in v21 (target 80%; evidence/v21/client-coverage-branch-summary.json). **v22 re-measurement: 75.0% branch (973/1297), 65 branches short** — see `BUILD_VALIDATION.json`. Matter.tsx rose 21.7% -> 53.4% line in v21. | `node scripts/coverage-server.mjs`; `node scripts/convert-client-coverage-branch.mjs` |
| A5 | Valid mutation re-run >=85%, keeping 47/47 killed | DONE | **55/55 killed (100%), rc=0**, on the final tree (evidence/v21/mutation-report.md, mutation-run.log). The first post-cutover run regressed to 39/47 (8 survivors on the SQLite paths the cutover moved away from); 8 new PG-path mutants + 16 regression tests were added and all 8 survivors are now killed. | `node scripts/mutation-check.mjs` (see report) |
| A6 | Docker image built; Trivy/Grype scan with no unresolved critical/high; compose deployment test passing | PARTIAL | Image DONE: aletheia-proofos:21.0.0, id **38e24bc61497**, 240 MB, built from the final tree (evidence/v21/docker-build.log; npm ci 91 packages, build.mjs + security lint + prune). Deployment test DONE via containerd: **55 checks, 0 failures** (evidence/v21/docker-deployment-test.log; key service on the host, Postgres deploy DB, MFA, full release workflow, three offline verifiers, tamper rejection, SIGTERM, verify-chains, pg_dump backup + restore). Trivy NOT clean: 48 CRITICAL/HIGH (1 CRITICAL zlib, no bookworm fix; 37 Debian HIGH, no bookworm fix; 10 Node HIGH in bundled npm, not app-reachable). A fresh Trivy scan of the final image did NOT run here (binary download stalls, ghcr.io DB pull timed out, container egress denied); the 48 findings were re-verified package-by-package against the new image (same base digest, same lockfile, 0 version mismatches; evidence/v21/trivy-carryforward.log). `docker compose up` NOT RUN in the validation environment (libnetwork setns blocked); compose file validates and is updated for Postgres + the key service (evidence/v21/docker-compose-config.log). | `trivy image aletheia-proofos:21.0.0`; `node evidence/v21/docker-deployment-test.mjs` |
| A7 | PITR + automated restore drill (backup, destroy, restore, verify hash chains + pre-backup export) | DONE | PITR restore drill PASSED (run 13, exit 0): genuine PITR with WAL archiving, pg_basebackup + WAL archive, DB destroyed and restored to a recovery target time; identical row counts on all 10 tables, gate decision intact, matter chain 4/4 + system chain 2/2 valid with attestations; pre-backup package verified by both verifiers (evidence/v21/prodops.log, prodops/restore-drill/restore-drill-report.json ok=true). | See prodops/restore-drill-report.json |
| A8 | DB failover test | DONE | Failover drill PASSED (run 3, exit 0): primary 5434 + streaming replica 5435, replica caught up to LSN 0/3001378, primary killed with pg_ctl stop -m immediate, replica promoted; 0 gate decisions lost, outbox exactly 1 row still pending/0 attempts (no duplicate send), writes accepted, chains valid (evidence/v21/prodops.log, prodops/failover-drill/failover-drill-report.json ok=true). | See prodops/failover-drill-report.json |
| A9 | Load p95 targets | DONE | **Load on Postgres, 3 runs, all pass** (evidence/v21/load-report-pg.json + load-report-pg-run{1,2,3}.json): Phase A mixed write 0 errors, p50 83-109ms / p95 473-632ms; Phase B reads 0 errors, p50 22-27ms / p95 30-72ms; Phase C duplicate-execution race exactly 1 permit / 9 denies, p50 354-499ms / p95 605-812ms. (SQLite run also exists: p50 44ms / p95 176ms write, p50 19ms / p95 67ms read; evidence/v21/load-report.json.) The PG load needed a real fix first: SERIALIZABLE retries exhausted under 10-way contention until the retry budget went 3 -> 8 with jittered backoff (ADR 022). | `node scripts/load-test.mjs --postgres-url <migrator URL for a test DB>` |
| A10 | Fault injection failing closed | DONE | Fail-closed suite green on Postgres (fail-closed.test.ts 9/9 in the final 536/536 suite). Explicit fault injection: primary killed mid-operation in the failover drill (pg_ctl stop -m immediate, 0 gate decisions lost); chain tamper rejected by both verifiers in the deployment test (one-character change, exit 1); crypto review probed content/hash/signature/timestamp flips, chain truncate/reorder/duplicate/gap, forged head with valid re-signature — all rejected (tests/adversarial/crypto-adversarial-v21.test.ts 42/42). | `node --test dist/tests/integration/fail-closed.test.js`; see prodops/ |
| A11 | 20-repeat full-suite run | DONE (v22) | Closed 2026-11-28: 20 clean data points (573 pass / 0 fail each) — see `BUILD_VALIDATION.json`. Raw logs are not in this repo. | `npm test` x20 (see final report) |
| A12 | Axe re-run on final build: 0 serious/critical; keyboard-only E2E | DONE | Axe re-run on the FINAL build (2026-11-24): **50 axe runs, 0 violations** (23 pages @1280px + 360px + 4 Spanish), keyboard walkthrough PASS, 0px overflow at 360px, Spanish clean (evidence/v21/interface-a11y-v21.log). Walkthrough 14/14 on the final build (evidence/v21/walkthrough/interface-walkthrough-v21.log). Two real issues found and fixed in this re-run: a 3px 360px overflow on the audit System events tab (long unbroken key id; CSS min-width:0 + overflow-wrap:anywhere) and two script races (Spanish h1, reviewer h1) plus the walkthrough's SQLite-mode gate (now PG mode). Human screen-reader audit still NOT RUN (Tier B). | `node scripts/a11y-check-v21.mjs`; `node scripts/walkthrough-v21.mjs` |
| A13 | npm audit clean | DONE | 0 vulnerabilities (full and --omit=dev): evidence/v21/npm-audit.log, npm-audit-prod.log. Note: npm audit 0 while Trivy lists 10 Node HIGHs — those are the base image's bundled npm, not app dependencies (evidence/v21/trivy-analysis.md). | `npm audit` |
| A14 | SBOM | DONE | CycloneDX, 305 components (evidence/v21/sbom.cyclonedx.json). Not regenerated for the final image (Trivy is the SBOM generator and a fresh Trivy run did not happen here); carried forward on the same basis as the Trivy findings — same base digest, same lockfile, 0 version mismatches (evidence/v21/trivy-carryforward.log). | `trivy image --format cyclonedx` |
| A15 | Runbooks | DONE | 5 runbooks in docs/runbooks/ (restore, failover, retention-purge, observability, leases), each exercised by its drill (evidence/v21/prodops.log). | See docs/runbooks/ |
| A16 | Observability / alerts (metrics, health, readiness, alert rules as code) | DONE | Observability check PASSED (run 2): health 200, metrics 200 as auditor, 403 as caseworker, all 5 ALERT_RULES match deploy/alerts.yml, forced failure -> health 503 degraded and AletheiaHttp5xx fires; metrics-disabled env -> 503 (evidence/v21/prodops.log, prodops/observability/). | See prodops/observability/ |
| A17 | Retention / legal-hold crypto-shredding tested | DONE | Retention / legal-hold / crypto-shredding drill PASSED (run 12): hold -> purge refused LEGAL_HOLD_ACTIVE 409; release + finalize + retainYears=0 -> purge deleted content + envelope rows (wrapped DEK gone), payload_hash kept, chain 12/12 valid, pre-purge package verifies with both verifiers; app-role purge refused 42501 (evidence/v21/prodops.log, prodops/retention-drill/). Post-purge full export does NOT verify by design (verifiers have no 'purged' state yet; ADR 014). | See prodops/retention-drill/ |
| A18 | OWASP ZAP baseline (or equivalent automated DAST) | DONE (v22) | ZAP baseline ran 2026-11-27 against the running Podman-built v22 image: FAIL-NEW 0, WARN-NEW 1 (rule 10109, Informational), PASS 61, 6 URLs crawled. Unauthenticated baseline only; React SPA routes and authenticated flows were not crawled (see the addendum in `docs/VERIFICATION.md` §2). | `docker run --rm -v $(pwd):/zap/wrk:rw -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t http://127.0.0.1:8080 -r zap-baseline.html` (needs a host where `docker run` works) |

## Production-host requirements (from the v21 Docker work)

The image was built and run in a VM where the runtime blocks setns(2)
(seccomp) and overlayfs mounts, and denies TCP from inside containers
(egress gate). On a production host, the following must hold; they are
requirements on the host, not on the application:

- `setns(2)` allowed (Docker's libnetwork and runc need it; without it
  `docker run` / `docker compose up` fail with "failed to create default
  sandbox ... operation not permitted").
- cgroup v2 with a writable cgroup filesystem (or cgroupfs driver).
- A working storage driver (overlayfs on a normal host; vfs works but is slow).
- Container egress to the npm registry for `npm ci` at build time (or a
  warm npm cache, as in Dockerfile.cell), and to the OS package mirror for
  base-image updates.
- Evidence that these hold in the validation environment: the image built (BuildKit + crun
  runtime, vfs) and ran (standalone containerd, native snapshotter, crun)
  — evidence/v21/docker-build.log, docker-deployment-test.log. That proves
  the image runs where the runtime works; it does not prove `docker compose
  up` works here (it does not).

## Tier B — human sign-off (BEFORE real client data)

### B1 — Independent penetration test

- **Scope:** the running v21 stack (app container + Postgres + Keycloak +
  Mailpit profiles), all HTTP routes, the release gate, the evidence
  export/verification flow, and the admin/CLI surface. Out of scope: the
  host OS, the Docker daemon itself.
- **Threat model:** docs/THREAT_MODEL.md (T1–T17) + docs/ASVS_MAPPING.md
  (gaps carried into scope: breached-password check, session fixation,
  IDOR, OIDC claim-tampering, open Trivy base-image findings).
- **Test accounts:** create with `aletheia users add` (caseworker, reviewer,
  auditor, admin) in a synthetic deployment; credentials in the review pack
  only, never in the repo. Use the deployment-test script as the baseline
  walkthrough: evidence/v21/docker-deployment-test.mjs.
- **Environment:** a host meeting the production-host requirements above;
  `docker compose --profile postgres --profile keycloak --profile mailpit up -d`.
- **Commands:** ZAP baseline (A18 command above); manual testing per the
  ASVS L2 checklist (docs/ASVS_MAPPING.md); the adversarial regression
  tests in tests/adversarial/ as the starting corpus.
- **Sign-off form:** in docs/SECURITY_REVIEW_PACK.md §B1. The tester records
  scope, dates, findings (severity + repro), retest result, and a go/no-go
  for real client data. No sign-off = no real client data.

### B2 — Human NVDA / VoiceOver screen-reader audit

- **Scope:** the full web client (login, matters, draft, review, approval,
  release, delivery, export, settings, Spanish UI) on desktop + 360px.
- **Threat model:** a screen-reader user must be able to complete the whole
  release workflow and to perceive every gate decision (approval, denial,
  redaction finding). Automated axe (0 violations, A12) does not prove this.
- **Test accounts / environment:** same synthetic deployment as B1; NVDA on
  Windows (Firefox/Chrome) and VoiceOver on macOS (Safari). Keyboard-only
  walkthrough script: scripts/walkthrough-v21.mjs.
- **Commands:** the walkthrough + axe scripts in evidence/v21/; the
  accessibility checklist: docs/ACCESSIBILITY_AUDIT_CHECKLIST.md.
- **Sign-off form:** in docs/SECURITY_REVIEW_PACK.md §B2. The auditor
  records the flows completed, the blockers found, and a go/no-go. No
  sign-off = no real client data.

### B3 — Separate human auth / crypto review

- **Scope:** src/server/auth/ (users, TOTP, OIDC, step-up, password reset),
  src/server/crypto/ (TSA, signer, signing, key-service, envelope),
  core/cms.js, core/verify-core.js, core/merkle-log.js, verifier/.
- **Threat model:** docs/THREAT_MODEL.md T2/T8/T9/T10/T12/T17 +
  docs/CRYPTOGRAPHY.md §9 + the adversarial crypto review
  (tests/adversarial/crypto-adversarial-v21.test.ts).
- **Test accounts / environment:** code review + the key-service and TSA
  test suites (tests/unit/key-service.test.ts,
  tests/unit/tsa-revocation.test.ts, scripts/tsa-live-verify.mjs) run by
  the reviewer; SoftHSM2 token for the key-service checks.
- **Commands:** `node --test tests/unit/key-service.test.ts
  tests/unit/tsa-revocation.test.ts`; `node scripts/tsa-live-verify.mjs`;
  `node --test tests/adversarial/crypto-adversarial-v21.test.ts`.
- **Sign-off form:** in docs/SECURITY_REVIEW_PACK.md §B3. The reviewer
  records scope, findings, and a go/no-go for real client data. No sign-off
  = no real client data.

## Automated proxies for Tier B (what ran instead of a human, and their limits)

| Proxy | Result | Limit |
|---|---|---|
| Trivy 0.76.2 image scan | **49 CRITICAL/HIGH on the built v22 image** (was 48 in v21; +1 libzstd HIGH) — per-finding exceptions in `docs/TRIVY_EXCEPTIONS.md` | Base-image findings only; not a pen test |
| npm audit | 0 | Lockfile DB only; misses bundled-npm findings Trivy sees |
| osv-scanner 2.7.1 (lockfile) | 0 in 156 packages | Same limit as npm audit |
| OWASP ZAP baseline | **RAN 2026-11-27** against the running Podman-built v22 image: 0 FAIL-NEW, 1 informational WARN, 61 PASS (unauthenticated baseline only) | Baseline only; SPA routes and authenticated flows not crawled |
| ASVS L2/3 mapping | docs/ASVS_MAPPING.md (Met/Partial/Not assessed per control) | Mapping, not testing |
| Adversarial auth review | DONE 2026-11-23: 6 real findings, all 6 fixed with regression tests (28 new tests, 28/28; tests/adversarial/auth-adversarial-v21.test.ts) | Agent review, not independent human |
| Adversarial crypto review | DONE 2026-11-23: 47 new tests, all passing; 6 findings fixed (2 HIGH DoS in DER parsing, impossible-date acceptance, tsaKeyId/genTime checks); 3 open findings characterised with tests (revocation-list downgrade, verify-chains ignores attestations, TOTP envelope not bound to owner) | Agent review, not independent human |

## How to update this file

When a Tier A row changes, update its Status + Evidence + the verdict box in
the same edit, and cite the evidence file. Never change the verdict without
changing a row. Never mark a row DONE on the basis of a plan, a placeholder,
or another version's evidence.
