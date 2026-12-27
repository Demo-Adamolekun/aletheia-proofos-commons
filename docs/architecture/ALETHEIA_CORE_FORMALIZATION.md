# Aletheia Core — Formalization

**What this document is.** Aletheia Core is the platform's named
integration layer: the way the components compose into one flow —
organizational model, detection, deliberation, evaluation, human
decision, governed execution, verifiable record, outcome — inside
one server and one console. This document formalizes that
integration: it names the stage types, the pipeline that connects
them, the invariants the composition is required to hold, where
each invariant is enforced, and what evidence exists for it.

**What this document is not.** It is not a machine-checked proof.
No theorem prover has been run over the Core pipeline, and no
statement in this document claims one. The one machine-checked
formal result in this repository is the TLA+ model of the Governed
Execution authorization protocol, recorded in
`docs/formal-verification/TLA_GOVERNED_EXECUTION.md`: TLC checked a
finite model (bounded requesters, authorizers, and chain length)
and the invariants held in every reachable state of that model.
That result covers one protocol, at stated bounds. It does not
extend to the Core pipeline as a whole, and this formalization
does not present it as doing so.

The Core invariants below are enforced the way the rest of the
platform's discipline is enforced: in code, at named enforcement
points, with test suites exercising them, and with the failure
behaviour stated. A reader who wants to check an invariant should
start at the enforcement point named for it, not at this document.

## 1. Stage types

The pipeline is a composition of typed, hash-bound records. Each
stage consumes the records named and produces the records named;
no stage reaches around another stage's record to the underlying
data.

| # | Stage | Record type(s) | Producer | Authority |
|---|---|---|---|---|
| 1 | Organizational model | Integrity Graph nodes and edges, temporally versioned, hash-sealed (`src/server/domain/integrity-graph.ts`) | Recorded human and system acts | None — a model of record |
| 2 | Detection | AOCA finding (`src/server/domain/aoca.ts`) | Deterministic detector over the graph | Advisory — a finding proposes, it does not decide |
| 3 | Deliberation | PCA deliberation and typed advisory contributions (RFC-073; `src/server/domain/advisory-deliberation.ts`); Aletheia AI advisor recommendations and proposals (`src/server/advisor/`, `src/server/advisor/tools.ts`) | Advisory roles and the advisor, over a recorded retrieval snapshot (RFC-067) | Advisory only — no execute path exists in the advisor tool kinds (`read \| compute \| recommend`) |
| 4 | Evaluation | AODA evaluation (`src/server/domain/aoda.ts`); Constitution Engine policy evaluation (`src/server/domain/constitution-engine.ts`) | Deterministic evaluators over recorded inputs | Advisory — an evaluation is evidence, never authority |
| 5 | Human decision | Resolution Book resolution: candidate registration, comparison, dissent records, human selection, approval binding, closure (`src/server/domain/resolution-book.ts`) | A human decision-maker | Deciding — for the resolution itself |
| 6 | Governed execution | Execution Order (`src/server/domain/governed-execution.ts`) | A requester; authorized by a second person's recorded act | Executing — only within the bound, closed resolution and the dispatch gate's six checks |
| 7 | Proof | Proof Spine records: ReleaseGateEvaluation, VerificationManifest, ExportReceipt, ReplayVerification, MatterLedgerRecord (`src/server/proofspine/`); standalone Node and Python verifiers | The Proof Spine; verification by anyone, independently | Authorizing — the sole authorization decider for protected actions |
| 8 | Formation lineage | Lineage Packet (RFC-074, Concordance) | The producing service | None — evidence about formation; specified, build staged, not yet integrated (see §5) |
| 9 | Outcome and learning | Execution outcome records; Learning Loop signals (`src/server/learning/learning-signals.ts`) | Recorded outcomes; aggregate signal computation | Advisory only — signals cannot change a gate outcome, a record, or another matter's state |

## 2. The pipeline

The canonical flow, in the order the records cite each other:

```
model (1) → detection (2) → deliberation (3) → evaluation (4)
  → human decision (5) → governed execution (6) → proof (7)
  → outcome (9) → learning signals (9) → back into the model (1)
```

Formation lineage (8) is orthogonal: a packet may be written at
any stage that produces a significant output, citing that stage's
records by hash. The pipeline is a record-citation discipline,
not a message bus: a later stage binds the exact earlier record
it acts on (by key, version, and hash, re-verified at the point of
use), so the composition can be walked after the fact from the
records alone.

## 3. Invariants

Each invariant states the property, its enforcement point, and
its evidence. "Enforced" means code refuses the violating act;
"tested" names the suite class that exercises the refusal. States
are as of the main branch at the date of this document; a suite
that has not run is not cited.

- **CORE-INV-1 — Recommendation never authorizes.** No advisory
  stage (2, 3, 4, 9) can produce an authorization, an execution,
  or a gate outcome. Enforcement: the advisor tool-kind union has
  no execute kind, and a prepared action must return
  `pending_human_authorization` or the tool throws; AODA and the
  Constitution Engine evaluators return evaluations, and Governed
  Execution treats a bound evaluation as evidence, not authority.
  Evidence: advisor tool-surface tests; AODA and Governed
  Execution suites.
- **CORE-INV-2 — One authorization decider.** Protected actions
  are authorized only through the Proof Spine gate; no component
  creates an alternative authorization pathway, and Governed
  Execution — which has no independent authorization authority —
  consumes Proof Spine discipline (hash-bound authorizations,
  dispatch-time re-verification) rather than replacing it.
  Evidence: gate and authorization suites; the architecture test
  set that keeps excluded mechanisms out.
- **CORE-INV-3 — Execution requires a prior recorded human
  authorization, by a second person, bound to the exact intent.**
  An Execution Order binds a closed Resolution Book resolution by
  key, version, and record hash, re-verified at request,
  authorization, and dispatch; the requester can never authorize
  their own order, and no role bypass exists. This is the
  invariant family the TLA+ model checks, at its stated finite
  bounds (see the claim-sizing note above). Evidence: Governed
  Execution unit, API, and Postgres suites; the TLA+ record.
- **CORE-INV-4 — Authorization is consumed at most once; replay
  returns the recorded receipt.** Re-dispatch of an executed order
  returns the recorded receipt marked as an idempotent replay.
  Exactly-once execution is never claimed. Evidence: Governed
  Execution suites.
- **CORE-INV-5 — Amendment supersedes; it never substitutes.** An
  intent amendment creates a new, unauthorized version of an
  order; a ratified policy version is append-only in its lineage;
  dissent and disagreement records can be answered but never
  edited or deleted. Enforcement: versioned record builders and
  append-only migrations with database-level update/delete
  refusal. Evidence: constitution lifecycle and Governed
  Execution suites.
- **CORE-INV-6 — Every stage transition cites hash-bound records,
  and reads verify before use.** Sealed records are opened with
  hash verification at the store boundary and fail closed on a
  mismatch. A record whose hash does not recompute is not loaded
  as evidence by any later stage. Evidence: the domain store
  suites across components, which share this pattern.
- **CORE-INV-7 — Failure is closed and recorded.** A failed
  check, an unavailable dependency, or an indeterminate policy
  outcome never silently authorizes: the gate refuses, the
  dispatch gate refuses, the science client fails closed with a
  typed reason and never invents numbers, and refusals themselves
  are recorded (RFC-080 refused-action records). Evidence:
  refusal-path tests in the gate, execution, and advisor suites.
- **CORE-INV-8 — Learning never reaches back as authority.**
  Learning Loop signals are aggregate-only, privacy-preserving
  (minimum-cohort suppression, no person keys), and cannot change
  a gate outcome, a record, or another matter's state.
  Enforcement: the signals module exposes no write path into gate
  or record state. Evidence: learning-signals suites.
- **CORE-INV-9 — No per-person scores; the quarantined indices
  are never computed.** No stage computes a score about a person.
  AODA scores interventions only, from human-supplied recorded
  inputs, as the standing narrow exception. The quarantined
  research constructs named in the project's standing exclusions
  are not computed, shown, or exported by any stage.
  Enforcement: the AODA module's input typing (interventions
  only) and the architecture test set. Evidence: AODA suites.
- **CORE-INV-10 — Tenant isolation is a stage boundary, not a
  convention.** Every stage's records are tenant-scoped, reads
  are tenant-scoped, and the Postgres deployment enforces tenant
  isolation at the database layer. Evidence: the security suite
  and the Postgres integration suites.

## 4. Failure behaviour of the composition

- A stage whose input record fails verification stops the flow at
  that stage; downstream stages never receive a substitute input.
- An unavailable advisory dependency degrades the flow to its
  non-advisory path (human drafting and decision remain possible);
  it never degrades an authorization check.
- A broken formation-lineage chain (when RFC-074 is integrated) is
  a finding to report, not a state to repair silently: the chain
  walk names the broken link, and the event log — the sole
  sequence authority — wins any disagreement.

## 5. Limitations — what is not formalized, and what is not built

- **No machine-checked proof of the composition.** The invariants
  in §3 are code-enforced and test-exercised. Formalizing the
  pipeline in a proof assistant or a process calculus, and
  checking the composition itself (rather than one protocol in
  it), has not been done and is not claimed.
- **Aletheia Core is a named integration, not a separate module.**
  No `core` orchestration package exists in the server, and none
  is created by this document: the integration is the record
  discipline of §2 running in one server and console. Creating a
  module to match the name would add a boundary the verification
  story does not need.
- **Formation lineage is specified, not integrated.** The
  Lineage Packet object (stage 8) is specified by RFC-074; its
  build is staged and, until it lands and is exercised, stage 8
  states a design, not a running component. The remaining stages
  do not depend on it.
- **The Learning Loop's forecast-error cycle is not built.**
  Stage 9 formalizes the signals that exist (aggregate,
  advisory). The closed cycle — recorded prediction, recorded
  outcome, forecast error, calibration — remains a later item,
  and no invariant above depends on it.
- **De facto breadth.** The pipeline as formalized is the
  compliance flow the components were built for. Other flows in
  the product (financial workflow, policy authoring and its
  seven-state face) compose the same stages and invariants, but
  each such flow's conformance is established by its own tests,
  not by this document.
