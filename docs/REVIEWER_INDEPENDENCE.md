# Reviewer Independence Standard — Aletheia ProofOS Commons

**Status:** adopted as the project's standard 2026-12-03, as part of the
Institutional Credibility and Public Interest Assurance Framework. It applies
to every independent review recorded in
[`INDEPENDENT_ASSURANCE.md`](INDEPENDENT_ASSURANCE.md). **No reviewer has been
engaged under this standard yet** — it is published in advance so that the
terms are fixed before any engagement exists, not negotiated after.

## Who may review

A reviewer is a qualified individual or organization with **no development
responsibility** for the software under review. Reviewers for a given review
type should have demonstrable competence in that discipline (for example,
cryptography for the cryptographic review, offensive security for the
penetration test, assistive-technology practice for the accessibility audit).

A person who wrote, designed, or directed the part of the system under review
cannot be its independent reviewer. Internal self-review is valuable and is
filed as internal evidence; it is never recorded as independent assurance.

## Disclosure

Before a review begins, the reviewer discloses, in writing, for publication
in the assurance register:

- relevant conflicts of interest;
- financial relationships with Santa Barbara Legal Clinic, with the project,
  and with any vendor of related commercial products;
- prior involvement with the project, including prior contributions, advice,
  or evaluations.

A disclosed relationship does not automatically disqualify a reviewer; an
undisclosed one does, once known. The register entry carries the disclosure
next to the findings.

## Compensation

A reviewer may be compensated for professional work. **Payment never depends
on a favorable conclusion**, in amount, in timing, or in whether further work
is offered. The engagement terms state this in writing before work begins.

## Control of findings

The reviewer retains control over their findings, including unfavorable
findings. Specifically:

- The Clinic does not edit, soften, delay, or suppress a finding.
- The Clinic may publish a response and a remediation status alongside a
  finding in [`AUDIT_FINDINGS.md`](AUDIT_FINDINGS.md); the finding itself
  stands as the reviewer wrote it.
- A review that finds against the software is a complete and successful
  review outcome.

## Coordinated disclosure

Sensitive vulnerability details may be coordinated privately until
remediation, following the reporting route in [`../SECURITY.md`](../SECURITY.md).
Coordination covers timing and detail, not conclusions: a public summary of
the finding and its remediation status is published when the coordinated
window closes, and the register records that the review happened even where
full detail remains temporarily private.

## What every review documents

Each review recorded in the register documents: the reviewer and their
disclosure; the scope and the exact version and commit examined; the
methodology; the evidence examined; limitations of the review; findings;
remediation status (maintained by the Clinic, next to — never inside — the
findings); and remaining risks. The limits in
[`ASSURANCE_SCOPE.md`](ASSURANCE_SCOPE.md) apply to every entry.
