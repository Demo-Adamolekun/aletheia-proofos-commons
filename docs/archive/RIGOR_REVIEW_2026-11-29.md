# Rigor Review Record — 2026-11-29

**Scope.** A repository-wide review under the Final Directive on
technical and scientific rigor: source code, cryptographic primitives
(Ed25519 release gate, RFC 9162 Merkle log, RFC 3161 CMS/X.509 TSA
verification), database schema and authorization enforcement, APIs, the
JS and Python offline verifiers, the automated test suites, the CI
workflow definition, the frontend, deployment configuration,
dependencies, and every material claim in the public documentation.
This record is the review's decision log; the full assessment is held
by the maintainers.

**Classification after review: C — development-only / pilot, NOT
production-ready. Weighted score unchanged: 8.39** (the project's own
11-dimension framework in `BUILD_VALIDATION.json`; its arithmetic was
re-verified exactly: category contributions sum to 8.390, and the v21
comparison figure 7.53 and delta 0.86 also reproduce exactly). No status
was raised by this review.

## What the review verified (evidence, not assertion)

- The release gate (`core/gate-decision.js`) is a pure, deterministic
  function called only from server-side Proof Spine code; the snapshot
  it evaluates is built only from stored database records. No client,
  advisor, or AI path can produce a PERMIT. Executions and outbox rows
  are written in one place, inside a SERIALIZABLE Postgres transaction,
  and database triggers independently require a PERMIT evaluation before
  an execution row can exist.
- CMS/X.509 timestamp verification is a real implementation (chain
  building, EKU and validity-at-genTime checks, message-imprint
  equality), exercised against real OpenSSL-minted fixtures including
  tampered, expired, and untrusted tokens.
- The Python verifier is an independent implementation; the JS verifier
  shares the core verification code (disclosed here because the word
  "independent" must not be stretched to cover it).
- Dependencies are few and exactly pinned (2 runtime, 9 dev, 1 optional:
  `pg`). No URL/git dependencies.
- CI is an 11-job fail-closed workflow; the Trivy step is a blocking
  gate for fixable CRITICAL/HIGH findings (`ignore-unfixed: true`, so
  unfixed findings do not block and are unconfirmed — no full CI scan
  table has been read).

## Corrections made by this review

1. `BUILD_VALIDATION.json` — removed five `not_attempted` entries that
   the same file records as executed (ZAP, 20-repeat, mutation re-run,
   server coverage re-run, GitHub CI); replaced the stale Trivy entry
   ("NOT RUN… v21 carried forward") with the CI gate result; removed
   the superseded "client coverage 80% target (70.6% measured)"
   never-represent entry; de-internalized local paths. All recorded in
   the file's new `corrections` array; the original results stand.
2. `START_HERE.md`, `RELEASE_ACCEPTANCE_MATRIX.md`,
   `V21_TO_V22_ENGINEERING_AUDIT.md` — dated status-update/addendum
   headers marking the entries superseded by runs #31–#54 (CI green
   four times, Trivy gate passed, client coverage CI-gate-verified),
   and correcting the former repository account name. The dated bodies
   are preserved as historical record.
3. `site/` (index, dashboard, evidence, partners), `docs/DASHBOARD.md`,
   `docs/outreach/`, `docs/PROSPECT_REGISTER.md`,
   `docs/COMPETITIVE_BENCHMARKING.md`, `docs/ROADMAP.md`,
   `docs/DEPLOYMENT.md`, `docs/LIMITATIONS.md`,
   `docs/MOZILLA_FELLOWSHIP_TECHNICAL_BRIEF.md` — current-tense status
   figures updated to the verified state (CI green four times; suite
   583 pass / 0 fail / 2 skipped of 585, with the 574-test baseline
   labelled as such where it remains); the outreach executive overview
   no longer describes the weighted score as an "independent audit
   framework" — it is the project's own framework, a self-assessment.
4. `src/server/db/postgres.ts` — header comment corrected: `pg` is a
   declared optionalDependency, and Postgres (not SQLite) has been the
   system of record since the v21/v22 cutover. Comment-only change.
5. `docs/rfcs/001–030` — added the `Maturity: M1 — Specified` field to
   each Status section, as RFC-031 Rule 1 requires and as the series
   index already claimed. The index's claim is now true of the files.
6. `docs/ENGINEERING_RIGOR.md` added — the standing enforcement rules
   (evidence-governed claims, same-change status propagation, maturity
   labelling, correction-not-rewrite, no weakened tests).

## Remaining deficiencies (not corrected here, with cause)

- **Authorization binding validation is unit-tested but not wired into
  the production path.** `validateAuthorizationBinding`
  (`src/server/proofspine/authorization.ts`) fully validates tenant,
  actor, operation, resource revision, policy digests, expiry, origin,
  and single-use — but no production code calls it; execution mints and
  consumes the authorization inside one transaction, and the dispatch
  recheck tests only the row state. Required work: invoke the validator
  in the execution transaction and at dispatch, with Postgres-backed
  integration tests proving rejection cases. Not changed by this review
  because the fix touches the authorization path and could not be
  verified against a live Postgres suite in the review environment.
- **Authorization expiry is derived from all approve records, including
  ones the gate classified as invalid** (`execution-pg.ts`), so a minted
  authorization record can be born expired when a stale approval exists.
  Fail-closed in effect (consumption is same-transaction), but the
  record is wrong. Required work: derive expiry from the approvals the
  PERMIT rests on, per `authorization.ts`.
- **CMS verification returns `verified: true` for an unpinned chain.**
  Callers compensate (the server TSA client refuses unpinned CMS
  tokens; the offline verifier downgrades to a warning), but the core
  function's boolean overstates the result on its own. Required work:
  make the unpinned result a distinct non-`true` outcome in the core
  API and update callers.
- **TSA revocation checking is off by default.** OCSP is not
  implemented; CRL checking is opt-in. A default deployment performs no
  revocation checking on timestamp tokens. Documented in
  `core/cms.js` and `docs/CRYPTOGRAPHY.md`; recorded here so the
  limitation is visible in one place.
- **Merkle consistency proofs are not RFC 9162 wire format** (the node
  set is the RFC's; serialization differs, as the code header states).
  Byte-level RFC 9162 consumers must reorder. Inclusion proofs are
  RFC-conformant.
- **`docker compose up` has never run on a normal host**, and the three
  **human gates** (penetration test, screen-reader audit, auth/crypto
  review) are still pending. These are the two remaining production
  blockers; neither can be closed from a documentation review.
- **Local suite reproduction was partial in the review environment:**
  with no Postgres server available, 144 Postgres-gated tests skipped
  by design, and one unit test (`key-service` loopback-bind test) fails
  under sandbox networking semantics (connecting to 127.0.0.2 blackholes
  instead of returning ECONNREFUSED) and leaves its test process
  hanging on the failure path. The test was not weakened; the failure
  is recorded as an environment limitation. The with-Postgres suite
  result of record remains 583 pass / 0 fail / 2 skipped of 585
  (README, `BUILD_VALIDATION.json`), corroborated by CI runs #54/#56.
- **The weighted score's framework is the project's own.** The
  six-category transformation rubric (technical 25%, institutional
  adoption 25%, innovation 15%, trust 15%, documentation 10%,
  community 10%) has no published category scores in this repository,
  and 8.39 cannot be derived from it without inventing a mapping. The
  score of record therefore remains the 11-dimension framework figure,
  labelled as a self-assessment wherever it is quoted. Publishing
  rubric category scores from evidence is future work, not a correction
  this review may fabricate.
- **Workflow header staleness:** `.github/workflows/production-ci.yml`
  still carries a run-#6-era note ("No green GitHub run exists yet").
  Workflow files cannot be changed through the repository's API
  connection; the correction is queued for the next browser-based
  workflow edit. It is a comment; job behaviour is unaffected.

## Constitutional check

No change in this review touches the gate, the snapshot builders, the
execution transaction, or any authorization path. After remediation,
the Ed25519 release gate remains the sole release authority, advisors
remain advisory-only, and RFCs 001–031 remain M1 proposals. Nothing in
this review creates an unauthorized execution or release pathway.
