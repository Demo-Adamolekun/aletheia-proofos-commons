# RFC-103 — Delivery Confirmation Records Distinct from Export Receipts

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 28 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S28 (2026-12-04). Extends the receipt model by one object. (RFC-059, Delivery, Custody & Dispute Records, covers the broader delivery domain in Batch 12; this RFC is the narrow confirmation object and must reconcile with RFC-059 at build time rather than duplicate it.)

### In plain words

The export receipt proves what left the building. It does not prove anything arrived. A confirmation record captures the channel's acknowledgement — a portal submission id, a tracking reference, or a plainly-labelled human attestation — so "released" and "delivery confirmed" stay two facts, not one hopeful blur.

### Summary

A confirmation object bound to an export receipt: channel, confirmation type from a closed set, the confirmation hash, and time. Absence of confirmation never invalidates a receipt; it leaves delivery unconfirmed, and the console shows it that way.

### Problem

- Agency and portal filings are exactly where "we sent it" and "they have it" diverge, and where the divergence matters.
- Attestations must never masquerade as third-party proof; the type system carries that distinction.

### Proposal

- **Confirmation object** as sketched below, recorded when a channel acknowledgement is received or a human attests.
- **Labelling:** manual attestation is labelled attestation in every view, never rendered as third-party confirmation.

### Data model / schema

```jsonc
{
  "confirmationId": "confirmation_<uuid>",
  "exportReceiptRef": "record_<uuid>",
  "channel": "string",
  "confirmationType": "portal_acknowledgement | tracking_reference | manual_attestation", // closed set
  "confirmationHash": "sha256:<hex>",
  "confirmedAt": "RFC3339"
}
```

### Invariants and fail-closed behaviour

- A manual attestation is labelled as attestation, never as third-party proof.
- Absence of confirmation never invalidates a receipt; delivery simply remains unconfirmed.
- Confirmation hashes, not raw channel identifiers, are what shared records carry.

### Verifier implications

None.

### Surface and programme slot

Core. Programme slot: **Batch 11 (aggregation/external cluster)**; reconcile with RFC-059 (Batch 12) at build time. Mobile: none.

### Demonstration (synthetic data only)

A synthetic agency-portal submission's confirmation hash is recorded next to its receipt; the console shows "released, delivery confirmed" as two facts, not one.

### Risks and constraints

Low value for download-channel releases; build when portal/agency channels are actually used — the slot records it, the build order may defer it behind channel reality.
