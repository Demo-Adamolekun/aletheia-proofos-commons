# Test Matrix — Aletheia ProofOS Commons

**EX-8 validation document set · Master Execution Directive §9**

This matrix inventories the project's test and verification activity in
the categories the validation programme uses, and reconciles the totals
published elsewhere in the repository to their source records. Counts
are stated in five separate columns — discovered, executed, passed,
failed, skipped — and a skipped test is never counted as passing. Every
figure carries its commit, date, command, and environment; a figure
without a recorded source is not stated.

Source records: `BUILD_VALIDATION.json` (root), the Production CI
workflow (`.github/workflows/production-ci.yml`), the Advisor Science
workflow, `docs/VERIFICATION.md`, `docs/VERIFICATION_DEMO.md`,
`docs/assurance/INTERNAL_EVALUATION_2026-12-26.md`, and the claims
register (`evidence/claims_register.json`).

## 1. The standing gate: Production CI

Every pull request and every push to `main` runs the Production CI
workflow twice (a push suite and a pull-request suite) across eleven
named checks. A change is judged on the final per-name picture: every
check name must hold a genuine success on the head. Failures in which a
job died before any test executed (the registry image-pull class,
recorded in `KNOWN_FAILURES.md`, KF-10) are identified as such and are
never counted as test failures or as passes.

| # | Check name | Category | What it executes |
|---|---|---|---|
| 1 | Build + lint + boundaries | Infrastructure | Clean install from the committed lockfile; build; strict typecheck (server + web client); security, licence, module-boundary, and dead-code lints; deterministic double build |
| 2 | Unit tests | Unit | `npm run test:unit` over `dist/tests/unit/**`, with SoftHSM2/OpenSC installed for the key-service tests |
| 3 | Integration tests (Postgres) | Integration | Migrations on PostgreSQL 16; `npm run test:integration`; identity + gate model checks; differential check (10,000 seeded cases); evidence v2 conformance (100 vectors, both verifiers) |
| 4 | Security tests | Security / adversarial | `npm run test:security` (adversarial, fail-closed, tamper suites); Python verifier tests (`npm run test:python`) |
| 5 | Browser end-to-end workflow | Primary workflow | `npm run test:e2e` — the guided end-to-end workflow in a real browser |
| 6 | Coverage on final green suite | Coverage | Server/core coverage over the final green suite |
| 7 | Client coverage (web/src branch ≥ 80%) | Coverage | The client e2e script suite rendering the web client; branch coverage gate at 80% |
| 8 | Mutation check | Mutation | Mutation testing over the server/core logic |
| 9 | Audit + SBOM + licenses | Infrastructure | Dependency audit, SBOM generation, licence inventory |
| 10 | Docker build + compose + image scan | Infrastructure | Image build, compose validation, Trivy image scan (gate: 0 fixable CRITICAL/HIGH) |
| 11 | Evidence matrix drift check | Infrastructure | The evidence matrix and the source manifest (RFC-063) match the tree |

A second workflow, Advisor Science CI, gates `services/advisor-science/**`:
the service's pytest suite and its Docker image build (a failing suite
fails the image build).

## 2. Recorded results

| Date | Commit / head | Environment · command | Discovered | Executed | Passed | Failed | Skipped |
|---|---|---|---|---|---|---|---|
| 2026-11-27 | v22 validation tree | Full node suite on PostgreSQL 16 (`BUILD_VALIDATION.json`) | 574 | 574 | 573 | 0 | 1 (the skipped roles test passed 3/3 on a separate run; it is counted here as skipped, not passed) |
| 2026-11-29 | `3a71ee45` | Production CI run #31 — first fully green run; Trivy gate passed (0 fixable CRITICAL/HIGH) | — | 10 jobs | 10 | 0 | 0 |
| to 2026-12-02 | `ca1010d4` (run #252) | Production CI, main branch, branch-filtered listing | — | 146 runs | 33 fully green | — | — |
| 2026-12-26 | main `02b5b4c` | Advisor Science CI run 51948685726 | 9 | 9 | 9 | 0 | 0 (pytest suite; Docker image build also succeeded) |
| 2026-12-26 | PR #272 head `f372d8fa` | Production CI, both suites | — | 22 check runs | 22 | 0 | 0 (every named check green in both suites, including both Mutation runs, ~55 min each) |

Counts not separately recorded for a run are shown as —, not estimated.

## 3. Verification activity outside CI

| Activity | Record | Result |
|---|---|---|
| Evidence v2 conformance | Integration check, every CI run: 100 vectors against both standalone verifiers (Node `verifier/aletheia-verify.mjs`, Python `verifier/python/aletheia_verify.py`) | Parity required; a divergence fails the check |
| Differential check | Integration check, every CI run: 10,000 seeded cases | Recorded in the check's run output |
| Independent verification demonstration | `docs/VERIFICATION_DEMO.md`, executed 2026-11-27 (Node 22.21.0, Python 3.12.3): flagship and TSA packages verified under both verifiers; the one-word tampered copy rejected by both | Passed as recorded |
| Internal evaluation, six Verdict Tests | `docs/assurance/INTERNAL_EVALUATION_2026-12-26.md` — an **internal** evaluation by the project's steward, labelled as such; executed 2026-12-26 against the live demonstration (deployment `658c9ce5`, v22.0.1) | T1–T6 each Passed; the two test forms not executed are recorded in that report's Limitations and in `KNOWN_FAILURES.md` (KF-08) |
| Predictive-model comparison | `services/advisor-science/research/model-comparison.md` (seed 20261226, TimeSeriesSplit primary): the §4.3 admission rule executed over synthetic organizational data | Recurrence: interpretable baseline serves. Remediation outcome: baseline serves. Forecast error: random forest serves (MAE 0.382 vs OLS 0.599). Abstentions are the recorded outcome, not a defect |
| Formal verification | `docs/formal-verification/TLA_GOVERNED_EXECUTION.md`: TLC model check of the Governed Execution specification | 4,777 states generated, 1,109 distinct, depth 6; invariants I1–I4 and append-only held in every reachable state of the finite model; the deliberately broken variant violates I1 at depth 3, as required |
| Client coverage detail | Section 10 pass, 2026-12-25: web/src branch coverage 84.3% against the 80% gate; the Section 10 page itself 77.6% branch | Suite gate passed; the page-level figure is recorded, not rounded up |

## 4. Categories with no recorded activity

- **Experimental:** the mutation check's recorded numeric result is
  55/55 mutants killed (Production CI run #24, as recorded in
  `BUILD_VALIDATION.json`); later Mutation checks pass (most recently
  both runs on PR #272's head) without a newer published count.
- **Human gates:** the Tier B human gates (independent penetration
  test, human screen-reader audit, separate human auth/crypto review)
  have packs ready in `docs/human-gates/` and have not been performed.
  They are recorded as pending in `KNOWN_FAILURES.md` (KF-06), never
  as passed.

## 5. Reconciliation rule

Any total published in the README or the documentation that does not
match this matrix is corrected through the documentation pass (N-2),
not by editing this matrix to match the copy. This matrix is updated
when a recorded run supersedes a figure it carries, with the new
figure's commit, date, command, and environment stated.
