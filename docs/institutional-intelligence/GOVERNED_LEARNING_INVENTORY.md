# Governed-Learning Enforcement Inventory (II-14)

The governed-learning enforcement inventory for Aletheia ProofOS: for
each of the seven protected objects named in §14 of the
institutional-intelligence specification, the concrete mechanism in
the existing architecture that prevents silent modification by any
learning-path code, reviewed against the code at the time of writing
(main `539b5d62a3f96535f0e7abef259c31d3240642e9`), and the boundary
test that proves it.

Learning-path code, for this inventory, is the Learning Loop's own
surface: `src/server/learning/learning-signals.ts` (RFC-046 signal
collector and report builder), `src/server/learning/learning-reports.ts`
(retained report snapshots), and
`src/server/learning/post-release-learning.ts` (RFC-035 supersession,
RFC-046 report builder, RFC-057 governed memory deltas). The
operational rule the inventory enforces is the one those modules
state in their own headers: learning signals are
advisory-never-authority — they change no gate outcome, no record,
and no other matter's state.

This inventory is also the COP metric dictionary's §D.1 entry in
document form: §D.1 defines no metric and no score of any kind; it
defines the seven protected objects below by the mechanism that
protects each, which is what this inventory records.

Every row is covered by at least one test in
`tests/unit/governed-learning-boundary.test.ts`. Each test states
which of the two proof forms it provides: a **failing write** (a
learning-path write attempt across the boundary is refused at
runtime) or **structural impossibility** (the learning-path code
contains no write path to the object at all, asserted over its
source). Where a mechanism is a database rule, the test asserts the
rule's presence in the migration of record.

## The seven protected objects

### 1. Authorization rules

- **Mechanism.** Authorization is decided by the release gate
  against the active policy version only
  (`src/server/domain/policies.ts`: `getActivePolicyAsync`; the gate
  itself in `core/gate-decision.js`). A policy version is a sealed,
  hash-bound record; activation is a separate append-only record, so
  the rules in force change only by creating and activating a new
  version through the policy path, never by editing one in place.
  The one learning-path mechanism that changes institutional memory,
  the RFC-057 memory delta, refuses a rule-of-decision change by
  name: a delta of type `policy_update` is refused with
  `RULE_OF_DECISION_OUT_OF_SCOPE`, because rules travel the policy
  and constitution lifecycles, not the learning lifecycle.
- **Boundary proof.** Failing write: a memory delta proposing a
  `policy_update` is refused. Structural impossibility: the
  learning-path sources contain no write statement against the
  policy or gate tables and import neither the gate nor the policy
  modules.

### 2. Evidence requirements

- **Mechanism.** What evidence a decision requires is stated in the
  governing policy version's definition (`core/policy.js`, validated
  by `validatePolicyDefinition`) and is therefore protected by the
  same sealed-version mechanism as object 1. On the learning side,
  two refusals keep learning from manufacturing the evidence it
  would need: a gate false-positive or false-negative signal may be
  emitted only from a recorded later outcome
  (`GATE_OUTCOME_NOT_RECORDED` otherwise), and a memory delta's
  evidence basis must resolve to signals that existed at proposal
  time (`EVIDENCE_DOES_NOT_RESOLVE`, `EVIDENCE_AFTER_PROPOSAL`).
- **Boundary proof.** Failing writes: a gate-outcome signal without
  a recorded outcome is refused; a memory delta citing a
  non-existent or post-dated evidence signal is refused. Structural
  impossibility: the signal collector's database access is
  read-only (SELECT only); the sole write in the learning surface
  is the report snapshot insert (object 5).

### 3. Institutional policies

- **Mechanism.** Policy versions are immutable at the database
  layer: `migrations/001_initial.sql` installs
  `policy_versions_no_update` and `policy_versions_no_delete`
  triggers ("policy versions are immutable"), and
  `policy_activations_no_update` makes activations append-only.
  Above the database, versions are sealed records whose integrity
  is verified before activation
  (`activatePolicyVersionAsync` refuses a version that fails its
  integrity check). Institutional policy therefore changes only as
  a new, attributable version plus an activation record.
- **Boundary proof.** Structural impossibility: the migration
  triggers are asserted present in the migration of record, and
  the learning-path sources contain no reference that writes to
  `policy_versions` or `policy_activations` (their only write
  target anywhere is `learning_reports`).

### 4. Release conditions

- **Mechanism.** The conditions a release must satisfy — required
  approvals, approver and executor roles, consent, and redaction
  requirements — are fields of the active policy definition
  (`core/policy.js`: `requiredApprovals`, `approverRoles`,
  `executorRoles`, `consent`, `redaction`), evaluated by the gate
  and recorded as append-only `gate_evaluations`
  (`gate_evaluations_no_update` trigger). The learning report
  builder is a pure function from aggregate cells to a report whose
  only operative content is a recommended action addressed to a
  process owner; it executes none of them.
- **Boundary proof.** Structural impossibility: the learning-path
  sources import neither `core/policy.js` nor `core/gate-decision.js`
  and contain no write against `gate_evaluations`. Failing write:
  none exists to attempt — that absence is the finding, and the
  structural test is the proof form the specification assigns to
  it.

### 5. Verification requirements

- **Mechanism.** Verification requirements live with the standalone
  verifiers (`verifier/`, `core/verify-core.js`) and the source
  manifest (`core/source-manifest.js`), outside the learning
  surface entirely. Within the learning surface, a retained report
  snapshot is hash-verified on every read: `learning-reports.ts`
  recomputes the report's content hash and throws
  `LEARNING_REPORT_INTEGRITY` on any mismatch, and the snapshot
  store has no update or delete path (a correction is a superseding
  snapshot for the same period).
- **Boundary proof.** Failing write: a tampered report fails
  `verifyReportContentHash`. Structural impossibility: the
  learning-path sources contain no UPDATE or DELETE statement of
  any kind, and no import of the verifier or source-manifest
  modules.

### 6. Historical decisions

- **Mechanism.** Historical records are append-only at the database
  layer (`gate_evaluations`, `approvals`, `ledger_records`, and
  `events` all carry no-update triggers in
  `migrations/001_initial.sql`) and, in the RFC-035 layer, finalized
  artefacts are deeply frozen at finalization. There is no
  in-place edit operation: `attemptInPlaceEdit` refuses outright
  (`IN_PLACE_EDIT_REFUSED`), and a correction is a new artefact
  linked by supersession that leaves the superseded artefact
  byte-for-byte intact. A supersession that would change a
  decision-bearing field is refused as not a correction
  (`DECISION_CHANGE_NOT_A_CORRECTION`).
- **Boundary proof.** Failing writes: an in-place edit attempt is
  refused; a direct assignment to a finalized artefact throws; a
  supersession changing a decision-bearing key is refused; after a
  legitimate supersession the original artefact is byte-for-byte
  unchanged and still verifies.

### 7. Access permissions

- **Mechanism.** Route permissions are a frozen constant in code
  (`src/server/auth/permissions.ts`: `ROLE_PERMISSIONS` is
  `Object.freeze`d), so they change only through a reviewed code
  change, never at runtime and never from a learning path. The
  learning permissions are deliberately narrow: `learning.read` and
  `learning.manage` are distinct permissions, only the `admin` role
  holds `learning.manage`, and neither learning permission confers
  `users.manage` or `policies.manage`, which are the permissions
  that administer accounts and policies.
- **Boundary proof.** Failing write: an attempted runtime mutation
  of `ROLE_PERMISSIONS` does not take effect (the map is frozen).
  Structural/behavioural: `permissionsFor` shows no non-admin role
  holds `learning.manage`, and the learning-path sources contain
  no write against user or role tables.

## Findings

No protected object was found without a mechanism. Two objects —
evidence requirements (object 2) and release conditions (object 4)
— are protected primarily by structural impossibility rather than
by a runtime refusal on the learning path itself; the suite covers
them by explicit test, as the slice specification requires, and
this inventory records that as their proof form rather than
presenting it as an architectural assertion.

## Limitations

- This inventory proves the boundary for the learning-path code
  that exists at the commit named above. Later slices that add
  learning-path code (in particular II-8 and II-9, separate lanes)
  must extend the inventory and the boundary suite when they land;
  this document does not cover code that does not yet exist.
- The structural tests assert over the learning modules' source as
  committed. They do not constrain code outside the learning
  surface, which is governed by its own mechanisms and tests.
- Database triggers are asserted from the SQLite migration of
  record (`migrations/001_initial.sql`); the PostgreSQL migration
  set carries the equivalent append-only discipline through its own
  migrations and grants, which are covered by the PostgreSQL test
  suites rather than by this suite.
- Merged to the repository is not live: nothing in this inventory
  claims a deployed status for the boundary suite until a
  republish and live verification have taken place.
