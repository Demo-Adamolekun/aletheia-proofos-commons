# RFC-107 — Processing Pass Records as Explanation Projections

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 32 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S32 (2026-12-04). Extends the event log with a coarser, explanation-oriented grain. **Projection discipline (shared with RFC-092):** pass records are projections of the event chain, derived and reconcilable — if a build cannot keep them reconcilable, this RFC does not build. It is not a second bookkeeping system.

### In plain words

"What happened to this matter, stage by stage?" — source binding, claim extraction, contradiction detection, graph construction, redaction, gate evaluation, manifest, receipt, replay. Each stage emits one uniform result: what went in (hash), what came out (hash), what it produced, what it warned about, and where it blocked. The "why" views read from this chain instead of re-deriving it.

### Summary

A uniform pass-result record per deterministic processing stage, with input/output hashes, source and emitted object ids, warnings, blocked reasons, and status — derived from and reconcilable with the event chain.

### Problem

- Stage-level explanation today requires reading raw events across subsystems; console "why" queries (and RFC-106's explorer) need a stage grain to read from.
- The failure mode to avoid is double bookkeeping: a pass record that can disagree with the events it summarizes.

### Proposal

- **Pass record** as sketched below, emitted by each deterministic stage as it completes or blocks.
- **Reconciliation:** a conformance check recomputes pass records from the event chain; divergence fails the check (and, in CI, the build).

### Data model / schema

```jsonc
{
  "passResultId": "pass_<uuid>",
  "matterId": "matter_<uuid>",
  "passName": "source_binding | claim_extraction | contradiction_detection | graph_construction | redaction | gate_evaluation | manifest | receipt | replay", // closed set
  "inputHash": "sha256:<hex>",
  "outputHash": "sha256:<hex>",
  "sourceObjectIds": ["record_<uuid>"],
  "emittedObjectIds": ["record_<uuid>"],
  "warnings": ["string"],
  "blockedReasons": ["string"],
  "status": "completed | blocked | failed"
}
```

### Invariants and fail-closed behaviour

- Pass records are derived from and reconcilable with the event chain; divergence is a defect.
- A pass that emits a proof object must reference the same hashes the verifiers recompute; a mismatch is a defect, not a display issue.
- A blocked pass halts its chain visibly rather than skipping.

### Verifier implications

None, provided hashes match the package chain — which the reconciliation check enforces.

### Surface and programme slot

Core + Console (the "why" queries read from it). Programme slot: **Batch 12 (records/governance cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic matter's pass chain shows the contradiction pass blocking the release pass, end to end, with hashes matching the event chain under the reconciliation check.

### Risks and constraints

Double-bookkeeping against the event log — the projection definition above is the mitigation, and it is a build gate, not a hope.
