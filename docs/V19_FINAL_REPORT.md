# Aletheia ProofOS v19: evidence-constrained final report

**Date:** November 22, 2026
**Release classification:** Development increment only, **NOT** a 10/10 rebuild, **NOT** production software.
**Scope:** A large, evidence-recorded increment on the actual v18 repository: generic OIDC + TOTP MFA + WebAuthn skeleton, step-up authentication, two-person approval for account/role/policy/key changes, per-matter ethical walls, evidence format v2 with a signed Merkle transparency log, signed system events, a trusted migration checkpoint for legacy v17 matters, a committed lockfile with a reproducible `npm ci` build, a fully TypeScript React client, PostgreSQL adapter tooling proven against real PostgreSQL 16.15, live Mailpit delivery, envelope encryption, retention/holds, metrics and measured load SLOs. The extensive requirements for a complete production v19 remain unmet, and no dimension below scores 10/10.

## Changes by requirement identifier

| Requirement | Change | Test or limitation |
|---|---|---|
| V18-DEP-001 | Committed `package-lock.json`; `npm ci` + `npm run build` reproduce from the registry | `npm run build` re-run in this session, exit 0 (`evidence/v19/final-verification-build.log`). No deterministic double build recorded. |
| V18-DEP-002 | Dockerfile hadolint-clean (base image pinned, non-root user, no secrets); compose YAML validated (aletheia/postgres/keycloak/mailpit) | Docker image / compose **never run** (no daemon in this environment). |
| V18-DEP-005 | CycloneDX SBOM generated (38 packages: 3 prod, 35 dev-only) | `npm audit` blocked: registry returns 403 `policy_denied`. No image scan, no high/critical fixes applied. |
| V18-ID-001 | Generic OIDC (Keycloak-compatible discovery + JWKS, RS256), TOTP MFA (RFC 6238), WebAuthn skeleton (software P-256 only) | Tested against a local mock issuer only; **no real Keycloak run**, no hardware authenticator. |
| V18-ID-002 | Two-person approval for account/role/policy/key changes (`pending-changes`) | 10,000-op invariant run: 840 self-approve attempts, 840 blocked, 0 violations. |
| V18-ID-003 | Step-up authentication (< 5 min, server-enforced) for protected changes | Identity model + invariant run: 2 stale step-up attempts, both blocked with 403. |
| V18-ID-004 | Per-matter ethical walls / ACLs (routes + enforcement) | Invariant run: 1,156 ACL reads, 915 denied, 0 unlisted reads returned 200. **No ACL UI.** |
| V18-ID-005 | Bounded identity model check + bounded gate model check, both invoking the real code | Identity: 13,440 states / 116,152 edges, PASS. Gate: 490 states / 1,665 edges, PASS. Both are bounded abstract models, not database/concurrency proofs. |
| V18-ID-006 | 10,000-operation live-API invariant check against the real HTTP server | PASS, 0 violations, 0 HTTP 500s (`evidence/v19/api-invariant-10000.json`). SQLite only; Postgres not used. |
| V18-ID-007 | Independent penetration test | **NOT RUN.** Review handoff exists (`docs/SECURITY_REVIEW_PACK.md`); no human report. |
| V18-EVID-001 | Signed matter **and** system event chains (migration `005_v19_evidence.sql`); entire chain checked before execution and dispatch | Real integration tests pass. Keys still file-based. |
| V18-EVID-002 | RFC 9162-style signed Merkle transparency log with inclusion and consistency proofs | Conformance vectors verify in both verifiers. No external anchoring beyond the log itself. |
| V18-EVID-003 | HSM/KMS as an interface with a software test backend and a mock KMS server | **No real HSM, SoftHSM2 or cloud KMS used.** File keystores remain the only production signing backend. |
| V18-EVID-004 | TSA client for external timestamps | Handles the local test token format only; production CMS SignedData/X.509 tokens reported as unsupported. Verifiers warn on the external timestamp. |
| V18-EVID-005 | Salted commitments (per-item salt, AAD-bound) | Unit tests pass; commitment check mutant killed. |
| V18-EVID-006 | Evidence format v2 (schema in `evidence/v19/evidence-package-v2.schema.json`) with 100 signed conformance vectors (50 positive / 50 negative) | **100/100 by both the JavaScript and Python verifiers**, 0 mismatches. |
| V18-EVID-007 | Signed key revocation list | Revocation-list mutant killed; envelope tests cover revoked keys. |
| V18-DEP-006 | Trusted migration checkpoint for legacy v17 matters (records the observed head, explicitly does **not** re-sign history) | Checkpoint note mutant **survived** — see Testing. Imported matters still need the checkpoint before release. |
| V18-TEST-001 | Coverage measured on the full suite | 89.11% line / 76.81% branch, all files — **below** the ≥90% server/core and ≥80% client targets; client line coverage unmeasured. Measured on the pre-fix run (see below). |
| V18-TEST-002 | 10,000 seeded JS/Python verifier-primitive differential cases | PASS (4,000 gate decisions, 4,000 canonicalizations, 2,000 redaction scans). Primitives only, not 10,000 full evidence packages; no independent agent review. |
| V18-TEST-003 | Mutation check, re-run to completion in this session | **45/47 killed (95.7%)**, 0 not applied, baseline all 15 suites green. 2 survivors: scanner non-string input, checkpoint note (see Testing). |
| V18-TEST-004 | Fuzzing 10,000 cases, 0 violations | PASS. No 20-nightly-repeat run, no soak. |
| V18-TEST-005 | Multibrowser e2e, load, fault injection | Chromium + Firefox e2e pass (14/14 steps); **WebKit console gate red** (16 CSP stylesheet refusals, root cause undetermined); load 0 errors, p95 194 ms creates / 62 ms reads, 10-way race exactly 1 PERMIT / 9 DENY; fault-injection suite added and passing. |
| V18-QUALITY-001 | Strict TypeScript server + React web client; security lint | Web client is TypeScript (16 TS/TSX files under `web/src`, 0 JS/JSX — README's "13 files" does not match the current count of 16). Lint: 82 shipped files, no violations. |
| V18-QUALITY-002 | Dependency advisories / license review | **NOT RUN** — `npm audit` blocked by registry policy (403). |
| V18-QUALITY-003 | Module boundaries / dead-code check | **NOT RUN.** |
| V18-UI-001 | Automated accessibility: axe (WCAG 2.2 AA tags) 0 violations on login / matters / admin at 1280px and 360px; keyboard tab order; 0px overflow at 360px | **No human screen-reader audit.** |
| V18-UI-002 | Browser coverage | Chromium + Firefox pass; WebKit functionally 14/14 in a debug copy but console gate red (see above). |
| V18-UI-003 | Every operation available in the interface | Interface-coverage tests 3/3 pass, except listed exceptions (health; OIDC/TOTP/WebAuthn/step-up UI; key rotate/revoke by operator CLI; ACL with no UI). Password-reset UI, pending-approvals tab, retention/holds tab, metrics tab added. |
| V18-UI-004 | Externalized strings, English/Spanish templates | PARTIAL — shell, sign-in, password change/reset, matters list translated; deep workflow pages still English body copy. |
| V18-UI-005 | 360px, empty/error/loading flows | PARTIAL — 360px login + matters pass with screenshots; no dedicated empty/error/loading walkthrough. |
| V18-OPS-001 | PostgreSQL 16+, SERIALIZABLE, separate DB roles | PARTIAL — real PostgreSQL 16.15 run: adapter, migrations/pg 001–004, roles `aletheia_app` / `aletheia_migrator` / `aletheia_auditor`, SERIALIZABLE gate transaction. **The production gate still runs on SQLite; full cutover NOT DONE.** |
| V18-OPS-002 | Two app instances, distinct workers, locks | **NOT RUN** with PostgreSQL; v17 multi-process SQLite test inherited. |
| V18-OPS-003 | TLS everywhere, encrypted content/backups | PARTIAL — envelope encryption (AES-256-GCM, per-item DEK wrapped by KEK) implemented and unit-tested, but the plaintext `contents` row is still written: alongside plaintext, not instead of it. TLS termination remains the reverse proxy's job. |
| V18-OPS-004 | PITR / restore drill | **NOT RUN.** |
| V18-OPS-005 | Logs, tracing, metrics, alerting, SLOs | PARTIAL — metrics endpoint + alert rules + measured smoke SLOs done; no Alertmanager pipeline exercised; no tracing. |
| V18-OPS-006 | Legal retention / deletion, holds | PARTIAL — retention policy (default 7y) + legal holds done; **no delete/purge path exists**, so deletion itself is not implemented. |
| V18-OPS-007 | TLS SMTP tested with Mailpit | DONE — real `SmtpMailer` → live Mailpit: message received, reset link intact, `mail_log` row `sent`. |
| V18-OPS-008 | Real Anthropic contract test | **NOT RUN** (no credentials; adapter tested against a stub only). |
| V18-OPS-009 | Distributed rate limiting | **NOT IMPLEMENTED** — per-process limits only. |
| V18-OPS-010 | Idempotence / bounded dispatch risk | Unchanged semantics + fault-injection suite; no exactly-once guarantee. |
| V18-DOC-001 | Requirement IDs and CI-generated evidence matrix | PARTIAL — `docs/V19_EVIDENCE_MATRIX.md` is hand-built (WS5 scope + coordinator update), **not CI-generated**; `docs/GAP_ANALYSIS.md` is still the v18 inventory and was **not** updated for v19. |
| V18-DOC-002 | Reproducible development environment record | PARTIAL — environment recorded; no full production CI. |

## Executed verification and primary evidence

Runs in this session (November 22, 2026) are marked **[re-run]**; earlier coordinator runs were checked for existence and their recorded results, not re-executed, except where stated.

| Command | Result | Evidence file |
|---|---|---|
| `npm run build` **[re-run]** | PASS, exit 0; strict tsc server + web client, esbuild web + verifier bundles | `evidence/v19/final-verification-build.log` |
| `npm test` **[re-run]** | PASS, **301 tests, 300 pass, 0 fail, 1 skipped** (56.8 s) | `evidence/v19/final-verification-suite.log` |
| `npm run test:python` **[re-run]** | PASS, 10 tests, OK (1 skipped); self-test passed | `evidence/v19/final-verification-python.log` |
| `node scripts/mutation-check.mjs --out evidence/v19/mutation-report-coordinator.md` **[re-run, to completion]** | **45/47 killed (95.7%)**, 0 not applied; baseline 9 unit + 6 integration suites all GREEN, none excluded | `evidence/v19/coordinator-mutation-run.log`, `evidence/v19/mutation-report-coordinator.md` |
| `npm test` (coordinator, Nov 22) | 301 tests, 300 pass, 0 fail, 1 skipped — matches the re-run exactly | `evidence/v19/coordinator-full-suite.log` |
| `node scripts/run-v2-conformance.mjs` (coordinator) | 100 vectors; JS 100/100, Python 100/100, 0 mismatches | `evidence/v19/coordinator-conformance.log`, `evidence/v19/conformance/` |
| `node scripts/differential-check.mjs` (coordinator) | PASS, 10,000 seeded primitive cases (4,000 decision / 4,000 canonical / 2,000 scan) | `evidence/v19/coordinator-differential-10000.json` |
| `node scripts/model-check-identity.mjs` (coordinator) | PASS, 13,440 states / 116,152 edges, 7 identity properties | `evidence/v19/coordinator-model-identity.log`, `evidence/v19/model-check-identity.json` |
| `node scripts/model-check-gate.mjs` (coordinator) | PASS, 490 states / 1,665 edges | `evidence/v19/coordinator-model-check.log` |
| `node scripts/api-invariant-10000.mjs` | PASS, 10,000 ops, 0 violations, 0 HTTP 500s; 840/840 self-approvals blocked | `evidence/v19/api-invariant-10000.json` |
| `node scripts/fuzz-gate.mjs` | PASS, 10,000 cases, 0 violations | `evidence/v19/fuzz-report.json` |
| `node scripts/load-test.mjs` | PASS; phase A p95 194 ms / 0 errors, phase B p95 62 ms / 0 errors, 10-way race 1 PERMIT / 9 DENY | `evidence/v19/load-report.json` |
| `node --experimental-test-coverage …` (coverage run, Nov 22 00:08) | **89.11% line / 76.81% branch / 88.99% functions, all files** — measured on the pre-fix run (295 tests: 293 pass, 1 fail, 1 skipped; the 1 failure was the CLI event-signing bug, fixed by the coordinator afterwards). Coverage was **not** re-measured on the final green suite; the only code change since was the CLI `keys` fix, so the percentages are indicative, not final. | `evidence/v19/coverage/full-coverage-final-real.log` |
| Postgres adapter test with `ALETHEIA_TEST_POSTGRES_URL` set (coordinator) | PASS 1/1 against real PostgreSQL 16.15 | `evidence/v19/coordinator-postgres-adapter.log`, `evidence/v19/coordinator-postgres-check.log`, `evidence/v19/postgres-check.json` |
| `npm audit` (coordinator) | **BLOCKED** — registry returns 403 `policy_denied` on the audit endpoint | `evidence/v19/coordinator-audit.json` |
| `node scripts/security-lint.mjs` (coordinator) | OK: 82 shipped files, no violations | `evidence/v19/coordinator-lint.log` |
| E2E Chromium / Firefox (Playwright) | PASS, 14/14 steps, no console errors | `evidence/v19/e2e-chromium-3.log`, `evidence/v19/e2e-firefox.log` |
| E2E WebKit (Playwright) | **FAIL** — functionally 14/14 in a debug copy, but the console gate is red on 16 CSP stylesheet refusals; a probe (sign-in + hash navigation + reload) reproduced zero console errors with 146 stylesheet rules applied, so the trigger is specific to the full workflow and its root cause is undetermined | `evidence/v19/e2e-webkit-2.log`, `evidence/v19/e2e-webkit-debug.log` |
| `scripts/a11y-check.mjs` (axe + keyboard + 360px) | PASS: 0 axe violations on login / matters / admin (1280px and 360px) | `evidence/v19/interface-ws5-a11y.log`, `evidence/v19/a11y-360-*.png` |
| `docker build`, `docker compose up`, full production CI, PITR/restore, failover, real Keycloak, real HSM/KMS/TSA, human pen test, human screen-reader audit, separate human auth/crypto review | **NOT RUN / NOT DONE** | `docs/KNOWN_LIMITATIONS.md` |

The 1 skipped test in every full-suite run is the Postgres adapter test, which is skipped without `ALETHEIA_TEST_POSTGRES_URL` and passes 1/1 against real PostgreSQL 16.15 when the URL is set (coordinator evidence above). No test was weakened, deleted, or skipped to get green: the one v18 failure (malformed static URL, 404 instead of 400) was fixed by building the real web bundle, and the one v19 failure seen in an earlier run (CLI `seed-demo` → `EVENT_SIGNING_UNAVAILABLE`) was fixed by binding the matter-event signer in the CLI `keys` flow, with no test changed.

### Mutation re-run provenance (this session)

The coordinator's mutation re-run was interrupted at mutant 12 and its report file (`evidence/v19/mutation-report-coordinator.md`) was never written. Two further attempts in this session were discarded before the final run:

1. A foreground run was killed by SIGTERM at ~3 minutes, during mutant 11 ("Snapshot ignores consent revocations"). The script restores each mutant in a `finally` block, but a SIGTERM during the synchronous test run skips that restore, so `dist/` was left with the mutant planted (`revoked: false` for consents in `dist/src/server/proofspine/snapshot.js`).
2. A detached re-run against that corrupted `dist/` therefore reported "pattern not found" for mutant 11 and baseline RED for `acceptance-attacks` and `evidence-tamper` (the revoked-consent tests fail when revocation is broken), which made several integration mutants spuriously survive. That run was discarded, `dist/` was rebuilt from source with `npm run build` (both revocation lookups verified present, zero `revoked: false`), and the mutation check was re-run detached from the pristine build.

The final run reported above (45/47, baseline all green, 0 not applied) is the only mutation result that counts. Its two survivors are real, not artifacts:

- **#37 — Scanner accepts non-string input** (`dist/core/redaction-scan.js`). The survivor test asserts `scanText(42)` throws `TypeError` — but with the guard removed, `scanText` still throws a `TypeError` incidentally (a non-string has no string methods), so the test passes either way. The test does not check the error message or source, so it cannot distinguish the intentional guard from the incidental throw. The guard is defense-in-depth; the behaviour is unchanged, but the test is ineffective as written.
- **#43 — Verifier accepts altered checkpoint note** (`dist/core/verify-core.js`). The survivor test alters `migrationCheckpoint.payload.note` and expects failure — but the checkpoint payload is covered by its signature, so tampering still fails verification even with the explicit note-equality check removed. The explicit check is redundant given the signature; the test cannot isolate it.

Both survivors are therefore redundant-check cases, not silent control removals — but both survivor tests need to be strengthened (assert on the error message / isolate the check) before the mutation score can be claimed as a clean measure. The task brief's expectation that the halted-receipt and closed-matter mutants would still survive was **not** borne out: both were killed in the clean run — halted receipt by the fault-injection suite, closed-matter withdrawals by `review-findings` §12 — because the baseline is now green and fault-injection is in the mutation suite list.

## Scores, evidence limited

Scores are engineering judgments from 0 to 10, not formal certification. Any pending, failing or NOT RUN criterion prevents a score of 10, and extensive missing controls justify considerably lower scores. v18 scored 1–4 per dimension; v19 moves every dimension up, none to 10.

| Dimension | Score / 10 | Supporting evidence | Blocking criteria |
|---|---:|---|---|
| 1. Deployability | **5** | Committed lockfile; `npm ci` + `npm run build` re-verified exit 0; SBOM generated; hadolint-clean Dockerfile; compose YAML validated | Docker image / compose never run; no full CI; no deterministic double build; `npm audit` blocked (403) |
| 2. Identity and release gate | **6** | OIDC/TOTP/WebAuthn code + step-up + two-person + ethical walls; 13,440-state identity model; 10,000-op invariant run, 0 violations; gate model 490 states | No real Keycloak run (mock issuer only); WebAuthn software-only skeleton; no independent pen test; no separate human auth review; identity UI flows missing |
| 3. Evidence and verification | **6** | v2 format, 100/100 conformance in both verifiers; signed Merkle log with proofs; signed matter + system chains; salted commitments; signed revocation; 10k differential PASS | No real HSM/KMS/TSA; file keystores only; no external anchoring beyond the log; TSA production tokens unsupported |
| 4. Testing | **7** | 300/301 green re-verified; Python 10/10; mutation 45/47 (95.7%, above the ≥85% target); fuzz 10k, 0 violations; load measured; Chromium + Firefox e2e pass; fault injection | Coverage 89.11% line / 76.81% branch, below target, client unmeasured, measured pre-fix; 2 mutation survivors; WebKit console gate red; no 20 nightly repeats; no independent agent review |
| 5. Code quality | **6** | Strict TS server + web client (16 TS/TSX files, 0 JS/JSX); security lint clean on 82 shipped files; real `@types/node`, no stand-in dependencies; lockfile pinned | No dependency audit / license review (audit blocked); no module-boundary or dead-code check; no separate human review |
| 6. Interface | **5** | Password-reset UI, pending-approvals + retention + metrics tabs; axe 0 violations at 1280px and 360px; keyboard + 360px checks; Chromium + Firefox e2e 14/14; Spanish shell | WebKit console gate red (16 CSP refusals, cause undetermined); no human screen-reader audit; deep pages English-only; no UI for OIDC/TOTP/WebAuthn/step-up/ACL |
| 7. Production operations | **4** | Real Postgres 16.15 adapter run (roles, SERIALIZABLE gate); live Mailpit delivery; metrics + alerts + measured SLOs; retention/holds; envelope encryption implemented | Production gate still SQLite (cutover not done); no Docker run; no PITR/restore; envelope encryption alongside plaintext, not instead of it; TOTP secrets unencrypted at rest; no distributed rate limiting; no tracing; no failover/crash drills |
| 8. Documentation | **5** | This report; `docs/V19_EVIDENCE_MATRIX.md`; updated `docs/KNOWN_LIMITATIONS.md`; environment record; decisions, threat model, pen-test handoff | Evidence matrix hand-built, not CI-generated; `docs/GAP_ANALYSIS.md` still v18-stale; requirements not tagged across all tests; drift enforcement not operational |

**No dimension has earned 10/10.** Overall maturity is a substantially hardened development build on a pilot foundation: the release gate, evidence format and test discipline are materially stronger than v18, but the production substrate (SQLite gate, file keys, no HSM/KMS/TSA, no Docker run, no independent review) is unchanged in kind.

## Claims checked against their evidence

Checked in this session; a claim is listed here only where its cited evidence file was found and its recorded result matches.

- Full suite 300 pass / 0 fail / 1 skipped (301 tests) — **verified by re-run** (`evidence/v19/final-verification-suite.log`), matching the coordinator's run.
- Conformance 100/100 JS + Python — **verified in file** (`evidence/v19/coordinator-conformance.log`).
- Differential 10,000 PASS — **verified in file** (`evidence/v19/coordinator-differential-10000.json`).
- Identity model 13,440 states / 116,152 edges — **verified in file** (`evidence/v19/coordinator-model-identity.log`).
- Mutation 39/47 (83%) before the 6 survivor tests — **verified in file** (`evidence/v19/mutation-report.md`); superseded by the re-run above (45/47, 95.7%).
- Coverage 89.11% line / 76.81% branch — **verified in file** (`evidence/v19/coverage/full-coverage-final-real.log`), with the pre-fix caveat stated above.
- Postgres adapter 1/1 against real PostgreSQL 16.15 — **verified in file** (`evidence/v19/coordinator-postgres-adapter.log`); the adapter-test password is not recorded in the repo and was not re-run in this session, so the full-suite re-run records it as skipped, as designed.
- WebKit e2e 14/14 steps functionally — **verified in file** (`evidence/v19/e2e-webkit-debug.log` shows the workflow completing; the console gate is red, as stated, not hidden).
- README's "all 13 web files migrated to TS/TSX" — **not verified as stated**: the current tree has 16 TS/TSX files under `web/src` and 0 JS/JSX files. The substance (a fully TypeScript client) holds; the count does not match.

## Actions required from people and production engineers

**First, reproduce the build.** On a connected trusted environment, run `npm ci`, `npm run build`, `npm test`, `npm run test:python`, and re-measure coverage on the final green suite (the current coverage numbers predate the CLI fix). Record a deterministic double build. Run `npm audit` where the audit endpoint is reachable and clear any high/critical findings; add the license review and a module-boundary / dead-code check.

**Next, replace incomplete core infrastructure.** Perform the PostgreSQL cutover of the release gate (async refactor of `execution.ts`), then re-run the full suite, the 10,000-op invariant check and the load test against Postgres. Replace file keystores with a real HSM/KMS (PKCS#11/SoftHSM2 tests, then a cloud KMS adapter), wire a production TSA that verifies CMS SignedData/X.509 tokens, and pin TSA keys out of band. Cut envelope encryption over to replace the plaintext `contents` row (do not leave both), encrypt TOTP secrets at rest, and add a real Keycloak deployment with hardware WebAuthn.

**Then perform operational validation.** Run `docker build` and `docker compose up --build` against the real multi-instance stack; execute PITR/restore drills, failover, disk-full and worker-crash drills; run 20 repeated full-suite nightly runs and a soak test; wire the alert rules to a real Alertmanager pipeline and add tracing. Strengthen the two surviving mutation tests (assert the scanner's error message; isolate the checkpoint-note check from the signature), and re-run mutation to confirm.

**Finally, obtain human review.** Commission an independent penetration tester using `docs/SECURITY_REVIEW_PACK.md`, with a dated signed report and retests; conduct a documented NVDA/VoiceOver and keyboard audit; obtain separate authorization and cryptography code reviews from engineers who were not authors. Fix the WebKit CSP stylesheet refusals (root cause still undetermined) and complete the Spanish deep pages and the identity/ACL UI before any user-facing claim about them. Do not close findings merely by adding explanatory text. Configure institution-owned production IdP/KMS credentials and externally trusted key distribution before any use with real client information.

## Trust limitations

Even after a fully passing test suite, a verifier cannot establish that recorded statements are factually true or that every consequential event was captured. Production deployment must add independent witnesses, administrative governance, privacy controls, legal obligations and threat-model validation. The repo contains only synthetic fixture data and public keys, never real client records or private signing keys. The two mutation survivors and the WebKit CSP refusals are recorded here precisely because a green suite does not mean there is nothing left to find.
