# RFC-101 — Disclosure Scope Receipts for External Sharing

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 26 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S26 (2026-12-04). New. Generalizes the export receipt from matter work product to project disclosures. The surrounding apparatus in the source document (claim registries, share rooms, watermarking) was deliberately not imported (analysis §3) — the receipt alone is the candidate.

### In plain words

When the project itself shares material — an evaluation packet to a funder, a pilot brief to a partner — there should be a receipt for that too: exactly which artifact versions went out, to whom (hashed), for what purpose, under what allowed-use statement. Months later, "what did we actually send them?" has a proof-grade answer.

### Summary

A disclosure receipt binding the disclosed artifact hashes, a hashed recipient reference, a purpose from a closed set, an allowed-use statement, and the underlying export receipt where one exists.

### Problem

- Disclosures of project material (applications, evaluations, pilot packets) are currently tracked in prose and memory; scope disputes have no object to consult.
- Recipient identity in shared records is a privacy surface; the receipt hashes it by design.

### Proposal

- **Receipt object** as sketched below, issued at disclosure time from the export flow.
- **Receipt-profile implementation:** where feasible, implement as a profile of the existing receipt machinery (RFC-084) rather than a new format — the analysis's stated preference, adopted here.

### Data model / schema

```jsonc
{
  "receiptId": "receipt_<uuid>",
  "disclosureScopeRef": "string",
  "disclosedArtifactHashes": ["sha256:<hex>"],
  "recipientRefHash": "sha256:<hex>",        // identity hashed in shared records
  "purpose": "string",                       // closed set
  "allowedUse": "string",
  "exportReceiptRef": "record_<uuid> | null"
}
```

### Invariants and fail-closed behaviour

- The receipt proves scope — what was disclosed, to which hashed recipient, for what purpose. It does not prove, and must never be presented as proving, the recipient's later behaviour.
- Recipient identity is hashed in any record that leaves the disclosing tenant.

### Verifier implications

If implemented as a receipt profile over the existing receipt format, verification rides the existing receipt verification unchanged. Any new format follows the both-verifiers rule.

### Surface and programme slot

Enterprise / clinic operations — **not the public demo**. Programme slot: **Enterprise configuration, outside the numbered batches**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic evaluation packet is disclosed; the receipt later answers exactly which artifact versions went out, to which hashed recipient, for which purpose.

### Risks and constraints

Over-building into a share-room product is the named risk; the receipt alone is the scope of this RFC.
