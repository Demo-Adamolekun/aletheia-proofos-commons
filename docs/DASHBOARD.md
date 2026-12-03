# Evidence Dashboard — Aletheia ProofOS Commons v22

**Snapshot as of 29 November 2026. This is a dated snapshot, not live data.**
For live CI status, see the [GitHub Actions page](https://github.com/Demo-Adamolekun/aletheia-proofos-commons/actions). The site page is `site/dashboard.html`.

## How to read this dashboard

Every item has one status label:

| Label | Meaning |
|---|---|
| **Verified** | Executed and recorded, with the result in a published source file. |
| **Implemented** | Built and covered by the test suite, but not independently verified beyond the project's own tests. |
| **Experimental** | Exists and works in a limited setting, with stated limits. |
| **Planned** | Described and intended, not yet built or not yet run. |
| **Unsupported** | Explicitly not supported in v22. Do not rely on it. |

Every number comes from `BUILD_VALIDATION.json`, `docs/VERIFICATION.md`, or `docs/VERIFICATION_DEMO.md` in the repository. If any number here disagrees with those files, the files win. No adoption figures, user counts, or partner numbers appear on this dashboard, because there are none to report.

## Headline status

| Item | Value | Status | Source |
|---|---|---|---|
| Weighted score (v22) | 8.39 (v21: 7.53) | Verified | `BUILD_VALIDATION.json` |
| Status | Early development version — development-only / pilot with synthetic (made-up example) data only | Verified | `docs/VERIFICATION.md` |
| Production readiness | Not approved — not production ready | Verified | `docs/VERIFICATION.md` |
| Release | v22.0.0, published on GitHub | Verified | GitHub Releases |

## Verification results

| Check | Result | Status | Notes |
|---|---|---|---|
| Full test suite (Node, on Postgres) | 573 pass / 0 fail / 1 skipped (574 tests) | Verified | The 1 skip is the Postgres-roles test, which passed 3/3 on a separate run. |
| Repeatability | 20 clean full-suite runs, 573/0 each | Verified | Closed 28 November 2026. |
| Mutation testing | 55/55 killed, 0 survived | Verified | Re-run in v22. |
| Server coverage | 95.15% line / 85.11% branch (Node built-in) | Verified | c8 measured 95.4% / 83.6%. Both pass the 90%/80% targets. |
| Client coverage | 86.9% branch (1,191/1,371) | Verified | Measured locally; **CI-gate-verified at ≥80% in run #52** (coverage-client passed; exact CI % not read from the log). |
| Security tests | 188/188 pass (24 suites) | Verified | |
| Independent verifiers | JavaScript and Python verifiers agree exactly | Verified | 100 conformance vectors (50 positive / 50 negative), verified 100/100 by both. The 100-vector result is v19 evidence carried forward through v21 into v22. |
| Tamper demonstration | Tampered package rejected by both verifiers | Verified | One-field change (PERMIT → DENY): `valid=false`, 5 claims unverified. Re-run for the Proof Explorer on 29 November 2026 with the same result (`docs/EXPLORER.md`). |
| Revocation | Revoked key rejected by both verifiers | Verified | A key marked `revoked` in the trusted-keys file makes every signature it ever made fail with `KEY_REVOKED` (Proof Explorer, case 3). The signed Ed25519 revocation list is committed to by the v2 manifest; both verifiers reject a swapped list. |
| Security scan (ZAP baseline) | 0 fail / 1 warn / 61 pass | Verified | Run 27 November 2026 against the running v22 image. The 1 warning is informational (rule 10109, an SPA-coverage note). Unauthenticated baseline only. |
| Dependency audit | 0 vulnerabilities (`npm audit --omit=dev`); Trivy filesystem scan of source: 0 | Verified | |

## Continuous integration

| Item | Result | Status | Notes |
|---|---|---|---|
| GitHub CI | Fully green three times: runs #31 and #37, 10/10 jobs each, and run #52, 11/11 jobs | Verified | Run #31 (29 November 2026) was the first fully green run. Run #37 (29 November 2026, ~41 minutes) was the second, on the same head as the v22.0.0 tag. Run #52 (29 November 2026) was the third, the first fully green run of the 11-job workflow. |
| Trivy image-scan gate | Passed in CI runs #31, #37, and #52 | Verified | 0 fixable CRITICAL/HIGH in the freshly built image. The 49 CRITICAL/HIGH figure (1 CRITICAL + 48 HIGH) was the 27 November 2026 local scan of the pre-pin image; the libzstd1 pin cleared the single fixable finding from run #29's scan. No full scan table was read from the CI log, so unfixed findings, if any, are unconfirmed. |
| Docker job (image build + smoke test) | Green in runs #31, #37, and #52 | Verified | The image builds and passes its smoke test in CI. |
| `docker compose up` | Never run anywhere | Planned | The compose procedure in `docs/DEMO_DEPLOYMENT.md` is reviewed, not tested. Running it on a normal host is one of the remaining steps before this could be considered ready for real use. |
| Client-coverage CI job | Passed in CI run #52 | Verified | CI-gate-verified at ≥80% in run #52. |

## What is implemented, experimental, planned, or unsupported

| Capability | Status | Notes |
|---|---|---|
| Authorization gate (single-use, tenant- and policy-bound) | Implemented | Covered by the test suite; exercised by the local demo. |
| Two-person approval for protected changes | Implemented | Account, role, policy, and key changes. |
| Evidence packages (format v2) with signed chains, Merkle transparency log, signed revocation list | Implemented | Verified offline by both independent verifiers. |
| Independent verifiers (JavaScript + Python) | Verified | See `docs/EXPLORER.md` for the three published cases. |
| Local demo (host route: init, seed, serve, login, matters) | Verified | Verified running locally on synthetic data. Not hosted anywhere. |
| Hosted public demo | Planned | No hosted demo exists. A link will appear on the landing page once one is live and verified. |
| File keystores (production signing backend) | Implemented | The only production signing backend in v22. |
| HSM / cloud KMS adapters | Experimental | Interfaces with test backends only. No real HSM or cloud KMS was used. |
| Production TSA tokens | Unsupported | Reported as unsupported in v22; the fixture's CMS token is a test token. |
| TOTP secrets encrypted at rest | Unsupported | TOTP secrets are stored unencrypted at rest in v22. A known limitation. |
| Playwright end-to-end tests | Planned | Never run — no browsers in the validation environment. |
| Independent penetration test | Planned | Human gate pending. Pack ready; not run. |
| Human screen-reader audit | Planned | Human gate pending. Pack ready; not run. |
| Human auth/crypto code review | Planned | Human gate pending. Pack ready; not run. |
| Pilot partners | Planned | Invitation published (`site/partners.html`); the first founding partner, Brightfield, has joined — its evaluation has not yet run. Participation is never presented as adoption. |

## What would change this status

- `docker compose up` green on a normal host. (CI green — now met three times — and the Trivy gate passing in CI were the other conditions.)
- The three human gates passed.
- None of that has happened yet. This stays an early development version, not ready for real use, until the evidence earns otherwise.

## Sources

- `BUILD_VALIDATION.json` — executed results and command log.
- `docs/VERIFICATION.md` — the readiness gate.
- `docs/VERIFICATION_DEMO.md` — the independent-verifier demonstration.
- `docs/EXPLORER.md` — the three published verifier cases, re-run 29 November 2026.
- `docs/LIMITATIONS.md` — what never ran, what is simulated, what is unsupported.
- GitHub Actions — live CI status: https://github.com/Demo-Adamolekun/aletheia-proofos-commons/actions
