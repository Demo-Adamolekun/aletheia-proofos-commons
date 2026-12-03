# Public Benefit Measurement Framework — Aletheia ProofOS Commons

**Status:** adopted 2026-12-03 as part of the Institutional Credibility and
Public Interest Assurance Framework. This document is the framework the
Clinic measures public benefit under. **It contains no results.** No
measurement under this framework has been completed, and the example figures
that appear in planning discussions of this framework are hypothetical
illustrations — they are not reproduced here, and they must never be quoted
as results.

Engineering activity — tests, routes, design documents, releases — is not
public benefit. Benefit is a measured relationship between the technology
and the institutions and people it is meant to serve, reported with raw
results, sample sizes, methodologies, and limitations. Unrelated
measurements are never combined into a single performance score.

## Theory of change

| Stage | Description |
|---|---|
| Problem | Consequential institutional decisions are difficult to examine and challenge independently. |
| Intervention | Open verification infrastructure and enforceable human authorization. |
| Immediate output | Portable, signed institutional decision evidence. |
| Short-term outcome | Improved traceability, verification, and detection of authorization failures. |
| Intermediate outcome | More effective institutional oversight and decision contestability. |
| Long-term impact | Greater accountability and protection of individuals affected by institutional decisions. |

Each stage is claimed only when evidence at that stage exists. Today,
evidence exists at the *immediate output* stage (the software produces
signed evidence packages, internally validated). Outcome and impact stages
are **unmeasured**.

## The metrics

| Metric | Measurement method | Current measurement status |
|---|---|---|
| Authorization integrity | Percentage of prohibited actions correctly blocked in defined scenarios | Protocol exists (Pilot 001 Verdict Tests T1, T2, T6); **not yet run** |
| Evidence completeness | Percentage of required records present in exported packages | Partially exercised internally by the export and tamper suites; **no study measurement** |
| Verification reliability | Correct acceptance and rejection across predefined test cases | Exercised internally (conformance vectors, tamper corpus); **no independent measurement** |
| Audit efficiency | Time required to reconstruct a decision, compared with existing procedures | Baseline method defined below; **no measurements taken** |
| Human oversight effectiveness | Percentage of deliberately introduced errors detected by reviewers | **No protocol run** |
| Decision explainability | Participant comprehension of decision reasons | **No protocol run** |
| Contestability | Ability to identify and challenge a documented decision | **No protocol run** |
| Privacy protection | Amount of unnecessary sensitive information disclosed | **No protocol run** (redaction behaviour is tested internally as a mechanism, which is a different claim) |
| Accessibility | Successful completion of tasks by participants with disabilities | **Not measured** — the human screen-reader audit is pending (`docs/human-gates/`) |
| Institutional usability | Staff ability to complete workflows without technical assistance | Partially observable in pilot sessions; **no completed measurement** |
| Deployment affordability | Actual cost and time required to operate the system | **No external measurement** |
| Administrative burden | Additional time and effort imposed on institutional staff | Pilot KPI instrumentation exists (decision latency; error/rework); **no results yet** |
| Error prevention | Incorrect or unauthorized synthetic decisions detected before release | Protocol exists (Verdict Tests); **not yet run** |

## The first protocol instance: Pilot 001's Verdict Tests

The first controlled evaluation under this framework is **Pilot 001**, the
Clinic's founder-led first-user pilot (`docs/pilot/PILOT_001_CHARTER.md`).
Its six participant-judged **Verdict Tests** — an unapproved release refused;
an advisory agent's attempt to approve, release, or export refused and
recorded; independent verification from the packet alone; a tampered record
rejected; a revoked key rejected; an out-of-order manifest refused — are the
first protocol instance for the authorization-integrity, verification-
reliability, and error-prevention metrics above. Its KPI delta table
(decision latency; error/rework; verified records, against a Week 0
baseline) instruments audit efficiency and administrative burden.

Two disclosures travel with every citation of Pilot 001:

1. **Pilot 001 is founder-led.** The participant is the developer/steward.
   It is first-user evaluation ("dogfooding"), disclosed as such — **not**
   independent validation, and not a third-party founding partner.
2. **No Verdict Test has been run yet** (0 of 6, per
   `docs/pilot/PILOT_001_LOG.md`). There are no results to report.

Whether this evaluation is also presented under the name "Santa Barbara
Legal Clinic Foundational Accountability Study" is a framing decision the
steward has not yet taken; the pilot's name and documents are unchanged by
this framework. The study scenarios contemplated for it (eligibility
determination, confidential document release, dispute referral, conflict-of-
interest review, administrative appeal, public benefits determination) use
synthetic data only, and a synthetic study can establish preliminary
usability and process effectiveness — it cannot, by itself, establish
improved legal outcomes or actual social impact.

## Baseline comparison design

The strongest evaluation compares existing institutional procedures with
ProofOS-supported procedures on comparable scenarios, with consistent task
definitions and appropriately selected participants, and — where possible —
an independent evaluator designing or reviewing the methodology. The
comparison measures, at minimum: time to reconstruct a decision;
unauthorized synthetic actions detected; required evidence successfully
recovered; independently verifiable packages produced; reviewer
understanding of decision reasons. **No baseline measurements exist yet.**
Any figures used to illustrate this design in planning documents are
hypothetical and are not results.

## The annual Public Benefit Report

When evaluation data exists, the Clinic will publish an annual Public
Benefit Report distinguishing five evidence categories, and including
unfavorable findings and unintended consequences:

| Category | Meaning |
|---|---|
| Technical outputs | What the software produces |
| Experimental outcomes | What controlled studies demonstrate |
| Institutional adoption | Who independently uses or evaluates the software |
| Actual social outcomes | What measurable benefits affected people experience |
| Long-term impact | Sustained changes attributable to the initiative |

A credible report showing that ProofOS improves some accountability
functions but introduces administrative burdens is more valuable than a
report claiming universal success. **No report has been published, because
the measurements it would report do not yet exist.**
