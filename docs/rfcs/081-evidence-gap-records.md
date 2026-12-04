# RFC-081 — Evidence Gap Records and Collection Actions

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 6 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S6 (2026-12-04). No counterpart exists in the shipped corpus; evidence gaps are currently implicit in review comments.

### In plain words

What a matter is *missing* becomes a record in its own right: what is missing, which claims it weakens, how much it matters, what would collect it, and whether the release is blocked until it exists. A gap closes only when the missing source is actually bound — never because someone wrote "sorted" in a comment.

### Summary

A first-class gap object with a closed gap-type set, affected-claim links, severity, a recommended collection action, a release-blocking flag, and an event-driven lifecycle (open → filled | accepted | waived-by-profile).

### Problem

- Reviewers carry gap knowledge in prose; the gate cannot read prose, so missing evidence blocks releases only when a human happens to catch it.
- The Outstanding Proof Obligations Register (RFC-096) needs gap objects as one of its sources; without them the register would be hand-maintained.

### Proposal

- **Gap record** as sketched below, created by reviewers, by recipe evaluation (RFC-083: a matter lacking a required source type surfaces a gap), or by contradiction/claim analysis.
- **Filling is binding:** a gap is filled only by binding a source object that answers it; the binding is the lifecycle event.
- **Gate integration:** an open gap with `blocksRelease: true` denies release for profiles that require it.

### Data model / schema

```jsonc
{
  "gapId": "gap_<uuid>",
  "matterId": "matter_<uuid>",
  "gapType": "string",                       // closed, field-configurable set
  "affectedClaimIds": ["claim_<uuid>"],
  "severity": "low | medium | high | critical",
  "recommendedAction": "string",
  "blocksRelease": true,
  "status": "open | filled | accepted | waived_by_profile",
  "filledBySourceRef": "record_<uuid> | null"
}
```

### Invariants and fail-closed behaviour

- A gap is filled only by binding a source object, never by assertion.
- Gap status changes are events in the matter's chain.
- Open blocking gap ⇒ gate denies for profiles that require it.

### Verifier implications

None server-side. If gaps are summarized into an audit packet, the both-verifiers rule applies to that format change.

### Surface and programme slot

Core + Console (a "what's missing" matter view). Programme slot: **Batch 9 (risk/workflow cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic matter lacks the institution's decision notice; the gap blocks release and directs a records request; binding the notice closes the gap and the block clears.

### Risks and constraints

The gap-type taxonomy must stay closed and field-configurable, or the object becomes a comment clone with extra steps.
