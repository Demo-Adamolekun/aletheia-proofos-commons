# V21 development limitations and required commands

> **VERSION SCOPE — READ FIRST (note added 2026-12-02):** This document
> is a historical record for **version 20 (v20) and version 21 (v21)
> only**. It is **not** the current limitations list for version 22
> (v22). The authoritative, current v22 limitations are in
> `docs/LIMITATIONS.md`. Do not cite this document as the current
> state of the project.

This document is updated for the v21 vertical-slice increment
(2026-11-23). The v20 list below is preserved as the v20 record; where a
v20 limitation was re-verified in v21 it says so in the v21 section, and
where it was not re-verified it is listed as NOT RUN in v21 (the v20
result stands only as v20 evidence, not as a v21 verification).
**No item listed here is claimed verified beyond its cited v21 evidence.**
The v21 evidence matrix is `docs/V21_EVIDENCE_MATRIX.md` (67 rows:
9 DONE / 7 PARTIAL / 51 NOT RUN); the v21 gap inventory is
`docs/GAP_ANALYSIS.md`.

## v21 blockers — read first (2026-11-23)

1. **Concurrent-slice build breakage — TRANSIENT, RESOLVED ~19:55
   UTC.** Another v21 slice's in-flight async-store refactor (PostgreSQL
   domain cutover) broke the strict build 19:48–19:52 UTC (garbled
   `createActionAsync` signature, then tsc errors across the domain
   modules). One axe run aborted and one build failed; the final v21 axe
   PASS and walkthrough PASS runs are on the green post-refactor build.
   No file of another slice was edited by the interface/docs slice
   (`evidence/v21/interface-docs.log` entries 8–12).
2. **No container can execute in the validation environment** (kernel namespace
   restrictions). Re-checked 2026-11-23T19:58:42Z: `unshare --user
   --map-root-user --mount --pid --fork --mount-proc` fails with `mount
   /proc failed: Operation not permitted`, and cgroup delegation is
   denied even as uid 0. docker.io NOT installed; dockerd never started;
   no `docker build` / `compose up` / `run` attempted; no image unpacked
   (`evidence/v21/docker-status-v21.log`).
3. **Full production CI has NEVER run on GitHub** — no git remote in
   this checkout. Validated locally in v21 with actionlint 1.7.7 exit 0
   and yamllint exit 0 (line-length warnings only).
   *(Update 2026-11-28: superseded — the repo is now on GitHub and
   production CI has run nine times. The latest run (#9, 2026-11-28,
   commit `f17e11a`) failed with 5 passed / 3 failed / 2 skipped; unit
   and security tests pass, integration, browser end-to-end, and Docker
   still fail. No green run yet.)*

## What v21 re-verified (interface/docs slice, 2026-11-23)

- Axe WCAG 2.2 AA **0 violations on every page at 1280px and 360px**
  (50 axe runs incl. 4 Spanish), keyboard-only walkthrough PASS, 0px
  overflow at 360px (`evidence/v21/interface-a11y-v21.log`).
- Walkthrough **14/14 checks pass** at 360px, screenshots for
  caseworker, admin, reviewer and auditor roles
  (`evidence/v21/walkthrough/interface-walkthrough-v21.log`).
- Spanish live pass: "Iniciar sesión", "Casos", notice template "Carta
  al cliente", no English leaks
  (`evidence/v21/interface-a11y-v21.log`).
- Targeted interface tests **5/5 pass** (i18n parity 2/2 +
  interface-coverage 3/3;
  `evidence/v21/interface-targeted-tests-v21.log`).
- No `web/src/` fix was needed: 0 serious/critical axe violations were
  found. One script-level finding (Chromium tab-order wrap reporting
  `activeElement=body` for one Tab press) was diagnosed with probes and
  fixed in `scripts/a11y-check-v21.mjs`, not in the product.

## Cannot run / not re-verified in this environment (v21)

Every NOT RUN row of the v21 matrix is listed here with the exact
command or prerequisite a person must run. Rows marked "not re-verified
in v21" keep their v20 result only as v20 evidence.

| Item | Status (v21) | Exact next command or prerequisite |
|---|---|---|
| Clean npm install / lockfile (V18-DEP-001) | NOT RUN in v21 — `npm ci` not re-run | On a clean checkout: `npm ci && npm run build && npm run typecheck` |
| Full Docker image / compose stack (V18-DEP-002, V19-OPS-019) | NOT RUN — re-checked 2026-11-23T19:58:42Z, namespace checks fail; docker.io NOT installed; no `docker build` / `compose up` / `run` attempted (`evidence/v21/docker-status-v21.log`) | Run on a host with real namespace privileges: `docker build -t aletheia-proofos:21.0.0 .` then `docker compose --profile postgres --profile keycloak --profile mailpit up -d --build` |
| Full production CI on GitHub (V18-DEP-003) | NOT RUN in v21 — never run; no git remote; local validation only (actionlint 1.7.7 exit 0, yamllint exit 0). *(Update 2026-11-28: CI has run on GitHub since v21 — latest run #9, 2026-11-28, failed 5 passed / 3 failed / 2 skipped; no green run yet.)* | The repo is now on GitHub — inspect the run on the Actions page; the local lint is not a CI run |
| Deterministic double build (V18-DEP-004, V20-DEP-007) | NOT RUN in v21 | `npm run build`, record hashes, rebuild clean, compare: the v20 procedure in `docs/V20_FINAL_REPORT.md` |
| SBOM / audit (V18-DEP-005) | NOT RUN in v21 | `npm run sbom && npm audit --audit-level=high` where the audit endpoint is reachable; `trivy image ...` after the image exists |
| Legacy migration checkpoint (V18-DEP-006) | NOT RUN in v21 | Re-run the survivor tests and the checkpoint test against a legacy v17 database; see `docs/V20_FINAL_REPORT.md` |
| Real Keycloak login (V18-ID-001, V20-ID-009) | NOT RUN in v21 | Provision real Keycloak, run the v20 login-flow procedure (`evidence/v20/identity-keycloak-reverify.log` as the script) |
| Two-person / step-up / ACL gate invariants (V18-ID-002, V18-ID-003, V18-ID-004, V18-ID-006) | NOT RUN in v21 | Complete the Postgres cutover, then re-run the 10,000-op HTTP invariant and the PG gate invariant: `node scripts/pg-gate-invariant.mjs` and the HTTP invariant |
| Executable gate/identity models (V18-ID-005) | NOT RUN in v21 | `node scripts/model-check-gate.mjs` and the identity model check (see `docs/V20_FINAL_REPORT.md`) |
| Independent human penetration test (V18-ID-007) | NOT RUN — no tester commissioned; review pack updated for v21 (`docs/SECURITY_REVIEW_PACK.md`); placeholder `evidence/v20/interface-pen-test-PLACEHOLDER.md` still stands | Commission an independent tester using the review pack; archive the signed report and retest all high/critical findings |
| Human accessibility checks (V18-UI-001, V20-UI-011 — axe half DONE, human half NOT RUN) | NOT RUN — no NVDA/VoiceOver audit commissioned; checklist + test script prepared (`docs/ACCESSIBILITY_AUDIT_CHECKLIST.md`); automated prerequisite re-run in v21 (`node scripts/a11y-check-v21.mjs`, PASS) | Provision NVDA or VoiceOver; perform and sign the checklist; file the dated report under `evidence/v21/`; automated axe is NOT a substitute |
| Multibrowser e2e (V18-UI-002, V18-TEST-005) | NOT RUN in v21 | `npm run build && node tests/e2e/workflow.e2e.mjs` under Chromium, Firefox and WebKit (see `docs/V20_FINAL_REPORT.md` for the per-browser commands); watch the WebKit console gate for the `/api/auth/session` flake |
| Signed chains / Merkle log / commitments / conformance (V18-EVID-001, V18-EVID-002, V18-EVID-005, V18-EVID-006, V18-EVID-007) | NOT RUN in v21 | `npm test` (full suite) + `npm run test:python` + `node scripts/run-v2-conformance.mjs` on the final tree |
| PKCS#11 / SoftHSM2 / cloud KMS (V18-EVID-003) | NOT RUN in v21 | Re-run the SoftHSM2 re-verify procedure (`evidence/v20/crypto-reverify.log` as the script); wire a real HSM/KMS before any production use |
| Live production TSA token + OCSP/CRL (V18-EVID-004 — PARTIAL in v21: local test TSA only) | PARTIAL in v21 — local openssl TSA over HTTP verified (JS + Python, CRL checked); OCSP NOT RUN; no public production TSA token | Verify a token from a real public production TSA against its pinned root; implement/verify OCSP (no OCSP responder exists in the v21 test PKI, no OCSP client in the codebase) |
| Mutation re-run (V18-TEST-003, V20-TEST-006) | NOT RUN in v21 | `node scripts/mutation-check.mjs` to completion on the final tree (isolated-copy pattern — see `docs/V20_FINAL_REPORT.md`) |
| Differential check (V18-TEST-002) | NOT RUN in v21 | `node scripts/differential-check.mjs` (10,000 seeded cases) |
| Fuzzing / nightly repeats / soak (V18-TEST-004) | NOT RUN in v21 | `node scripts/fuzz-gate.mjs` (10,000 cases); then 20 repeated full-suite nightly runs + a soak test |
| Strict TS + security lint + boundaries + dead code (V18-QUALITY-001, V18-QUALITY-003) | NOT RUN in v21 | `npm run build && npm run lint:security && npm run lint:boundaries && npm run lint:dead-code` |
| Dependency audit / license review (V18-QUALITY-002) | NOT RUN in v21 | `npm audit --audit-level=high` where reachable; re-run the license review (v20: 156 packages) |
| PostgreSQL cutover of the domain (V18-OPS-001 — DONE in v21) | DONE in v21 — full cutover (ADR 020): Postgres 16 is the system of record, no SQLite runtime path, sync `openApp` deleted, `app.db` 0 real call sites in `src/server`, routes/domain/auth/proofspine Async-only; the only SQLite that remains is the test-only `SqliteStore` (harness `storeOverride`) | Re-run the 10,000-op HTTP invariant and load phases A/C over HTTP against Postgres on the final tree; full-suite re-verify is the coordinator's run |
| Two instances / workers / locks (V18-OPS-002) | NOT RUN in v21 | Run the multi-instance procedure with PostgreSQL (v17 multi-process SQLite test inherited, not re-run) |
| TLS / envelope cutover / backups (V18-OPS-003) | NOT RUN in v21 — plaintext `contents` row still written in v20; not re-verified in v21 | Cut envelope encryption over to replace the plaintext row; TLS termination remains the reverse proxy's job |
| PITR / restore drill (V18-OPS-004) | NOT RUN — no drill, no evidence file | Execute a PITR/restore drill against Postgres and file the dated procedure + result |
| Logs / tracing / metrics / alerting / SLOs (V18-OPS-005, V19-OPS-016, V19-OPS-018) | NOT RUN in v21 | Wire alert rules to a real Alertmanager pipeline, add tracing, re-measure SLOs from a real load run |
| Retention / deletion / holds (V18-OPS-006) | DONE in v21 (drill) — purge path exists (`purgeMatterContentAsync`); `scripts/ops-retention-drill.mjs` Part 1 rewritten to PG mode and passing end to end in the architecture slice's isolated run (both parts ok, report in the run's `--out` dir — the durable `evidence/v21/prodops/` report is the production-ops slice's to file) | Re-run the drill on the final tree and file the dated report under `evidence/v21/prodops/` |
| TLS SMTP with Mailpit (V18-OPS-007) | NOT RUN in v21 | Run a live Mailpit delivery (`node scripts/mailpit-delivery-check.mjs` or the v19 procedure) |
| Real Anthropic contract test (V18-OPS-008) | NOT RUN — no credentials; adapter tested against a stub only | With an authorized API key configured: `npm test`, then a dedicated real API contract test (not yet written) |
| Distributed rate limiting (V18-OPS-009) | NOT RUN — not implemented (per-process limits only) | Implement distributed rate limiting, then verify under two instances |
| Idempotence / fault drills (V18-OPS-010, V18-OPS-011, V18-OPS-012) | NOT RUN in v21 | Re-run the fault-injection suite; run HTTP-on-Postgres fault drills after the cutover |
| v17 compatibility (V18-COMPAT-001) | NOT RUN in v21; v19 result stands | Verify a synthetic v17 package with both verifiers on the final tree |
| Environment record (V18-DOC-002) | NOT RUN in v21 — `docs/ENVIRONMENT.md` not updated by this slice | Update `docs/ENVIRONMENT.md` to the v21 tree + toolchain |
| v19 docs (V19-DOC-003) | NOT RUN in v21 — superseded by the v21 inventory, this file, and the generated v21 matrix | — |
| Coverage (V18-TEST-001 — PARTIAL in v21) | PARTIAL in v21 — testing slice: Node 92.92% line / 79.98% branch (branch 0.02pp under target); client coverage not reported (`evidence/v21/baseline-node-coverage.log`) | Add tests for the uncovered branch + measure client (web/src) coverage; see `docs/GAP_ANALYSIS.md` |
| Evidence matrix drift job for v21 (V20-DOC-004 — PARTIAL in v21) | PARTIAL in v21 — generator + `--v21` mode delivered, matrix regenerated `--check` clean; not yet wired into the CI drift job | Add the v21 matrix to the docs job in `.github/workflows/production-ci.yml`, then validate locally (actionlint + yamllint) |
| Out of scope (V18-OPS-013, V18-OPS-014, V18-OPS-015) | NOT RUN — out of scope (v18 decision, unchanged); no work attempted | — |

## Interface limitations carried forward (v21, this slice)

These are limits of the UI itself, found or confirmed while re-verifying
it in v21 — not missing features. The v20 list below still applies; the
v21 additions are:

- **Tab-order wrap passes through `<body>`.** On any page, Tab from the
  last focusable element wraps to the first, and Chromium reports
  `activeElement=body` (no visible outline) for that one Tab press
  before landing on the first element with a solid 3px outline. This is
  standard browser behaviour, confirmed by probe
  (`/tmp/v21-tools/probe-tab-focus4.mjs`, ephemeral): on the matter page
  as caseworker the Access tab is the last of 16 tabbables because the
  Access panel has no focusable controls for a caseworker. Focus is not
  lost and no fix was made; the v21 axe script logs each wrap and
  requires the following stop to have visible focus.
- **No skip-to-content link (unchanged).** Keyboard users tab through
  the navigation on every page. Listed in
  `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md` for the human auditor.
- **`window.prompt()` / `window.confirm()` are used** for key-revocation
  reasons and destructive confirmations. Native dialogs are not
  announced consistently by screen readers; listed in the audit
  checklist.
- **The v21 axe run and walkthroughs are DONE** (2026-11-23): axe 0
  violations on every page at 1280px and 360px, keyboard + overflow +
  Spanish clean; walkthrough 14/14 checks pass. The human screen-reader
  audit is still NOT RUN — see the table above.

---

# V20 development limitations and required commands

This document supersedes the v19 list for the current development increment;
the v19 list is preserved in the v19 report (`docs/V19_FINAL_REPORT.md`) and
its evidence matrix (`docs/V19_EVIDENCE_MATRIX.md`). **No item listed here is
claimed verified beyond its cited v20 evidence.** Updated 2026-11-23 for v20
(close-out). Every v19 limitation below is marked DONE with its v20 evidence or carried
forward with the exact remaining work. There are no stale v18/v19 rows: where
a v19 result stands unre-run in v20, it says so.

## v20 blockers — read first (2026-11-22; status at close-out, 2026-11-23)

Three blockers froze most v20 re-runs late on 2026-11-22. Two are now
resolved; the container blocker is not. The generated matrix
(`docs/V20_EVIDENCE_MATRIX.md`) quotes them verbatim from their evidence files.

1. **Duplicate migration version 5.** Workstream A created
   `migrations/005_v20_envelope_cutover.sql` at 22:43:43 UTC sharing version
   number 5 with `migrations/005_v19_evidence.sql`. Every server startup
   throws `Migration 005_v20_envelope_cutover.sql has changed since it was
   applied (checksum mismatch)`. Full suite, load, fault-injection,
   10k-op invariant, axe and walkthrough runs all fail on it
   (`evidence/v20/testing-notes.md`, `evidence/v20/interface-full-suite.log`:
   138 tests, 6 pass, 104 fail, 28 cancelled — all 73 distinct failures are
   this one error). Renumbering is Workstream A's schema decision; do not fix
   it from another workstream.

   **RESOLVED 2026-11-22 (Workstream B):** the cutover migration was renumbered
   from `migrations/005_v20_envelope_cutover.sql` to
   `migrations/007_v20_envelope_cutover.sql` in both trees (SQLite and
   `migrations/pg/`), so it now applies after `006_totp_envelope.sql`. The
   duplicated `secret_envelope` ALTER was fixed at the same time: the SQLite
   007 no longer re-adds the column (006 adds it; SQLite has no
   `ADD COLUMN IF NOT EXISTS`, verified by probe), and the pg 006 now uses
   `IF NOT EXISTS` (the old pg 005 already added the column conditionally, so
   the plain `ADD COLUMN` in 006 failed with 42701 on every pg gate-test run).
   Startup verified after the fix on a throwaway SQLite database
   (`evidence/v20/migration-005-fix.log`). The follow-up about a stale
   version-5 row in `aletheia_test` is RESOLVED: the cluster was recreated in
   the continuation and `migratePostgres()` applied 001–004 + 006–007 cleanly,
   with 6 `schema_migrations` rows (versions 1, 2, 3, 4, 6, 7) and no version-5
   row (`evidence/v20/baseline-pg-migrations.log`). The full suite, load,
   fault-injection, invariant, axe and walkthrough re-runs are now DONE on
   the final tree (see the table below).
   Any pre-existing SQLite database that recorded version 5 from the old
   005_v20 file (rather than 005_v19) will now fail checksum verification
   against the new 005_v19 file and needs the same manual decision; no such
   database exists in this repo (tests use throwaway databases).
2. **Host libc damaged — REPAIRED 2026-11-22.** A kaniko executor run directly
   on the host root overwrote system files with Debian bookworm files (glibc
   2.36 over Ubuntu 2.39). Toolchain restored the same night via safe routes
   only: Node 24.22.1 via bun fetch + tar into a local tools directory (sha256
   verified against the official SHASUMS), python3/curl/postgresql via apt;
   glibc 2.39 confirmed; `/tmp/v20-tools` (playwright-core 1.49.1 + axe-core
   4.10.3) reinstalled (`evidence/v20/repair-toolchain.log`,
   `evidence/v20/deploy-kaniko-incident.md`). Kaniko must never be run on a
   host root again — only inside a container. The Playwright browsers
   themselves are cached (`~/.cache/ms-playwright`: chromium-1243,
   firefox-1543, webkit-2359) and all three launch.
3. **No container can execute in the validation environment** (kernel namespace restrictions).
   Re-checked 2026-11-23: `unshare --user --map-root-user --mount --pid
   --fork --mount-proc` fails with `mount /proc failed: Operation not
   permitted`, and cgroup delegation is denied even as uid 0. docker.io was
   NOT installed; dockerd never started; no `docker build` / `compose up` /
   `run` attempted; no image unpacked
   (`evidence/v20/docker-status-v20-continue2.log`). Docker build / compose /
   Trivy remain blocked regardless of the code. **WebKit DOES launch now**
   (webkit-2359) — the earlier "WebKit cannot launch" claim is withdrawn;
   multibrowser e2e passed on all three browsers.

## Cannot run in this environment (v20)

| Item | Status | Exact next command or prerequisite |
|---|---|---|
| Clean npm install / lockfile | DONE (v20): `npm ci` exit 0, "added 27 packages in 8s" (`evidence/v20/interface-npm-ci.log`); lockfile committed in v19 | Re-verify on a clean checkout |
| Full TypeScript + React build | DONE (v20): `npm run build` exit 0, strict tsc server + web client, esbuild web + verifier bundles (`evidence/v20/interface-build.log`); deterministic double build byte-identical (`evidence/v20/deploy-build-1-hashes.txt`, `deploy-build-2-hashes.txt`, `deploy-double-build-diff.txt` empty) | `npm ci && npm run build && npm run typecheck` |
| Full Docker image / compose stack | NOT RUN: re-checked 2026-11-23 — namespace checks fail (unshare proc-mount: `Operation not permitted`; cgroup delegation denied even as uid 0); docker.io NOT installed; no `docker build` / `compose up` / `run` attempted; no image unpacked (`evidence/v20/docker-status-v20-continue2.log`) | Run on a host with real namespace privileges: `docker build -t aletheia-proofos:20.0.0 .` then `docker compose --profile postgres --profile keycloak --profile mailpit up -d --build` |
| Whole stack and Postgres migration (gate cutover) | DONE in v21 (ADR 020) — full cutover: release gate, domain, auth, jobs, retention and Proof Spine all run on Postgres 16.15; `app.db` 0 real call sites in `src/server`; the only SQLite that remains is the test-only `SqliteStore` | Re-run the 10,000-op HTTP invariant and load phases A/C over HTTP against Postgres on the final tree |
| CI branch checks | NOT RUN on GitHub in v20: full production CI workflow exists (`.github/workflows/production-ci.yml`, incl. a v20 docs/matrix drift job) but had NEVER run — no git remote in this checkout; validated locally with actionlint + yamllint only (`evidence/v20/deploy-ci-actionlint.log`, `deploy-ci-yamllint.log`). *(Update 2026-11-28: CI has run on GitHub since then — latest run #9 failed, 5 passed / 3 failed / 2 skipped; no green run yet.)* | Inspect the latest run on the Actions page; the local lint is not a CI run |
| Browser tests | DONE (v20): multibrowser e2e 14/14 on the final tree in Chromium, Firefox and WebKit, incl. the mobile-layout step (`evidence/v20/e2e-final-chromium.log`, `e2e-final-firefox.log`, `e2e-final-webkit-rerun1.log`). WebKit CSP root cause FOUND and FIXED: Playwright's own WebKit screenshot path injects a transient inline `<style>` to force a style recalc, which the app CSP correctly refuses — one console error per screenshot; fix no-ops screenshots under WebKit only (`tests/e2e/workflow.e2e.mjs` `shot()` helper), CSP untouched. One flake remains: 1 of 3 identical WebKit runs had a single console error (in-flight `/api/auth/session` fetch cancelled by the sign-in navigation); 2 re-runs clean; the gate was not weakened | Watch the WebKit console gate for repeats of the `/api/auth/session` flake; if it recurs, cancel the in-flight session fetch on navigation instead of working around the gate |
| Accessibility (axe + keyboard) | DONE (v20, automated check): axe WCAG 2.2 AA **0 violations on EVERY page at 1280px and 360px**, keyboard walkthrough + 0px overflow clean (`evidence/v20/interface-a11y-v20-final2.log`); 7 issues found in the first run and fixed in-session (5 scrollable-region-focusable tables given tabIndex=0, 1 target-size link button given a 24px minimum) | Human screen-reader audit (see next row) is still required — axe is not a substitute |
| Human accessibility checks | NOT RUN: no NVDA/VoiceOver audit commissioned; checklist + test script prepared (`docs/ACCESSIBILITY_AUDIT_CHECKLIST.md`); dated placeholder `evidence/v20/interface-screen-reader-audit-PLACEHOLDER.md` | Provision NVDA or VoiceOver; perform and sign the checklist; automated axe is NOT a substitute |
| Independent human penetration test | NOT RUN: no tester commissioned; review pack updated for v20 (`docs/SECURITY_REVIEW_PACK.md`); dated placeholder `evidence/v20/interface-pen-test-PLACEHOLDER.md` | Commission an independent tester using the review pack; archive the signed report and retest all high/critical findings |
| Human authorization and cryptography reviews | NOT RUN: no reviewer assigned; code to review is listed in `docs/SECURITY_REVIEW_PACK.md` (`src/server/auth/*`, `src/server/proofspine/*`, `src/server/crypto/*`, new UI `web/src/pages/Security.tsx`, `web/src/pages/Matter.tsx` Access tab, `web/src/webauthn-client.ts`) | Obtain separate reviews from engineers who were not authors |
| Load and soak / full nightly 20 repeats | PARTIAL (v20): SQLite load re-ran exit 0 (phase A p50 190 ms / p95 415 ms; phase C 10-way race exactly 1 PERMIT / 9 DENY — `evidence/v20/gate-wiring.log`); fuzz 10,000 cases, 0 violations, DONE (re-run in the continuation); load over HTTP on Postgres blocked (domain still SQLite); no soak, no 20 repeats | Complete the Postgres cutover, then run the load suite over HTTP and record 20 repeated full-suite runs |
| Mutation re-run | DONE (v20): **47/47 killed (100%), 0 survived** (`evidence/v20/mutation-report.md`); both v19 survivors verified killed by strengthened tests; run in an isolated copy (dist byte-identical to the real tree) because sibling rebuilds crashed two in-place attempts by deleting `dist/` mid-run — the marker protocol does not stop sibling rebuilds, so the isolated-copy pattern (or a real build freeze) is needed for future long dist-sensitive runs | None; re-run after any change to the mutated files |
| Coverage on the final green suite | PARTIAL (v20): measured, still BELOW TARGET — server/core Node 88.52% line / 80.39% branch, c8 88.57% / 78.60% (line misses 90% under both tools; branch borderline); client (web/src) 60.5% line vs 80% target (`evidence/v20/coverage/coverage-summary.md`) | Add tests for the uncovered PG-gate/proofspine code (needs a live Postgres URL in the coverage run) and for the low-coverage client pages (Security, PasswordReset, Matter) |
| Real Anthropic test | NOT RUN: no API key/network access; adapter tested against a stub only | With authorized API key configured: `npm test` then a dedicated real API contract test, which has not yet been written |
| Registry advisory / container scans / SBOM | PARTIAL (v20): CycloneDX SBOM generated (`evidence/v20/sbom.cdx.json`); `npm audit` 0 vulnerabilities via the yarnpkg mirror (`evidence/v20/deploy-npm-audit-yarnpkg-v2.json`) — the default registry audit endpoint still returns 403 `policy_denied`; no container image scan (no image, blocker 3); Trivy not installed | Re-run `npm audit --audit-level=high` where the audit endpoint is reachable; run `trivy image ...` after the image exists |
| 10,000-op live invariant re-run | DONE (v20, gate-level): PG-direct invariant 11,877 ops (10,000 requested), 0 violations, 0 unexpected errors (`evidence/v20/gate-invariant-pg.json`); SQLite api-invariant-10000 also 10,000 ops, 0 violations. HTTP invariant on Postgres NOT claimed (domain still SQLite) | Complete the Postgres cutover, then re-run the 10,000-op HTTP invariant against Postgres |

## Important unimplemented architecture (v20)

Delivered in v19 and still delivered in v20, with the stated limits: generic
OIDC — **now proven against a real Keycloak 26.4.7 in v20** (full login flow
25/25 incl. RS256 token verification and tampered-signature / wrong-audience /
wrong-nonce negatives rejected, `evidence/v20/identity-keycloak-reverify.log`);
TOTP MFA (secrets now encrypted at rest via envelope, 15/15 checks,
`evidence/v20/crypto-reverify.log`); WebAuthn skeleton (software P-256 only,
no hardware); step-up authentication; two-person approval for
account/policy/key changes; per-matter ethical walls; a signed Merkle
transparency log; salted commitments; evidence format v2 (conformance 100/100
in both verifiers in v20, `evidence/v20/testing-conformance.log`); signed
system events; a trusted migration checkpoint for legacy matters (records the
observed head, explicitly does not re-sign history).

Delivered in v20 (Workstream E, Interface): **full Spanish translation of
every page** incl. deep workflow pages (i18n parity 2/2 pass,
`evidence/v20/final-verification-interface.log`); **identity UI** — Security page
(step-up, OIDC, TOTP setup/verify/disable, WebAuthn register/list, OIDC
links), **ACL UI** — Matter Access tab (wall on/off, grant, revoke), and
**key rotate/revoke UI** in Admin (both via two-person approval) — all built
against the real v19 route contract; interface-coverage 3/3 pass with 7
documented exceptions. The v19 interface gaps (no ACL UI, no identity UI,
deep pages English-only) are closed as UI; live walkthroughs are DONE —
13/13 checks pass at 360px with screenshots
(`evidence/v20/interface-walkthrough-v20-final3.log`).

Still **not** delivered: real HSM/KMS as the production signing backend
(SoftHSM2 2.6.1 re-verified end-to-end via the real Pkcs11Signer, 9/9,
`evidence/v20/crypto-reverify.log`; the pkcs11 backend is available when the
operator configures it, but file keystores remain the default production
backend; no cloud KMS); production external timestamping (native CMS/X.509
TSA verification delivered in v20 — 12 JS + 4 Python tests pass — but verified
only against the local openssl test TSA, no live production-TSA token, no
OCSP/CRL; see `evidence/v20/tsa-cms-finish.log`); point-in-time restore and
backup encryption; the PostgreSQL cutover of the release gate (the gate itself
now runs on Postgres when attached; all other domain writes/reads still
SQLite); envelope-encryption cutover (plaintext `contents` row still written;
the cutover migration was renumbered 005_v20 → 007 on 2026-11-22 and no longer
breaks startup — blocker 1 resolved, see above; the cutover itself is still
not done); distributed rate limiting; tracing; failover/crash drills. Current
local administrator credential-control vulnerabilities are reduced by the
two-person rule for account/policy/key changes but not eliminated (see
`docs/AUTHORIZATION.md` §5).

The v19 event-signature feature protects matter events and (since v19) system
events, only against attackers who cannot access the private keys. It is not
externally verifiable beyond the v2 export attestations, and does not protect
prior unsigned v17 matter events. Imported v17 matters fail closed on release
until the trusted migration checkpoint is recorded, so the v17 database
migration path is not operationally complete. Full-chain verification cost at
high event volume has not been benchmarked.

## Interface limitations carried forward (v20, Workstream E)

These are limits of the v20 UI itself, found while building it — not missing
features:

- **WebAuthn sign-in uses discoverable credentials only.** The server's
  `POST /api/auth/webauthn/auth/begin` returns no `allowCredentials` list, so
  the client cannot offer a specific credential; sign-in works only for
  discoverable (resident) credentials. Server-side attestation is limited to
  fmt "none" and "packed" self-attestation, P-256 / ES256 only; attestation
  certificate chains are NOT verified; no MDS; no hardware authenticator was
  used in dev/tests; the origin check is skipped when
  `ALETHEIA_WEBAUTHN_ORIGIN` is unset.
- **OIDC callback returns a JSON session body, not a redirect.** The provider
  redirects the browser to `GET /api/auth/oidc/callback`, which answers with
  session JSON; the login page handles that response. The OIDC button on the
  login page is shown even when OIDC is not configured — starting the flow
  then fails server-side; the Security page correctly gates on
  `meta.oidcConfigured`.
- **No skip-to-content link.** Keyboard users tab through the navigation on
  every page. Listed in `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md` for the human
  auditor to test.
- **`window.prompt()` / `window.confirm()` are used** for key-revocation
  reasons and destructive confirmations. Native dialogs are not announced
  consistently by screen readers; listed in the audit checklist.
- **Finding markers use `✓`/`✗` glyphs** (`aria-hidden`) and shortened hashes
  with the full value in `title`; whether a screen reader announces them usefully
  is untested (see the audit checklist).
- **Key rotate/revoke UI requests, but does not complete, the change.**
  Both post to the two-person pending-change flow; nothing changes until a
  second administrator approves. The UI states this; an operator who expects
  an immediate rotation will be surprised.
- **The v20 axe run and walkthroughs are DONE** (2026-11-23): axe 0 violations
  on every page at 1280px and 360px, keyboard + overflow clean; walkthrough
  13/13 checks pass. The human screen-reader audit is still NOT RUN — see
  the table above.

## v20 workstream notes (close-out, 2026-11-23)

- **Workstream C (Testing):** full suite on the final tree: **325 tests,
  314 pass, 0 fail, 11 skipped** (Postgres-gated tests skip without
  `ALETHEIA_TEST_POSTGRES_URL` — `evidence/v20/final-verification2-suite.log`).
  Survivor tests strengthened (scanner exact message; checkpoint vector
  v2-092, verified to FAIL when its mutant is planted,
  `evidence/v20/testing-survivors-mutant-check.log`). Mutation **47/47
  killed (100%)** in an isolated copy (`evidence/v20/mutation-report.md`).
  Coverage measured on the final green suite and still below target
  (server/core 88.52% line / 80.39% branch Node; client 60.5% — see the
  table above). Differential 10,000 PASS; conformance 100/100 both verifiers;
  fuzz 10,000, 0 violations; models PASS (gate 490/1,665; identity
  13,440/116,152).
- **Workstream D (Deployability):** deterministic double build byte-identical;
  `npm audit` 0 vulnerabilities via yarnpkg mirror; SBOM generated; license
  review 156 packages; security lint clean (94 files, 25 scripts, 0
  violations, 1 named rule-2 exception for the PKCS#11 CLI provider);
  boundaries 6 circular warnings (0 errors); dead-code knip exit 0 with a
  139-export triage waiver. Docker/compose/Trivy blocked by blocker 3; kaniko
  incident (blocker 2) is Workstream D's, documented in
  `evidence/v20/deploy-kaniko-incident.md`.
- **Workstream B (Identity/Crypto):** real Keycloak 26.4.7 login PASS 25/25
  (`evidence/v20/identity-keycloak-reverify.log`); SoftHSM2 re-verify PASS
  9/9 via the real Pkcs11Signer; TOTP envelope PASS 15/15
  (`evidence/v20/crypto-reverify.log`). Python verifier tests pass in v20
  (14 tests, 1 skipped — `cryptography` package unavailable for the
  Ed25519/OpenSSL agreement test).
- **Workstream E (Interface/Docs):** targeted tests 5/5 pass (i18n 2/2,
  interface-coverage 3/3) — `evidence/v20/final-verification-interface.log`.
  Axe 0 violations on every page at 1280px and 360px
  (`evidence/v20/interface-a11y-v20-final2.log`); walkthrough 13/13 checks
  pass (`evidence/v20/interface-walkthrough-v20-final3.log`); multibrowser
  e2e 14/14 in Chromium, Firefox and WebKit. The interface full-suite run
  (138 tests, 6 pass, 104 fail, 28 cancelled) failed solely on the
  duplicate-005 migration collision; it is superseded by the final green
  runs and is not a product result.
- **No test was weakened, deleted, or skipped to get green in v20.** The
  WebKit console gate was NOT loosened (the screenshot fix no-ops WebKit
  screenshots only; the CSP is byte-identical). The one flaky WebKit run
  (1 console error in 3 runs) is recorded as a flake with 2 clean re-runs,
  not hidden. The discarded mutation run #1 is recorded as discarded, not
  as a score; the completed re-run is 47/47 in an isolated copy.
