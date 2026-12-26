# Public Interest Case Study — Aletheia ProofOS

**Steward:** Santa Barbara Legal Clinic
**Status:** Development-only (classification C) · Synthetic data exclusively · MPL-2.0
**Evidence basis:** Phase Zero baseline, 2026-12-25 (`docs/excellence/BASELINE.md`;
claims register `evidence/claims_register.json`). Every statement below is
classified there; where a result has not been observed, this study says so.

## The social problem

Organizations increasingly delegate consequential recommendations and
actions to computational systems. When a decision is later disputed — an
approval granted, a benefit denied, a transaction released — the institution
must reconstruct who authorized the action, which policy applied, what
evidence supported it, and in what order events occurred. Large institutions
buy audit and governance infrastructure to answer those questions. Small
organizations — legal-aid clinics, community nonprofits, small public
agencies, regional institutions — generally cannot. They hold the same
accountability obligations with a fraction of the tooling. The result is an
evidentiary-power gap: the organizations serving the public with the fewest
resources are the least able to demonstrate, after the fact, that a
consequential decision was properly authorized.

## Affected stakeholders

- **Small organizations and their staff**, who must answer for decisions
  without dedicated compliance or audit functions.
- **The people subject to those decisions** — clients, applicants,
  patients, residents — whose recourse depends on the institution being
  able to produce a checkable record.
- **Oversight bodies, funders, and auditors**, who currently receive
  institution-prepared summaries rather than independently verifiable
  evidence.
- **Independent evaluators and reviewers**, who have no standard,
  low-cost way to confirm that a decision system behaved as its operator
  claims.

## The proposed intervention

Aletheia ProofOS is open source infrastructure that separates three things
institutions routinely blur: recommendation, authorization, and proof. A
computational system may recommend. A human with recorded authority must
authorize. The authorization, the policy in force, and the event sequence
are sealed into a signed evidence package that any third party can verify
with standalone tools, offline, without trusting the operator's servers.
The release gate is fail-closed: an action that lacks required
authorization is refused, and the refusal is itself recorded.

The governing principle is stated once and applied throughout:
*Intelligence may recommend. Human authority must authorize. Proof must
survive.*

## The open source contribution

The full implementation — the platform, the Proof Spine, both independent
verifiers (JavaScript and Python), the specification registry (68 RFCs),
and the evaluation materials — is public under the Mozilla Public License
2.0. Verification is deliberately not a platform feature that requires the
platform: the standalone verifiers check an evidence package with no
server, no database, and no account. Any institution or reviewer can
inspect the code, reproduce the checks, and publish findings, favourable
or not.

## The current implementation

What exists today, per the Phase Zero baseline (56 material claims
classified against the implementation):

- **Deployed:** the Proof Spine's signed evidence packages and
  transparency log; the Integrity Graph; the Resolution Book; Governed
  Execution (request → second-person authorization → dispatch →
  receipt); Concordance (provenance and independent verifiers); AOCA
  deterministic contradiction detection; a working public demonstration
  on synthetic data.
- **Internally tested:** the release gate's authorization properties,
  offline verification by both verifiers, revocation handling under the
  documented policy, and the platform's internal test record (573 of 574
  tests passing in the current public validation record; mutation
  testing 55 of 55 mutants killed; the two verifiers in agreement on a
  100-vector conformance corpus).
- **Defined but not yet externally exercised:** the Institutional Pilot
  Evaluator Program and its six Verdict Tests are specified and
  published; no institution has yet completed them.

## Measurable outcomes

The outcomes this project intends to move are defined in
`MEASUREMENT_PLAN.md`: time required to reconstruct a decision; time
required to verify an authorization; frequency of incomplete evidence;
frequency of unauthorized execution attempts detected and refused. **None
of these outcomes has yet been measured with an external institution.**
The instruments exist — the Verdict Tests, the synthetic benchmark
designs, the evaluator workbook — and the first measurement event is the
first completed pilot evaluation. Until then, every outcome figure in
this document set is prospective and is labelled as such.

## Remaining risks

- **The headline verification path is not yet reliable on the live
  demonstration.** A known defect (Defect 2, claims register CR-016)
  means the documented five-minute verification path does not complete
  on a fresh live export today. A fix is built and in the merge queue;
  the claim will be re-verified live before this statement changes.
- **No independent evaluation has occurred.** The Independent Assurance
  Register carries no authenticated review. One external evaluation is
  in formation (a pilot evaluator engagement whose scope documentation
  is unsigned; its only response to date records no findings). Nothing
  in this project is independently validated, and nothing here is
  written as if it were.
- **The research layer is framing, not yet measurement.** Computational
  Organizational Psychology is the project's method layer; no validated
  metric from that programme exists yet, and none is claimed.
- **Development classification.** The platform is classified
  development-only: synthetic data exclusively, not production-ready,
  not suitable for live institutional records.

## The research agenda

`RESEARCH_ROADMAP.md` sets out the programme: operational definitions
for the method layer's constructs; the synthetic benchmark designs
(scenario corpora with recorded ground truth and a defined manual
baseline); usability studies with unfamiliar evaluators; and two
research programmes (an organizational integrity index and a portfolio
analysis programme) held under explicit guardrails — research-only, on
synthetic data, with no superiority claims absent demonstrated value.

## The intended public benefit

If the intervention works as designed and the measurements confirm it,
small organizations gain the ability to produce — and any affected person
gains the ability to check — portable proof of how a consequential
decision was authorized. That capability is currently a purchased
advantage of large institutions. Making it open infrastructure is the
public benefit this project intends. It is an intention supported by a
working internal implementation, not yet by external evidence; closing
that gap is the programme's first priority.
