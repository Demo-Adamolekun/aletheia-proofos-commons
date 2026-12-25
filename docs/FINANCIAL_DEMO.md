# Aletheia Compliance Intelligence — the synthetic financial demonstration

**Aletheia Compliance Intelligence** is the first complete commercial
workflow on Aletheia ProofOS (Master Engineering and Commercialization
Directive v1.0, §10). It runs end to end on synthetic financial data:
a fictional bank's transaction records are generated, imported,
evaluated against the policies in force, and closed out with a sealed
compliance report. Every record is synthetic. No real customer
information exists anywhere in this workflow.

Institution: **Alder Creek Community Bank (fictional)**. Scenario: any
transaction above a defined threshold requires **two independent
approvals** from operations supervisors at authorization level 3 or
above.

## Policies in force

| Version | Threshold | Effective | Requirements |
| --- | --- | --- | --- |
| v1 (`policy:acbb-dual-approval-v1`) | $10,000 | 2026-01-01 → 2026-04-01 | 2 approvals, role `operations-supervisor`, min level 3, independence required, evidence: receipt + counterparty record |
| v2 (`policy:acbb-dual-approval-v2`) | $15,000 | 2026-04-01 onward | unchanged |

Every transaction is judged against the version **in force at its
execution time**. Both scenario policies carry
`obligationSource: "demonstration"` — they are demonstration policies,
stated as such, not regulatory or internal ones.

## The dataset

- Generator: TypeScript module `financial-dataset.ts`, schema
  `aletheia.financial-dataset/v1`, **generator version 1.0.0**.
  TypeScript rather than the Python scientific stack, per the build
  spec's §3.1 justification: the consumer is this platform's own data
  model, the mathematics is seeded sampling, and determinism is
  simplest in one runtime.
- PRNG: splitmix32, one stream per purpose, seeded from
  (seed, stream name). Same (version, split, seed) → byte-identical
  records, labels, and dataset hash (SHA-256 over the canonical
  serialization).
- Splits: `development`, `evaluation`, `outcome` — independently
  generated, disjoint record-id namespaces. Detector development runs
  against development only; the evaluation split is the acceptance
  artifact (§7.3 of the build spec) and is not tuned against. The
  outcome split scales violation classes down (×0.45) by construction
  to represent a remediated period — a construction choice, stated
  here, never a measured claim.
- Size per split: **10,000 transactions; 100 fictional employees; 6
  departments** (Retail Banking, Commercial Lending, Treasury
  Operations, Card Services, Wealth Operations, Branch Operations);
  authorization levels 0–4; one manager per employee except the root.
- Record period: 2026-01-01 → 2026-06-30.

### Ground truth — by construction, and isolated

The generator decides a record's class first, constructs the record
that instantiates it, then records the label. Labels are never
inferred after the fact. Labels live **only** in the
`financial_ground_truth` table, keyed by transaction id: never in
transaction fields, never in graph attributes, never in any
analyst-facing payload. The import route rejects payloads carrying
label fields. The evaluation harness is the only component that joins
labels to findings, behind the `financial.evaluate` permission
(admin, auditor). A test proves the detector's input graph contains
no label data.

### Label classes and what the detector is expected to find

| Label | Expected outcome |
| --- | --- |
| `compliant` | No finding |
| `compliant_below_threshold` | No finding (the policy does not govern) |
| `approved_exception` | Classified `legitimate_exception` — a recorded classification, not a violation |
| `missing_approval` | `approval_requirement` finding |
| `insufficient_approvals` | `approval_requirement` finding |
| `self_approval` | `role_conflict` finding |
| `duplicate_approver` | `role_conflict` + `approval_requirement` (a duplicate is recorded once in the graph, so the recorded approvals also fall short) |
| `unauthorized_approver` | `approver_authority` finding (the shortfall is reported as its own class, not folded into the approval count) |
| `late_approval` | `approval_sequence` finding |
| `retroactive_exception` | `exception_classification` violation + `approval_requirement` |
| `incomplete_evidence` | `evidence_completeness` finding (its own accounting) |
| `recurring_failure` | Aggregate `recurring_failure` finding over the member findings (3 designated initiators × 4 same-class violations, in addition to their individual findings) |
| `structuring_pattern` | Annotation on compliant below-threshold records — a documented distractor the detector is **not** required to find |

Challenging cases built into the generator and the hand-built
fixtures: threshold ±$1 amounts under both policy versions;
version-boundary transactions (compliant under v2, violations under
v1); an approver who is the initiator's manager (valid — a reporting
line alone is not a conflict); exceptions approved minutes before
execution (valid) vs. minutes after (violation); approvals valid in
count but wrong in level.

### How the governed subset is represented

Import stores all 10,000 records in `financial_transactions` and
materializes **only the policy-governed transactions** (amount above
the in-force threshold) as Integrity Graph execution nodes — the
policy does not govern the rest, and the dashboard counts them from
the table as records evaluated. This split is stated openly rather
than implying the detector graph-scans all 10,000. The organizational
model uses the platform's closed edge vocabulary: membership is
`part_of`, initiation is `executed_by`, approvals are `approved_by`,
assignment is `assigned_to`; reporting lines are recorded as the
`managerNodeKey` attribute on actor nodes, there being no honest edge
type for them in the closed set. Money crosses the graph boundary in
integer cents (the canonical record form admits only safe integers).

## Measured results (acceptance run, recorded 2026-12-24)

Benchmark + evaluation artifact: `evidence/financial-benchmark/results.json`
(`scripts/financial-dataset-benchmark.mjs`, evaluation split, seed 1,
10,000 records, run once for this PR).

Hardware: Intel Xeon Platinum 8321HC @ 1.40GHz (4 vCPU), 7.8 GiB RAM,
Linux, Node v22.23.1, test-only SQLite store.

| Phase | Wall-clock |
| --- | --- |
| Generate 10,000 records | 722 ms |
| Import (tables + governed graph subset) | 11,918 ms |
| Full AOCA detection | 11,526 ms |
| Table scan of all 10,000 records | 31 ms |
| **Detection + scan (the §12 criterion: < 30 s)** | **11,557 ms — passed** |
| Evaluation harness | 428 ms |

Dataset hash (evaluation, seed 1):
`5b4f625a0364186383368fc1867f02b5f66b2cfdf954fd3db4c97739761f2019`;
7,705 of 10,000 transactions governed. Detection recorded 2,652
findings and 538 exception classifications.

Evaluation against ground truth (floors in parentheses):

| Metric | Measured |
| --- | --- |
| Overall precision (≥ 0.90) | 1.000 |
| Overall recall (≥ 0.95) | 1.000 |
| Recall, `missing_approval` (= 1.0) | 1.000 |
| Recall, `insufficient_approvals` (= 1.0) | 1.000 |
| Evidence-completeness recall | 1.000 |
| False-positive rate | 0.000 |
| Designated recurring groups found | 3 / 3 |

Per-class precision and recall were 1.000 for every class in this
run. Recurrence findings totalled 361: the 3 designated groups plus
groups formed by random accumulation of the same rule class by one
initiator or control at or above the policy's recurrence threshold
of 3 — each such group is a true pattern in the data as constructed,
reported as recorded.

The hand-built fixture set (~40 transactions covering every class
and challenging case) asserts mandatory-class recall = 1.0 and zero
findings on the compliant, approved-exception, and distractor
fixtures (`tests/integration/financial-workflow-api.test.ts`).

## The workflow, step by step

Import (route or `aletheia seed-financial-demo --split <split> --seed
<n>`, one shared loader) → policies registered as data → AOCA
detection across the seven rule classes → legitimate exceptions
classified → findings inspected in the console's **Compliance
Workspace** (dataset import and manifest, failures queue by class,
scenario metrics, measurements, report generation) → investigations
through the Resolution Book → competing explanations through the
typed advisory roles (RFC-073) → interventions evaluated by AODA
(the scenario's candidates are supplied as data —
`SCENARIO_INTERVENTIONS`: suspend the recurring initiator's
authorization pending review; require a third approval for the
affected department; retrain and attest the approver pool; and a
blanket freeze the scenario mandate excludes, so constraint
filtering has something true to filter) and
executed through Governed Execution's existing connectors (simulated
as graph state changes; no connector moves money) → outcome dataset
imported and linked to the execution order → recurrence and
remediation measured with both counts shown and no causal language →
evidence package exported from the scenario matter and verified
under the independent verifiers → sealed compliance report generated,
its hash bound to the evidence package it cites.

## Limitations

- All data is synthetic and generated; nothing here validates the
  workflow against a real institution's records.
- Detection is deterministic over structured records. A violation
  stated only in prose is not detected, by design.
- The structuring pattern is a documented distractor: the detector
  does not claim to find it.
- Measurement compares two recorded windows. It reports that rates
  changed; it does not and cannot state that an intervention caused
  the change.
- The live exercise of this workflow in the deployed demo follows
  the next republish; this document describes the merged build.
