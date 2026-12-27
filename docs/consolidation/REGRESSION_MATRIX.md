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
| 1 | Valid authorization | Golden Scenario corrective arc → PERMIT → Governed Execution execution | Specified in the Golden Scenario suite |
| 2 | Invalid authorization | The blocked attempt (ACTION BLOCKED, named unmet conditions) | Specified |
| 3 | Missing evidence | Golden Scenario §4.5 fixtures (completeness assessment; gate-input route per that specification) | Specified |
| 4 | Policy conflict | Golden Scenario §4.4 (conflicting versions surfaced; controlling-version rule) | Specified |
| 5 | Expired delegation | Golden Scenario §4.1 — asserted at the level the machinery enforces (GS-1 partial; full assertion when the Constitution Engine completion lands; the suite's history records which reasons were asserted from which version) | Partial, by design, with the growth path recorded |
| 6 | Independent review | Golden Scenario §4.3 + II-6 contestability fixtures | Specified; fixtures ride the II-6 build |
| 7 | Failed execution | Governed Execution refusal/failed-state fixtures (dispatch of a non-authorized order; connector failure recorded, never shown as completed) | Specified |
| 8 | Successful verification | Export → both standalone verifiers pass (CI fixtures against test keys; live arm per VERIFICATION_INTEROPERABILITY.md) | Specified; live arm's gate met, run staged |
| 9 | Historical reconstruction | RL-3's eight-fixture acceptance run, folded in as suite cases | Rides the RL family |
| 10 | Decision reversal | Remediation RM3 fixtures (reversal as a Governed Execution workflow; historical record intact) | Rides RM3 (22W) |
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
