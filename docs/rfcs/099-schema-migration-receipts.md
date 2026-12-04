# RFC-099 — Schema Migration Receipts and Replay Compatibility Classes

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 24 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S24 (2026-12-04). Extends the evidence-format versioning practice (v1/v2 fixtures verify unchanged in both verifiers; the v3 spec is frozen) from discipline to object.

### In plain words

Evidence has to outlive the software that made it. When a record or evidence schema changes version, this receipt records what changed, which objects it touched, and — the part that matters in ten years — whether old packages still replay: preserved, needs the legacy replay path, or broken. "Broken" is a class the system may name but may never ship.

### Summary

A migration receipt per schema version change: from/to versions, affected object count, migration hash, and a replay-compatibility class. A migration without a receipt does not deploy; a "broken" classification blocks the migration's release.

### Problem

- Version discipline today is real but testimonial — it lives in release notes and fixture suites. A receipt makes each migration an auditable object with its compatibility claim attached, checkable against the verifiers' actual supported-version sets.

### Proposal

- **Receipt object** as sketched below, produced by the migration tooling, not by hand.
- **Ground truth:** the verifiers' supported-version sets are the receipt's ground truth — a receipt claiming "preserved" for a version pair a verifier cannot read is false on its face and must fail validation.
- **Deployment gate:** migration deployment requires the receipt; release of a migration classified "broken" is blocked.

### Data model / schema

```jsonc
{
  "receiptId": "receipt_<uuid>",
  "schemaRef": "string",
  "fromVersion": "string",
  "toVersion": "string",
  "affectedObjectCount": 0,
  "migrationHash": "sha256:<hex>",
  "replayCompatibility": "preserved | requires_legacy_replay | broken",
  "createdAt": "RFC3339"
}
```

### Invariants and fail-closed behaviour

- A migration without a receipt does not deploy.
- Compatibility class "broken" blocks release of the migration.
- Legacy replay support is declared per version pair; undeclared pairs are treated as unsupported, never assumed supported.

### Verifier implications

The verifiers are the consumers: their supported-version sets are the ground truth the receipt is checked against. This RFC adds no package field; if a future change carries receipts in packages, the both-verifiers rule applies.

### Surface and programme slot

Core (release/migration tooling). Programme slot: **Batch 12 (records/governance cluster)**. Mobile: the mobile verifier's supported-version set is part of the ground truth where it verifies packages.

### Demonstration (synthetic data only)

A fixture package under the old schema version verifies and replays after a migration, and the receipt records that it does — with the fixture suites as the check.

### Risks and constraints

Process weight for a small project — justified only because evidence longevity is the product's core promise; receipts are tooling-generated to keep the weight near zero.
