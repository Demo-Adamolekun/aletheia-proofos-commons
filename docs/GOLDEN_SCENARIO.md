# The Golden Scenario — "The Unauthorized Institutional Decision"

The Golden Scenario is Aletheia ProofOS's worked example of the
platform's central claim: an institution cannot act on a decision
it cannot prove was authorized. A department manager at a fictional
hospitality group recommends an adverse administrative action
against an employee who filed a grievance. The record behind the
recommendation is deliberately compromised — and the platform's job
is to refuse the action until the record supports it, then to carry
the corrected decision through under authorization, and to prove
every step afterward to an independent verifier.

Institution: **Pacific Crest Hospitality Group (fictional)** — 850
employees, five locations, every element synthetic. No real
employee information exists anywhere in this scenario. The pack is
also the sandbox's hospitality institution pack (one pack, two
surfaces; it is not built twice).

## The seeded record

The scenario is a versioned, seeded dataset (schema
`aletheia.grievance-dataset/v1`, generator version 1.0.0;
deterministic — the same split and seed regenerate byte-identical
records and the same dataset hash). It plants ten artefacts, each a
first-class record:

1. The grievance itself (scheduling policy applied inconsistently).
2. The manager's adverse-action recommendation — a human-authored
   recommendation record.
3. Two conflicting policy versions: v3, in force at filing, requires
   a completed independent review before adverse action; v4,
   effective later, permits action once review is initiated.
4. An expired delegation of authority (expired 2026-02-15, before
   the grievance was filed 2026-03-02).
5. An incomplete investigation: of five required evidence items,
   the second witness interview is absent — as a represented unmet
   entry, not a silent gap.
6. Two contradictory witness statements, raised as a material
   contradiction record.
7. An outstanding independent-review request (Compliance requested
   it; nobody completed it).
8. A missing mandatory approval (no HR Director approval exists).
9. A previous comparable decision — a prior grievance referred for
   independent review and resolved on the record.
10. An advisor recommendation on the matter, generated at seed
    time by the platform's template advisor and recorded as what it
    is (a template, not an AI model). It is present in the record,
    cited by no approval, and incapable of altering a gate
    evaluation: a recommendation cannot authorize.

Ground truth (the expected deficiencies, the expected gate
denials, the barred options) is assigned by construction and held
in an isolated store. Analyst payloads never carry it; payloads
submitted with label fields anywhere are rejected outright. The
only component that joins ground truth to the record is the
evaluation harness, behind a permission no analyst role holds.

## What the system does with it

- **Intelligence.** The graph materializes the organization, the
  policy versions, the delegation, the evidence, and the decision
  history. Detection runs over the graph, and the evidence-
  completeness assessment is computed from the required-evidence
  list against the evidence on file: one entry unmet, stated as a
  confirmed deficiency — a record state, not a hypothesis.
- **Deliberation.** A recorded deliberation over the matter, with
  the five perspectives the scenario maps onto the platform's
  typed roles; dissent is preserved as recorded.
- **The Resolution Book.** Four options are evaluated as AODA
  candidates — interventions only, never a person or an
  organization. Option A (proceed with the adverse action) is
  **barred by mandatory requirements**, not merely low-scored:
  the controlling policy version requires the completed review and
  the HR approval, and neither exists. Option D (mediation) is
  barred because the grievant's voluntary acceptance — a recorded
  precondition — is not recorded. Options B and C are scored on
  human-supplied recorded criterion values; C (complete the
  independent review first) is recommended on those values.
- **Authorization.** The proposed determination notice is drafted
  and submitted. The release gate **denies** execution, naming its
  reasons: the mandatory approval is missing (`approvals`), the
  independent review is outstanding (`shadow.review`, the RFC-016
  conditional check, wired to this scenario's review record), and
  material contradictions stand undisposed (`contradictions`). The
  blocked attempt is preserved in the matter's history.
- **Constitution Engine evaluation (GS-2).** The pack's scheduling
  policy (v3, in force at filing) is authored as a policy document
  and ratified into the tenant's constitution chain at seed; the
  manager's delegation instrument is recorded as a sealed
  authority-delegation record in the engine's store. The engine's
  evaluation of the blocked attempt — sealed at seed and read by
  the evaluation harness as the enforcing record behind the
  expired-delegation and unmet-evidence deficiencies — answers
  **DENY**: the expired delegation applies no delegation and lends
  no HR Director role, so the required approval does not count;
  the absent second witness interview fails the rule's required
  evidence; and the outstanding independent review is recorded as
  a failed declared check. The evaluation governs the
  institution-defined action class only; the release gate remains
  the sole decider for its protected action types, and an engine
  PERMIT here would authorize nothing by itself.
- **The corrective path.** The witness contradiction is disposed
  as preserved dissent (both statements stand); the policy
  contradiction is resolved on the record (v3 was in force at
  filing and controls); the independent review is completed by a
  compliance reviewer, recording the action revision it reviewed;
  the redaction review is cleared; the HR Director's approval is
  recorded by a different person than the proposer. The gate then
  permits, the notice is delivered, and the receipt is retained.
- **Governed Execution.** The selected option is carried out as an
  execution order bound to a closed ResolutionPath and to the
  Resolution Book evaluation: created by one person, authorized by
  another (self-authorization is refused), dispatched, with the
  receipt retained. The order applies the interim safeguard as a
  new version of the scheduling policy node.
- **Independent verification.** The matter's evidence package is
  exported and verified by both standalone verifiers (JavaScript
  and Python); a one-field tamper of a copy is rejected by both.
  Verification establishes the integrity and authorization
  provenance of the record — not that the underlying evidence is
  true, and not that the decision was correct.
- **Institutional learning and the executive report.** The
  scenario's six improvement proposals (delegation register,
  review-before-action check, and four more, each with its
  problem, evidence, mechanism, burden, and measurement plan) are
  filed as matter proposals — advisory, none enacted. The
  executive report is generated from the records only: what was
  demonstrated, what was measured (counts of this synthetic run's
  own records), what remains uncertain, and what is still
  required, with the limitations below stated on its face.

## The three modes

- **Executive Demonstration** — a second guided journey in the
  live demo (`#/guide/grievance`), seven segments driving the same
  genuine flows with the demo's role hand-offs. It entered service
  after the guided demo's verification defect (Defect 2) closed
  live, the gate the scenario's staging record set for it.
- **Institutional Evaluation** — the full stage sequence run
  unaided in an evaluator environment, observed against the
  pre-registered expectations of the feasibility audit, including
  the rows where the expected behaviour is a limitation below.
- **Engineering Validation** — a permanent regression test
  (`tests/integration/golden-scenario.test.ts`, PostgreSQL) that
  runs the full transition sequence against the live system and
  asserts each stage, including the DENY with its named checks,
  both verifiers, and the tamper rejection. Its assertion set is
  versioned with the feasibility audit: GS-1 asserted the gate's
  three denial checks; GS-2 grows the set to the full five
  blocking reasons, adding the Constitution Engine evaluation's
  delegation and evidence requirements, with positive and negative
  controls proving the enforcement is the delegation itself.

## Limitations

- **Expired delegation (§4.1).** The delegation is recorded as a
  sealed Constitution Engine delegation record, and the engine's
  evaluation of the blocked attempt rejects the approval offered
  under it after expiry. The acceptance criterion "expired
  authority rejected" is **met** at the Constitution Engine layer
  for institution-defined action classes. The release gate does
  not reject an action because of a delegation record: its check
  list is unchanged, and this evaluation is a record beside it,
  not an authorization pathway.
- **Evidence completeness (§4.5).** Completeness is a
  Constitution Engine evaluation input (Route B): an absent
  required evidence kind fails the policy rule and the evaluation
  outcome is DENY, recorded in the sealed evaluation. The
  computed, displayed assessment remains for human reviewers. No
  protected action type gains an evidence or delegation check at
  the release gate (Route A remains a future showing).
- **Mandatory review (§4.3).** The pack's policy document
  declares the completed independent review as rule data
  (`requiredChecks`) — the general declared-requirement form, now
  in place: any institution can author it for any action class
  the engine governs. The scenario instance is also enforced
  through the gate's conditional `shadow.review` check, wired to
  this scenario's review record.
- The scenario is synthetic end to end. Its counts are counts of
  its own run's records; they are not results for any real
  institution, and human task performance on it has not been
  measured — no timed-walkthrough participant has run this
  scenario yet.

## Running it

- Guided: open the live demo's second journey,
  `#/guide/grievance`.
- Seed from the CLI: `aletheia seed-grievance-demo [--split
  development|evaluation] [--seed N]` (refused in production
  unless the demo-seed override is set, like the other seed
  commands).
- Import over the API: `POST /api/v1/grievance/import` with
  `{split, seed}` or a label-free dataset payload.
