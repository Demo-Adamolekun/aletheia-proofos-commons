# RFC-056 — Matter Risk Mode: Heightened-Scrutiny State & Stabilisation


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Most of the time, a case moves at a normal pace with normal checks. But sometimes a case goes wrong in a visible way: contradictions pile up, a key source falls apart, people start disagreeing about who is even allowed to approve things. In most systems nothing changes — the same routine process keeps running at the same speed, just with worse material. This document proposes that a case can enter a heightened-scrutiny mode: a declared state, entered for recorded reasons, in which routine automation pauses, releases stop, extra witnessing is required, and the case stays there until a person checks that things have stabilised and formally returns it to normal. Entering the mode is not an accusation and leaving it is not a formality — both are decisions on the record, and the signals that suggested entering it are written down where they can later be judged right or wrong. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers, supervisors, and anyone responsible for a case in trouble would use it.

### Summary

This proposes a heightened-scrutiny mode for a case: a declared state, entered for recorded reasons when measured trouble signals accumulate — contradictions surging, sources failing, authority in dispute. In the mode, routine automation pauses, releases stop, and extra witnessing is required. The case leaves only when a person verifies stabilisation, on the record.

### Source concept

The eleventh body of material — the **InfraR&D Cloud / Source Schema** canon — devotes its fifth engine, the **Matter Risk Mode Controller**, to the observation that most systems "keep optimizing when they should stop": a controller state per matter (`currentMode: chronos | kairos`) with active watchdogs, contradiction surges, and uncertainty spikes, and effects stated plainly — `automationPaused`, `higherOrderWitnessRequired`, release blocked until stabilisation, and a `returnToChronosAllowed` flag that must be earned by a stabilisation check. The names are the source's (ordinary time versus the critical moment) and are not adopted; the mechanism is. Three disciplines are imposed in adoption. First, entry signals must be *measured* — counts and states of existing series objects (RFC-006 flags, RFC-007 propagation, RFC-020 ingestion, RFC-042 factors) over stated windows — never a model's sense that things feel turbulent; where the source says "uncertainty spike", this RFC requires the spike to be a named, countable condition. Second, mode is a property of the *matter and its record*, never of a person: no individual is placed in a mode, and the mode's extra witnessing is a property of the case's state. Third, exit is asymmetric with entry: signals may *propose* entry, but only a recorded human stabilisation judgement exits — a mode that clears itself when the counters dip would oscillate exactly when stability is in question.

### Problem

The series has the parts of this and not the whole. RFC-021 ladders how much autonomy an agent may exercise and when it must escalate; RFC-042 adds friction when approvals look rubber-stamped; RFC-006 tracks individual risk flags with half-lives; RFC-054's capabilities re-check standing conditions at presentation. What none of them provides is a *matter-level state* that composes trouble into a posture: a case can accumulate an open critical contradiction, a collapsed source, two disputed approvals, and a failing connector simultaneously, and every mechanism still sees only its own slice — the gate blocks this release, a flag decays on schedule, an escalation fires — while the institution's actual situation ("this matter is in trouble; slow everything down and add eyes") has nowhere to live. In practice that posture exists anyway, as corridor knowledge: the case everyone knows not to rush. Corridor knowledge is unauditable, arrives late, and leaves with whoever held it. A declared mode makes the posture a record: when it began, on what evidence, what it changed, and who judged it over.

### Proposal

Specify **Matter Risk Mode**: a signed, per-matter state — `routine` or `heightened` — with measured entry signals, defined effects, and a human-judged stabilisation exit.

- **Entry signals (measured, closed set).** A profile names thresholds over existing objects, for example: open critical contradictions at or above a count (RFC-007); anchor verification failures or source supersessions affecting release-bound facts within a window (RFC-052); a release capability refusal on authority grounds (RFC-054); supervision verdicts of *insufficient* on recent approvals (RFC-040); connector or ingestion failure states for the matter's sources (RFC-020). When a threshold is crossed, the system records a *mode proposal* citing the signal values; entry itself is either automatic for the profile's most severe signals or a supervisor's recorded act for the rest — the profile states which, per signal, in advance.
- **Effects while heightened.** Per the matter's mode policy: advisory automation for the matter pauses (no new advisory work product is generated; work already queued is visibly held, not silently dropped); release-class acts are blocked (the RFC-002 gate records the mode as a failing condition; RFC-054 capabilities for the matter cannot be presented); approvals on the matter require an additional witness attestation (RFC-034) from outside the matter's usual reviewer set; and capability maximum lifetimes (RFC-054) shorten per policy. Effects are a closed list — a profile cannot invent new ones, so "heightened" means the same kind of thing everywhere.
- **Stabilisation and exit.** Exit requires a recorded stabilisation review: a named person examines the entry signals' current values, the dispositions of the objects that triggered entry (contradictions resolved or accepted as ambiguity on the record, sources re-anchored or withdrawn, authority disputes settled), and records a judgement that the matter is stable, with reasons. Exit is never automatic and never purely counter-based: signals may all have cleared and the reviewer may still keep the mode, with the reason recorded; conversely a reviewer may exit with a signal still warm, accepting the risk explicitly — that acceptance is part of their RFC-039 supervision record.
- **Mode history is permanent.** Entries, proposals not acted on, effects applied, and exits are chain records. A matter's mode history is visible wherever its state is shown; a matter that has never been heightened and one that has been heightened four times present differently, and should.
- **The mode authorises nothing.** Heightened mode only restricts and slows; it grants no power to anyone, and routine mode is not a permission — every act in either mode still requires its usual authority, gate, and capability. The mode is a posture of the record, evaluated by the mechanisms that hold power.

### Data model / schema

```jsonc
// MatterRiskMode — current state + the entry that set it
{
  "type": "matter_risk_mode",
  "modeRecordId": "mode_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "mode": "heightened",            // routine | heightened
  "enteredAt": "string",
  "entryBasis": {
    "kind": "signal_threshold",    // signal_threshold | supervisor_act
    "signals": [
      { "signalType": "open_critical_contradictions",
        "observedValue": 3, "threshold": 2,
        "windowStart": "string", "windowEnd": "string" }
    ],
    "enteredByActorId": "actor_<uuid>"  // or the profile rule, by ref
  },
  "modePolicyRef": { "profileId": "profile_<uuid>", "version": 0 },
  "packetId": "packet_<uuid>"
}
// StabilisationReview — the only way out
{
  "type": "stabilisation_review",
  "modeRecordId": "mode_<uuid>",
  "reviewerActorId": "actor_<uuid>",
  "signalValuesAtReview": [ { "signalType": "string",
                              "observedValue": 0 } ],
  "dispositions": ["string"],      // what became of each triggering object
  "judgement": "stable",           // stable | not_stable
  "reasons": "string",
  "acceptedResidualRisk": ["string"],
  "reviewedAt": "string"
}
```

Invariants:

- A matter has exactly one current mode record; transitions are new records, never edits, and the full sequence is the mode history.
- Entry signal values are copied into the entry record at entry time (not referenced live), so the basis can be judged later against what was actually observed.
- No exit exists without a stabilisation review whose `judgement` is `stable`; a review judging `not_stable` is recorded and the mode continues — a failed exit attempt is evidence, not an error.
- Mode effects apply from the entry record's time; acts completed before entry are unaffected, and acts attempted under a mistaken belief about the mode resolve against the record, not the belief.

### Gate & Proof Spine integration

- RFC-002's gate reads the mode as a standing condition for release-class evaluations: heightened mode fails the condition with the mode record cited, so a blocked release explains itself in the vocabulary of the case's state rather than as an unexplained refusal.
- RFC-054 capabilities check mode at presentation (their standing-conditions re-check): a capability granted in routine mode does not present in heightened mode for acts the mode policy blocks.
- RFC-034 witnessing supplies the additional attestation the mode requires; RFC-040 verdicts and RFC-042 factors are among the entry-signal sources, with their weights and thresholds registered under RFC-026 — the mode's thresholds are claims about when trouble is real, and are revisable only on evidence like any registered claim.
- RFC-046 aggregates mode history at cohort level (entries per period, time-to-stabilisation distributions) as process evidence: a tenant whose matters enter heightened mode constantly has a process finding, stated about the process under that RFC's non-attribution rules.

### API sketch

```
GET    /api/v1/matters/{matterId}/risk-mode        -> 200 Current mode record
                                                          + full mode history
POST   /api/v1/matters/{matterId}/risk-mode/proposals
                                                   -> 201 Mode proposal recorded
                                                          (system, on signal
                                                          threshold crossing)
POST   /api/v1/matters/{matterId}/risk-mode/enter  -> 201 Entered (supervisor
                                                          act, or profile
                                                          automatic entry)
POST   /api/v1/matters/{matterId}/risk-mode/stabilisation-reviews
                                                   -> 201 Stabilisation review;
                                                          exit iff judged stable
```

### Security & threat considerations

- **Mode as punishment or leverage:** entering a rival team's matter into heightened mode to slow it down. Mitigation: entry bases are signal values copied from records or a named supervisor's signed act; a baseless entry is visible as such, and mode-entry patterns are RFC-046 cohort evidence.
- **Threshold gaming:** keeping a matter just under entry thresholds by resolving-and-reopening objects. Mitigation: signals are computed over windows, not instants, and dispositions (including accepted-as-ambiguity resolutions) are part of the stabilisation record — the pattern is visible in the history the mode itself keeps.
- **Mode fatigue:** matters parked in heightened mode until the mode means nothing. Mitigation: mode age is displayed with the state; profiles may require periodic re-review of long-heightened matters, and time-in-mode distributions are reported under RFC-046.
- **Automation-pause side effects:** held advisory work silently expiring or being forgotten. Mitigation: held work is enumerated in the matter's state throughout the mode, and the stabilisation review must disposition it — resume, discard, or redo — as part of exit.

### Tests & conformance

- Entry vectors: signal sets at, above, and below thresholds producing proposals exactly at the crossings; an automatic-entry profile entering on its named signals and no others.
- Effect vectors: in heightened mode — a release evaluation failing on the mode condition with citation; a capability presentation refused; an approval without the additional witness rejected; advisory generation held and enumerated.
- Exit vectors: exit attempted without a stabilisation review (refused); a `not_stable` review leaving the mode in force and recorded; a `stable` review with a still-warm signal exiting only with the residual risk explicitly accepted.
- History vectors: a matter's full mode sequence reconstructable from the chain, with entry bases showing the values as observed at entry, unchanged by later signal movement.

### Rollout

1. Mode proposals recorded in pilot scopes without effects: the system says "this matter would enter heightened mode, on these signals", and supervisors judge whether it should have — the calibration evidence for thresholds.
2. Effects enabled per profile, beginning with the release block and the witness requirement; automation pause last, since it is the effect with the widest blast radius on ordinary work.
3. Thresholds revised under RFC-026's discipline on the step-1 record (proposals that were wrong in either direction), before any profile makes entry automatic for its severe signals.

### Non-goals

- The mode is not a judgement on any person: it names no culprit, implies no misconduct, and must never be presented as a disciplinary signal; it is a statement about a matter's record state. Uses of mode history in personnel contexts are non-conformant.
- The mode does not create an emergency authority: nobody gains powers in heightened mode that they lacked in routine mode; if anything, the mode only ever subtracts speed and adds witnesses.
- No cross-matter or tenant-wide mode is defined here; a systemic incident posture for a whole tenant is an operations matter for RFC-019's pilot governance, not a multiplication of this state.

### Open questions

- Which signals belong in the series' recommended default set, and at what thresholds — the source offers the categories but no numbers the series can adopt without pilot evidence?
- Should entry for the most severe signals be automatic by default, or is automatic entry itself the kind of automation this series should never default to?
- How long may a matter remain heightened before the mode requires escalation to a named institutional process (RFC-019 phase review), rather than another stabilisation review by the same circle?

### Implementation note (2026-12-02)

Implemented in the v23 build programme (package 5) as the `MatterRiskModeController` in `src/server/domain/matter-risk-mode.ts`, with append-only records in migrations `013_v23_matter_risk_mode.sql` (SQLite) and `016_v23_matter_risk_mode.sql` (PostgreSQL), and routes under `/api/matters/:matterId/risk-mode`. What landed: the signed per-matter mode record and its permanent history; mode proposals, which any actor — including an adviser — may record without changing the mode; entry by policy (every cited signal at or above its threshold, with at least one severe signal named in advance) or by a supervisor's recorded act; the canon Appendix C test 19 entry criterion (an adviser attempt to enter the mode directly fails, proven by test); exit only through a recorded stabilisation review, including the still-warm-signal rule (exit requires the residual risk to be accepted explicitly on the record); the closed effect list in deterministic form, with the advisory-automation pause wired into adviser generation and the release-block gate condition reported with the mode record cited. No computed risk score or index exists anywhere in the implementation: signals are recorded counts and states copied into the entry record at entry time. What remains: wiring the mode as a standing condition inside the release gate's snapshot and the offline verifiers (the gate condition is computed and reported today, but is not yet an input to gate evaluations or evidence packages), the additional-witness attestation requirement (Request for Comments 034) as an approval-time check, capability presentation checks (Request for Comments 054), and a console interface — the routes are application programming interface (API) only for now.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
