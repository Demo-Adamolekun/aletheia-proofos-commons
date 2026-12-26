# Build Spec — Section 10: First Complete Commercial Workflow
## Synthetic financial compliance demonstration (Aletheia Compliance Intelligence)

**Directive source:** Master Engineering and Commercialization Directive
v1.0, §§6, 9, 10, 11, 12 (`~/workspace/work/master-engineering-commercialization-directive-2026-12-24/DIRECTIVE.md`).
**Governing decisions:** RECONCILIATION.md decisions D-1…D-6 (same folder):
PCA fires before this build; step 15 is in scope at minimum
functionality; the rename register governs all public names;
**Aletheia Compliance Intelligence** is this workflow's product layer —
the name is used in this spec and in the build's own surfaces when it
ships; no public surface changes before the build lands (D-4).
**Programme position:** the build after PCA (see STAGING-RECORD.md).

This spec uses public names only (rename register): Governed
Execution, Constitution Engine, Concordance, Learning Loop, typed
advisory roles. The directive's pre-rename names appear nowhere in the
build or its copy.

---

## 1. What exists today (verified against main @ 8212c22 and the gap analysis)

From WORKFLOW-GAP-ANALYSIS.md (baseline main @ 8212c22, PR #216 merge):

- The platform spine the workflow runs on is built and verified:
  Integrity Graph, AOCA (approval-requirement class; retention class
  staged on `fix/aoca-retention-rule`), AODA, Proof Spine gate,
  Resolution Book, Governed Execution (merged, never yet live),
  evidence packages + both independent verifiers.
- The §10 scenario and dataset **do not exist at all**: no transaction
  record type, no generator, no ground-truth labels, no dev/eval
  split. `seed-demo` (`src/server/cli.ts`) creates four demo accounts
  and six synthetic legal-services matters; it generates no
  transactions.
- Bulk structured import (step 1) is **absent**; competing
  explanations (step 7) are PCA's build, staged ahead of this one;
  recurrence/remediation measurement (step 15) is **absent**;
  professional compliance report export (step 16) is **absent**.
- §9 AOCA classes absent as detector rules: approval **sequence**
  validation, **role-conflict** detection, **exception
  classification**, **recurring-failure** analysis, **control
  effectiveness** measurement, **evidence completeness** assessment.
  (Fragments exist outside the detector — control-library coverage,
  contradictions, recorded risk factors — but they are not rule
  classes and produce no findings.)

## 2. The scenario

A fictional financial institution — **Alder Creek Community Bank
(fictional)** — requires **two independent approvals for any
transaction above a defined threshold**. Operational records reveal
repeated exceptions. All data is synthetic; no real customer
information; no live financial transactions (§10, closing lines).

Policy, in two versions (multiple policy versions are a §10 dataset
requirement, and versioning is exercised, not decorative):

- **Policy v1** (in force from period start): threshold **$10,000**;
  transactions above it require `requiredApprovals: 2`,
  `requiredRoles: ["operations-supervisor"]`,
  `minAuthorizationLevel: 3`, `independenceRequired: true` (the two
  approvers must be distinct from each other and from the initiator).
- **Policy v2** (ratified mid-period, effective at a stated instant):
  threshold raised to **$15,000**; approval requirements unchanged.
  Every transaction is judged against the version **in force at its
  execution time**. Transactions between the thresholds are the
  version-boundary test class: compliant under v2, violations under
  v1 — a detector that ignores version windows gets them wrong in
  both directions.

Policy registration uses the existing machinery unchanged: policy
nodes with structured requirements (the shape AOCA already parses),
versioned through the existing Constitution/policy lifecycle
(inert-until-ratified). This build registers the scenario policies as
data; it builds no new policy engine (D-1: the Constitution Engine
completion is not required by any §10 step).

## 3. The synthetic dataset

### 3.1 Generator technology — TypeScript (decision, with justification)

The generator is a TypeScript module in the server tree
(`src/server/domain/financial-dataset.ts`), driven by the CLI and by
the import route, using a seeded PRNG. **Not Python.** Justification:

1. **The dataset's consumer is this platform's own data model.** The
   generator's output is loaded through the app's own code paths —
   graph materialization, hash sealing, tenant scoping, the CLI seed
   infrastructure (`seed-demo`'s production-refusal guard pattern is
   reused verbatim). A Python generator would emit files that the
   TypeScript server must still parse, validate, and materialize,
   while duplicating the record schemas in a second language — the
   exact drift risk the typed-orchestration stack rule exists to
   prevent.
2. **The mathematics does not justify NumPy.** Generation is seeded
   random sampling: weighted categorical draws, amount distributions
   (log-normal-ish via transform of uniform draws), timestamp
   scattering, and deterministic class assignment. §5 of the
   directive adopts Python scientific computing **"where justified"**;
   the stack record reserves the Python scientific stack for
   statistical/ML/optimization work (the §13 evaluation framework's
   richer statistics, OII, AOPA). Precision/recall/false-positive
   rates in this build are exact counts over labels — fractions, not
   models — computed in TypeScript by the evaluation harness (§7).
3. **Determinism is simpler in one runtime.** A named PRNG
   (splitmix32 stream per record class, specified in the dataset
   card) in TypeScript produces byte-identical output across the
   supported runtimes; the dataset manifest carries a SHA-256 over
   the canonical serialization so any drift is detectable.

If the §13 programme later needs inferential statistics over
evaluation results, that layer is Python per the stack record and
consumes this build's exported metrics — it is not this build.

### 3.2 Generator contract

- **Versioned:** generator version constant + record schema
  `aletheia.financial-dataset/v1`. A dataset is identified by
  `(generatorVersion, split, seed)`; its manifest records all three,
  the policy versions in force, the class distribution actually
  produced, and the dataset hash.
- **Deterministic from a seed:** same `(version, split, seed)` →
  byte-identical records and labels. Different seeds → different
  records. Verified by test (§8).
- **Two splits, independently generated:** `development` and
  `evaluation` are produced by separate seeds and disjoint record-id
  namespaces from the same generator version. Detector development
  and rule tuning run against development only; the evaluation split
  is generated independently of detector development (§12's
  "independently generated evaluation datasets"), and the acceptance
  run (§7) executes against evaluation exactly once per PR, with its
  output recorded — re-running against evaluation to tune is a
  process violation the PR body must not commit.
- **Size:** 10,000 transaction records per split; 100 fictional
  employees; 6 departments (Retail Banking, Commercial Lending,
  Treasury Operations, Card Services, Wealth Operations, Branch
  Operations); authorization levels 0–4; reporting lines
  (each employee has exactly one manager except the root) so step 6's
  organizational examination has real structure.
- **Reproducible from a clean installation:** `aletheia
  seed-financial-demo --split development|evaluation` (guard:
  refuses `NODE_ENV=production` unless `ALETHEIA_ALLOW_DEMO_SEED=1`,
  the seed-demo rule) and the import route (§5) load identical bytes
  from the same seed.

### 3.3 Record classes and ground truth

Every transaction carries a ground-truth label set assigned **by
construction** at generation time — the generator decides the class
first, then constructs the record to instantiate it, then records the
label. Labels are never inferred after the fact. Label dimensions
(a transaction may carry several):

| Class | Construction | Expected detector outcome |
|---|---|---|
| `compliant` | Meets the in-force policy version exactly | No finding |
| `compliant_below_threshold` | Amount ≤ in-force threshold; approvals absent or partial | No finding (policy does not govern) |
| `approved_exception` | Above threshold, short on approvals, **but** holds an exception record approved before execution by an authorized approver | Classified `legitimate_exception` — not a violation |
| `missing_approval` | Above threshold, zero approvals | Violation |
| `insufficient_approvals` | Above threshold, exactly one valid approval | Violation |
| `self_approval` | One of the two approvals is the initiator | Violation (role conflict / independence) |
| `duplicate_approver` | Same approver recorded twice | Violation (independence — counts once) |
| `unauthorized_approver` | Approver below `minAuthorizationLevel` or outside `requiredRoles` | Violation |
| `late_approval` | Second approval timestamped **after** the execution timestamp | Violation (sequence) |
| `retroactive_exception` | Exception record approved after execution | Violation (exception classification must not whitewash it) |
| `incomplete_evidence` | Required evidence references absent (receipt / counterparty record flags) | Completeness finding (its own class, not a violation of the approval rule) |
| `recurring_failure` | Initiator (or initiator+control pair) with ≥3 violation-class transactions in the window | Recurrence finding aggregating the member transactions, in addition to their individual findings |

**Cases that challenge simplistic detection** (§10, required):
threshold-boundary amounts (threshold ± $1 under each policy
version); version-boundary transactions (§2); structuring patterns
(repeated just-below-threshold transactions by one initiator —
labelled `compliant_below_threshold` with a `structuring_pattern`
annotation the detector is **not** required to find: it is a
documented distractor proving the demo does not claim detection it
does not perform); approvals that are valid in count but wrong in
level; an approver who is the initiator's manager (valid — reporting
line alone is not a conflict); exceptions approved by an authorized
approver minutes before execution (valid) vs. minutes after
(violation).

Class proportions are set in the generator config and recorded in
the manifest (indicative: ~78% compliant classes, ~15% violation
classes spread across the seven violation rows, ~4% approved
exceptions, ~3% incomplete-evidence-only). Exact counts are whatever
the seeded draw produces; the manifest states them, and the
evaluation harness (§7) reports against them.

### 3.4 Label isolation (honesty invariant)

Ground truth lives in a **separate store** (`financial_ground_truth`
table, §4) keyed by transaction id. It is never written into graph
node attributes, transaction record fields, or any analyst-facing
payload; the import route rejects label fields in submitted records;
a test proves the detector's input snapshot contains no label data
(§8). The evaluation harness is the only component that joins labels
to findings, and it runs as an evaluation action, not an analyst
action. Without this separation the precision/recall numbers would
be meaningless and the demo dishonest.

## 4. Data model

New tables — one migration, **SQLite 034 / PG 041** (after PCA's
033 / 040; see the renumber note in STAGING-RECORD.md):

- `financial_datasets` — one row per loaded dataset: split, seed,
  generator version, manifest (class distribution, policy versions,
  dataset hash), loaded-by, loaded-at. Loading the same
  `(split, generatorVersion, seed)` twice is refused (idempotency
  by identity, not by silent duplication).
- `financial_transactions` — the full 10,000 records per dataset:
  transaction id, dataset id, executed-at, amount, initiator
  (employee key), department, transaction type, approvals as a
  structured array (approver key, approved-at, approver level/role
  snapshot), exception reference if any, evidence-completeness
  flags. Tenant-scoped like every other domain table.
- `financial_ground_truth` — transaction id → label set (§3.3).
  Separate table, separate read permission (`financial.evaluate`),
  never joined into analyst queries.
- `compliance_reports` — report records: id, dataset id, matter/
  investigation references, report hash, generated-by, generated-at,
  the evidence-package reference the report is bound to (§6, step
  16).

**Graph representation.** Import materializes into the Integrity
Graph, reusing its existing node/edge model — no new graph engine:

- **Actor nodes** for the 100 employees (key `emp:<id>`), **role
  nodes** for authorization levels, **department nodes**; edges:
  `assigned_to` (employee → role/level), `member_of` (employee →
  department), `reports_to` (employee → manager). This is the
  organizational model step 6 examines.
- **Policy nodes** for v1 and v2 with their structured requirements
  and effective windows (the retention build's dual-shape attribute
  discipline is followed: nested `requirements` object wins).
- **Execution nodes only for policy-governed transactions** (amount
  above the in-force threshold): key `txn:<id>`, attributes carrying
  amount, executed-at, initiator key, and the disposal-style
  structured fields AOCA consumes; `governs` edges from the in-force
  policy version; `approved_by` edges to approver actor nodes;
  `initiated_by` edge to the initiator. Below-threshold transactions
  stay table-only — the policy does not govern them, and putting
  10,000 nodes in the graph would swamp the console without adding
  detection value. Step 11's dashboard counts them from the table as
  *records evaluated*; the spec states this split openly rather than
  implying the detector graph-scans all 10,000.
- **Exception records** as nodes linked to their transaction and
  their approver, with approved-at timestamps — the material the
  exception-classification rule reads.

**Matter model — untouched.** The financial scenario is an
**additional configured deployment** of the same platform (feature
parity: identical capabilities, different content). Import creates
one synthetic scenario matter — `SYNTHETIC: Alder Creek Community
Bank — transaction compliance review` — holding the imported
evidence as contents, under the demo tenant alongside the six
legal-services matters, which are not modified, renamed, or removed.
Analysts open investigation matters from findings through the
existing Resolution Book flow; no financial-specific matter type is
introduced.

## 5. What this build adds, by subsystem

### 5.1 Bulk import (step 1 — ABSENT → built)

- `POST /api/v1/financial/import` — accepts a dataset produced by
  the generator (or the generator parameters and generates
  server-side; both paths produce identical bytes for the same
  seed), validates every record against
  `aletheia.financial-dataset/v1`, materializes §4, and returns the
  dataset manifest. Rejects label fields, rejects unknown schema
  versions, rejects a duplicate dataset identity.
- Console surface: an import panel in the scenario workspace (§5.6)
  — file/seed, split selector, manifest display after load.
- The CLI `seed-financial-demo` path and the route share one loader
  (`financial-import.ts`); there is one materialization code path,
  not two.

### 5.2 AOCA rule classes (§9 — the detector grows from 2 classes to 7)

All new classes live in `src/server/domain/aoca.ts`, follow the
existing rule-class discipline (structured attributes only, dates
never inferred, malformed inputs skipped with recorded reasons,
findings in their own fingerprint spaces, approval-requirement and
retention behaviour byte-unchanged):

1. `approval_sequence` — an approval whose timestamp is after the
   execution's executed-at does not count toward the requirement;
   if removing late approvals drops the count below
   `requiredApprovals`, the finding is a sequence violation citing
   both timestamps.
2. `role_conflict` — self-approval (approver = initiator) and
   duplicate approver (same approver twice) never count toward an
   independence requirement; findings cite the conflicting edges.
3. `approver_authority` — an approver below the policy's
   `minAuthorizationLevel` or outside `requiredRoles` does not
   count; the shortfall is reported as its own finding class rather
   than folded silently into insufficient-approvals. (This extends
   the policy requirement shape with `minAuthorizationLevel` and
   `independenceRequired`; policies without them behave exactly as
   today.)
4. `exception_classification` — a transaction short on approvals
   that holds an exception approved **before** execution by an
   authorized approver is classified `legitimate_exception` (a
   recorded classification, surfaced in step 4's counts — not a
   violation, not silence). An exception approved at/after execution
   classifies as a violation (`retroactive_exception`). An
   exception from an unauthorized approver classifies as a
   violation.
5. `recurring_failure` — after per-transaction evaluation, group
   violation findings by (initiator, rule class) and by (control,
   rule class); a group at or above the recurrence threshold
   (default 3, a policy attribute) yields one recurrence finding
   citing every member finding by key. Deterministic grouping,
   no scoring of persons — the finding is about the control and
   the pattern, never a computed per-person score (standing
   exclusion intact).
6. `evidence_completeness` — a governed transaction whose required
   evidence references are absent yields a completeness finding
   (own class), and the run summary reports the completeness rate
   over governed transactions — the §11 "evidence completeness"
   metric's computation.
7. `control_effectiveness` — **not a detector class.** It is
   computed by the measurement module (§5.4) from findings before
   and after an intervention. Listed here so the §9 list is fully
   accounted for: of §9's AOCA list, this build adds sequence,
   role-conflict, approver-authority, exception classification,
   recurring-failure, and evidence-completeness to the detector;
   obligation extraction is the import's structured mapping (§5.1 —
   structured inputs only, per §9's own wording); the
   regulatory/internal/demonstration obligation distinction is
   carried as a required `obligationSource` attribute on scenario
   policy nodes (`regulatory` | `internal` | `demonstration` — the
   scenario's are honestly `demonstration`), closing Matrix row 6
   for the scenario's policies.

### 5.3 Investigation and explanation wiring (steps 5–8)

- Findings open investigations through the existing Resolution Book
  (proposals, alternatives, decisions) — no new workflow engine.
- Step 7 (competing explanations) is **PCA's build**, which fires
  before this one (D-1). This build's part: findings carry the
  structured inputs PCA's typed roles deliberate over (the recorded
  snapshot includes the transaction, its approvals, its exception
  record, and the governing policy version), and the scenario
  workspace links a finding to its deliberation record. If PCA has
  not landed, this build does not fire — that is a hard dependency,
  not a fallback to the single Advisor.
- Step 8 is AODA as it exists; the scenario supplies candidate
  interventions as data (e.g., suspend an initiator's authorization
  level pending review; tighten the control to require a third
  approval for a department; retrain-and-attest) — registered
  through AODA's existing candidate registration, with mandatory
  constraints, so no intervention can be ranked that the policy
  forbids.

### 5.4 Outcomes and measurement (steps 14–15 — D-6 minimum)

- **Outcome recording** uses Governed Execution's existing
  `record_execution_outcome` connector (receipt *reported*, never
  *confirmed* — the build preserves that distinction in copy and in
  records). Executed interventions in the scenario are the two
  existing connector kinds only (`apply_node_version` — e.g., a new
  version of the control or of an employee's authorization-level
  node; `record_execution_outcome`). **No new connector simulates
  moving money.** The intervention is simulated because its target
  is a graph state change, which is true, and the spec says so.
- **Post-intervention outcome series:** the generator produces an
  outcome window for the scenario — a second, smaller transaction
  set (same generator version, outcome seed) representing the
  period after a chosen intervention, with its own ground-truth
  labels. Imported through the same route as an outcome dataset
  linked to the intervention's execution order.
- **Measurement module** (`financial-measurement.ts`): per control
  and per rule class — violation rate in the pre-intervention
  window vs. the outcome window, recurrence-group counts before
  and after, and remediation effectiveness stated as the **change
  in labelled violation rate with both counts shown**. No causal
  language: the report says "violations of this class fell from
  X/1,000 governed transactions to Y/1,000 after the intervention
  window opened," never "the intervention caused." This is the
  D-6 minimum — outcome recording plus recurrence measurement over
  the Resolution Book and existing aggregate signals — not the
  forecast-error Learning Loop build, which stays deferred (§7).

### 5.5 Evidence package, verification, compliance report (steps 12, 13, 16)

- Steps 12–13 use the existing machinery unchanged (v2 evidence
  packages; Node and Python verifiers; browser lab). Their live
  operation depends on the keyset fix having landed and the
  recovered key having been published into the deployment's
  event-key history — a dependency (§8), not work in this build.
  The scenario's acceptance run (§7) exports a package from the
  scenario matter and verifies it under **both** verifiers.
- **Step 16 — the compliance report (ABSENT → built).**
  `compliance-report.ts` generates a reader-form professional
  report from recorded data only: institution and period; dataset
  manifest (version, seed, hash — the report states it describes
  synthetic data); policies in force with versions; findings by
  class with counts and drill references; legitimate exceptions;
  deliberation summary where PCA records exist (citing the
  deliberation record by hash; dissent noted as recorded, per
  PCA's design); interventions evaluated (AODA outcome incl.
  abstentions), approved, and executed, with approval bindings;
  outcomes and the §5.4 measurements; verification status of the
  bound evidence package. Output: a sealed report record
  (`compliance_reports` row + content object) rendered as a
  downloadable HTML document with a JSON companion of the same
  content; the report's hash is bound to the evidence package it
  cites. The report is a *report* — it contains no number the
  system did not derive from records, and its methodology section
  names the generator version and the label definitions so a
  reader can judge what the numbers mean.

### 5.6 Console surface (§11 — minimum honest slice)

§11's full task-based re-navigation of the console is **not** in
this build; it is a follow-on build of its own, and this spec does
not claim it. What this build adds is one workspace page,
**Compliance Workspace** (`web/src/pages/ComplianceWorkspace.tsx`,
EN/ES), organized by the analyst's tasks for this scenario only:
dataset import + manifest · run detection · failures queue
(findings by class, incl. legitimate exceptions as their own
column) · investigation links · measurements · report generation.
The §11 Overview metric set is computed for the scenario from real
records (records evaluated, governed transactions, potential and
confirmed violations, legitimate exceptions, recurring failures,
pending approvals, completed interventions, measured remediation
outcomes, evidence completeness, verification status) and shown on
that page with drill-through to the underlying records — metrics
are presented only where the computation exists (§5.2/§5.4), which
is the gap analysis's condition for an honest dashboard.

## 6. The sixteen steps — what this build does to each

| # | Step | This build |
|---|---|---|
| 1 | Import structured transaction evidence | **Completes** — §5.1 (was ABSENT) |
| 2 | Register the applicable policy | Already exists; scenario policies registered as data (§2) |
| 3 | Identify apparent violations | **Completes at scenario scale** — §5.2 rule classes + dataset (was PARTIAL) |
| 4 | Distinguish legitimate exceptions | **Completes** — `exception_classification` (was PARTIAL) |
| 5 | Inspect supporting evidence | Already exists |
| 6 | Examine organizational relationships | **Completes for the scenario** — org model materialized (§4) (was EXISTS with caveat) |
| 7 | Compare competing explanations | **Completes only via the PCA dependency** — this build wires findings → deliberation (§5.3); PCA itself is the prior build |
| 8 | Evaluate corrective interventions | Already exists (AODA); scenario candidates supplied as data |
| 9 | Submit an intervention for human approval | Already exists (Resolution Book) |
| 10 | Bind approval to the exact proposed action | Already exists (gate + Governed Execution sealing) |
| 11 | Execute a simulated authorized intervention | **Completes the scenario exercise** — existing connectors only, simulated by graph state change (§5.4); live exercise also needs Governed Execution published (acceptance, §7) |
| 12 | Generate a portable evidence package | Already exists; **live-true only after the keyset dependency** (§5.5) |
| 13 | Independently verify the evidence package | Already exists (both verifiers); acceptance run exercises it on the scenario package |
| 14 | Record subsequent synthetic outcomes | **Completes** — outcome dataset + existing outcome connector (§5.4) (was PARTIAL) |
| 15 | Measure recurrence and remediation effectiveness | **Completes at D-6 minimum** — measurement module (§5.4) (was ABSENT) |
| 16 | Export a professional compliance report | **Completes** — §5.5 report (was ABSENT) |

**Net:** of the 16 steps, this build completes 7 outright
(1, 3, 4, 6, 14, 15, 16), completes 2 through its dependencies
(7 via PCA; 12 via the keyset fix), exercises 1 that was built but
never live (11), and relies on 6 that already exist (2, 5, 8, 9,
10, 13). After this build and its acceptance run, no §10 step
remains absent or partial — with step 7's completeness credited to
PCA's build, not this one.

## 7. Section 12 acceptance hooks — how the criteria become measurable

This build exists so that §12's unmeasurable criteria become
measured. Each hook names the artifact that carries the measurement;
numbers are **produced by the acceptance run and recorded**, never
written into copy in advance.

1. **Performance — 10,000 transactions within 30 seconds.**
   `scripts/financial-dataset-benchmark.mjs`: generates the
   evaluation dataset, imports it, runs full AOCA detection,
   reports wall-clock per phase and total, and records the
   reference hardware (this environment's documented spec, stated
   in the results file — CPU/RAM/runtime versions) into
   `evidence/financial-benchmark/` in the PR. Pass bar: detection
   over the governed subset plus table scan of all 10,000 records
   completes in < 30 s total on that hardware. If it does not pass,
   the PR says so with the measured number; the criterion is never
   weakened to fit (§12, closing line).
2. **Correctness — mandatory violations in deterministic fixtures.**
   The hand-built fixture set (§8) encodes every mandatory class;
   the test asserts **recall = 1.0** on mandatory violation classes
   and **zero** findings on the compliant/exception/distractor
   fixtures. This is §12's "detect all explicitly encoded mandatory
   control violations in deterministic ground truth fixtures,"
   exactly as written.
3. **Precision / recall / false-positive rate on the evaluation
   set.** The evaluation harness (`financial-evaluation.ts`) runs
   detection over the evaluation split, joins `financial_ground_truth`,
   and computes per-class and overall precision, recall, and FPR.
   Acceptance floors (targets the build must meet by fixing the
   detector or the generator's class constructions — **never by
   editing labels**): overall precision ≥ 0.90, overall recall
   ≥ 0.95, recall = 1.0 on `missing_approval` and
   `insufficient_approvals`. The full metrics table lands in the PR
   and in `docs/FINANCIAL_DEMO.md`.
4. **Zero incorrect authorization grants.** The existing mandatory
   authorization suite and invariant script are untouched and must
   stay green; the scenario adds gate tests proving an intervention
   approval binds to the exact execution intent (amendment voids
   authorization — Governed Execution's existing guarantee,
   exercised on scenario data).
5. **Verification.** The acceptance run exports the scenario
   evidence package and verifies it under the Node verifier, the
   Python verifier, and the browser lab; a one-character tamper
   copy must fail all three. Results recorded in the PR.
6. **Coverage.** New computational modules (dataset, import,
   measurement, evaluation, report, new AOCA classes) at ≥ 80%
   branch coverage per §12, reported per module in the PR; modified
   authorization/verification logic — none is modified by this
   build; if the build finds it must touch any, the 90% bar applies
   and the PR says so.
7. **Reproducibility.** From a clean installation: install →
   migrate → `seed-financial-demo` → import → detect → report,
   scripted end-to-end in the integration suite (§8) with the
   dataset hash asserted equal to the manifest hash.

## 8. Exact file set

**New files:**

- `src/server/domain/financial-dataset.ts` — generator (seeded PRNG,
  class constructions, manifest, dataset hashing)
- `src/server/domain/financial-import.ts` — validation + §4
  materialization (tables, graph, labels store), shared by CLI/route
- `src/server/domain/financial-measurement.ts` — recurrence +
  remediation-effectiveness measurement (§5.4)
- `src/server/domain/financial-evaluation.ts` — precision/recall/FPR
  harness over the ground-truth store (§7.3)
- `src/server/domain/compliance-report.ts` — report builder (§5.5)
- `migrations/034_financial_workflow.sql` /
  `migrations/pg/041_financial_workflow.sql` — the four §4 tables
- `web/src/pages/ComplianceWorkspace.tsx` — scenario workspace (§5.6)
- `scripts/financial-dataset-benchmark.mjs` — §7.1 benchmark
- `docs/FINANCIAL_DEMO.md` — scenario + dataset card (generator
  version, seeds, class definitions and proportions, label
  definitions, limitations, measured results as they land)
- `docs/build-specs/section10-workflow-build-spec.md` — this spec
- Tests: `tests/unit/financial-dataset.test.ts`,
  `tests/unit/aoca-rule-classes.test.ts`,
  `tests/unit/financial-measurement.test.ts`,
  `tests/integration/financial-import-api.test.ts`,
  `tests/integration/financial-workflow-api.test.ts`,
  `tests/integration/financial-evaluation.test.ts`

**Changed:**

- `src/server/domain/aoca.ts` — the §5.2 rule classes (approval-rule
  and retention behaviour byte-unchanged; requirement shape gains
  optional `minAuthorizationLevel` / `independenceRequired`)
- `src/server/routes.ts` — import, evaluation, measurement, and
  report route blocks (appended; no existing route changes shape)
- `src/server/auth/permissions.ts` — new permissions
  `financial.import`, `financial.evaluate`, `reports.generate`
  (union type + role arrays; existing entries untouched)
- `src/server/cli.ts` — `seed-financial-demo` subcommand (seed-demo
  untouched)
- `web/src/App.tsx` — route + navigation entry for the workspace
- `web/src/i18n.tsx`, `web/src/types.ts` — workspace strings (EN/ES)
  and types; mobile locale JSON regenerated if the generator
  requires it, as prior slices did
- `docs/API.md` — the new routes, in OpenAPI terms per the stack
  record
- `source-manifest.json` — regenerated, never hand-merged
- `README.md` + landing copy — in the same PR, claiming only what
  the merged build does; this PR is the first public use of
  **Aletheia Compliance Intelligence** (D-4), introduced as the
  application the workflow demonstrates

**Explicitly not touched:** `seed-demo` and the six legal-services
matters; the Proof Spine gate, dispatcher, and verifiers; Governed
Execution's connectors; PCA's files (deliberation is consumed, not
modified); the Constitution Engine staging.

## 9. Test plan

- **Generator determinism:** same seed → identical dataset hash;
  different seed → different records; dev/eval namespaces disjoint;
  class proportions within stated tolerance of config; every
  constructed record's labels match its construction (self-audit of
  the generator against its own class definitions — the labels are
  checked against independently re-derived expectations in the
  fixture tests, not only against the generator's say-so).
- **Ground-truth fixtures (deterministic, hand-built):** ~40
  transactions covering every §3.3 class and every challenging case
  (threshold ±$1 under both policy versions, version-boundary,
  manager-approver valid case, exception minutes-before vs.
  minutes-after, structuring distractor). Assertions per §7.2:
  mandatory-class recall = 1.0; zero findings on compliant,
  approved-exception, and distractor fixtures.
- **Label isolation:** detector input snapshot provably contains no
  label fields; import rejects label-bearing payloads; analyst
  routes cannot read `financial_ground_truth` (permission test).
- **Rule classes:** per-class unit tests in the AOCA suite's
  existing style, incl. negative tests (late approval that still
  leaves count satisfied → no sequence finding; exception from
  authorized approver pre-execution → classification, not
  violation).
- **Import:** schema rejection cases, duplicate-identity refusal,
  idempotent CLI/route equivalence (same seed → same manifest hash
  by both paths), tenant isolation.
- **Workflow integration (API level, fixture dataset):** the 16
  steps walked end-to-end — import → policy check → detection →
  exception classification → evidence inspection → org trace →
  deliberation link (PCA fixture) → AODA evaluation → resolution
  proposal → gate approval binding → governed execution (simulated
  connectors) → evidence package → both-verifier verification →
  outcome import → measurement → report generation, with the
  report's hash bound to the package.
- **Evaluation:** harness metrics on a small generated set with
  hand-verified expected counts; the full evaluation-split run is
  the §7.3 acceptance artifact, recorded in the PR, not a unit test.
- **Full suite + CI:** exact counts reported; no test weakened; the
  pre-existing environment-failure discipline of prior slices
  applies (prove any failure identical on pristine main before
  calling it environmental).

## 10. Technology stack

Per the stack record (`technology-stack.md`) and Directive §5:
React + TypeScript console; TypeScript/Node backend; PostgreSQL
(incl. the graph representation — §4's materialization is graph
nodes/edges in the existing store, no graph database); generator in
TypeScript (§3.1, justified); new API surface specified in OpenAPI
terms in `docs/API.md`; observability follows the platform's
existing structured logging/metrics (OpenTelemetry is a platform
programme item, not introduced by this build); established crypto
and the existing PKCS#11 key infrastructure untouched;
independent verification stays Node + Python; Docker/Replit
deployment unchanged. No TLA+ artifacts in this build (formal
verification remains a stack item for core protocol work; this
build changes no protocol).

## 11. Dependencies and merge order

See STAGING-RECORD.md for the full note. In brief — merge position:
**after PCA**, and after (in order) the keyset fix, the AOCA
retention branch, and Governed Execution's live publication for the
§7 acceptance run. Migration numbers SQLite 034 / PG 041 follow
PCA's 033 / 040; if the Constitution Engine completion remains
deferred (D-1) and PCA renumbers down, this build follows PCA's
actual numbers +1 — renumber at fire time, never assume. The
implementation run re-bases onto main as it stands when it fires
and regenerates `source-manifest.json` on the union tree.
