# Assurance Scope — what the evidence does and does not establish

**Status:** established 2026-12-03 as part of the Institutional Credibility and
Public Interest Assurance Framework. This document states the limits of the
project's assurance claims, internal and (in future) independent. The detailed
technical limitations are in [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md)
and [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md); this document governs how
assurance itself may be described.

## What internal testing establishes — and what it does not

The project's internal programme (automated tests, adversarial suites,
cross-implementation differential checks, tamper corpora, coverage and
mutation measurement, continuous integration) establishes that the software
behaves as its authors intended on the cases they wrote, in the environments
they ran. It does **not** establish:

- that the design itself is sound — the same institution wrote the
  specification, the implementation, and the tests;
- that the cryptography is correctly implemented — no independent
  cryptographic review has examined it;
- that the software withstands a skilled human adversary — no independent
  penetration test has been performed;
- that people with disabilities can use it effectively — no human
  screen-reader audit has been performed; automated scans are a prerequisite,
  not a substitute;
- that anyone outside the Clinic can build, run, or verify it unaided — no
  independent reproduction is on record;
- that the software is fit for real client data or production use. The
  standing verdict is **development-only / pilot with synthetic data only**
  (Classification C; see [`docs/VERIFICATION.md`](docs/VERIFICATION.md)).

## Version and commit binding

Every assurance claim — internal run or future independent review — is bound
to the exact version and commit it examined. Findings about an earlier
version are not represented as applying to subsequent releases, and a later
release does not inherit an earlier review. Register entries in
[`INDEPENDENT_ASSURANCE.md`](INDEPENDENT_ASSURANCE.md) and
[`AUDIT_FINDINGS.md`](AUDIT_FINDINGS.md) carry the version and commit for this
reason.

## A review is not a certification

A completed review establishes findings **within its scope**: the parts
examined, the methods used, the time spent, the version examined. It does not
certify the absence of defects outside that scope, and it does not certify
the whole software. The project is described as certified only if an
appropriate certification has actually been issued, and then only within the
certification's stated scope.

## Self-assessment is labelled as such

Any assessment produced by the Clinic or its agents — including agent
self-reviews filed under `evidence/` — is internal evidence. It may be
published, and its reasoning may be examined, but it is never presented as
independent assurance, and it never closes a human gate in
[`docs/human-gates/`](docs/human-gates/README.md).

## Synthetic data only

All evaluation described in the assurance programme uses synthetic data. No
result obtained on synthetic data is presented as evidence that real clients
or real institutions have benefited; public-benefit measurement is governed
by [`PUBLIC_BENEFIT_MEASUREMENT.md`](PUBLIC_BENEFIT_MEASUREMENT.md).
