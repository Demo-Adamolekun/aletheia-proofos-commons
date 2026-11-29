# Version history — Aletheia ProofOS v16 to v22

This page records how Aletheia ProofOS got here. **v22 is the current
version and the one evaluators should run.** The earlier versions are the
history of the work, not the submission: each one was a development
increment, and none of them was production-ready. Every figure below comes
from that version's own final report or README, cited per row. Where a
figure comes from a later document rather than the version's own report,
that is stated.

A note on scores: the versions were not all scored on the same scale.
v16–v20 were judged on an eight-dimension scale (each dimension 0–10).
v21's own report gives 8.5 on that same scale; the 7.53 figure for v21 is
a retrospective rescoring on v22's weighted framework, done when v22 was
built. v22 scores 8.39 on that framework. The scores are useful for
showing direction, not for precise comparison across versions.

## At a glance

| Version | Date | Headline | Status |
|---|---|---|---|
| v16 — Unified AgentCounselor | 2026-11-10/11 | Codespaces demo pilot; nine release gates; synthetic data only | Development pilot, not a production release |
| v17 | 2026-11-20 | First working software; 187 tests green; mutation 34/34 | Pilot-grade, single institution per deployment |
| v18 | 2026-11-21 | In-progress rebuild; 189/190 tests; dimensions 1–4/10 | Development increment only, not production software |
| v19 | 2026-11-22 | Evidence format v2; 100/100 conformance; mutation 45/47 | Development increment only, not production software |
| v20 | 2026-11-22/23 | 8.0/10; 314 tests green; mutation 47/47 | Development increment only, not production software |
| v21 | 2026-11-24 | 536 tests green; mutation 55/55; full Postgres cutover | Not production-ready (NO-GO); now the fallback |
| v22 | 2026-11-27/28 | 8.39/10; first fully green CI run (#31, 10/10) | Classification C — development-only / pilot (NO-GO) |

## v16 — Unified AgentCounselor (16.0.0, 2026-11-10/11)

The predecessor. A local development pilot in GitHub Codespaces
(`npm run dev`, port 5173) with a real browser workflow calling the
existing Proof Spine's nine release gates. Synthetic data only, a
development password, and a self-asserted reviewer identity. The
SolomonAI button runs a clearly labeled deterministic advisory
inventory, not a connected AI model.

- Verification: `npm run verify:unified` passed, including a baseline
  of 98 tests; `npm run test:quickstart` passed 8 additional tests
  (source: `docs/V16_LOCAL_PILOT_VALIDATION_REPORT_2026_11_10.md`).
- No overall score was stated for v16.
- Status, in its own words: "a local development pilot with synthetic
  data only. It is not a production release" and "not appropriate for
  real client records, public hosting as a production application, or
  legally binding release decisions."
- Not run: no live PostgreSQL server, no database migrations against
  production data, no OIDC identity provider, no KMS/HSM keys, no
  third-party AI inference; the Codespaces remote build and deployment
  were not executed; data persisted in JSON, not Postgres.
- Earlier design lineage: the v16 package also carries codeseeds for
  v14 (Enterprise Authority Fabric) and v15 (Commercial Nexus). v17's
  README states that v17 "replaces v16's architectural prototype with
  working software."

## v17 (2026-11-20)

The first working software. Pilot-grade, single institution per
deployment (source: `docs/V17_README.md`).

- 187 tests against a real HTTP server, a real SQLite database and real
  keys, on Node.js 22.23.5 and 24.22.3, including 12 attack classes and
  18 kinds of evidence tampering; a browser test of the whole workflow
  in Chromium; a smoke test of the production file layout.
- Mutation check: the tests caught 34 of 34 deliberately planted
  defects.
- Independent review: a separate reviewer attacked the finished system
  and confirmed 14 findings, two of them serious (a crafted document
  could freeze the server; an administrator could release a document
  alone). All were fixed or are documented as limits, and each attack
  is now a regression test.
- No overall score was stated for v17.
- Not run: the Docker image, the systemd unit and the reverse-proxy
  example (no Docker or systemd in the build environment), and the
  Anthropic API adapter against the live API (no network; tested
  against a local stub).

## v18 (2026-11-21)

An in-progress rebuild, stated plainly. Its own final report
(`docs/V18_FINAL_REPORT.md`) classifies it as "Development increment
only, NOT a 10/10 rebuild, NOT production software."

- Tests: 189 pass / 1 fail / 190 total. The one failure was a static
  web-route test that expected status 400 and got 404, because the
  offline TypeScript-only build did not generate the React web bundle.
  Python verifier 10/10; model check 490 states / 1,665 transitions;
  differential testing on 10,000 seeded primitive cases.
- Dimension scores: Deployability 2, Identity 3, Evidence 4,
  Testing 4, Code quality 3, Interface 2, Production operations 1,
  Documentation 3. No single overall score was stated.
- What changed: an on-write Ed25519 signature boundary for new matter
  events; adversarial integration tests; a bounded state explorer;
  cross-language differential tests; v17 evidence format tested
  against v18 verifiers.
- Not run: `docker build`, full compose, PostgreSQL failover, external
  IdP, key service, TSA, browser E2E, load, mutation, accessibility
  and full CI. Mutation was not run. `npm install` failed
  (`ENOTCACHED` for `@types/node`); there was no lockfile.

## v19 (2026-11-22)

Evidence format v2 and the signed Merkle transparency log. Its own
final report (`docs/V19_FINAL_REPORT.md`) classifies it as
"Development increment only, NOT a 10/10 rebuild, NOT production
software." It states no overall score of its own; the 7.5/10 figure
sometimes quoted for v19 comes from the v20 report's comparison
sentence, not from the v19 report. Dimension scores in its own report:
Deployability 5, Identity 6, Evidence 6, Testing 7, Code quality 6,
Interface 5, Production operations 4, Documentation 5.

- Tests: final green suite re-run, 301 tests, 300 pass, 0 fail,
  1 skipped; Python 10 tests OK (1 skipped). (Coverage was measured
  on the pre-fix run: 295 tests, 293 pass, 1 fail, 1 skipped; the one
  failure was a CLI event-signing bug, fixed afterwards.)
- Mutation: 45/47 killed (95.7%), 0 not applied. The two survivors
  were a scanner non-string input and a checkpoint note.
- Coverage: 89.11% line / 76.81% branch / 88.99% functions, all files
  — measured on the pre-fix run and not re-measured on the final green
  suite, so the report calls the percentages "indicative, not final";
  client line coverage was unmeasured.
- Conformance: 100/100 by both the JavaScript and Python verifiers
  (100 signed vectors, 50 positive / 50 negative).
- What changed: generic OIDC + TOTP MFA + WebAuthn skeleton, step-up
  authentication, two-person approval for account/role/policy/key
  changes, per-matter ethical walls, evidence format v2 with a signed
  Merkle log, signed system events, a trusted migration checkpoint for
  legacy v17 matters, a committed lockfile with a reproducible
  `npm ci` build, a fully TypeScript React client, PostgreSQL adapter
  tooling proven against real PostgreSQL 16.15, live Mailpit delivery,
  envelope encryption, retention/holds, metrics and measured load SLOs.
- Not run / not done: Docker image / compose never run (no daemon);
  the production gate still ran on SQLite — full cutover not done;
  no real Keycloak run, no real HSM / SoftHSM2 / cloud KMS, TSA
  production tokens unsupported, pen test not run, no human
  screen-reader audit, PITR/restore not run, `npm audit` blocked
  (403), WebKit console gate red (16 CSP stylesheet refusals, root
  cause undetermined).

## v20 (2026-11-22/23)

Version 20.0.0. Its own final report (`docs/V20_FINAL_REPORT.md`)
states: "On the overall ranking scale used for v16–v19 (v19: 7.5/10),
v20 is 8.0/10 — the best build yet, and still not production
software." Production-scale average 6.75/10 (v19: 5.5/10). Dimension
scores: Deployability 6, Identity 7, Evidence 7, Testing 8, Code
quality 7, Interface 7, Production operations 5, Documentation 7.
Classification: "Development increment only, NOT a 10/10 rebuild,
NOT production software." The report opens: "Say this first: v20 is
not 10/10."

- Tests: 325 tests, 314 pass, 0 fail, 11 skipped (59.5 s); Python
  14 tests OK (1 skipped).
- Mutation: 47/47 killed (100%), 0 survived, 0 not applied, exit 0,
  baseline all 15 suites green.
- Coverage: server/core Node 88.52% line / 80.39% branch (c8 88.57% /
  78.60%); line misses the ≥90% target under both tools, branch
  borderline. Client (web/src) 60.5% line (2,900/4,791) vs the 80%
  target.
- Conformance: evidence format v2 100/100 by both verifiers;
  CMS/TSA conformance 13/13 JavaScript + 13/13 Python.
- What changed: full CMS/X.509 TSA verification; the WebKit CSP root
  cause found (Playwright's own screenshot path creating a transient
  inline `<style>`, not the app); Postgres gate cutover (gate only);
  mutation to 47/47; real Keycloak 26.4.7 login 25/25; SoftHSM2 9/9;
  TOTP envelope 15/15; full Spanish translation; axe 0 violations on
  every page.
- Not run / not done: Docker container end-to-end not run (exact
  blocker recorded); not a full cutover — 336 `app.db` call sites
  across 27 files remained, all other domain writes/reads still on
  SQLite; pen test, screen-reader audit and human auth/crypto review
  not run; PITR/restore not run; no live production-TSA token;
  envelope encryption alongside plaintext, not instead of it; WebKit
  console-gate flake (1 error in 1 of 3 runs).

## v21 (2026-11-24)

The Postgres cutover. Its own final report
(`docs/V21_FINAL_REPORT.md`) gives 8.5 overall on the v20 scale
(all eight dimensions 8, average 8.0). On v22's weighted framework
it was retrospectively scored 7.53 — that figure is from v22's
`BUILD_VALIDATION.json`, not from the v21 report. Classification:
"Verdict: NOT production-ready. NO-GO." README: "Status as of
24 November 2026: DEVELOPMENT BUILD, NOT PRODUCTION READY (NO-GO)."

- Tests: 536 tests, 536 pass / 0 fail / 0 skipped, on Postgres.
- Mutation: 55/55 killed (100%).
- Coverage: server Node 95.32% line / 85.45% branch (c8 95.58% /
  83.81%, both pass the 90%/80% targets); client 73.0% line /
  65.8% branch (80% target NOT met).
- What changed: full Postgres cutover of the v20 codebase — Postgres
  16 is the system of record and there is no SQLite runtime path;
  0 real `app.db` call sites in `src/server`. Gate invariant
  11,877 operations / 0 violations; live RFC 3161 token verified
  16/16 (local openssl TSA; production TSA NOT RUN); key service
  5/5 on SoftHSM2; migration of 41 tables hash-verified.
- Docker / Trivy: image built (240 MB); deployment test 55/55 via
  containerd; `docker compose up` NOT RUN. Trivy: 48 findings carried
  forward from v20, re-verified package by package (same base digest
  and lockfile, 0 mismatches); a fresh Trivy scan was NOT RUN.
- Not run: `docker compose up` (libnetwork setns blocked); 20-repeat
  run; ZAP baseline; admin e2e not green; human Tier B gates (pen
  test, screen-reader audit, auth/crypto review) not run.
- v21 is now the fallback only. v22 is the submission.

## v22 (2026-11-27/28) — current

The security-hardening rebuild of v21, and the current submission
(source: `BUILD_VALIDATION.json`, `V21_TO_V22_ENGINEERING_AUDIT.md`,
`README.md`). Weighted score **8.39/10** on the directive framework
(Architecture 12%, Code quality 10%, Authorization+security 15%,
Crypto+verification 10%, Functional completeness 10%, Deployment 12%,
Testing 12%, Database 6%, UX+accessibility 5%, Open-source
governance 5%, Public interest 3%). Classification **C** —
"Development-only / pilot with synthetic data only. NO-GO for
production."

- Tests: 574 tests, 573 pass, 0 fail, 1 skipped, exit 0 on Postgres
  (final run); the skipped roles test was executed separately, 3/3
  pass.
- Mutation: 55/55 killed. The 55/55 figure was confirmed in CI run
  #24; run #31 passed its mutation gate, but the exact counts were
  not read from that run's log, so 55/55 remains run #24's confirmed
  figure.
- Coverage: server Node 95.15% line / 85.11% branch (c8 95.4% /
  83.6%). Client coverage was 75.0% branch (973/1,297) at audit
  time and was closed locally to 87.0% branch (1,193/1,372; line
  87.2%) via the gap5 end-to-end test — local-only, NOT CI-verified.
- What changed: the blocker-fix round on v21 — audit defects fixed
  in code (revocation-list hash, verify-chains attestations,
  owner-bound TOTP envelopes, step-up gaps, login session revocation,
  OIDC `email_verified`, consent-revoke authorship, seed-demo
  production guard); a new authorization state machine, tenant
  binding + row-level security, dispatcher freshness recheck, a
  production startup gate, verifier claim reporting, and the
  `#/demo` licensing slice. ZAP closed (0 fail-new, 1 informational
  warning, 61 pass) and the 20-repeat run closed (20 clean data
  points, 573 pass / 0 fail each).
- CI: run #31 (29 November 2026, head `3a71ee45`, ~40m47s) was the
  first fully green CI run — 10 passed / 0 failed. The runtime smoke
  test passed in CI for the second time. The Trivy gate passed in CI
  (0 fixable CRITICAL/HIGH in the freshly built image); the local
  pre-pin scan had found 49 CRITICAL/HIGH, closed by the libpam/npm
  and libzstd1 pins. Caveat: the full scan table was not read from
  the CI log, so unfixed findings, if any, are unconfirmed.
- Remaining gaps: `docker compose up` has still never run anywhere;
  Playwright end-to-end tests never ran in the validation environment;
  client coverage 87.0% is local-only, not CI-verified; human Tier B
  gates (independent pen test, human screen-reader audit, separate
  human auth/crypto review) are pending.

## How to read this page

- The earlier versions are evidence of sustained work, not products
  to download. No release downloads are provided for them; the
  current version is v22, in this repository.
- A higher score in a later version does not mean the earlier version
  was bad: each version was judged against what it set out to do, and
  every version's own report states its limits in its own words.
- "Not run" is a finding, not a gap in this page. The reports
  recorded what was not executed, and this page keeps those
  statements instead of smoothing them over.
