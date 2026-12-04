# RFC-108 — Audience Profiles and Disclosure Review Signals

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 33 of 35 — lowest of the review-family candidates, for the vagueness risk named below. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S33 (2026-12-04). Extends RFC-084 (release profiles) and the review-type taxonomy. **Scope guardrail:** the objects under review are *text and its audience fit* — nothing about a person is classified, scored, or profiled by this RFC.

### In plain words

The same facts read differently to a client, an agency, and a court — and client-facing text carries risks the others don't: an identifier that didn't need disclosing, a phrase that stigmatizes, language that overclaims. An audience profile attaches those concerns to the release profile as a named review type, with advisory signals routed to a human reviewer.

### Summary

Audience profiles (recipient kind × disclosure sensitivity × required review types) attached to release profiles (RFC-084), plus advisory signal records for tone risk and dignity risks in client-facing text, drawn from closed, example-anchored risk-type sets.

### Problem

- Disclosure review today depends on reviewer vigilance; the profile system (RFC-084) has no audience dimension to hang required reviews on.
- Ungrounded "tone" tooling would be worse than none — hence the closed sets and the low rank.

### Proposal

- **Audience profile** attached to a release profile, declaring the review types it requires (including disclosure review where applicable).
- **Signal records** with closed risk-type sets (unnecessary disclosure, stigmatizing language, reduced client agency, overclaiming), each signal citing the span it concerns (RFC-086 spans where they exist).
- **Gate integration:** a required audience review incomplete ⇒ the gate blocks for that profile.

### Data model / schema

```jsonc
{
  "audienceProfileId": "audience_<uuid>",
  "recipientKind": "client | third_party | agency",
  "sensitivity": "standard | elevated",
  "requiredReviewTypes": ["string"]
}
// Signal record
{ "signalId": "signal_<uuid>", "matterId": "matter_<uuid>", "spanRef": "span_<uuid> | null", "riskType": "string", "status": "open | addressed | waived" }  // riskType from a closed set
```

### Invariants and fail-closed behaviour

- Signals are advisory and matter-scoped; nothing about a person is classified.
- A required audience review incomplete ⇒ gate blocks for that profile.
- Risk-type sets are closed and example-anchored; free-text risk types are invalid at write time.

### Verifier implications

None.

### Surface and programme slot

Console + advisor. Programme slot: **Batch 8 (advisory quality cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic client-facing summary is flagged for an unnecessary identifier disclosure before release under the client profile; a reviewer addresses it and the release proceeds.

### Risks and constraints

Vagueness — the risk-type sets must stay closed and example-anchored, or this becomes unstructured commentary. That is why it ranks lowest in its family.
