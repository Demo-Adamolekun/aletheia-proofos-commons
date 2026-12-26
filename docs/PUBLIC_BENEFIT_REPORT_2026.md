# Public Benefit Report 2026 — Aletheia ProofOS Commons

**First annual Public Benefit Report of the Santa Barbara Legal Clinic,
steward of Aletheia ProofOS Commons.**
**Reporting period: July 2025 – 3 December 2026.**

This report states what the project set out to measure, how each measure
is taken, and the measured status of each one today. It follows the
project's public benefit measurement framework: thirteen metrics, five
evidence categories, raw statuses stated as they are. Unrelated
measurements are never combined into a single performance score, and
unfavourable findings are published alongside favourable ones.

The headline of this first report is simple: **the measurement framework
and its first protocols exist, and no benefit measurement has been
completed yet.** Engineering activity — tests passed, routes built,
releases shipped — is not public benefit, and none of it is reported
here as benefit. Benefit is a measured relationship between the
technology and the institutions and people it is meant to serve, and
that measurement has not yet been run.

## Where things stand

The facts that exist today, each checkable in this repository:

- Aletheia ProofOS Commons is a working open-source prototype under the
  Mozilla Public License 2.0, current version 22.0.1, with a public demo
  running on synthetic (made-up example) data only. Its classification
  is **C — development-only / pilot**: it is not production-ready and is
  not approved for real use. The readiness record is
  [`VERIFICATION.md`](VERIFICATION.md); the limits are
  [`LIMITATIONS.md`](LIMITATIONS.md).
- The software produces portable, signed evidence packages for
  institutional decisions, and two independent open-source verifiers —
  one JavaScript, one Python — check a package offline, with no server
  or account, and must agree.
- **Pilot 001**, the Santa Barbara Legal Clinic's own first-user pilot, is established under
  a written charter ([`pilot/PILOT_001_CHARTER.md`](pilot/PILOT_001_CHARTER.md)):
  one supervised proof workflow, synthetic data only, six
  participant-judged Verdict Tests. Pilot 001 is founder-led — the
  participant is the developer/steward — and is disclosed as first-user
  evaluation, not independent validation. **Verdict Tests run so far:
  0 of 6** ([`pilot/PILOT_001_LOG.md`](pilot/PILOT_001_LOG.md)).
- On 3 December 2026, **Brightfield** agreed to serve as the project's
  first external institutional pilot partner, in two roles: pilot
  evaluator under the pilot programme's Verdict Tests, and independent
  technical reviewer, with the review published under the reviewer's own
  control. Holding both roles is disclosed wherever the review is
  mentioned. **Neither the pilot evaluation nor the review has started;
  there are no results, findings, or verdicts to report.**
- **No external institution uses the software yet.** Pilot 001 is the
  steward's own use; Brightfield's participation is agreed, not begun.
- **No funding has been received.** The work to date is self-funded by
  the Santa Barbara Legal Clinic.
- **No independent review has been completed.** An independent
  penetration test, a screen-reader accessibility audit, and a
  cryptography review are all still pending.

## The thirteen metrics

| Metric | How it is measured | Status at 3 December 2026 |
|---|---|---|
| Authorization integrity | Percentage of prohibited actions correctly blocked in defined scenarios | Protocol exists (Pilot 001 Verdict Tests T1, T2, T6); **no results yet — not run** |
| Evidence completeness | Percentage of required records present in exported packages | Exercised internally by the export and tamper test suites; **no results yet — no study measurement** |
| Verification reliability | Correct acceptance and rejection across predefined test cases | Exercised internally (conformance vectors, tamper corpus); **no results yet — no independent measurement** |
| Audit efficiency | Time required to reconstruct a decision, compared with existing procedures | Baseline method defined; **no results yet — no measurements taken** |
| Human oversight effectiveness | Percentage of deliberately introduced errors detected by reviewers | **No results yet — no protocol run** |
| Decision explainability | Participant comprehension of decision reasons | **No results yet — no protocol run** |
| Contestability | Ability to identify and challenge a documented decision | **No results yet — no protocol run** |
| Privacy protection | Amount of unnecessary sensitive information disclosed | **No results yet — no protocol run** (redaction behaviour is tested internally as a mechanism, which is a different claim) |
| Accessibility | Successful completion of tasks by participants with disabilities | **No results yet — not measured**; the human screen-reader audit is pending |
| Institutional usability | Staff ability to complete workflows without technical assistance | Observable in pilot sessions; **no results yet — no completed measurement** |
| Deployment affordability | Actual cost and time required to operate the system | **No results yet — no external measurement** |
| Administrative burden | Additional time and effort imposed on institutional staff | Instrumentation exists (decision latency; error/rework); **no results yet** |
| Error prevention | Incorrect or unauthorized synthetic decisions detected before release | Protocol exists (Pilot 001 Verdict Tests); **no results yet — not run** |

## The five evidence categories

| Category | What it covers | Status at 3 December 2026 |
|---|---|---|
| Technical outputs | What the software produces | **Present.** The software produces signed, timestamped evidence packages, checked offline by two independent verifiers; a public demo runs on synthetic data. This is the only category with present-day facts, and outputs are not outcomes. |
| Experimental outcomes | What controlled studies demonstrate | **None.** No controlled study has been run. The Pilot 001 Verdict Tests are the first protocol instance; 0 of 6 have been run. |
| Institutional adoption | Who independently uses or evaluates the software | **In preparation.** Brightfield has agreed to evaluate a pilot and to conduct an independent technical review; neither has started. No external institution uses or evaluates the software today. Pilot 001 is the steward's own first use and is not counted as independent adoption. |
| Actual social outcomes | What measurable benefits affected people experience | **None measured.** The software runs on synthetic data only, so no affected person's outcome exists to measure. |
| Long-term impact | Sustained changes attributable to the initiative | **None measured.** No sustained change is claimed. |

## Unfavourable findings

Published as required by the framework, in the steward's own words:

- There are **no external users** and **no independent evaluation** of
  any kind so far. Every check behind the current build was run by, or
  for, the steward.
- The only pilot is **founder-led**: the organisation evaluating the
  software is the organisation that built it. Its results, when they
  exist, will carry that limit.
- All use so far is on **synthetic data**. Nothing in this report
  supports a claim about real decisions, real institutions, or real
  people.
- The software's classification remains **C — development-only / pilot**.
  It is not production-ready, and this report does not change that.

## What the next report requires

The protocols for the first measurements are in place: the Pilot 001
Verdict Tests (the first instance for authorization integrity,
verification reliability, and error prevention, with a Week 0 baseline
instrumenting audit efficiency and administrative burden), and
Brightfield's pilot evaluation and independent technical review as the
first external evaluation. A baseline comparison design — existing
institutional procedures measured against ProofOS-supported procedures
on comparable scenarios — is defined for the outcome metrics. The 2027
report will publish whatever those measurements find, favourable or
unfavourable, with sample sizes, methodologies, and limitations.

---

*Prepared by the Santa Barbara Legal Clinic as steward of Aletheia
ProofOS Commons. Figures and statuses are as of 3 December 2026 and are
drawn from the records in this repository; where a record disagrees with
this report, the record wins.*
