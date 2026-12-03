# Independent Assurance Register — Aletheia ProofOS Commons

**Status of this register:** established 2026-12-03 as part of the Institutional
Credibility and Public Interest Assurance Framework. **No independent review of
this software has been commissioned or performed.** Every entry below says so.
This register exists so that when a review does happen, its reviewer, scope,
date, version and findings have a public home that the steward does not edit
after the fact — and so that the absence of reviews is stated as plainly as
their presence would be.

**Status reminder:** Aletheia ProofOS Commons is a development-stage build —
development-only / pilot with synthetic data only. Not approved for
production. The verified engineering record is in
[`VERIFICATION.md`](VERIFICATION.md) and
[`../BUILD_VALIDATION.json`](../BUILD_VALIDATION.json) (weighted score 8.39,
Classification C). Nothing in this register changes that verdict.

Programme-item statuses in this document use the project's institutional
evidence classifications, adopted verbatim from the governing directive:
**PROPOSED** · **IMPLEMENTED** · **INTERNALLY_VALIDATED** ·
**EXTERNALLY_EVALUATED** · **INDEPENDENTLY_REPRODUCED** ·
**INDEPENDENTLY_REVIEWED** · **EXTERNALLY_ADOPTED** · **FORMALLY_CERTIFIED** ·
**SUPERSEDED** · **WITHDRAWN** · **EXPIRED**. These are **not a linear
ladder**: independent reproduction, professional review, external adoption,
and formal certification are distinct types of evidence, each with its own
evidence requirements. An internally generated test report never establishes
external evaluation; a developer assertion never establishes independent
review; FORMAL_CERTIFIED requires certification documentation, an identified
issuer, a defined scope, and validity information. Today, nothing in this
programme is above INTERNALLY_VALIDATED. (The A0–A6 maturity ladder further
below is a separate, programme-level scale and should not be confused with
these per-item classifications.)

## The governing principle

Santa Barbara Legal Clinic can produce evidence of its claims, but it is not
the sole authority on whether those claims are credible. Independent assurance
means that qualified people or organizations outside the Clinic examine the
software, reproduce its results, and publish findings the Clinic cannot
unilaterally control. The standards every reviewer works under are in
[`REVIEWER_INDEPENDENCE.md`](REVIEWER_INDEPENDENCE.md); the limits of what any
review establishes are in [`ASSURANCE_SCOPE.md`](ASSURANCE_SCOPE.md); findings
and their remediation status are recorded in
[`AUDIT_FINDINGS.md`](AUDIT_FINDINGS.md).

## The seven reviews

| # | Review | What it should establish | Status |
|---|---|---|---|
| 1 | Software architecture review | Whether the implemented architecture supports its stated guarantees | **Not yet commissioned** — PROPOSED |
| 2 | Cryptographic review | Whether signatures, commitments, timestamps, key management and verification are correctly implemented | **Not yet commissioned** — PROPOSED. A reviewer brief is prepared at [`human-gates/03-crypto-review-brief.md`](human-gates/03-crypto-review-brief.md) (human gate B3, pending) |
| 3 | Penetration test | Whether security controls withstand defined adversarial testing | **Not yet commissioned** — PROPOSED. A tester brief is prepared at [`human-gates/01-pen-test-brief.md`](human-gates/01-pen-test-brief.md) (human gate B1, pending) |
| 4 | Authorization review | Whether unauthorized actions can bypass the Proof Spine release gate | **Not yet commissioned** — PROPOSED |
| 5 | Reproducibility review | Whether an external engineer can build, run and verify the software independently | **Not yet commissioned** — PROPOSED. The open challenge list is in [`REPRODUCIBILITY.md`](REPRODUCIBILITY.md) |
| 6 | Accessibility audit | Whether people with disabilities can effectively use the application | **Not yet commissioned** — PROPOSED. An auditor checklist is prepared at [`human-gates/02-screen-reader-audit-checklist.md`](human-gates/02-screen-reader-audit-checklist.md) (human gate B2, pending). Automated accessibility scans run internally are a prerequisite, not a substitute |
| 7 | Open source licensing review | Whether licensing, dependencies and proprietary boundaries are correctly represented | **Not yet commissioned** — PROPOSED. Internal machinery (license lint, dependency audit, software bill of materials in CI) is INTERNALLY_VALIDATED, but is not a review |

Prepared briefs are not reviews. An agent's self-review of the cryptography
(filed under `evidence/`) is internal work product, is labelled as such, and
does not appear in this register as a review.

## Assurance maturity

| Level | Meaning |
|---|---|
| A0 | Developer claims only |
| A1 | Automated internal testing |
| A2 | Documented internal reproducibility |
| A3 | Independent external reproduction |
| A4 | Independent specialist reviews |
| A5 | Independently reviewed and externally evaluated release |
| A6 | Relevant formal certification or assessment, where applicable |

**Current self-assessment: characteristics of A1 and A2.** The project runs an
extensive automated internal test programme in continuous integration, and its
builds and verification runs are documented and reproducible by the Clinic.
**Target: A3, then A4.** No level above A2 is claimed. A level is only claimed
when the register entry evidencing it exists.

## Rules of this register

1. Every review entry names the reviewer, their independence disclosure, the
   scope, the dates, and the exact version and commit examined. Findings
   about an earlier version are not represented as applying to later
   releases.
2. The reviewer controls their findings, including unfavorable ones. The
   Clinic may record remediation status next to a finding; it does not edit
   the finding.
3. A review is not a certification. A penetration test, for example,
   establishes findings within its scope; it does not certify the absence of
   vulnerabilities. This software is not described as independently
   certified unless an appropriate certification has actually been issued,
   within its stated scope.
4. Sensitive vulnerability details may be coordinated privately until
   remediation, with a public summary released when appropriate, per
   [`REVIEWER_INDEPENDENCE.md`](REVIEWER_INDEPENDENCE.md) and
   [`../SECURITY.md`](../SECURITY.md).

## Review entries

*None. No independent review has been commissioned or performed as of
2026-12-03.*
