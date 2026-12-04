# RFC-078 — Contradiction Records: Lifecycle, Acceptance, and Release Blocking

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 3 of 35 (recommended first tranche). Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S3 (2026-12-04). This is the record layer for RFC-007 (Contradiction Propagation), whose engine completes in Batch 2 of the build-everything programme on top of PR #7's contradiction records. The two must reconcile into one record type at build time — this RFC does not create a second contradiction store.

### In plain words

When two recorded things disagree — two sources give different dates, a claim conflicts with a policy — the disagreement itself becomes a record with a lifecycle. It can block a release until a human resolves it, accepts the risk in writing for named release profiles, or supersedes it with a correcting object. It can never just be edited away.

### Summary

A first-class contradiction record: typed (closed set), severity-bearing, lifecycle-managed (open → accepted-risk | resolved | superseded | blocked), with a release-blocking flag the gate reads. Acceptance of risk requires a named human decision, named release profiles, and an expiry — and never applies to consent or redaction contradictions.

### Problem

- Contradiction *propagation* (RFC-007) computes what a contradiction affects; without a record lifecycle there is nowhere for its state to live and nothing for the gate to read.
- Today contradictions surface as review comments — untyped, unowned, and invisible to the release decision.

### Proposal

- **Record** as sketched below, created by contradiction detection (RFC-007 engine, graph construction, reviewer flagging) as an event, never by direct edit.
- **Lifecycle transitions** are events: open → resolved (only via a superseding or correcting object reference), open → accepted-risk (human decision record + named profiles + expiry), any → superseded.
- **Gate integration:** an open contradiction with `blocksRelease: true` denies release for the affected matter. Accepted-risk unblocks only the named profiles and only until expiry.

### Data model / schema

```jsonc
{
  "contradictionId": "contradiction_<uuid>",
  "matterId": "matter_<uuid>",
  "type": "fact | source | claim | timeline | clause | policy | authority", // closed set
  "objectA": "record_<uuid>",
  "objectB": "record_<uuid>",
  "explanation": "string",
  "severity": "low | medium | high | critical",
  "status": "open | accepted_risk | resolved | superseded | blocked",
  "blocksRelease": true,
  "acceptedRisk": {                            // null unless status = accepted_risk
    "decidedBy": "user_<uuid>",
    "decisionRef": "record_<uuid>",
    "releaseProfiles": ["profile_<uuid>"],
    "expiresAt": "RFC3339"
  },
  "resolutionRef": "record_<uuid> | null"
}
```

### Invariants and fail-closed behaviour

- No transition to `resolved` without a superseding or correcting object.
- Accepted-risk never applies to contradictions of type implicating consent or redaction state.
- Open + `blocksRelease` ⇒ the gate denies. An expired acceptance returns the record to open/blocking automatically.
- The type set is closed; new types require an RFC amendment, not configuration.

### Verifier implications

If contradiction status is bound into an evidence package, both verifiers must check it in lockstep (evidence-format change rules: same commit, both suites, fixtures unchanged). The server-side record alone has no verifier implications.

### Surface and programme slot

Core + Console (contradiction list and matter view). Programme slot: **Clause/workflow programme — record layer for staged RFC-007**, sequenced with Batch 2's completion. Mobile: none.

### Demonstration (synthetic data only)

Two synthetic sources disagree on a date; the release is blocked until the contradiction is resolved by a third source; the whole arc (open → blocked → resolved) replays from the event chain.

### Risks and constraints

Taxonomy sprawl — the closed type set is the guardrail. Reconciliation with PR #7's records is a build-time requirement, recorded here so it cannot be skipped.
