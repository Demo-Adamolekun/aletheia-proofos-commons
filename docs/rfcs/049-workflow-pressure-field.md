# RFC-049 — Workflow Pressure Field & Flow Checks


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a case manager asking: where is this case stuck, and is anything about to move that should not move yet? This document proposes a simple pressure model. For each key part of a case — intake, contradictions, the release boundary — four pressures are measured from the case's own numbers: how much contradiction is open, how many approvals are missing, how much private-detail work is outstanding, and how close deadlines are. Published weights combine them into indices with plain operational meanings: how much pressure a part is under, how slowly it is moving, and how unsettled it is. Three checks follow: nothing that must stay sealed is moving, the case as a whole is not too unsettled, and work is still progressing. The weights are policy choices written down in advance, not physics, and the indices advise people — they decide nothing. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, case managers and the advisory planner would use it to decide where attention goes next.

### Summary

This proposes a pressure model for a case: each key object gets four measured pressures — contradiction, missing approvals, redaction drag, deadline — combined by published weights into indices for how stuck or unsettled the work is, with three checks for unsafe movement. The weights are policy, not physics, and the indices advise only.

### Source concept

The tenth body of ChessmanOS material — **Aletheia AI Liaise** — borrows computational fluid dynamics as a governance metaphor and, unusually for a metaphor, ships it as arithmetic (`flow-field.ts`, `workflow-flow-field.ts`). Each workflow object becomes a **cell** of a named kind (intake, source, timeline, claim, evidence, contradiction, draft, review, redaction, approval, release, audit) carrying four measured inputs in [0,1] — contradiction pressure, approval scarcity, redaction drag, deadline pressure — from which three indices are computed by fixed weights: **pressure** (0.35·contradiction + 0.25·approval + 0.25·redaction + 0.15·deadline), **viscosity** (0.4·approval + 0.35·redaction + 0.25 if the cell is boundary-locked), and **velocity** (1 − 0.6·viscosity − 0.3·contradiction − 0.1 if the cell requires conservation). **Turbulence** is likewise a formula, not a mood: 0.35·|contradiction − approval| + 0.25·deadline + 0.2·redaction + 0.2 if boundary-locked. Field aggregates are means over cells, plus a **boundary violation risk** (the mean velocity of locked cells moving faster than 0.5), and three checks: **conservation** (every conservation-required release cell is boundary-locked), **stability** (mean turbulence < 0.75), **convergence** (mean velocity > 0.15, or total pressure < 0.4). This RFC adopts the arithmetic and the checks, with the weights and thresholds as configuration. It does not adopt the physics: there is no fluid, no solver, and no physical unit anywhere in this proposal, and the CFD vocabulary survives only as field names whose entire meaning is the formulas above.

### Problem

The series records a matter's state precisely (RFC-023), its contents (RFC-032), and its formation (RFC-048), but it has no recorded, recomputable way to express **where work is stuck and whether anything is moving unsafely** — the two questions that decide where human attention goes next. Today those judgements are formed from queue impressions: a matter "feels blocked", a release "feels rushed". The failure mode that matters most is invisible in the current record: material approaching a boundary it must not cross — a release-shaped object in motion while its approvals or redactions are outstanding — looks, in a state machine, exactly like healthy progress. A pressure model over the matter's own counts makes both judgements checkable: stuckness becomes a recomputation, and unsafe movement becomes a named check with a stated rule, instead of a feeling a reviewer may or may not have in time. Per RFC-031's novelty test, this RFC's target is a **capability improvement**: a derived diagnostic layer whose every number can be recomputed from the chain by both verifiers.

### Proposal

Adopt the **workflow pressure field** as a derived advisory artefact over a matter.

- **Cells and inputs.** A field is computed over a defined cell set: one cell per workflow object of the enumerated kinds, derived from the chain (never caller-selected). Each cell carries four inputs in [0,1], each computed by a stated derivation from recorded counts — contradiction pressure from open contradictions over the cell's objects, approval scarcity from missing required approvals, redaction drag from outstanding redaction work — and **deadline pressure derived from recorded due dates and the current time** where due dates exist. (The source's reference service stipulates deadline pressure as per-cell constants — 0.35, 0.25, 0.4. A stipulated deadline is not a measurement; where a matter carries no due dates, deadline pressure is recorded as *stipulated* with its source named, under RFC-026's claims discipline, never presented as measured.)
- **Indices.** Pressure, viscosity, velocity, and turbulence are computed per cell by the formulas in the Source concept, clamped to [0,1] and rounded to four decimal places. The weights are **signed, versioned configuration** (RFC-015 discipline), cited by every field record; the source's weights are the recorded starting configuration, and any change requires calibration evidence under an RFC-009 pre-registered plan, registered as a claim under RFC-026.
- **Field aggregates and checks.** The field record carries the per-cell values, the means (total pressure, mean velocity, mean viscosity, turbulent energy), the boundary violation risk, and the three checks — conservation, stability, convergence — each computed by the stated rule, each pass/fail, none averaged away. A check that passes vacuously (conservation, when no conservation-required release cells exist) is recorded as passing *vacuously*, so an empty field cannot masquerade as a checked one.
- **Consumption.** The field is an input to the advisory layer: RFC-050's quality governance consumes its turbulent energy, conservation result, and boundary risk as named inputs, and RFC-051's posture consumes its stability check. Consoles may render it under RFC-018's verify-before-dependence.
- **The field authorises nothing.** No check in this RFC is a gate condition. A stable, converged, conserving field says the work is moving calmly; it does not say the work is right, and the release gate evaluates the record exactly as it would if the field had never been computed.

### Data model / schema

```jsonc
// WorkflowFlowField — signed chain event; a derived advisory artefact
{
  "type": "workflow_flow_field",
  "flowFieldId": "wff_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "cells": [
    {
      "cellId": "cell_<uuid>",
      "kind": "release",             // intake | source | timeline | claim |
                                     // evidence | contradiction | draft |
                                     // review | redaction | approval |
                                     // release | audit
      "objectId": "string",
      "inputs": {
        "contradictionPressure": 0.0,  // each in [0,1], derivation cited
        "approvalScarcity": 0.0,
        "redactionDrag": 0.0,
        "deadlinePressure": 0.0,
        "deadlinePressureBasis": "measured"  // measured | stipulated
      },
      "pressure": 0.0,               // 0.35 CP + 0.25 AS + 0.25 RD + 0.15 DP
      "velocity": 0.0,               // 1 − 0.6 viscosity − 0.3 CP
                                     //   − 0.1 if conservationRequired
      "viscosity": 0.0,              // 0.4 AS + 0.35 RD + 0.25 if boundaryLocked
      "turbulence": 0.0,             // 0.35 |CP − AS| + 0.25 DP + 0.2 RD
                                     //   + 0.2 if boundaryLocked
      "boundaryLocked": true,
      "conservationRequired": true
    }
  ],
  "totalPressure": 0.0,              // means over cells
  "meanVelocity": 0.0,
  "meanViscosity": 0.0,
  "turbulentEnergy": 0.0,
  "boundaryViolationRisk": 0.0,      // mean velocity of locked cells
                                     // moving faster than 0.5, else 0
  "conservationCheckPassed": true,
  "conservationVacuous": false,      // true when no conservation-required
                                     // release cells existed to check
  "stabilityCheckPassed": true,      // turbulentEnergy < threshold (0.75)
  "convergenceCheckPassed": true,    // meanVelocity > 0.15 or
                                     // totalPressure < 0.4
  "weightsConfigRef": "string",      // signed configuration: weights + thresholds
  "advisoryOnly": true,              // literal; any other value is non-conformant
  "fieldHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}
```

Invariants:

- Every index recomputes from the cell inputs and the cited weights configuration, identically in both verifiers; rounding is part of the canonical form (four decimal places, as the source computes).
- The cell set is a deterministic function of the matter's chain at the computation position: the same chain yields the same cells, so a field computed over a caller-curated subset is non-conformant by construction.
- `boundaryLocked` and `conservationRequired` are read from the underlying objects' recorded states (a release object under an unmet approval is locked), never set by the field computation itself.
- An empty cell set yields zero means and a vacuously passing conservation check, recorded as vacuous; stability and convergence are then computed on the zeros by the same rules, not special-cased.

### Gate & Proof Spine integration

- The gate consumes none of this: pressure, turbulence, and the three checks are advisory diagnostics, and no profile may cite them as release conditions. The one hard relationship runs the other way — the field *reads* gate-relevant state (missing approvals, outstanding redactions, lock states) and reports it; it never writes it.
- Field records are Ed25519-signed chain events committed to the RFC 9162 Merkle log, so a reviewer can ask not only "is this matter stuck now?" but "was it stuck, and moving unsafely, when that advice was given?" — the field at the advice's chain position is the one its RFC-050 quality record cites.
- RFC-013 replay recomputes fields at historical positions under the weights configuration cited at the time; a weights change therefore never rewrites history, it only dates it.

### API sketch

```
GET    /api/v1/matters/{matterId}/flow-field           -> 200 WorkflowFlowField (derived
                                                            at current chain position)
GET    /api/v1/matters/{matterId}/flow-field/history   -> 200 [WorkflowFlowField] at
                                                            recorded chain positions
POST   /api/v1/matters/{matterId}/flow-field/verify    -> 200 Recomputation report
                                                            (cells, indices, checks)
```

### Security & threat considerations

- **Dilution by splitting:** dividing one troubled object into many calm ones to lower the means. Mitigation: the cell set is derived from the chain by kind, and the checks that matter most are not means — conservation is universal (every required release cell), and boundary risk is computed over locked cells only, so calm neighbours cannot dilute a moving locked cell out of the record; its velocity still appears in the risk mean's numerator set, named by cell.
- **Weight retuning to calm:** weights adjusted until a chronic backlog reads as low pressure. Mitigation: weights are signed configuration, cited per field; historical fields keep the weights they were computed under, so a retune shows up as a discontinuity in the series, not a calmer past.
- **Deadline fabrication:** due dates entered or moved to raise or lower deadline pressure. Mitigation: due dates are chain artefacts with their own provenance; deadline pressure derived from them inherits their audit trail, and stipulated pressure is labelled stipulated.
- **Metaphor leakage:** "turbulence" read by outsiders as a physical or scientific measurement of the institution. Mitigation: the term's only permitted meaning in any surface is the formula in this RFC (RFC-026 claims discipline); exports under RFC-036 do not carry field indices at all.

### Tests & conformance

- Evidence v2 conformance vectors: a hand-computed cell set (indices and checks worked out from the published formulas, agreeing to four decimal places in both verifiers); a locked release cell with velocity above 0.5 (boundary risk non-zero, cell named); a conservation-required release cell unlocked (conservation check fails); an empty matter (zero means, conservation recorded vacuous).
- Adversarial tests: a field computed over a subset of the chain's cells (recomputation diverges; rejected); weights altered without a configuration event (hash chain broken; rejected); a deadline pressure marked `measured` with no due date in the chain (rejected).
- Property test: for randomised cell inputs, both verifiers' recomputed indices match the record exactly, and the three checks are pure functions of the recorded aggregates.

### Rollout

1. Field computation runs in observation mode behind the feature flag on pilot matters (RFC-019): fields recorded, checks displayed to reviewers, no consumer depends on them; calibration data gathered under an RFC-009 plan comparing field signals against reviewer stuckness judgements.
2. RFC-050 consumption enabled: the field becomes a cited input to simulation quality evaluation.
3. Weights and thresholds reviewed against the calibration evidence; any change ships as a new configuration version with the evaluation cited — or the starting weights stand, with the absence of evidence recorded.

### Non-goals

- No fluid dynamics: no solver, no mesh, no physical quantities, no claim that workflow behaves like a fluid. The model's defence is that its arithmetic is published, recomputable, and calibrated against reviewer judgement — or it is withdrawn.
- No people metrics: cells are workflow objects, never staff. A high-turbulence cell says something about a matter's contradictions, approvals, redactions, and deadlines; it says nothing about any person's performance, and portfolio renderings follow RFC-030's patterns-not-people rule.
- No gate wiring: the checks are not pre-gate conditions, and making them so requires a new RFC, not a profile change.

### Open questions

- Deadline pressure needs a real derivation: from due date distance, from deadline miss history, or both — and what should the value be for matter types with no deadlines at all (zero, or stipulated)?
- Are means the right aggregates, or should the field report maxima alongside (a single critical cell can matter more than a calm average)?
- What calibration result would justify promoting any check from advisory display to a workflow-routing input, and who signs that promotion?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
