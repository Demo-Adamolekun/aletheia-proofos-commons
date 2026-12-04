# RFC-094 — Snapshot Change Assessments in States and Counts

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 19 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S19 (2026-12-04). Extends Score-Free Snapshots (RFC-008, built in its recorded score-free form under the build-everything plan §1.1). **This RFC contains no composite score, by design** — the source document's numeric readiness/confidence indices were deliberately not imported (analysis §3).

### In plain words

Between two snapshots of a matter, what actually changed? This view answers in counts and state names only: two more sources bound, one contradiction resolved, approvals unchanged, release eligibility flipped to ready. No grade, no percentage — the facts, differenced.

### Summary

A derived comparison object between two matter snapshots: per-category deltas as counts and state changes, an eligibility-changed flag, and the event ids it was generated from. Fully recomputable from recorded events.

### Problem

- Reviewers and supervisors re-read whole matters to sense progress; the event chain knows the answer but presents it as a log.
- Any "progress" display drifts toward scores; this RFC fixes the state-and-count form in the schema so the drift has nowhere to live.

### Proposal

- **Diff object** as sketched below, computed on demand from two snapshot references; it may be cached but is always recomputable.
- **Closed delta categories:** sources bound, claims added/changed, contradictions opened/resolved, approvals, gaps opened/filled, eligibility state. Categories are state names and counts only.

### Data model / schema

```jsonc
{
  "diffId": "diff_<uuid>",
  "matterId": "matter_<uuid>",
  "beforeSnapshotRef": "record_<uuid>",
  "afterSnapshotRef": "record_<uuid>",
  "deltas": { "sourcesBound": 0, "contradictionsResolved": 0 /* counts per closed category */ },
  "eligibilityChanged": false,
  "generatedFromEventIds": ["event_<uuid>"]
}
```

### Invariants and fail-closed behaviour

- Derived entirely from recorded events; recomputable byte-for-byte from the same event set.
- No composite score, index, or percentage field exists in the schema; adding one requires a new RFC and a founder direction (the M0 quarantine on computed scores stands).
- Read model only; it authorizes nothing.

### Verifier implications

None. Snapshots themselves are existing objects; the diff is a server-side projection.

### Surface and programme slot

Console. Programme slot: **Batch 10 (RFC-008 score-free snapshots)**. Mobile: the diff object is plain JSON and may be rendered by the mobile read surfaces when they consume snapshots; no mobile-specific build in this RFC.

### Demonstration (synthetic data only)

After a review round on a synthetic matter, the diff shows two contradictions resolved and eligibility flipped to ready — counts and state names only.

### Risks and constraints

Users reading deltas as grades — presentation is restricted to counts and state names; no totals row, no roll-up figure.
