# RFC-105 — Counterparty Response and Governed Non-Response Records

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 30 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S30 (2026-12-04). Extends matter event handling for dispute-type workflows. The dispute semantics live in recipes (RFC-083); as core schema this stays a thin envelope — that thinness is a design requirement, not an omission.

### In plain words

Institutions answer: they provide records, deny them, explain, decide, offer — or they don't answer at all. Each of those is a fact about the matter that should enter it the same disciplined way everything else does: as a bound source that updates claims and contradictions. And silence is a fact about the record, never evidence for a claim — a non-response record says so in its schema, so nobody has to remember the rule.

### Summary

A response object (source-bound, typed from a closed set) that updates affected claims and contradictions and suggests the next action (RFC-077), plus a non-response object recording an expected-but-absent response with `inferenceAllowed: false` fixed in the schema.

### Problem

- Counterparty material today arrives as uploads and notes; its effect on claims and contradictions is re-derived by each reviewer.
- The inference-from-silence error is common and consequential in dispute work; it should be structurally unavailable, not merely discouraged.

### Proposal

- **Response object** as sketched below; content enters only as a bound source (existing source-binding machinery).
- **Non-response object:** created when an expected-by date passes; carries the obligation's source references; forbids inference without a recorded human review decision — and even then, the inference is the human's recorded reasoning, not the record's.

### Data model / schema

```jsonc
{
  "responseId": "response_<uuid>",
  "matterId": "matter_<uuid>",
  "sourceBindingRef": "record_<uuid>",
  "responseType": "records_provided | records_denied | explanation | decision | offer", // closed set
  "affectedClaimIds": ["claim_<uuid>"],
  "affectedContradictionIds": ["contradiction_<uuid>"],
  "nextActionRef": "record_<uuid> | null"
}
{
  "nonresponseId": "nonresponse_<uuid>",
  "matterId": "matter_<uuid>",
  "requestRef": "record_<uuid>",
  "expectedBy": "RFC3339",
  "obligationSourceRefs": ["record_<uuid>"],
  "inferenceAllowed": false                 // fixed; not configurable
}
```

### Invariants and fail-closed behaviour

- Response content enters only as a bound source.
- Non-response is a fact about the record, never evidence for a claim; `inferenceAllowed` is a schema constant, not a setting.
- Response-driven claim/contradiction updates are events, replayable like all others.

### Verifier implications

None.

### Surface and programme slot

Core; primarily recipe-driven field content (RFC-083) for administrative-dispute matter types. Programme slot: **recipe content under RFC-083**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic records denial closes one gap (RFC-081), opens a contradiction (RFC-078) with the request's stated basis, and routes the next step as a proposal (RFC-077).

### Risks and constraints

Field-specificity — the envelope stays thin; any build that grows dispute semantics into the core schema is out of spec.
