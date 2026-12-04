# RFC-086 — Source-Tethered Draft Spans

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 11 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S11 (2026-12-04). Extends the Grounding Check (RFC-072 — exact-span citation, hash-matched, no substring search) from advisor-output checking to draft construction, and Legal Analysis Structure (RFC-075) claim objects.

### In plain words

Every factual sentence in a draft should be able to answer the question "says who?" A span is a stretch of draft text bound to the claims and evidence it rests on, with a support status computed from those claims. A factual span with nothing under it is visibly untethered — in the editor, before review, not after release.

### Summary

Span objects over immutable draft versions: character offsets, claim and evidence links, and a computed support status per span. Untethered factual spans produce warnings; a release profile may require zero untethered factual spans.

### Problem

- Grounding checks today evaluate advisor output; drafts assembled or edited by humans have no equivalent tether.
- Reviewers re-derive support by reading; the tether makes support a property of the draft itself.

### Proposal

- **Span object** as sketched below, created during drafting (advisor-generated spans arrive pre-tethered to the claims the advisor used; human-written spans are tethered by the drafter or flagged).
- **Computed status:** a span's support status is computed from its claims' support states — never asserted by the drafter, human or model.
- **Version discipline:** offsets are against an immutable draft version; any edit creates a new version and new spans.

### Data model / schema

```jsonc
{
  "spanId": "span_<uuid>",
  "draftVersionId": "record_<uuid>",         // immutable version only
  "startOffset": 0,
  "endOffset": 0,
  "claimIds": ["claim_<uuid>"],
  "evidenceIds": ["record_<uuid>"],
  "supportStatus": "supported | partially_supported | untethered"  // computed
}
```

### Invariants and fail-closed behaviour

- Spans never reference a mutable draft; offsets against anything but an immutable version are invalid at write time.
- Support status is computed, never asserted.
- A release profile may set the untethered-factual-span tolerance to zero; the gate then blocks on any untethered factual span.

### Verifier implications

None unless spans enter evidence packages; if they do, the both-verifiers rule applies to that change.

### Surface and programme slot

Console (highlighting view) + core. Programme slot: **Batch 8 (advisory quality cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic draft sentence with no supporting claim is highlighted untethered; binding a source-backed claim clears it, and the clearing is a recorded event.

### Risks and constraints

Offset fragility across edits — spans live on immutable versions only, which the draft model must guarantee; if it cannot, this RFC does not build.
