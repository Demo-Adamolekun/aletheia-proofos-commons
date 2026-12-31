# CN-REG (40A) — Permanent Regression Suite: The Twelve-Case Reference Matrix

Position 40A per CANONICAL_QUEUE.md §3.

## 1. One suite, not two

The Golden Scenario's Engineering Validation mode — a
deterministic integration test over the Pacific Crest pack:
intake → detection → deliberation → blocked attempt asserting
DENY with named checks → corrective records → authorization →
execution → export → both verifiers pass → tamper fails →
learning proposals filed, none enacted — is designated a
permanent regression test in its own specification, with its
assertion set versioned against its feasibility audit. The
twelve cases below are **the coverage matrix that suite and its
successors must collectively satisfy** — not a second suite built
beside it.

## 2. The matrix

| # | Case | Covered by | State |
|---|---|---|---|
| 1 | Valid authorization | Golden Scenario corrective arc → PERMIT → Governed Execution execution | Specified in the Golden Scenario suite. **Implemented 2026-12-27** (see §5) |
| 2 | Invalid authorization | The blocked attempt (ACTION BLOCKED, named unmet conditions) | Specified. **Implemented 2026-12-27** (see §5) |
| 3 | Missing evidence | Golden Scenario §4.5 fixtures (completeness assessment; gate-input route per that specification) | Specified. **Implemented 2026-12-27** (see §5): consent as a gate input (preview DENY naming CONSENT_MISSING) + the readiness completeness assessment; the §4.5 dedicated gate-input route remains GS-family work |
| 4 | Policy conflict | Golden Scenario §4.4 (conflicting versions surfaced; controlling-version rule) | Specified. **Implemented 2026-12-27** (see §5) via the policy-authoring conflict queue: a material conflict surfaces and blocks proposal until disposed on the record |
| 5 | Expired delegation | Golden Scenario §4.1 — asserted at the level the machinery enforces (GS-1 partial; full assertion when the Constitution Engine completion lands; the suite's history records which reasons were asserted from which version) | Partial, by design, with the growth path recorded. **Implemented 2026-12-27 at that level** (see §5): an expired reviewer-access delegation is refused, recorded, and writes no receipt |
| 6 | Independent review | Golden Scenario §4.3 + II-6 contestability fixtures | Specified; fixtures ride the II-6 build. **Implemented 2026-12-27 at the level the machinery enforces** (see §5): self-approval and self-review refused by name for a dual-role proposer; the gate names the missing independent approval |
| 7 | Failed execution | Governed Execution refusal/failed-state fixtures (dispatch of a non-authorized order; connector failure recorded, never shown as completed) | Specified. **Implemented 2026-12-27** (see §5) |
| 8 | Successful verification | Export → both standalone verifiers pass (CI fixtures against test keys; live arm per VERIFICATION_INTEROPERABILITY.md) | Specified; live arm's gate met, run staged. **Implemented 2026-12-27** (see §5; full parity is CN-VER's run) |
| 9 | Historical reconstruction | RL-3's eight-fixture acceptance run, folded in as suite cases | Rides the RL family. **Implemented 2026-12-27 at graph-version level** (see §5): past-moment read returns the version then in effect, lineage intact |
| 10 | Decision reversal | Remediation RM3 fixtures (reversal as a Governed Execution workflow; historical record intact) | Rides RM3 (22W). **Implemented 2026-12-27 at the level the machinery enforces** (see §5): reversal recorded as a Governed Execution outcome, reported never confirmed, original record intact; RM3's dedicated workflow deepens the case when it lands |
| 11 | Corrective action | AOCA finding → Resolution Book → obligation chain | **Blocked on the obligation object** — the chain's final link does not exist until OB-1 (22Y) lands; the case is recorded as uncovered until then, not silently dropped |
| 12 | Institutional reporting | Executive report generated from records only — an assertion with no record behind it fails the test | **Blocked on stage 16** — no single executive report artefact exists yet (ARCHITECTURE.md §6); recorded as uncovered until the dashboard/evaluation-report items land |

## 3. Rules

- Successful **and** unsuccessful transitions are tested; the
  suite's centre of gravity is the refusals.
- **Skipped tests are reported separately from passing tests** in
  every run record, with the reason for each skip.
- The suite joins the release gate — a release that breaks it
  does not ship.
- The standing per-build rule (full suite against pristine main,
  no test weakened, any new failure stops the push) is the suite's
  floor, not its ceiling.
- The matrix grows at GS-2 and at the Constitution Engine
  completion, per the Golden Scenario specification's versioned
  assertion set; growth is recorded in this document's table, with
  the version that asserted each case first.

## 4. Status of this increment

This document lands the matrix as the suite's coverage contract,
with cases 5, 11, and 12 recorded at their true state — partial
or blocked, with the blocking item named. **The suite-completion
build itself (fixtures and test code for the cases not yet
implemented) requires processing the tree** and is staged with its
own approval text in the consolidation run record. Nothing in this
document claims a case is tested that is not.

## 5. The fixture build — executed 2026-12-27 (CN-REG completion)

The build landed the same day, under the project owner's
approval for the consolidation clone, as
`tests/integration/regression-matrix.test.ts` — one suite file
whose tests are named by case, so a run record reads as the
matrix. The Golden Scenario suite itself (GS-1) is a separate
family's build and was not on this tree; the cases below are
implemented against the machinery that exists here, at the
level that machinery enforces, and will fold into the Golden
Scenario suite as its cases when that suite lands — the matrix
remains one coverage contract, not two suites (§1).

Local execution record: with PostgreSQL available, **6 tests
passed, 2 skipped, 0 failed**; without it, 5 passed and 3
skipped (the PostgreSQL test plus cases 11 and 12), each skip
carrying its reason in the run record, per §3's rule.

- **Cases 1, 2, 8** (PostgreSQL test): the blocked attempt on a
  draft is a DENY naming ACTION_NOT_SUBMITTED, persisted as
  signed evidence (case 2); the full human workflow PERMITs and
  delivers (case 1); the delivered matter's export passes both
  standalone verifiers (case 8).
- **Case 3**: two arms — the readiness completeness assessment
  names consent as the blocker for a third-party release with
  no consent on file (runs everywhere), and the gate preview
  DENYs naming CONSENT_MISSING (PostgreSQL arm). The Golden
  Scenario §4.5 dedicated gate-input route remains GS-family
  work, as its specification records.
- **Case 4**: a policy draft carrying contradictory requirements
  surfaces a material conflict in the policy-authoring queue;
  proposal is blocked (POLICY_CONFLICTS_UNRESOLVED) until the
  conflict is disposed on the record, after which it opens.
- **Case 5**: at the level the machinery enforces, as the
  matrix's own partial-by-design note prescribes — a reviewer
  access grant works inside its window; after expiry the same
  access is refused, recorded as GRANT_EXPIRED, and writes no
  receipt.
- **Case 6**: a dual-role proposer (caseworker + reviewer,
  created through the two-person pending-change flow) is refused
  self-approval (SELF_APPROVAL_NOT_PERMITTED) and self-review
  (SELF_REVIEW_NOT_PERMITTED) by name, and the gate names
  APPROVAL_MISSING until an independent approval exists. The
  II-6 contestability fixtures deepen this case when they land.
- **Case 7**: dispatch of a non-authorized Governed Execution
  order is refused on the record (EXECUTION_NOT_AUTHORIZED,
  RFC-080 refusal record, no state change); a connector failure
  is recorded as failed with its error code and no receipt —
  never as completed.
- **Case 9**: at graph-version level — a node superseded by a
  new version reads, as of a moment between the versions, as
  the version then in effect; the lineage is intact on the
  record. RL-3's eight-fixture acceptance run folds in when the
  RL family lands it.
- **Case 10**: at the level the machinery enforces — the
  reversal is recorded as a Governed Execution outcome
  (confirmation: reported, never confirmed), and the original
  execution's receipt and version history are verified intact
  afterwards. RM3's (22W) dedicated reversal workflow deepens
  this case when it lands.
- **Cases 11 and 12** remain **blocked**, exactly as §2
  records: case 11 on OB-1 (22Y) — the obligation object does
  not exist yet; case 12 on stage 16 — no single executive
  report artefact exists yet. In the suite they are tests that
  skip with the blocker named in the skip reason: recorded as
  uncovered, not dropped, and never counted as passes.
