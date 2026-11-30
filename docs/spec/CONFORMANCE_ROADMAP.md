# Conformance Roadmap — Aletheia ProofOS Commons v22

**Status:** v22, 2026-11-29. This document says what "conformance" means now,
what it should mean later, and what has to be true before each later stage can
be claimed. Nothing here is a commitment with a date. Each stage lists its
trigger — the condition that must be met before the stage is real.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. Not approved for production. Conformance work does not
change that status.

## Stage 0 — Now: self-checking against the reference implementation (current)

**What conformance means now.** A change to the system conforms when the two
reference verifiers agree on it and the existing test suites still pass:

- The JavaScript verifier (`verifier/aletheia-verify.mjs`) and the Python
  verifier (`verifier/python/aletheia_verify.py`) agree byte-for-byte on
  randomized inputs (`tests/integration/cross-implementation.test.ts`, 900
  inputs) and on the 100-vector v2 conformance corpus
  (`evidence/v19/conformance/`, 50 positive / 50 negative).
- Both verifiers accept authentic packages and reject the 18 modification kinds
  in `tests/integration/evidence-tamper.test.ts`.
- The specification vectors in `docs/spec/vectors/` pass as recorded in
  `docs/spec/CONFORMANCE.md` §3.
- The full test suite passes (573/574 tests, 573 pass / 0 fail / 1 skipped in
  the v22 run; mutation 55/55 killed; server coverage 95.15% line / 85.11%
  branch).

**Trigger already met.** This stage is the current state of the project. It is
self-conformance: the project checks itself against its own two
implementations. That is useful and necessary, and it is not independent
conformance — both verifiers were written by the same project from the same
specification document, so a shared misunderstanding would pass both.

## Stage 1 — Independent re-implementation check (next)

**What it would mean.** A third party, with no access to the reference
verifiers' source code, writes a verifier from
`docs/spec/OPEN_VERIFICATION_SPEC.md` and `docs/EVIDENCE_FORMAT.md` alone, and
that verifier:

- accepts both positive vectors in `docs/spec/vectors/` and the positive
  vectors in `evidence/v19/conformance/`;
- rejects every negative vector in both sets, with the right reason (not merely
  "invalid" — the failing check must match, e.g. `manifest.coverage` for a
  tampered record, `KEY_REVOKED_BY_LIST` for a revoked key);
- reproduces the canonicalization vectors byte-identically;
- agrees with the reference `decide()` on the authorization vectors, including
  the denied-release case.

**Trigger.** A volunteer or collaborator attempts the re-implementation and
publishes their results, including every mismatch, against the vectors as they
stand. No new tooling is needed from this project; the vectors and the
specification are already public in the repository. What is needed is a
willing independent reader and a place to record the result (see
`docs/research/RESEARCH_PROGRAM.md` for how to propose this).

**What it would prove.** That the specification is complete enough to build
from — the single most important property of a specification, and one no amount
of self-testing can establish.

## Stage 2 — Published conformance suite (later)

**What it would mean.** The vectors in `docs/spec/vectors/` and the v19 corpus
grow into a versioned, published conformance suite with:

- a stable identifier and version per suite release;
- machine-readable expected outcomes for every vector (valid/invalid, failing
  check, expected decision and reasons);
- coverage of every normative requirement in
  `docs/spec/OPEN_VERIFICATION_SPEC.md` §10, including at least one vector per
  requirement, not just per feature;
- a documented procedure for running the suite against a candidate
  implementation and reporting the result.

**Trigger.** Stage 1 has produced at least one independent implementation
attempt, and the mismatches found have been folded back into the specification
and the vectors. Publishing a suite before anyone has tried to build from the
specification would freeze its gaps in place.

## Stage 3 — Independent conformance assessment (later still)

**What it would mean.** An organization other than the steward assesses a
candidate implementation against the published suite and reports the result
publicly, under rules that keep the assessment independent of any paid
relationship (see `docs/CONFLICT_OF_INTEREST.md` and `docs/SUSTAINABILITY.md`:
independent verification is never contingent on purchasing services, and paid
support is not independent auditing).

**Trigger.** All of: the published suite from Stage 2 exists; at least two
independent implementations have passed it; and an assessor organization has
agreed to do the assessment under published independence rules. No assessor,
body, or participant exists today, and none is named here. Naming one would be
inventing an endorsement.

## Stage 4 — Broader stewardship of the specification (aspirational)

**What it would mean.** The specification is maintained by more than one
organization, under the staged stewardship pathway in
`docs/STEWARDSHIP_ROADMAP.md`. Conformance decisions are made by a working
group rather than a single steward, and the specification's versioning,
extension, and deprecation rules are set by that group.

**Trigger.** The conditions in `docs/STEWARDSHIP_ROADMAP.md` for moving beyond
single-steward maintenance are met — in particular, sustained independent use
of the specification by more than one organization. This stage is aspirational:
there is no such use today, and no date is set.

## What conformance is not

- **Not a security certification.** Passing the vectors shows an implementation
  follows the specification's verification rules. It does not show the
  implementation is secure, the deployment is safe, or the recorded facts are
  true. See `docs/CRYPTOGRAPHY.md` §6.
- **Not production readiness.** An implementation can conform to the
  specification and still be an early development version,
  development-only. Production
  readiness is a separate gate (`docs/VERIFICATION.md`,
  `docs/PRODUCTION_READINESS.md`) covering deployment, operations, human
  review, and more.
- **Not a standard.** Conformance to this specification is conformance to one
  project's published specification. It is not conformance to an international
  standard, and this project does not claim otherwise.
