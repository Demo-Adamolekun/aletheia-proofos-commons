# RFC-048 — Proof Formation Signals & Phase Derivation


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine asking, about a case that is still being put together: how far along is it, really? Not whether the folder has every required document — a different question — but whether the case has taken shape: enough source material gathered, a timeline formed, the disagreements visible, the approvals and private-detail checks still outstanding. This document proposes a small set of measured signals worked out from the case's own counts, and a stage — a phase — derived from those signals by fixed rules, together with the next step that follows from the phase. It is a measuring instrument for the advisory planner and for reviewers, nothing more: it is not a completeness check, it is never read by the approval gate, and a good phase says nothing about whether the case is right. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, caseworkers and reviewers wanting an honest "how formed is this case" view would use it.

### Summary

This proposes a derived formation view of a case: a small set of measured signals — how much source material exists, how many contradictions are open, which approvals and redactions are outstanding — and a phase worked out from them by fixed rules, with the next step named. It advises only; it is not a completeness check and decides nothing.

### Source concept

The tenth body of ChessmanOS material — **Aletheia AI Liaise** — computes what it calls **proof morphology** (`morphogenesis.ts`, `proof-morphology.ts`) from a matter's counts. Four **signals** are emitted, each a count divided by a fixed normalising constant: source density (sources ÷ 20), contradiction gradient (open contradictions ÷ 10), approval gradient (missing approvals ÷ 5), and redaction boundary (pending redactions ÷ 10), each with a stated rationale; two further quantities (timeline formation, evidence coverage) feed the phase rule without being emitted as signals. A **phase** is then derived by a fixed precedence of thresholds over eight named states, from `undifferentiated_intake` to `proof_object_ready`, with a named next step per phase, an organising centre (the timeline axis, once one exists), boundary objects (consent scope, redaction, release gate), and instability objects where the contradiction gradient is non-zero. The whole state is hashed, with `advisoryOnly: true` fixed. This RFC adopts the derivation — counts in, signals and phase out, by published rules — and not the biology: "morphogenesis" is the source's name for a counting derivation, and no claim about emergence, growth, or living systems is made or needed. One honesty note, recorded here and in the index: the source's phase enum names an eighth state, `proof_object_blocked`, that its own derivation **never emits**; this RFC reserves that value without a rule (see Proposal).

### Problem

The series can already say two precise things about a matter: what its working packet contains and lacks (RFC-032's binder completeness, derived against a requirements list), and where it sits in the kernel loop (RFC-023's state machine). Neither answers the question a reviewer or the advisory planner actually asks early in a matter's life: **how formed is this case?** A matter can be binder-complete and still shapeless — every required artefact present, but contradictions unmapped and the timeline unbuilt — and it can be well-formed while a late document is still missing. Today that judgement is formed by inspection and carried in people's heads, so it is invisible to the record, inconsistent between reviewers, and unavailable to the advisory layer, which consequently gives the same kind of advice to a shapeless intake as to a nearly-ready case. Per RFC-031's novelty test, this RFC's target is a **coherence improvement**: one derived, recomputable formation view, computed from counts the chain already holds, that the planner and reviewers can cite instead of impressions.

### Proposal

Adopt **formation signals and a derived phase** as an advisory view over a matter.

- **Signals.** Four signals are computed from chain counts, each a ratio clamped to [0,1]: **source density** (source materials ÷ 20), **contradiction gradient** (open contradictions ÷ 10), **approval gradient** (missing required approvals ÷ 5), **redaction boundary** (pending redactions ÷ 10). Each signal names the objects it was computed over and carries a stated rationale. The normalising constants are **signed, versioned configuration** (RFC-015 discipline) — starting points from the source, recorded as such, changeable only by recorded amendment and only with calibration evidence under an RFC-009 plan.
- **Phase derivation.** The phase is a deterministic function of the signals, the timeline and evidence counts, and the gate state, evaluated in this precedence: `proof_object_ready` when the release gate has passed for the matter's current record heads; else `release_shape_stabilizing` when the approval gradient or the redaction boundary exceeds 0.2; else `contradiction_boundaries_visible` when the contradiction gradient exceeds 0.2; else `timeline_axis_formed` when timeline formation (events ÷ 15) and evidence coverage (evidence nodes ÷ claims) both exceed 0.4; else `source_patterning` when source density exceeds 0.1; else `undifferentiated_intake`. Each phase names its **next step** (the source's per-phase instruction, e.g. at `contradiction_boundaries_visible`: route contradiction boundaries to human disposition). The derivation is recomputable by both offline verifiers from the same chain position (RFC-015, RFC-018).
- **The reserved state.** `proof_object_blocked` is a reserved enum value with **no derivation rule in this RFC**: the source names it and never emits it. A formation record claiming it is non-conformant until a future amendment defines the rule that emits it. Reserving the name prevents a later, quieter redefinition.
- **The formation record.** Each derivation emits a signed chain event: the signals with their inputs, the phase, the organising centre (the timeline axis once timeline events exist, otherwise the intake shell), the boundary objects (consent scope, redaction, release gate — cited, not evaluated), the instability objects (the contradiction field, when its gradient is non-zero), the next step, and a canonical hash. It carries `advisoryOnly` as a fixed true value.
- **The phase authorises nothing and gates nothing.** The gate never reads the phase. The binder (RFC-032) never reads the phase. The phase is advice about shape, offered to the planner (as an input to RFC-051's posture) and to humans; a matter at `proof_object_ready` has merely the *shape* of readiness — the gate decides readiness itself, on the record, exactly as elsewhere.

### Data model / schema

```jsonc
// ProofFormationState — signed chain event; a derived advisory view
{
  "type": "proof_formation_state",
  "formationStateId": "pfs_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "phase": "contradiction_boundaries_visible",
  // undifferentiated_intake | source_patterning | timeline_axis_formed |
  // contradiction_boundaries_visible | review_channels_separated |
  // release_shape_stabilizing | proof_object_ready |
  // proof_object_blocked (RESERVED — no derivation rule in this RFC)
  "signals": [
    {
      "signalId": "signal_<uuid>",
      "signalType": "contradiction_gradient",
      // source_density | contradiction_gradient | approval_gradient |
      // redaction_boundary
      "objectIds": ["string"],       // the counted objects, by reference
      "magnitude": 0.3,              // count / normalising constant, clamped [0,1]
      "normalisingConstant": 10,     // from the cited signal configuration
      "spatialRegion": "claim_evidence_boundary", // the matter region the
                                     // signal describes (a label, defined in
                                     // the Proposal's terms, not a place)
      "temporalWindow": "current_snapshot",
      "rationale": "string"          // stated, never empty
    }
  ],
  "organizingCenterObjectIds": ["string"],
  "boundaryObjectIds": ["string"],
  "instabilityObjectIds": ["string"],
  "nextDifferentiationStep": "string", // the named next step for the phase
  "signalConfigRef": "string",       // signed configuration: constants + thresholds
  "advisoryOnly": true,              // literal; any other value is non-conformant
  "formationHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}
```

Invariants:

- Signals and phase recompute identically from the same chain position and the cited signal configuration, in both verifiers; a formation record that disagrees with recomputation is a display or derivation defect, never a state change (RFC-018).
- The phase rule's precedence is total and exclusive: exactly one phase is derivable from any input set, and the derivation names the rule branch that fired.
- `review_channels_separated` (named in the source's enum) is derivable only as specified by amendment to this RFC; in this version the precedence above is the whole rule, and any phase value outside the six derivable states plus the reserved state is non-conformant. *(See Open questions — the source enum carries this state without a rule, the same defect as the reserved state, and it is recorded rather than silently dropped.)*
- A formation record cites counts, not contents: it contains no claim text, no source material, and no personal data — only references and ratios.

### Gate & Proof Spine integration

- The gate does not consume formation state: no release, export, or closure condition anywhere in this series may cite a phase or a signal as satisfying it. This is a schema-level exclusion, stated so a future profile cannot quietly wire the advisory view into authorisation.
- Formation records are Ed25519-signed chain events committed to the RFC 9162 Merkle log, so the formation history of a matter — how its shape evolved — is reconstructable and auditable like any other record.
- RFC-018 read models may render formation state for consoles under verify-before-dependence; RFC-051's synthesis posture consumes the phase as one of its four cited inputs.
- Where formation signals are reported outside the matter (portfolio views under RFC-030), they are reported as the signals and counts they are — never as a grade of the staff or clients involved.

### API sketch

```
GET    /api/v1/matters/{matterId}/formation            -> 200 ProofFormationState (derived
                                                            at current chain position)
GET    /api/v1/matters/{matterId}/formation/history    -> 200 [ProofFormationState] at
                                                            recorded chain positions
POST   /api/v1/matters/{matterId}/formation/verify     -> 200 Recomputation report
                                                            (signals + phase vs. record)
```

There is deliberately no endpoint that sets a phase or a signal: formation is derived, and a writable phase would be an assertion channel this artefact exists to eliminate.

### Security & threat considerations

- **Count gaming:** splitting or merging source objects to move a ratio (twenty trivial sources to fake density). Mitigation: signals cite the counted objects by reference, so the basis of every ratio is inspectable; density is a shape signal, not a reward, and nothing of value is granted at any phase — the incentive to game it is correspondingly small, and visible when attempted.
- **Phase laundering:** presenting `release_shape_stabilizing` as near-approval in outward material. Mitigation: phase names are the controlled vocabulary; RFC-026's claims discipline governs their use in any external surface, and RFC-036's listing vocabulary does not include phases.
- **Threshold drift:** normalising constants retuned until every matter looks formed. Mitigation: constants and thresholds are signed configuration cited by every formation record; a retune is a visible, versioned act with calibration evidence required under RFC-009.
- **False precision:** ratios to four decimal places implying measurement where there is counting. Mitigation: signals are reported with their counts (numerator and constant) wherever they are displayed, so the arithmetic is never hidden behind the ratio.

### Tests & conformance

- Evidence v2 conformance vectors: a matter at each derivable phase, with the signal inputs and the rule branch that fired recorded (both verifiers derive the same phase); a matter on a threshold boundary (gradient exactly 0.2 — the precedence's strict inequality decides, identically in both verifiers); a formation record claiming `proof_object_blocked` (non-conformant, rejected).
- Adversarial tests: a phase asserted without its signals (rejected); signals whose cited objects do not recompute to the stated magnitudes (rejected); a formation record carrying claim text in a rationale field beyond the stated-purpose limit (schema review item — rationales are short stated reasons, and content-bearing fields do not exist in the schema).
- Property test: for randomised matter chains, phase derivation is a total function — every input set yields exactly one of the six derivable phases.

### Rollout

1. Derivation runs in observation mode behind the feature flag: formation records computed and exported, phases shown to reviewers alongside (never instead of) binder state, with divergences between phase and reviewer judgement logged.
2. RFC-051 posture consumption enabled: the phase becomes one cited input to the advisory synthesis verdict.
3. Any proposal to let formation state influence workflow routing (as opposed to advice) requires its own amendment, citing the observation evidence — this RFC does not pre-authorise it.

### Non-goals

- Not a completeness check: RFC-032's binder answers "what is missing against the requirements list"; formation answers "how shaped is what exists". Neither substitutes for the other, and a complete binder with an early phase (or the reverse) is a normal, reportable state.
- Not a lifecycle: RFC-023's loop stages and RFC-032's binder lifecycle remain the operative state machines. The phase is a derived view over the same chain, and where it appears to conflict with them, they govern.
- No emergence or biology claims: the derivation is counting and thresholds. The source's vocabulary is retained only where it names a computed thing (signal, phase, organising centre), each with the operational definition given here.

### Open questions

- The source enum's `review_channels_separated` state has no derivation rule in the source or in this RFC: should a rule be defined (plausibly, when review and redaction channels first carry separate receipts), or should the value be struck from the enum in a future amendment?
- Are the normalising constants per matter type, or global? Deadline-bearing matter types may need different density scales; the configuration model allows either, and pilot evidence should decide.
- Should evidence coverage and timeline formation be promoted to emitted signals (they already feed the phase rule), so that every input to the phase is itself a citable signal?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
