# RFC-102 — Matter Closure Records Distinct from Release Records

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 27 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S27 (2026-12-04). Extends the ledger model, which currently centres on release records; matters with several releases over their life need a terminal act of their own.

### In plain words

A release ends an act; a closure ends the matter. Closure is its own record — why it closed, what the final checks said, where the final ledger record sits — so a matter's chain stays complete and replayable after the work stops, and a closed matter stops accepting new work.

### Summary

A closure record: reason from a closed set (completed | withdrawn | transferred | inactive | superseded | consent revoked), final check results, the final ledger record reference, and the closing human. Closure requires the matter's retention posture to be set.

### Problem

- Matters currently wind down informally; their terminal state is inferred from inactivity.
- Open blocking obligations (RFC-096) need a governed interaction with closure: normally they prevent it; under withdrawal or consent-revocation they are recorded as carried, not silently dropped.

### Proposal

- **Closure record** as sketched below, written as a terminal event in the matter's chain.
- **Post-closure discipline:** a closed matter accepts no new work objects — only supersession and maintenance records (RFC-100 tasks may still complete against it).

### Data model / schema

```jsonc
{
  "closureId": "closure_<uuid>",
  "matterId": "matter_<uuid>",
  "reason": "completed | withdrawn | transferred | inactive | superseded | consent_revoked",
  "finalCheckResults": [{ "check": "string", "result": "string" }],
  "finalLedgerRecordRef": "record_<uuid>",
  "closedAt": "RFC3339",
  "closedBy": "user_<uuid>",
  "carriedObligationIds": ["obligation_<uuid>"]   // RFC-096; only for withdrawn/consent_revoked
}
```

### Invariants and fail-closed behaviour

- Closure requires the retention posture for the matter to be set (existing retention machinery).
- Open blocking obligations prevent closure except under the withdrawn / consent-revoked reasons, which record them as carried.
- A closed matter accepts no new work objects.

### Verifier implications

None unless closure state enters evidence packages; if it does, the both-verifiers rule applies.

### Surface and programme slot

Core. Programme slot: **Batch 12 (records/governance cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic matter with two releases closes with its full chain intact and replayable, and a post-closure attempt to add a work object is refused and recorded (RFC-080).

### Risks and constraints

Low; mostly modelling discipline. The carried-obligations rule is the one subtlety and is specified above.
