# RFC-095 — Recommended Next Proof Actions with Stated Rationale

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 20 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S20 (2026-12-04). Extends RFC-077 (Minimum Sufficient Action Proposals) at the matter level. **Dependency recorded:** if both are built, recommendations are generated from RFC-077-type proposals — this RFC is a ranking/presentation layer over them, never a parallel proposal system.

### In plain words

On a blocked matter, what single thing would most improve its proof state? The console answers with one prioritized recommendation and its reasons — which blockers it clears, which objects it touches — expressed as the state changes it would produce, never as a numeric readiness forecast.

### Summary

A ranked recommendation object per matter: a closed-set action type, the blockers it addresses, the expected state changes (named states, not numbers), and a rationale reference. Advisory only; expires when the matter state changes materially.

### Problem

- Blocked matters present a list; humans triage by instinct. The system knows which blocker gates the most downstream state and should say so, with reasons.
- A numeric "readiness" rendering of this is exactly the excluded score form (analysis §3); the state-change form carries the same guidance without it.

### Proposal

- **Recommendation object** as sketched below, generated from open blockers (gate state, RFC-078 contradictions, RFC-081 gaps) via RFC-077 proposals where they exist.
- **Expiry:** a material matter-state change expires outstanding recommendations; stale recommendations are never displayed as current.

### Data model / schema

```jsonc
{
  "recommendationId": "recommendation_<uuid>",
  "matterId": "matter_<uuid>",
  "actionType": "string",                    // closed set
  "reason": "string",
  "affectedBlockerIds": ["record_<uuid>"],
  "expectedStateChanges": ["string"],        // named states, never numbers
  "rationaleRef": "record_<uuid>"
}
```

### Invariants and fail-closed behaviour

- Advisory only; a recommendation authorizes nothing and changes no state by being shown.
- No numeric readiness, priority score, or percentage anywhere in the object or its presentation.
- Expired recommendations are labelled expired, never silently refreshed.

### Verifier implications

None.

### Surface and programme slot

Console (matter header / blocker panel). Programme slot: **Batch 8 (advisory quality cluster)**, after RFC-077. Mobile: none.

### Demonstration (synthetic data only)

On a blocked synthetic matter the console's top recommendation is "complete redaction review", naming the two blockers it clears.

### Risks and constraints

Duplication of RFC-077 — the generation-from-proposals dependency above is the mitigation and is a build-time requirement.
