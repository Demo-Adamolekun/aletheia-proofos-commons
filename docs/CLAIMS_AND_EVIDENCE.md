# Claims and executable evidence: v21 interface/docs slice

**Scope: this section covers only what the v21 interface/docs slice
executed on 2026-11-23, plus sibling v21 evidence files cited by name.
Every PASS below is limited to what was actually executed. This is not
full v21 certification.** The v18 table below is preserved as the v18
record; v19/v20 claims live in `V19_CLAIMS_AND_EVIDENCE.md`,
`docs/V20_FINAL_REPORT.md` and `docs/V20_EVIDENCE_MATRIX.md`.

| Requirement | Verified claim | Exact code and test | Evidence | Status |
|---|---|---|---|---|
| V18-UI-001 / V20-UI-011 | Axe WCAG 2.2 AA: 0 violations on every page at 1280px and 360px, keyboard walkthrough + 0px overflow clean | `scripts/a11y-check-v21.mjs` (axe-core 4.10.3, playwright-core 1.49.1, Chromium 1243) against the real app on the final (post-refactor) build | `evidence/v21/interface-a11y-v21.log` | PASS: 50 axe runs, all 0 violations (23 pages at 1280px, 23 at 360px, 4 Spanish); keyboard PASS; overflow 0px |
| V18-UI-001 (keyboard) | Every workflow reachable keyboard-only (Tab/Enter/Space) with visible focus at every stop | `scripts/a11y-check-v21.mjs` keyboard walkthrough: login, matters list, matter detail (all 5 tabs), action, policy, verify, security, account, admin tabs, audit tabs | `evidence/v21/interface-a11y-v21.log` | PASS, with 3 tab-order wraps (body) recorded and recovered on the next Tab with a visible outline; no web/src fix needed |
| V18-UI-004 / V20-UI-009 | Spanish UI: no untranslated strings on the checked pages; client notice template in Spanish | `scripts/a11y-check-v21.mjs` Spanish pass (EN/ES switcher) + `tests/unit/i18n.test.ts` | `evidence/v21/interface-a11y-v21.log`, `evidence/v21/interface-targeted-tests-v21.log` | PASS: "Iniciar sesión", "Casos", "Carta al cliente", no English leaks; i18n parity 2/2 |
| V18-UI-005 / V20-UI-012 | 360px empty/error/loading walkthroughs with screenshots for every role | `scripts/walkthrough-v21.mjs` | `evidence/v21/walkthrough/interface-walkthrough-v21.log`, 13 PNGs in `evidence/v21/walkthrough/` | PASS: 14/14 checks (caseworker, admin, reviewer, auditor) |
| V18-UI-003 / V19-UI-006 / V19-UI-007 / V19-UI-008 / V20-UI-010 | Every operation available in the interface (7 documented exceptions unchanged) | `tests/integration/interface-coverage.test.ts` | `evidence/v21/interface-targeted-tests-v21.log` | PASS: interface-coverage 3/3 (5/5 incl. i18n 2/2) |
| V18-DOC-001 / V20-DOC-004 | Requirement IDs and CI-generated evidence matrix (v21) | `scripts/generate-evidence-matrix.mjs --v21` | `docs/V21_EVIDENCE_MATRIX.md` | PASS: 67 rows (9 DONE, 7 PARTIAL, 51 NOT RUN), `--check` clean |
| V18-DEP-002 | Docker image / compose | Privilege probe only (no container tooling): `unshare --user --map-root-user --mount --pid --fork --mount-proc true`; cgroup write probe; `dpkg -l docker.io` | `evidence/v21/docker-status-v21.log` | NOT RUN: `unshare: mount /proc failed: Operation not permitted`; cgroup delegation denied; docker.io not installed |
| V18-DEP-003 | Full production CI on GitHub | Local validation only: actionlint 1.7.7 + yamllint on `.github/workflows/*.yml` | `evidence/v21/workflow-actionlint-v21.log`, `evidence/v21/workflow-yamllint-v21.log` | NOT RUN on GitHub (no remote); actionlint exit 0, yamllint exit 0 (line-length warnings only) |
| V18-ID-007 / V18-UI-001 (human half) | Independent pen test; human screen-reader audit; human auth/crypto reviews | None executed | Placeholders `evidence/v20/interface-pen-test-PLACEHOLDER.md`, `evidence/v20/interface-screen-reader-audit-PLACEHOLDER.md`; pack `docs/SECURITY_REVIEW_PACK.md` | NOT RUN |
| V18-TEST-001 | Coverage >= 90% line / >= 80% branch (server/core) | Cited by name only — testing/coverage slice's run, not re-run by this slice | `evidence/v21/baseline-node-coverage.log` | PARTIAL (as recorded there): suite 325/325; Node coverage 92.92% line / 79.98% branch |
| V18-EVID-004 | RFC 3161 TSA on export/seal/hourly | Cited by name only — crypto slice's run, not re-run by this slice | `evidence/v21/tsa-live-verify.json` | PARTIAL (as recorded there): local openssl TSA over HTTP verified (JS + Python, CRL checked); OCSP NOT RUN; no public production TSA token |
| V18-OPS-001 | PostgreSQL cutover | Cited by name only — PG cutover slice's run, not re-run by this slice | `evidence/v21/pg-cutover.log` | PARTIAL (as recorded there): migration 008 applied; Async variants generated; several functions still contain `app.db` |

**A valid result means only that the stated checks passed for the tested code and environment.** No human penetration test, CI status, WCAG audit, production integration or independently certified crypto module is claimed. The automated axe run is not a substitute for the human screen-reader audit.

---

# Claims and executable evidence: v18 development increment

**Every PASS below is limited to what was actually executed. This is not full v18 certification.** Original v17 test and review claims are preserved separately in `V17_CLAIMS_AND_EVIDENCE.md` and must not be reused as a fresh v18 run.

| Requirement | Verified claim | Exact code and test | Evidence | Status |
|---|---|---|---|---|
| V18-AUTH-001 | Signed matter events are required at release gate and dispatch; database-only forged event fails closed | `migrations/002_signed_matter_events.sql`; `src/server/events.ts`; `src/server/proofspine/snapshot.ts`; `tests/integration/attested-matter-events.test.ts` | `evidence/v18/signed-event-tests.log` | PASS for three local integration tests |
| V18-ID-005 | Bound the transitions of one synthetic matter/release with two distinct approvers | `scripts/model-check-gate.mjs`; direct call to `core/gate-decision.js` | `evidence/v18/model-check.json` | PASS 490 states, 1,665 edges; only within declared bounds |
| V18-TEST-002 | JavaScript and independent Python implementations agree on 10,000 seeded cases | `scripts/differential-check.mjs`; `scripts/python-differential-driver.py` | `evidence/v18/differential-10000.json` | PASS 4,000 gate + 4,000 canonical + 2,000 redaction primitive cases |
| V18-COMPAT-001 | Actual v17 evidence verifies in both inherited v18 offline verifiers with independently exported public keyset | `verifier/aletheia-verify.mjs`; `verifier/python/aletheia_verify.py` | `evidence/v18/synthetic-v17-package.json`, `synthetic-v17-public-keys.json`, `v17-verified-by-v18-js.json`, `v17-verified-by-v18-py.json` | PASS two exit-code-zero verifications |
| V18-QUALITY-001 | Server, core and tests transpile under local TypeScript with strict project settings | `tsc -p tsconfig.json` using global TypeScript v5.8.3 and separately installed Node definitions | `evidence/v18/tsc-offline.log`; local command exit 0 | PARTIAL: not a pinned npm build, no React client typecheck |
| V18-TEST-REGRESSION | Existing fail-closed suite survives event-signature change | `dist/tests/integration/fail-closed.test.js` | `evidence/v18/fail-closed-recheck.log` | PASS nine local tests |
| V18-ALL | Entire v18 full stack/test/browser/security suite | Not yet available in environment | `evidence/v18/typescript-suite-final.log` for TypeScript test subset | NOT FULLY VERIFIED; see report |

**A valid result means only that the stated checks passed for the tested code and environment.** No human penetration test, CI status, WCAG audit, production integration or independently certified crypto module is claimed. The v17 verifiers do not validate v18 detached event signatures because they are not in the v1 package format.
