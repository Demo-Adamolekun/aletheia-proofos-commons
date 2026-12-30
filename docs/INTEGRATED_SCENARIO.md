# The integrated compliance scenario

This document states what the integrated compliance scenario runs, what it
shows, and what it does not show. The scenario lives in:

- `tests/integration/integrated-compliance-scenario.test.ts` — the run
  itself, a permanent regression test in the PostgreSQL integration battery;
- `evidence/integrated-scenario/scenario-record.json` — one recorded run's
  stage outputs, with its provenance (base revision, command, environment).

Run it with a disposable PostgreSQL database, the way CI does:

```
ALETHEIA_TEST_POSTGRES_URL=postgres://aletheia_migrator:postgres@127.0.0.1:5432/aletheia_test \
ALETHEIA_TEST_POSTGRES_APP_URL=postgres://aletheia_app:postgres@127.0.0.1:5432/aletheia_test \
npm run test:integration
```

Set `ALETHEIA_SCENARIO_RECORD=<path>` in the environment to have the run
write its stage record to that path.

## The scenario

A fictional financial institution — Alder Creek Community Bank, the dataset
generator's synthetic institution — requires two distinct eligible approvers
for governed transactions. Its recorded operational evidence shows the
requirement repeatedly violated. One matter carries the whole response:

1. **Ingest.** A 400-record pre-intervention window (development split,
   seed 20261230) is imported; the import materializes the scenario matter
   and the institution's graph: employees, departments, roles, the policy
   and its proof node. In the recorded run: 400 records evaluated, 306
   governed transactions.
2. **Detection (AOCA).** The detection run over the Integrity Graph records
   120 findings, of which 48 are violations of the approval requirement,
   and aggregates the repeated violations into a recurrence finding.
3. **Deliberation (PCA).** A deliberation is recorded on the matter: the
   six typed advisory roles contribute over the run's retrieval snapshot,
   the synthesis keeps its disagreement register, and dissent is preserved
   verbatim. In the recorded run the adversarial critic dissented, and the
   register carries that disagreement. The deliberation is advisory only;
   it is not an input to any authorization path.
4. **Evaluation (AODA).** Three interventions are evaluated on recorded
   values: a limited training trial, a control change (the release path
   enforces two distinct eligible approvers), and the removal of the
   approval requirement. The removal is excluded by the mandatory
   constraint filter before scoring — the dual-approval requirement is a
   mandatory control, and no estimated benefit puts it back into
   consideration. The control change ranks first on the recorded values
   and is the evaluation's recommendation; the training trial is the
   compared alternative, not enacted. The two competing explanations the
   evaluation weighs — a training gap against shortcut incentives — stand
   on distinct evidence in the detection record, and the evaluation's
   rationale states both.
5. **Resolution Book.** The selected path is registered and closed, with
   its supporting evidence, its contradictory evidence (the training-gap
   hypothesis is not fully excluded), and the dissent the deliberation
   recorded.
6. **Constitution Engine.** The institution's intervention-authorization
   rule is authored as a policy document and ratified through the
   constitution chain. Evaluated against it: no approver — DENY; one
   approver — DENY, with the trace naming the unsatisfied requirement;
   two distinct eligible approvers with the required evidence — PERMIT.
   An engine PERMIT authorizes nothing by itself; it is a record beside
   the gate, which remains the sole decider for its protected action
   types.
7. **Human authorization (the release gate).** The compliance evidence
   file is proposed for release to the institution's external examiner.
   With no approval, execution is DENIED (`APPROVAL_MISSING`,
   `REDACTION_REVIEW_MISSING`). The proposer's own approval is refused
   (403). One reviewer's approval — recorded twice, the duplicate refused
   (409) — still leaves execution DENIED
   (`INSUFFICIENT_VALID_APPROVALS`). After the redaction review is cleared
   on the record and a second distinct reviewer approves, execution is
   PERMITTED and the release is delivered, exactly once.
8. **Governed Execution.** The control change is carried out as an
   execution order against the closed resolution: the proposer's attempt
   to authorize their own order is refused
   (`EXECUTION_SELF_AUTHORIZATION`); a second person authorizes; dispatch
   executes and the receipt is retained.
9. **Independent verification (Concordance).** The matter's evidence
   package (format `aletheia.evidence-package/v2`) is exported and checked
   by both standalone verifiers as separate processes: exit 0 on the
   package as exported; a copy with one field changed is rejected by
   both, exit 1. The compliance report for the dataset is bound to the
   package by the hash of its signed manifest envelope — the same hash
   the export appends to the transparency log.
10. **Outcome.** The outcome window (outcome split — a remediated period,
    by construction — same seed and record count) is imported after the
    intervention is executed, and the measurement compares the labelled
    violation rate per 1,000 governed transactions across the two
    windows. In the recorded run: 84 labelled violations in 306 governed
    transactions before (274.5 per 1,000), 42 in 292 after (143.8 per
    1,000), an observed change of −130.7 per 1,000. The measurement is
    reported as an observed change in rate, with both counts shown —
    never as an effect the intervention caused.
11. **Learning Loop.** An institutional learning report is generated over
    the tenant's recorded events and read back with its content hash
    verified; it names no person, and cells below the cohort floor are
    suppressed rather than estimated.

Every stage's records carry the one matter ID, and the test asserts that
binding stage by stage: the dataset's matter, the deliberation, the AODA
evaluation, the gate action, the execution order's payload, and the
evidence package's manifest are the same matter throughout.

## The measurement plan, declared before measuring

The plan is declared in the test file's header, before any measurement
runs: the two windows, the seed, the record count, the primary measure
(the labelled violation rate per 1,000 governed transactions), and the
stop condition — if the outcome window's labelled rate is not lower than
the pre-intervention window's, the recorded conclusion is "not yet
effective" and the test fails. The trial is the smallest lawful measurable
one: of the lawful interventions, only the selected control change is
executed.

## What this does not show

- The scenario is synthetic end to end. The institution, its people, its
  transactions, and its examiner are fictional; the ground truth is
  assigned by the generator's construction and held apart from the
  detector, so the detection and measurement figures are measurements
  against that construction, not observations of a real institution.
- The outcome split is a remediated period by construction. The measured
  rate change shows the measurement machinery working over the two
  windows; it is not evidence that the control change caused an
  improvement anywhere.
- The PCA deliberation in this run uses the template advisor, not a live
  model: a live call is not reproducible evidence.
- No real human evaluated or approved anything in this run. Every human
  act is performed by the test harness's own test users, inside the
  isolated fixture, through the same HTTP API the console uses.
- Aletheia Core, in this run, is the formalized orchestration of the
  existing modules — the financial workflow, the Integrity Graph, AOCA,
  PCA, AODA, the Resolution Book, the Constitution Engine, the Proof
  Spine, Governed Execution, Concordance, and the Learning Loop — named
  and exercised as one run. It is not a separate engine module, and this
  document does not claim one.
