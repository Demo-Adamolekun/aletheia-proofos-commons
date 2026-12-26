# RFC-019 — Pilot Deployment & Phase-Gate Protocol


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a clinic starts a trial of new software and, a month later, says it is working well. Without a record of how things were before, no one can check that claim. This document sets a five-stage way to run such a trial. First, record how the clinic works now. Next, connect the data sources and check they work. Then watch and suggest only, for a set period. Only after that may small, planned tests be tried. Finally, review what was expected against what happened and record a clear yes or no to growing the trial. This is a proposal on paper, not something the software does today. It cannot approve or authorise anything by itself; people must still sign each important decision. If it were built, clinic staff, trial managers, and reviewers checking the evidence would use it, and the clinics taking part would be affected.

### Summary

This sets a five-step plan for running a pilot, shortened from thirteen steps in the source. Nothing is switched on until a starting record is made. New abilities are added in a set order. Each move to the next stage needs signed written evidence, so claims that a pilot is going well can be checked. Parts of the source were missing, mainly steps three to six. That gap is noted, not filled in.

### Source concept

The Santa Barbara Legal Clinic's proprietary ChessmanOS **SBLC Co-Pilot Deployment** document (the fourth body of source material): a thirteen-phase program for operationalising the co-pilot framework in real institutional pilots — institutional mapping and baselining, telemetry (recorded signals sent in from systems and people) and sensor integration, dynamic observation, output consolidation, a live telemetry dashboard, a controlled pilot deployment protocol, continuous adaptation, a dynamic execution framework, live pilot deployment, and finally multi-institutional synthesis. **Note on the source as received:** the document arrived truncated — Phases 3 through 6 are largely missing, and only fragments of the transition into Phase 7 survive. This RFC is drafted from the phases that are present (1, 2, and 7–13, plus the fragments); the gap is recorded here and in the series README rather than reconstructed.

### Problem

The transformation directive for this project names three founding institutional pilot partners as its primary objective, and several RFCs assume a pilot context exists (RFC-005 forecasts, RFC-009 pre-registered plans, RFC-012 commits). But no RFC defines how a pilot is actually run: how an institution is baselined before anything is switched on, what order capabilities are introduced in, what evidence a phase transition requires, or what stops a pilot from drifting from observation into unreviewed intervention because momentum says so. The source document has the opposite problem: thirteen phases with no gates between them, phases that assume autonomous execution (addressed by RFC-021), and no rule that a baseline must exist before an intervention is judged against it. Without a deployment protocol, each pilot invents its own procedure, results cannot be compared across institutions, and "the pilot is going well" becomes an assertion instead of a packet-backed claim.

### Proposal

Adopt a five-phase **Pilot Deployment & Phase-Gate Protocol** that compresses the source's thirteen phases into gated stages. The source's later machinery (dashboards, continuous adaptation, execution frameworks) is not a phase here: it is capability introduced inside these phases under RFC-020, RFC-021, and RFC-018.

- **Phase A — Baseline.** Institutional mapping: structure, roles, decision chains. Structural, cultural, and procedural baselines are recorded, and KPI, clause, and behaviour baselines are written as RFC-014 graph nodes (Case, Clause, Behavior Event, Metric Snapshot) **before any intervention exists**. A pilot with no baseline packet set cannot leave Phase A.
- **Phase B — Instrumentation.** Telemetry connectors are registered as System Connector nodes under RFC-020, scopes and data-minimisation rules are recorded, and Integration Health baselines are established. No behavioural conclusions are drawn in this phase; it proves the plumbing, not the institution.
- **Phase C — Shadow Operation.** The system observes, computes, and recommends only — autonomy level L0–L1 under RFC-021 — for a minimum observation window fixed in the phase's pre-registered criteria. Shadow Flags, Risk Entropy Buckets, and advisory ResolutionPath drafts may accumulate; nothing executes.
- **Phase D — Controlled Intervention.** Smallest lawful tests run under RFC-001 (paths), RFC-009 (pre-registered plans), RFC-016 (shadow review), and RFC-012 (signed human Commits). Each intervention is scoped, time-boxed, and reversible or explicitly recorded as not reversible before it is committed.
- **Phase E — Evaluation & Scaling Decision.** A forecast-vs-realized review under RFC-005 over the pilot's interventions, closed by an explicit **go / no-go decision recorded as a signed decision packet**. Scaling to additional departments or institutions requires that packet; enthusiasm, elapsed time, and sunk cost are not scaling criteria.

Hard rules, binding on every pilot:

- **Every phase transition is a state change** and must cite Proof Packets under RFC-014's packet-binding rule. A transition with no packet behind it did not happen.
- **Phase entry and exit criteria are pre-registered in RFC-009 before the phase begins** and cannot be edited retroactively; changing a criterion starts a new plan version and the change is visible in the record.
- **Shadow Operation may not be skipped**, shortened below its pre-registered minimum window, or run concurrently with intervention in the same scope.
- **This protocol authorises nothing itself.** Phase transitions are recorded by packets; the interventions inside Phase D are authorised, as always, by the server-decides gate and a human Commit — never by the protocol, a phase, or a schedule.

This protocol is the operating procedure for the Santa Barbara Legal Clinic's founding-pilot objective: the three founding pilots, when they exist, run under it identically so their Phase E reviews are comparable.

### Data model / schema

```jsonc
// Pilot phase record — one per phase per pilot scope; transitions are packets
{
  "pilot_id": "PILOT_001",
  "tenant_id": "TEN_001",
  "scope": "string",                    // department / institution unit in scope
  "phase": "baseline",                  // baseline | instrumentation | shadow |
                                        // intervention | evaluation
  "plan_ref": "PAP_...",                // RFC-009 pre-analysis plan version fixing
                                        // this phase's entry/exit criteria
  "entered_at": "RFC3339",
  "entry_packet": "PKT_...",            // packet recording the transition in
  "exit_packet": "PKT_... | null",      // packet recording the transition out
  "baseline_packets": ["PKT_..."],      // Phase A only: baseline node set
  "autonomy_ceiling": "L1",             // RFC-021 level permitted in this phase
  "decision": null                      // Phase E only:
                                        // { "outcome": "go | no_go",
                                        //   "decision_packet": "PKT_...",
                                        //   "review_ref": "RFC-005 matrix id" }
}
```

Invariants:

- Phases advance strictly in order A → E within a scope; a scope's phase record chain is append-only.
- A phase record cannot be created unless its `plan_ref` resolves to an RFC-009 plan version registered before `entered_at`.
- Phase C's duration must meet or exceed the minimum observation window in its plan version; the check is arithmetic over packet timestamps, performed by the verifiers, not by attestation.
- A Phase E record with `decision.outcome = "go"` is the only artefact that permits opening a new scope's Phase A under the same pilot.

### Gate & Proof Spine integration

- Phase transitions are Ed25519-signed (Ed25519 is a digital signature method that lets others check who signed) chain events; entry and exit packets are ordinary Proof Packets, anchored in the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show) and timestamped via RFC 3161 CMS/X.509 where the transition time matters (Phase C window checks depend on it).
- Baseline nodes are RFC-014 graph objects whose creating packets are the Phase A baseline set; RFC-005's forecast-vs-realized comparisons in Phase E read baselines only from that set, never from later edits (supersessions are visible, per RFC-014 lineage).
- Phase D interventions are not a new execution path: they are RFC-001 ResolutionPaths committed under RFC-012 and released by the existing server-decides gate. The protocol sequences them; the gate still decides each one.
- The Phase E decision packet is a decision-type packet under the existing packet format, so the offline JavaScript and Python verifiers can confirm that a claimed "go" was actually signed and what review it cites.

### API sketch

```
POST   /api/v1/pilots                            -> 201 Pilot (opens Phase A)
GET    /api/v1/pilots/{pilotId}                  -> 200 Pilot + current phase records
POST   /api/v1/pilots/{pilotId}/transition       -> 201 Phase record (validates plan_ref,
                                                     prior phase exit, packet citations)
GET    /api/v1/pilots/{pilotId}/phases           -> 200 [Phase record] (append-only chain)
POST   /api/v1/pilots/{pilotId}/decision         -> 201 Phase E decision packet
                                                     (go | no_go, cites RFC-005 review)
```

### Security & threat considerations

- **Baseline shopping:** intervening first and recording a "baseline" afterwards so deltas flatter the pilot. Mitigation: Phase A exit requires baseline packets whose timestamps precede any Phase D packet in the scope, and Phase E reads only that set.
- **Retroactive criteria edits:** quietly loosening exit criteria a phase failed to meet. Mitigation: criteria live in RFC-009 plan versions; a new version is visible, timestamped, and the phase record names the version it was judged under.
- **Phase skipping under deadline pressure:** jumping from instrumentation to intervention. Mitigation: the transition endpoint validates the full prior chain, including the Phase C minimum window; there is no administrative override in the protocol — an exception would itself be a signed decision packet naming who took it, which is deliberately embarrassing to produce.
- **Scope creep presented as scaling:** adding departments mid-pilot without a decision. Mitigation: a new scope requires either its own phase chain or a Phase E "go" packet; intervention packets citing a scope with no chain are rejected at the gate.
- **Pilot theatre:** phases advanced on narrative reports rather than packets. Mitigation: every claim in a Phase E review must resolve to packets the verifiers can check; unverifiable claims are excluded from the review by rule, not by reviewer discretion.

### Tests & conformance

- Evidence v2 conformance vectors (test cases that check a system follows the rules in this document): a transition attempted without a pre-registered `plan_ref` (must be rejected); a Phase C → D transition inside the minimum window (must be rejected); a Phase E "go" citing a non-existent RFC-005 review (must be rejected); a scaling attempt opening a new scope with no Phase E decision packet (must be rejected).
- Replay test: given a fixture pilot's packet chain, both offline verifiers independently reconstruct the phase chain and agree on current phase and on whether each transition was valid at the time it occurred.
- Baseline integrity test: a baseline node superseded after Phase D begins does not change the baseline set a Phase E review reads; the supersession appears in lineage instead.

### Rollout

1. Protocol published; pilot and phase record types added to the conformance suite.
2. First pilot (when one exists) runs Phases A–C only; the transition validation is exercised end-to-end before any Phase D intervention is permitted.
3. Phase D opens per-pilot only after that pilot's Phase C exit packet exists; Phase E procedure is rehearsed on the first pilot's data before any second pilot starts.

### Non-goals

- No pilot recruitment, partner selection, or commercial terms are specified here; this is an operating protocol, not a business development plan, and it asserts nothing about any institution's willingness to participate.
- No autonomous phase advancement: phases never transition on timers, scores, or model judgement (see RFC-021).
- The source's Phases 3–6 are not reconstructed here. If the missing material surfaces and contains criteria that belong in this protocol, it enters as an amendment with its own review, not as a silent edit.

### Open questions

- What minimum observation window should Phase C default to when a plan does not specify one — a fixed floor, or a function of baseline event volume?
- Should a "no-go" Phase E decision impose a cooling-off period before the same scope may re-enter Phase A?
- Does a multi-department institution run one phase chain per department, or one chain with per-department scopes — and which makes Phase E reviews more comparable?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
