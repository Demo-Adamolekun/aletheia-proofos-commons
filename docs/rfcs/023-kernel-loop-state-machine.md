# RFC-023 — Kernel Loop State Machine & Event Contract


### Status

Proposal. Tier 1 — build next.

### In plain words

Take one case moving through a clinic. Staff gather facts, work out what the issues are, suggest a course of action, have it checked before anything is done, and only then act. Without a fixed order, someone could act before the check, or quietly undo work and leave no trace. This document gives each piece of work a set list of stages, in order, from first being seen through to being finished or being undone. A piece of work can move to the agreed stage only after the checking stage, and only when a person signs that decision. Undoing work is itself a recorded stage that says what was and was not undone. If a warning sign appears, the work freezes until a person decides what to do. This is a proposal on paper, not something the software does today. It cannot approve or authorise anything by itself. If built, it would affect caseworkers, reviewers, and anyone checking later that work followed the right order.

### Summary

This sets a fixed order of steps for each piece of work, through stages named Observed, Oriented, Path Proposed, Shadow Reviewed, Committed, Executing, Verifying, Canonized, or Rolled Back. Committed can be reached only after Shadow Reviewed, and only by a signed human decision. Going back is a recorded step with its own signed record, never a quiet undo, so order can be checked from records.

### Source concept

The fifth body of Santa Barbara Legal Clinic's proprietary ChessmanOS source material: the **"Self Driving Psyche" slide deck**, the **layered technical architecture (§2)**, and the **Parliamentary Cognitive Agents matrix (§3)**. Section 2.2 describes a "Phoenix Kernel" (the central part that moves each piece of work through its stages) orchestration layer — a state machine (a set list of stages with rules for moving between them) that drives each unit of work from Observe through Verify, with queues, timestamps, rollback rules, and per-loop state — and each of §2's five layers lists the events it emits (UserDecision, LoopStateChanged, ResolutionPathProposed, ProofPacketReady, PHIMaskApplied, TokenMinted, and others). This RFC formalises the loop lifecycle and the event contract, adopts the event names that fit the Proof Spine, and rejects the ones that do not. **Note on the source as received:** the paste truncated mid-§3.1, inside the Bamba Protocol entry of the agents matrix. Material after that point was not reviewed; the gap is recorded here and in the series README rather than reconstructed. The layering and event material in §2 arrived complete and is what this RFC is drafted from.

### Problem

Several RFCs assume a loop exists and moves in an orderly way: RFC-019's phases contain interventions, RFC-001's ResolutionPaths are proposed, committed, executed, and verified, RFC-016's shadow review happens *before* execution, RFC-021's escalation "freezes" something. But no RFC defines the loop as an object with states, legal transitions between them, or a rule for what may happen in each state. Without that, "the loop is in Verify" is a narrative claim, ordering guarantees (shadow review before execution, commit before either) are enforced by convention rather than by the record, and rollback — which the source mentions as a kernel responsibility — has no defined semantics: is a rolled-back loop deleted, reversed, or recorded? Each implementation would answer differently, and the offline verifiers would have nothing stable to check ordering against. The source's own event lists compound the problem: they mix proof-relevant events with token events (TokenCandidate, TokenMinted) that this series has excluded since RFC-008, with no schema, no versioning, and no rule about which events are authoritative.

### Proposal

Adopt a **Kernel Loop State Machine**: every OODA loop instance (a loop that observes, orients, decides, and acts — per Case, per the RFC-014 loop object) is a state machine with the following states:

- **OBSERVED** — inputs ingested and recorded; nothing proposed yet.
- **ORIENTED** — events mapped to clauses, claims, and failure modes; contradiction and flag state current.
- **PATH_PROPOSED** — one or more ResolutionPaths (RFC-001) drafted and recorded, none committed.
- **SHADOW_REVIEWED** — pre-execution shadow review (RFC-016) completed for the path proposed for commitment, with its advisory records attached.
- **COMMITTED** — a signed human Commit (RFC-012) has selected a path. Reachable **only** from SHADOW_REVIEWED, and only via that Commit.
- **EXECUTING** — the committed path is being carried out, within its RFC-021 autonomy envelope.
- **VERIFYING** — execution finished; forecast-vs-realized comparison (RFC-005) is being computed over the path's window.
- **CANONIZED** — Verify passed: realized deltas were compared against forecast, the gate accepted the outcome, and the result is written into the constitution/lineage as a permanent record. Reachable **only** from VERIFYING.
- **ROLLED_BACK** — a first-class terminal-for-this-attempt state, entered from EXECUTING or VERIFYING by its own signed packet recording what was undone, what could not be undone, and why. Rollback is a recorded transition, **never a silent undo and never a deletion**: the loop's prior states remain in the chain.
- **ESCALATED** — reachable from **any** non-terminal state on RFC-021 escalation triggers (risk entropy threshold, shadow-review escalation, verifier divergence, envelope precondition failure). Entering ESCALATED **freezes L2 execution** immediately; the loop leaves ESCALATED only by a recorded human decision (resume, reroute to PATH_PROPOSED, roll back, or close).
- **CLOSED** — terminal. Reached from CANONIZED, from ROLLED_BACK by a closing decision, or from ESCALATED by a decision to abandon.

Hard rules:

- **Every transition is a state change and cites a Proof Packet** under RFC-014's packet-binding rule. A transition with no packet did not happen, and a loop's current state is defined as the state named by its latest transition packet — nothing else.
- **The kernel authorises nothing itself.** The state machine sequences and records; commitment remains a human act under RFC-012 and release remains the server-decides gate's. A loop sitting in COMMITTED is a record of a decision, not a permission slip the kernel issued.
- **No skipping.** Transitions not listed above are invalid: PATH_PROPOSED cannot jump to EXECUTING, VERIFYING cannot be entered from COMMITTED, CANONIZED cannot be reached without a VERIFYING comparison. The verifiers reject chains containing unlisted transitions.

**Event contract.** All inter-component communication about loops uses a versioned event schema. The following event types are adopted from the source, with the meanings fixed here:

| Event | Emitted when |
|---|---|
| `UserDecision` | A human records a decision on a loop (accept, edit, reject a path; escalation resolution; closing decision) |
| `WitnessRegistered` | A witness attestation (a signed statement by a witness confirming something) is attached to a loop or packet |
| `LoopStateChanged` | A state transition occurs; carries from-state, to-state, and the transition packet reference |
| `ResolutionPathProposed` | A path enters the loop's path set (RFC-001) |
| `ResolutionPathCommitted` | The RFC-012 Commit selects a path |
| `LoopRolledBack` | The loop enters ROLLED_BACK |
| `MetricUpdated` | A Metric Snapshot is written for the loop's scope |
| `ProofPacketReady` | A packet completes signing and anchoring and is available for verification |
| `IngestionError` | A connector fails to ingest or normalise an input (RFC-020) |
| `PHIMaskApplied` | A masking/redaction action runs under the RFC-024 profile, per masking action |
| `ExternalSystemOutage` | A system-of-record adapter reports its source unavailable |
| `ScoreSharedWithPartner` | An aggregate snapshot is disclosed externally under RFC-025 |

**Explicitly rejected event types:** `TokenCandidate`, `TokenMinted`, and `TokenEligibility` appear in the source's §2.3 and §2.5 event lists. They are **not** part of this contract, consistent with RFC-008's non-goals. An event stream containing them is non-conformant (does not follow the rules in this document), and a conformance suite that encounters one must fail, not ignore it.

**Reference layering.** The source's five-layer model is recorded as the reference layering for implementations of this series: (1) Console / presentation, (2) Kernel & PCA orchestration, (3) Data & proof, (4) Integration, (5) Integrity rails. The binding constraint is not the layer names but the communication rule: **layers communicate through these events and through packets, not through shared mutable state.** A layer that reaches into another layer's store to change loop state has bypassed the state machine, and the resulting state is invalid by definition.

### Data model / schema

```jsonc
// Loop transition record — one per transition; the chain of these IS the loop state
{
  "loop_id": "LOOP_CASE_2025_001",
  "tenant_id": "TEN_001",
  "case_id": "CASE_2025_001",
  "from_state": "SHADOW_REVIEWED",     // null only for loop creation (to OBSERVED)
  "to_state": "COMMITTED",
  "transition_packet": "PKT_...",       // RFC-014 packet binding: required, never null
  "commit_ref": "PKT_... | null",       // required iff to_state == COMMITTED (RFC-012)
  "rollback": null,                     // required iff to_state == ROLLED_BACK:
                                        // { "undone": ["..."], "not_undone": ["..."],
                                        //   "reason": "string" }
  "escalation": null,                   // required iff to_state == ESCALATED:
                                        // { "trigger": "risk_entropy | shadow_review |
                                        //   verifier_divergence | envelope_failure",
                                        //   "trigger_ref": "PKT_..." }
  "schema_version": 1
}

// Kernel event envelope — every event in the contract uses this shape
{
  "event_id": "EVT_...",
  "event_type": "LoopStateChanged",     // one of the adopted types above
  "loop_id": "LOOP_CASE_2025_001 | null",
  "tenant_id": "TEN_001",
  "packet_ref": "PKT_...",              // the packet this event is anchored to
  "occurred_at": "RFC3339",
  "clock_source": "string",             // recorded, as in RFC-020 ingestion
  "schema_version": 1,
  "payload": { }                        // per-type fields, versioned with the contract
}
```

Invariants:

- A loop's transition chain is append-only and totally ordered by packet position in the signed chain; two transitions claiming the same from-state for one loop is a fork and a conformance failure.
- `LoopStateChanged` events and transition records are two views of the same fact: every transition emits exactly one such event, and every such event resolves to exactly one transition packet.
- Event schema versions are explicit; a consumer that does not understand a version must halt on that stream, not guess (see RFC-018's verify-before-dependence applied to event consumers).

### Gate & Proof Spine integration

- Transition records are Ed25519-signed (Ed25519 is a digital signature method that lets others check who signed) chain events with canonical JSON serialisation, anchored in the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); transition times that matter (escalation freezes, rollback windows) are timestamped via RFC 3161 CMS/X.509.
- The COMMITTED transition validates against the RFC-012 Commit packet it cites: the offline JavaScript and Python verifiers check that the commit exists, is signed by an authorised human, and selects the path the loop then executes. A COMMITTED record citing a missing or advisory-only record is invalid.
- The CANONIZED transition cites the RFC-005 comparison it rests on; verifiers recompute or check the comparison's packet references rather than trusting the transition's assertion.
- The ESCALATED freeze interacts with RFC-021 mechanically: while a loop's latest state is ESCALATED, the gate refuses L2 execution releases for that loop. The freeze is a gate rule over recorded state, not a kernel flag.
- Event types are added to the evidence v2 conformance suite, including negative vectors for the three rejected token event types.

### API sketch

```
GET    /api/v1/loops/{loopId}                    -> 200 Loop + current state (derived
                                                     from latest transition packet)
GET    /api/v1/loops/{loopId}/transitions        -> 200 [Transition record] (append-only)
POST   /api/v1/loops/{loopId}/transition         -> 201 Transition record (validates
                                                     from-state, packet citation,
                                                     commit_ref / rollback / escalation
                                                     requirements per target state)
GET    /api/v1/loops/{loopId}/events             -> 200 [Event] (schema-versioned stream)
POST   /api/v1/loops/{loopId}/escalate           -> 201 ESCALATED transition (records
                                                     trigger; freezes L2 at the gate)
```

### Security & threat considerations

- **State forgery by a lower layer:** a console or adapter writes loop state directly, skipping the kernel. Mitigation: state is *defined* as the latest transition packet in the signed chain; direct writes produce no packet and therefore no state, and read models (RFC-018) derive state only from the chain.
- **Commit laundering:** a loop is moved to COMMITTED citing an advisory record, a ranking (RFC-001/005 amendment), or a model output as if it were a Commit. Mitigation: the transition validates the cited packet's type and signer against RFC-012; rankings and advisories are different packet types and fail the check.
- **Silent rollback:** an operator reverses an executed change off-record to hide a failure. Mitigation: ROLLED_BACK requires its own packet enumerating what was and was not undone; a loop whose real-world effects changed with no corresponding transition is a discrepancy the Verify step and auditors can detect precisely because the chain claims EXECUTING or VERIFYING.
- **Escalation suppression:** triggers fire but the loop is kept out of ESCALATED to avoid the freeze. Mitigation: escalation triggers are computed from recorded state (RFC-020 entropy buckets, RFC-003 divergence records, RFC-016 records); a trigger record with no following ESCALATED transition is itself a conformance failure the verifiers flag.
- **Event injection:** a forged event stream persuades an external consumer a loop is CANONIZED. Mitigation: events carry packet references, and consumers must verify the packet (RFC-018) before depending on the event; an event whose packet does not verify is void.

### Tests & conformance

- Evidence v2 conformance vectors: each legal transition accepted; each unlisted transition rejected (PATH_PROPOSED → EXECUTING, COMMITTED → CANONIZED); COMMITTED without a valid RFC-012 commit reference rejected; CANONIZED without a cited RFC-005 comparison rejected; ROLLED_BACK without the rollback enumeration rejected.
- Negative vectors: an event stream containing `TokenMinted` (must fail conformance); a `LoopStateChanged` event with no matching transition packet (must fail); a forked transition chain (must fail).
- Replay test: both offline verifiers independently replay a fixture loop's transition chain and agree on current state, on the legality of every transition at the time it occurred, and on whether the loop was ever frozen.
- Freeze test: a loop in ESCALATED has an L2 release attempted against it; the gate refuses, and the refusal cites the ESCALATED transition packet.

### Rollout

1. State machine, transition record, and event envelope published; event types and negative vectors added to the conformance suite.
2. Loop state derivation switched to transition-chain replay in read models (RFC-018) behind a feature flag; discrepancies against any existing state field are logged as defects in the field, not in the chain.
3. Gate enforcement of the ESCALATED freeze enabled once RFC-021 escalation triggers are wired to produce their trigger records.

### Non-goals

- No token events, token eligibility, or token lifecycle of any kind — rejected here as in RFC-008, and their presence in a stream is a defect, not an extension.
- No autonomous transitions: the kernel never advances a loop on a timer, a score, or a model judgement. Every transition is caused by a recorded human decision, a gate outcome, or an RFC-021 trigger record — each itself a packet.
- The agents matrix (§3) is not specified here. Agent roles and stage custody are RFC-004's subject; this RFC defines the loop they act on, not the agents.
- Material after the source's truncation point (mid-§3.1) is not incorporated; if it surfaces, it enters by amendment with its own review.

### Open questions

- Should ESCALATED have a maximum dwell time after which the loop must be closed by default, or is indefinite freeze with a named owner acceptable?
- Is one loop per Case the right cardinality, or do complex Cases need sub-loops — and if so, do sub-loop transitions cite the parent loop's state?
- Should `WitnessRegistered` be a kernel event at all, or purely a packet-level fact that events merely reference?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
