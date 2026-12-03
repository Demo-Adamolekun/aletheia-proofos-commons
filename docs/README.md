# Documentation — Aletheia ProofOS Commons v22

This is the index, organised by who you are and what you need. It links to
real documents only; it does not duplicate them. If a link here disagrees
with the document it points to, the document wins.

**Status in one line:** development build — an early development
version, development-only / pilot with synthetic (made-up example) data
only, **NOT production-ready — not approved for real use**. The gate is [`VERIFICATION.md`](VERIFICATION.md); the limits
are [`LIMITATIONS.md`](LIMITATIONS.md).

Start anywhere: [`../START_HERE.md`](../START_HERE.md) is the shortest
route from checkout to a working demo, and
[`REVIEWER_FAST_PATH.md`](REVIEWER_FAST_PATH.md) is the fastest route
from "what is this" to "I checked it myself".

---

## Institutional — executives, lawyers, nonprofit leaders

Plain language, no implementation detail. Read these to decide whether
the project is worth your organisation's time.

| Document | What it answers |
| --- | --- |
| [`REVIEWER_FAST_PATH.md`](REVIEWER_FAST_PATH.md) | The evaluator-facing brief: the problem, the principle, what exists, and what is honestly not done — with ten steps to verify it yourself (this is the document fellowship evaluators are pointed to; no separate fellowship brief exists) |
| [`REVIEWER_FAST_PATH.md`](REVIEWER_FAST_PATH.md) | Ten steps to verify the claims yourself, in about an hour plus build/test time |
| [`VERIFICATION_DEMO.md`](VERIFICATION_DEMO.md) | The independent-verifier tamper demonstration, with exact commands and observed results — no server needed |
| [`VERIFICATION.md`](VERIFICATION.md) | The readiness gate: what is verified, what is blocked, and the exact re-run commands |
| [`LIMITATIONS.md`](LIMITATIONS.md) | The honest boundaries, including every gap carried into v22 |
| [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md) | The production-readiness checklist and the Tier B human sign-off gates (all pending) |
| [`../README.md`](../README.md) | The public introduction, validation results, and the founding-partner invitation |

## Technical — engineers, reviewers, operators

Architecture, authorization, verification, data model, threat model,
deployment, and limits. Read in this order if you are new to the code.

| Document | What it answers |
| --- | --- |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Layers, module boundaries, the five Proof Spine records, request lifecycle |
| [`AUTHORIZATION.md`](AUTHORIZATION.md) | The release gate: protected actions, the only execution path, hard floors |
| [`DATA_MODEL.md`](DATA_MODEL.md) | PostgreSQL schema (41 tables), roles, migrations, hash chains |
| [`API.md`](API.md) | All 83 HTTP routes, with method and required permission |
| [`CRYPTOGRAPHY.md`](CRYPTOGRAPHY.md) | What cryptography is used, why, and what it does not prove |
| [`EVIDENCE_FORMAT.md`](EVIDENCE_FORMAT.md) | Evidence package format and verification specification (v2) |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | Threats, controls, and what is explicitly not defended |
| [`DEPLOYMENT.md`](DEPLOYMENT.md) | Systemd, container, first-day checklist, operations, upgrades |
| [`ENVIRONMENT.md`](ENVIRONMENT.md) | The recorded build environments, version by version |
| [`VERIFICATION.md`](VERIFICATION.md) | The verification gate and the re-run commands |
| [`LIMITATIONS.md`](LIMITATIONS.md) | Current limits, including the v22 fixes and their residuals |
| [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) | The v21 (and v20) limitation records carried forward |
| [`ASVS_MAPPING.md`](ASVS_MAPPING.md) | OWASP ASVS mapping for the v21 baseline |
| [`TRIVY_EXCEPTIONS.md`](TRIVY_EXCEPTIONS.md) | Per-finding Trivy exceptions for the container image |
| [`../BUILD_VALIDATION.json`](../BUILD_VALIDATION.json) | The executed validation record behind the headline numbers |
| [`../examples/README.md`](../examples/README.md) | The two synthetic demo scenarios (licensing decision, public-benefits review) |

## Research — questions, methodology, validation framework

For people evaluating the work as research, or proposing the next
research step.

| Document | What it answers |
| --- | --- |
| [`ROADMAP.md`](ROADMAP.md) | 12-month research plan; every item labelled Guaranteed or Aspirational |
| [`GAP_ANALYSIS.md`](GAP_ANALYSIS.md) | The v20-to-v21 gap inventory |
| [`CLAIMS_AND_EVIDENCE.md`](CLAIMS_AND_EVIDENCE.md) | Claims and executable evidence for the v21 and v18 increments |
| [`V21_BASELINE_AUDIT.md`](V21_BASELINE_AUDIT.md) | The v21 baseline audit (defects D1–D30, blockers B1–B8) |
| [`../V21_TO_V22_ENGINEERING_AUDIT.md`](../V21_TO_V22_ENGINEERING_AUDIT.md) | What v22 changed, what it fixed, and what it did not verify |
| [`V21_FINAL_REPORT.md`](V21_FINAL_REPORT.md) | The v21 final verification report (536 tests, mutation, coverage) |
| [`V20_FINAL_REPORT.md`](V20_FINAL_REPORT.md) / [`V19_FINAL_REPORT.md`](V19_FINAL_REPORT.md) / [`V18_FINAL_REPORT.md`](V18_FINAL_REPORT.md) | The earlier increments' own reports, with their own stated limits |
| [`V19_EVIDENCE_MATRIX.md`](V19_EVIDENCE_MATRIX.md) / [`V20_EVIDENCE_MATRIX.md`](V20_EVIDENCE_MATRIX.md) / [`V21_EVIDENCE_MATRIX.md`](V21_EVIDENCE_MATRIX.md) | Evidence matrices per version (note the slice-scope caveat in the v21 matrix) |
| [`VERSION_HISTORY.md`](VERSION_HISTORY.md) | The lineage from V1 to v22, with verified numbers per version |
| [`SECURITY_REVIEW_PACK.md`](SECURITY_REVIEW_PACK.md) | The human penetration-test handoff pack |
| [`human-gates/README.md`](human-gates/README.md) | The three pending human gates: pen test, screen-reader audit, crypto review |

## Governance — stewardship, decisions, contribution, security, licensing

How the project is run, decided, and kept honest.

| Document | What it answers |
| --- | --- |
| [`DECISIONS.md`](DECISIONS.md) | Architecture decision records (history is annotated, not rewritten) |
| [`../CONTRIBUTING.md`](../CONTRIBUTING.md) | How to contribute — the entry point; the detailed guide is [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | Community standards and enforcement |
| [`../SECURITY.md`](../SECURITY.md) | How to report a vulnerability; the detailed policy is [`SECURITY.md`](SECURITY.md) |
| [`CHANGELOG.md`](CHANGELOG.md) | What actually changed in v22 (only verified changes) |
| [`ROADMAP.md`](ROADMAP.md) | What is planned, and what is explicitly not on the roadmap |
| [`../LICENSE`](../LICENSE) | Mozilla Public License 2.0 |
| [`VERSION_HISTORY.md`](VERSION_HISTORY.md) | Version lineage and stewardship record |
| [`../INDEPENDENT_ASSURANCE.md`](../INDEPENDENT_ASSURANCE.md) | The independent assurance register — no review commissioned or performed yet |
| [`../REVIEWER_INDEPENDENCE.md`](../REVIEWER_INDEPENDENCE.md) / [`../ASSURANCE_SCOPE.md`](../ASSURANCE_SCOPE.md) / [`../RELEASE_ASSURANCE.md`](../RELEASE_ASSURANCE.md) | Reviewer standards, assurance limits, and the evidence required before release claims |
| [`../REPRODUCIBILITY.md`](../REPRODUCIBILITY.md) / [`../AUDIT_FINDINGS.md`](../AUDIT_FINDINGS.md) | The open reproducibility challenge list (no independent entries yet) and the findings register |
| [`../OPEN_SOURCE_CHARTER.md`](../OPEN_SOURCE_CHARTER.md) / [`../PROPRIETARY_BOUNDARY.md`](../PROPRIETARY_BOUNDARY.md) | The seven freedoms of the Commons, and the public/proprietary boundary |
| [`../COMMONS_CHARTER.md`](../COMMONS_CHARTER.md) / [`../GOVERNANCE.md`](../GOVERNANCE.md) / [`../PUBLIC_BENEFIT_COVENANT.md`](../PUBLIC_BENEFIT_COVENANT.md) | Mission, decision authority (council proposed, not constituted), and the public benefit commitments |
| [`../PUBLIC_BENEFIT_MEASUREMENT.md`](../PUBLIC_BENEFIT_MEASUREMENT.md) | The public benefit measurement framework — no results yet |
| [`../FUNDING_TRANSPARENCY.md`](../FUNDING_TRANSPARENCY.md) / [`../CONFLICT_OF_INTEREST.md`](../CONFLICT_OF_INTEREST.md) / [`../INTELLECTUAL_PROPERTY_POLICY.md`](../INTELLECTUAL_PROPERTY_POLICY.md) / [`../STEWARDSHIP_SUCCESSION.md`](../STEWARDSHIP_SUCCESSION.md) | Funding firewall (no funding received), conflicts, IP and patent posture, succession direction |
| [`../CONTRIBUTOR_PARTICIPATION.md`](../CONTRIBUTOR_PARTICIPATION.md) | Participation pathways, including non-code routes |

## Pilot — pathway to evaluation

There is no live pilot and no pilot partner yet. Evaluation today runs
on synthetic data only, using the documents below. A dedicated pilot
framework document is being prepared and does not exist yet; until it
lands, these are the closest real documents — do not treat any other
file as the pilot guide.

| Document | What it answers |
| --- | --- |
| [`REVIEWER_FAST_PATH.md`](REVIEWER_FAST_PATH.md) | The evaluation route that exists today: verify the software yourself first |
| [`../examples/README.md`](../examples/README.md) | The synthetic scenarios a pilot evaluation walks through |
| [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md) | Why a pilot is synthetic-data-only: the Tier A gate and Tier B sign-off |
| [`../README.md`](../README.md#founding-pilot-partners--an-invitation) | The founding-partner invitation (three partners) |

## Where a document does not exist yet

- **Pilot framework** — in preparation; the Pilot section above lists
  the real documents to use meanwhile.
- **Fellowship briefs** — no separate fellowship brief or Mozilla
  fellowship technical brief exists. The evaluator-facing document is
  [`REVIEWER_FAST_PATH.md`](REVIEWER_FAST_PATH.md); the fellowship
  research plan is [`ROADMAP.md`](ROADMAP.md).
- **Partners page** — the founding-partner page on the project website
  is being prepared; the invitation in the README links to it.
- **Hosted live demo of the application** — there is none. The project
  website is a static site; the application runs only from a local
  checkout ([`../START_HERE.md`](../START_HERE.md)).
