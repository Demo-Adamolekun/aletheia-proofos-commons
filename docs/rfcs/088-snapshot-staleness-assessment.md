# RFC-088 — Snapshot Staleness Assessment and Materiality Classes

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 13 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S13 (2026-12-04). Main's deliberate single staleness code (`APPROVAL_STALE`) stays the verifier-facing behaviour — the earlier reconciliation established that splitting it would break verifier replay byte-exactness. This RFC adds the *server-side assessment record* that explains a staleness finding; it changes nothing the verifiers see.

### In plain words

When something changes after a human approved it, "stale" is the verdict but not the explanation. Was it a typo, or was it the central claim? This record answers that: what changed, how material the change class is, and whether re-approval is required — computed by deterministic, versioned rules, and biased safe: anything the rules cannot classify is treated as material.

### Summary

An assessment object per (approval, snapshot pair): approved vs current snapshot hashes, the changed objects, a materiality class (non-material | potentially material | material | critical), a re-approval requirement, and a generated explanation.

### Problem

- Approvers re-review entire matters after trivial edits because the system cannot distinguish a typo fix from a claim change.
- Conversely, any informal "it's basically the same" judgement is an unrecorded loophole. The assessment makes the distinction a deterministic record instead.

### Proposal

- **Assessment record** as sketched below, computed when an approval is presented against a changed snapshot (including profile switches under RFC-084).
- **Deterministic, versioned materiality rules:** object-class-based (e.g., formatting-only artifact change → non-material; claim change → material; consent/redaction change → critical). The rule set is versioned configuration, ratified under RFC-089 where it weakens a class.
- **No override of verifiers:** the assessment explains; it never alters a verifier result or a gate outcome beyond what the gate's existing staleness check already does.

### Data model / schema

```jsonc
{
  "assessmentId": "assessment_<uuid>",
  "matterId": "matter_<uuid>",
  "approvalId": "record_<uuid>",
  "approvedSnapshotHash": "sha256:<hex>",
  "currentSnapshotHash": "sha256:<hex>",
  "changedObjectIds": ["record_<uuid>"],
  "materiality": "non_material | potentially_material | material | critical",
  "materialityRuleVersion": "string",
  "requiresReapproval": true,
  "explanation": "string"
}
```

### Invariants and fail-closed behaviour

- Unassessable change ⇒ treated as material. There is no default-to-fine path.
- Materiality rules are deterministic and versioned; the same change set always yields the same class under the same rule version.
- The assessment never overrides a verifier result.

### Verifier implications

Explicitly none. Verifier replay byte-exactness must not change; `APPROVAL_STALE` remains the single verifier-facing staleness code.

### Surface and programme slot

Core + Console explanation view. Programme slot: **Batch 7 (kernel cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A typo fix after approval assesses non-material; a claim change assesses material and the gate requires re-approval; an unclassifiable change assesses material by default.

### Risks and constraints

Materiality rules becoming a loophole — the unassessable⇒material default and deterministic, ratified rules are the guardrails.
