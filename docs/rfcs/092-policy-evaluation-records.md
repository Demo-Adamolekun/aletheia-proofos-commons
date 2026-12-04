# RFC-092 — Policy Evaluation Records as Uniform Decision Explanations

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 17 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S17 (2026-12-04). The gate already returns reasons with its evaluations; this RFC unifies the explanation shape across subsystems. It must be positioned as the *explanation projection* of decisions — explicitly not a second audit log (the double-bookkeeping risk is shared with RFC-107 and resolved the same way: projections, derived and reconcilable).

### In plain words

Every authority-sensitive decision — the gate, a consent check, a screening block — should be able to answer "under which policy, on which inputs, with what result, and why" in the same shape, readable without digging through logs. One small record per decision does that.

### Summary

A uniform evaluation record: policy name and version, input hash, result (allow | block | warn | escalate), and reasons — emitted by gate, consent, purpose, and screening decisions alike, append-only.

### Problem

- Decision explanations today live in subsystem-specific shapes; a reviewer reconstructing "why was this blocked" crosses several of them.
- RFC-079 preflights, RFC-090 screenings, and gate evaluations each need the same explanation object; without one, each grows its own.

### Proposal

- **Evaluation record** as sketched below, emitted at decision time by the deciding subsystem.
- **Projection discipline:** the record is the explanation projection of the decision event; it must be reconcilable with the event chain, and any divergence is a defect.
- **No-decision-without-record:** a decision whose evaluation record cannot be written is treated as not taken (the operation fails safe).

### Data model / schema

```jsonc
{
  "evaluationId": "evaluation_<uuid>",
  "subjectRef": "string",
  "policyRef": "string",
  "policyVersion": "string",
  "inputHash": "sha256:<hex>",
  "result": "allow | block | warn | escalate",
  "reasons": ["string"],
  "evaluatedAt": "RFC3339"
}
```

### Invariants and fail-closed behaviour

- Evaluations are append-only.
- Evaluation failure ⇒ block result.
- A decision without an evaluation record is treated as not taken.

### Verifier implications

None. Gate evaluations already travel in packages in their existing shape; this RFC does not change package contents.

### Surface and programme slot

Core. Programme slot: **Batch 7 (kernel cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A blocked synthetic release shows one evaluation record per blocking policy, readable in the console without log-diving.

### Risks and constraints

Near-duplication of audit events — the projection discipline above is the mitigation; if a build cannot keep the record reconcilable with the event chain, it does not ship.
