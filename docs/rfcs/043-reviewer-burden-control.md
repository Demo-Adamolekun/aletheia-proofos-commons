# RFC-043 — Reviewer Burden Control


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine the system, trying to be careful, asks the reviewer fourteen questions before she may approve — on a day when the filing is due by five. She does what anyone would do: she starts clicking through. Carefulness that ignores workload destroys itself. This document proposes a budget: each kind of case sets a maximum number of questions that may be required before an approval, and when time pressure and question load collide, the system cuts the list to the single most valuable question instead of dropping the whole review or demanding all fourteen. Questions the rules truly require are never cut — the budget trims the optional ones, and every cut is written down, so nobody can use "burden" as a quiet way to switch supervision off. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers would feel it as shorter, sharper reviews, and supervisors would use it to keep carefulness sustainable.

### Summary

This proposes a question budget for approvals: each case type caps how many questions may be required before approval, and when deadline pressure and load collide, the list is cut to the single most valuable question. Truly required questions are never cut, every cut is recorded, and only optional questions are trimmed — so supervision stays sharp instead of being clicked through or switched off.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — includes, as the fourth object of its category kernel, a **Reviewer Burden Control**: "quality gates must not become bureaucratic sludge." It evaluates, for a matter and target, the required question count, the suggested question count, and a maximum allowed, against deadline pressure (a deadline within twelve hours) and low-confidence counts, producing a burden level (minimal, normal, heightened, excessive) and — at excessive — a single instruction: reduce the review gate to the highest-value question. Its policy profiles set the cap per deployment class (two questions in demo, three in pilot, four in regulated production) and state whether reduction under deadline is permitted in that class at all. This RFC adopts the mechanism as process design, with one series discipline added: the source reduces the *gate's questions*; this specification distinguishes questions a profile has made **required** (never reducible by burden control — reducing them is a policy amendment, not a runtime decision) from **suggested** questions (reducible, in a recorded priority order), because a runtime mechanism that can silently thin mandatory supervision is a bypass wearing a usability justification.

### Problem

Every other part of this round adds demands on reviewers: engagement questions (RFC-039), friction steps (RFC-042), disclosures and rationales. Demands accumulate monotonically — each control is reasonable, their sum is not — and the sum is paid by a person, at a desk, often against a deadline. The failure modes of an unbudgeted control stack are well known and both end at the same place: reviewers either abandon the system for channels it cannot see, or comply mechanically, producing exactly the rubber-stamp records RFC-042 exists to detect. Burden is therefore not a comfort feature; it is a load-bearing constraint on the supervision system's honesty. What is missing is a mechanism that treats reviewer attention as a finite, budgeted resource: a cap, a priority order, a pressure valve that reduces *optional* load under deadline while leaving required supervision intact — and a record of every reduction, so the valve cannot become the quiet off-switch for the whole apparatus. Per RFC-031's novelty test, this RFC declares itself a **sustainability measure**: its target is that the supervision controls remain performable by humans at real workload, indefinitely.

### Proposal

Specify **Reviewer Burden Control**: a per-approval evaluation that budgets the questions a review gate may put to a reviewer.

- **Question classes.** Every question a gate can pose is classed, by the profile that created it, as **required** (its answer is a completeness condition under RFC-040; burden control may never remove it) or **suggested** (derived from gaps or friction recommendations; burden control may defer it). The class is part of the question's definition, set when the profile is adopted — not chosen at runtime by the mechanism doing the reducing.
- **Caps and levels.** Each profile sets a maximum number of questions that may be *put* before an approval (required plus suggested combined). The evaluation compares required count, suggested count, and cap, together with recorded deadline pressure (a deadline within the profile's pressure window) and the count of low-confidence items, and assigns a burden level: minimal, normal, heightened, excessive.
- **Reduction.** At excessive, suggested questions are deferred in a recorded priority order — the profile ranks question types by value (a contradiction recheck outranks a rationale expansion, in the source's spirit) — until the put count is within cap, or one highest-value suggested question remains. Deferral is not deletion: deferred questions stay attached to the matter, surface at the next natural review point, and their deferral is a signed record entry naming the burden evaluation that caused it.
- **The floor.** If required questions alone exceed the cap, burden control does not reduce anything; it reports a **profile defect** — the profile demands more mandatory supervision than its own budget allows — which is an institutional finding for the profile's owners (and an RFC-046 signal), never a runtime licence to skip a required question.
- **Burden control authorises nothing.** It neither approves nor waives: it sequences and defers *suggested* prompts within a budget a profile set in advance. A deferred question is a recorded postponement, and a release that proceeds over deferred questions does so because the gate's policy — not this mechanism — allowed the release.

### Data model / schema

```jsonc
// ReviewerBurdenEvaluation — per approval, per gate instance
{
  "type": "reviewer_burden_evaluation",
  "evaluationId": "rbe_<uuid>",
  "matterId": "matter_<uuid>",
  "approvalRef": "string",
  "profileRef": "string",               // profile + version evaluated under
  "requiredQuestionCount": 0,           // class: required (never reducible)
  "suggestedQuestionCount": 0,          // class: suggested (deferrable)
  "maximumAllowedQuestions": 0,         // profile cap on questions put
  "deadlineWithinHours": null,          // recorded matter context, or null
  "lowConfidenceCount": 0,
  "burdenLevel": "normal",              // minimal | normal | heightened |
                                        // excessive
  "deferredQuestionRefs": ["string"],   // suggested questions deferred,
                                        // in the order deferred
  "profileDefect": false,               // true where required > cap
  "message": "string"                   // human-readable outcome, from a
                                        // closed message set
}
```

Invariants:

- No evaluation ever lists a required question in `deferredQuestionRefs`; an evaluation that does is non-conformant on its face.
- Deferral preserves the question and its derivation (RFC-039 gap reference); a deferred question that disappears from the matter's record is a conformance failure, not a cleanup.
- The evaluation is a pure function of the counts, the profile version, and the recorded deadline context (RFC-015): identical inputs, identical level and deferral order, in any implementation.
- Burden levels attach to a gate instance (a matter and approval), never to a reviewer; the schema has no reviewer field and defines no per-person workload aggregate (see Non-goals).

### Gate & Proof Spine integration

- Burden control sits between question generation (RFC-039 derivation, RFC-042 friction recommendations) and presentation: it decides which suggested questions are *put* at this gate instance. It does not alter what RFC-040 counts as complete — a deferred suggested question was never a completeness condition, and a required one is never deferred.
- Caps, pressure windows, and question-type priority orders are profile configuration under the series' signed, versioned configuration discipline; changing a cap is a recorded act (RFC-028 lifecycle where the profile is institutional rule), so burden cannot be loosened quietly at runtime.
- Profile-defect reports feed RFC-046's institutional learning signals as aggregate process findings (profiles whose required load exceeds their caps), and RFC-019 pilot reviews as phase evidence.
- Deadline context is read from the matter's recorded state (RFC-023), so the evaluation is replayable from the chain like every other evaluation in this round (RFC-045).

### API sketch

```
POST   /api/v1/matters/{matterId}/approvals/{approvalId}/burden-evaluation
                                                   -> 201 Evaluation over the current
                                                      question set for this gate
GET    /api/v1/matters/{matterId}/approvals/{approvalId}/burden-evaluation
                                                   -> 200 Latest evaluation + deferred
                                                      questions with their derivations
GET    /api/v1/profiles/{profileId}/burden-defects -> 200 Profile-defect reports for
                                                      the profile (required > cap)
```

### Security & threat considerations

- **Burden as bypass:** an operator (or a captured profile) invoking deadline pressure to strip review to nothing. Mitigation: reduction reaches suggested questions only; the required floor is unreachable by this mechanism; every deferral is a signed, inspectable record; and profiles may forbid deadline reduction entirely (the source's regulated profile does exactly this) — the mechanism implements the profile's choice, never its own.
- **Manufactured deadlines:** deadline pressure entered into the matter to trigger reduction. Mitigation: deadline context is a recorded matter fact with its own provenance; a pattern of convenient deadlines is an RFC-046 aggregate signal, visible at process level.
- **Priority-order manipulation:** ranking low-value questions above high-value ones so reduction keeps the theatre and drops the substance. Mitigation: the priority order is profile configuration, adopted and amended on the record; the deferral list names what was dropped, in order, so a bad order is auditable from any single evaluation.
- **Cap creep:** caps raised whenever they bind, until the budget is meaningless. Mitigation: cap changes are versioned configuration events; RFC-046 can report cap-change frequency per profile as a process signal.

### Tests & conformance

- Evaluation vectors: fixed count/cap/deadline combinations yielding each burden level, including the source's boundary cases (suggested above cap; deadline within the window with more than two suggested) — identical results across implementations.
- Floor vectors: a question set whose required count exceeds the cap produces a profile defect and zero deferrals; an evaluation deferring a required question is rejected as non-conformant.
- Deferral vectors: at excessive, deferral follows the profile's priority order exactly, deferred questions remain on the matter with derivations intact, and each deferral cites its burden evaluation.
- Replay vectors: an evaluation recomputed from the recorded matter context (RFC-045) reproduces level and deferral order bit-for-bit.

### Rollout

1. Measurement only: burden evaluations are computed and logged in a pilot scope while question generation runs unbudgeted, establishing real distributions of counts, caps, and deadline collisions.
2. Advisory display: reviewers and supervisors see the burden level and the deferral the mechanism *would* apply; profiles set initial caps and priority orders from the measured distributions.
3. Active budgeting: deferral takes effect for suggested questions in pilot profiles; regulated profiles adopt only with their own recorded decision, and may disable deadline reduction while keeping caps and defect reporting.

### Non-goals

- Burden control never reduces, waives, or reclassifies a required question, a required approval, or any gate condition. It is not a waiver mechanism and must not be cited as one.
- No per-reviewer workload tracking, capacity scoring, or throughput measurement is defined. Burden is a property of a gate instance and a profile, not of a person's pace; the same prohibition as RFC-042's applies.
- The mechanism does not decide what the "highest-value question" is in the abstract: value orderings are profile judgements, adopted on the record per domain — this RFC specifies that an ordering must exist and bind, not what it contains.

### Open questions

- Should deferred suggested questions carry an expiry (surfacing as warnings if still deferred at finalization), or is attachment to the next review point sufficient?
- How should caps interact across simultaneous matters — is burden purely per-approval, or does a reviewer facing five excessive gates in one day present a process fact the system should surface (in aggregate, under RFC-046) without tracking the person?
- What priority order do the existing profiles (RFC-017, RFC-024) actually imply among question types? The source's single instruction ("highest value") needs a per-profile answer before activation.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
