# RFC-106 — Proof Chain Explorer: A Verifier-Consistent Read Model

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 31 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S31 (2026-12-04). Extends existing audit views. No new stored objects. Sequenced after the record-layer candidates it renders (RFC-078/080/081/096 and the batch programme generally).

### In plain words

For an outside reviewer, the proof chain *is* the product: gate evaluation → manifest → receipt → ledger → replay → audit packet. The explorer draws that chain as a graph — each node with its hash and its dependencies — and explains a replay result in plain language generated from the objects themselves. Two clicks from a receipt back to the approvals behind it.

### Summary

A derived console read model over existing proof objects, presenting the proof graph separately from the work graph, with per-node hashes and dependency edges, broken dependencies rendered as broken with the failing object named, and generated (never freehand) plain-language explanations of replay results.

### Problem

- Audit views today are lists per subsystem; the chain shape — the thing a reviewer is actually assessing — must be reconstructed mentally.
- A read model that could disagree with the verifiers would be worse than none; agreement is this RFC's defining invariant.

### Proposal

- **Derived view only:** nodes and edges computed from existing proof objects; nothing stored, nothing editable.
- **Explanation generation:** "why this verifies" text generated from the objects (checks, hashes, statuses), templated — never freehand, never model-authored without the object citations attached.
- **Reviewer variant:** a read-only variant suitable for provisioned reviewer instances (RFC-076 grants govern access to it there).

### Data model / schema

```jsonc
// Derived view — not a stored object
{
  "node": {
    "type": "gate_evaluation | manifest | receipt | ledger_record | replay_result | audit_packet",
    "objectRef": "record_<uuid>",
    "hash": "sha256:<hex>",
    "dependsOn": ["record_<uuid>"]
  }
}
```

### Invariants and fail-closed behaviour

- The explorer renders only what the verifiers would accept; a broken dependency renders as broken, with the failing object named.
- Disagreement between the explorer and either verifier is a defect by definition, and is tested as such.

### Verifier implications

None — it must agree with them. The conformance test is a rendering-vs-verifier agreement suite over the fixture packages.

### Surface and programme slot

Console (+ read-only reviewer variant). Programme slot: **Console programme — after the record-layer candidates it renders**. Mobile: the mobile app already renders verification results; an explorer view there is a later mobile-programme decision, not part of this RFC.

### Demonstration (synthetic data only)

On a synthetic released matter, a reviewer traces the receipt back to the approvals in two clicks, and a tampered fixture renders its broken dependency named.

### Risks and constraints

Pure presentation — real value for external review, but it must not displace record-layer work; the sequencing above is binding.
