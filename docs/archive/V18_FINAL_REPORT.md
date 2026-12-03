# Aletheia ProofOS v18: evidence-constrained final report

**Date:** November 21, 2026  
**Release classification:** Development increment only, **NOT** a 10/10 rebuild, **NOT** production software.  
**Scope:** Applied an on-write signature boundary for new matter events to the actual v17 repository; added adversarial integration tests, an executable bounded state explorer and independent cross-language differential tests; tested the original v17 evidence format against the v18 verifiers. The extensive requirements for complete v18 remain unmet.

## Changes by requirement identifier

| Requirement | Change | Test or limitation |
|---|---|---|
| V18-AUTH-001 | Migration `002_signed_matter_events.sql`; Ed25519 signed detached events; separate file-backed event keystore; entire matter chain checked before execution and dispatch; unsigned legacy matter histories denied | Three real integration tests PASS. Database-only tamper defense shown for new matter events only; signer not HSM; system chain not covered. |
| V18-ID-005 | Bounded finite-state explorer invokes actual `decide()` | 490 reachable states and 1,665 transitions; PASS. No database, scheduling or concurrent API model. |
| V18-TEST-002 | 10,000 seeded JS/Python verifier primitive differential cases | 4,000 gate decisions, 4,000 canonicalizations, 2,000 redaction scans; PASS. Not 10,000 complete evidence packages. |
| V18-COMPAT-001 | Exported synthetic signed package from original unmodified v17 test server; verified it with two v18 v1 verifiers | Both verifiers returned exit code zero. No evidence format v2 claim. |
| V18-DOC-002 | Gap inventory, architecture decisions, threat-model addendum, pen-test handoff, environment record and limits | Documents exist but are not yet synchronized and enforced by a full CI evidence generator. |
| V18-DEP-003 | Limited workflow `.github/workflows/offline-security-checks.yml` | Source written but NOT RUN on GitHub. It cannot replace full CI. |

## Executed verification and primary evidence

| Command | Result | Evidence file |
|---|---|---|
| `tsc -p tsconfig.json --pretty false` with globally available TypeScript 5.8.3 and Node typings | PASS, exit 0; **not** npm ci or full React build | `evidence/v18/tsc-offline.log` (no compiler errors) |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 dist/tests/integration/attested-matter-events.test.js` | PASS, 3/3, against real HTTP, SQLite and Ed25519 | `evidence/v18/signed-event-tests.log` |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 dist/tests/integration/fail-closed.test.js` | PASS, 9/9 | `evidence/v18/fail-closed-recheck.log` |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-timeout=180000 dist/tests/**/*.test.js` | **FAIL**, 189 pass / 1 fail / 190 total. Existing static web route test expected malformed URL status 400 but got 404 because offline TS-only build did not generate the React web bundle. Not skipped, deleted, rewritten or misreported. | `evidence/v18/typescript-suite-final.log` |
| `python3 -I verifier/python/test_aletheia_verify.py` | PASS, 10/10 Python tests and self-test | `evidence/v18/python-verifier-tests.log` |
| `node scripts/model-check-gate.mjs --out evidence/v18/model-check.json` | PASS, 490 states, 1,665 edges | `evidence/v18/model-check.json` |
| `node scripts/differential-check.mjs --out evidence/v18/differential-10000.json` | PASS, 10,000 seeded primitive cases | `evidence/v18/differential-10000.json` |
| `node verifier/aletheia-verify.mjs evidence/v18/synthetic-v17-package.json --trusted-keys evidence/v18/synthetic-v17-public-keys.json --json` | PASS, exit 0, `valid: true` | `evidence/v18/v17-verified-by-v18-js.json` |
| `python3 -I verifier/python/aletheia_verify.py evidence/v18/synthetic-v17-package.json --trusted-keys evidence/v18/synthetic-v17-public-keys.json --json` | PASS, exit 0, `valid: true` | `evidence/v18/v17-verified-by-v18-py.json` |
| `npm install --package-lock-only --offline --ignore-scripts --no-audit --no-fund` | FAIL, `ENOTCACHED` for `@types/node` | `docs/ENVIRONMENT.md`; install has no emitted lockfile |
| `docker build`, full compose, PostgreSQL failover, external IdP, key service, TSA, browser E2E, load, mutation, accessibility and full CI | NOT RUN: dependencies and implementations absent | `docs/KNOWN_LIMITATIONS.md` and `docs/GAP_ANALYSIS.md` |

**Local build caveat:** The compiled `dist/` tree depends on an environment-provided global TypeScript compiler and is not part of the source archive. The precise npm-driven build prescribed in the prompt has not been verified. The one failing test is a real unresolved verification failure in this environment and holds the suite below green.

## Scores, evidence limited

Scores are engineering judgments from 0 to 10, not formal certification. Any pending, failing or NOT RUN criterion prevents a score of 10, and extensive missing controls justify considerably lower scores.

| Dimension | Score / 10 | Supporting evidence | Blocking criteria |
|---|---:|---|---|
| 1. Deployability | **2** | Offline TS server/test compilation, partial workflow source | No lockfile/npm ci, Docker, PostgreSQL stack, image scan, SBOM, double build, clean CI |
| 2. Identity and release gate | **3** | V17 transactional gate retained; signed matter-history prerequisite; 490-state bounded check | OIDC/MFA/step-up/two-admin changes/ethical walls/10k API operations/independent penetration test absent |
| 3. Evidence and verification | **4** | Actual v17 package verifies in two offline tools; real signed matter-event tamper tests pass | No HSM/KMS, Merkle log, RFC 3161, signed key revocation list, salted content, v2 export and 100 full conformance vectors |
| 4. Testing | **4** | 189 of 190 compiled tests pass, 10 Python tests pass, 10k primitive differentials, 490 model states | One real suite failure, coverage thresholds/mutation/fuzz/multibrowser/load/fault/nightly/independent agent tests absent |
| 5. Code quality | **3** | Strict TS server/core emitted with local compiler; v17 architecture retained | No React TSX migration, security lint, audited lockfile, pinned licenses or dependency graph/dead-code check |
| 6. Interface | **2** | Existing v17 interface code retained; prior v17 Chromium proof only | No v18 browser run, axe, keyboard, screen-reader checklist, 360px role walkthrough or Spanish templates |
| 7. Production operations | **1** | Existing single-host SQLite-based worker and event flow retained | No PostgreSQL, multi-host, TLS/envelope encryption, PITR/restore, observability, retention, SMTP/Mailpit or live Anthropic contract test |
| 8. Documentation | **3** | Gap table, decisions, explicit evidence, pen-test handoff and environment facts | Not fully CI-generated, requirements not tagged across all tests, drift enforcement not operational |

**No dimension has earned 10/10.** Overall maturity is an incremental security improvement on a v17 pilot foundation, not an independently production-ready platform.

## Actions required from people and production engineers

**First, reproduce the build.** On a connected trusted environment, run `npm install --package-lock-only`, inspect and commit the lockfile, then `npm ci`, `npm run build`, `npm test`, `npm run test:python`. Address the existing malformed static URL test failure by building the actual web assets; **do not skip or weaken the test**. Pin Node, TypeScript, package integrity hashes, container base image digests and GitHub workflow actions. Execute and archive the complete CI run on the final commit, not only a local shell run.

**Next, replace incomplete core infrastructure.** Implement and test PostgreSQL SERIALIZABLE authorization transactions, external Keycloak OIDC/MFA/WebAuthn, fresh step-up, two-person identity administration, matter ethical walls, external PKCS#11/HSM with SoftHSM2 tests and a cloud KMS adapter, RFC 3161 TSA, and a signed RFC 9162-style Merkle log. Then publish evidence format v2 with its schema and 100 signed positive/negative conformance vectors and run both independent verifiers. Before importing v17 data, establish a trusted signed checkpoint; **never blindly re-sign existing database history**.

**Then perform operational validation.** Run `docker compose up --build` against a real multi-instance stack **after** its production configuration exists. Execute real SMTP/Mailpit, restore and PITR, failover, disk-full, worker crash, monitoring, load and 20 repeated full-suite nightly runs. Record empirical SLOs rather than interpolating them.

**Finally, obtain human review.** Commission an independent penetration tester using `docs/SECURITY_REVIEW_PACK.md`, with a dated signed report and retests; conduct a documented NVDA/VoiceOver and keyboard audit; obtain separate authorization and cryptography code reviews from engineers who were not authors. Do not close findings merely by adding explanatory text. Configure institution-owned production IdP/KMS credentials and externally trusted key distribution before any use with real client information.

## Trust limitations

Even after a fully passing test suite, a verifier cannot establish that recorded statements are factually true or that every consequential event was captured. Production deployment must add independent witnesses, administrative governance, privacy controls, legal obligations and threat-model validation. The repo contains only synthetic fixture data and public keys, never real client records or private signing keys.
