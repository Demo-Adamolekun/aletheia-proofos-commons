# Release Assurance — evidence required before release-readiness claims

**Status:** established 2026-12-03 as part of the Institutional Credibility and
Public Interest Assurance Framework. This document states what evidence must
exist before any claim is made about a release of Aletheia ProofOS Commons,
and what claims may not be made at all on current evidence. It does not
replace the release gate itself: the gate is
[`docs/VERIFICATION.md`](docs/VERIFICATION.md) together with
[`BUILD_VALIDATION.json`](BUILD_VALIDATION.json) and
[`RELEASE_ACCEPTANCE_MATRIX.md`](RELEASE_ACCEPTANCE_MATRIX.md).

## The claim rule

A release claim may state only what the evidence for **that release's
commit** shows. In practice, before a release is described with any readiness
language:

1. **Production CI is green on the release commit** — the full Production CI
   workflow (build, lint and boundaries; unit, integration (PostgreSQL) and
   security suites; browser end-to-end; coverage; audit and SBOM), not a
   subset and not a run on a different commit.
2. **The verification record is updated for that commit** —
   `docs/VERIFICATION.md` and `BUILD_VALIDATION.json` record the run behind
   every figure used in the claim, per the repository's evidence-first rule
   (see [`docs/GOVERNANCE.md`](docs/GOVERNANCE.md)). No figure is carried
   forward from another version without saying so.
3. **The claim does not exceed the recorded classification.** The current
   classification is **C — development-only / pilot with synthetic data
   only**, and the standing verdict is **not production-ready**. While that
   classification stands, no release of this software may be described as
   production-ready, approved for real client data, or safe for unsupervised
   institutional use — regardless of test results.
4. **Known blockers are stated with the claim**, not separated from it: the
   open items in the verification record (for example, any coverage target
   not met, any deployment path never executed on a normal host) travel with
   any readiness statement.

## What would have to change for a stronger claim

A stronger classification requires, at minimum: the open blockers in the
verification record closed with evidence; the three human gates in
[`docs/human-gates/`](docs/human-gates/README.md) (independent penetration
test, human screen-reader audit, separate human cryptographic review)
completed by people who are not code authors, with their reports filed; and
the steward's recorded decision. Even then, the claim extends only to what
those reviews examined — see [`ASSURANCE_SCOPE.md`](ASSURANCE_SCOPE.md).

## Version binding

Release-assurance evidence is bound to the release commit, per
[`ASSURANCE_SCOPE.md`](ASSURANCE_SCOPE.md). A green run or a review of one
commit is not evidence about another.
