# RFC-082 — Release Review Bundles as the Object of Human Approval

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 7 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S7 (2026-12-04). Extends the gate's approval and snapshot machinery; the snapshot builder already assembles most of the bundle's contents informally. This RFC defines the bundle as the snapshot's *approval-facing form* — explicitly not a second snapshot system.

### In plain words

A human should approve *a thing*, not a vibe. The bundle freezes the exact artifact versions, claims, evidence, open contradictions, and redaction state the approver is looking at, under one hash. Approve the bundle; change anything in it, and the approval no longer covers the release.

### Summary

A hash-bound bundle of everything a release approval covers, frozen at approval time. Approvals record the bundle hash they approved. Any change to a bundled object invalidates the bundle and requires a new one.

### Problem

- Approvals today bind to snapshots assembled inside the gate flow; the approver has no single named object that *is* what they approved.
- Staleness disputes ("I approved the earlier draft") are settled by the bundle hash or not at all.

### Proposal

- **Bundle object** as sketched below, assembled by the snapshot builder as its approval-facing projection.
- **Approval binding:** approval records carry `bundleHash`; the gate accepts an approval only when the bundle hash equals the current bundle's hash.
- **Invalidation:** any mutation of a bundled object produces a new bundle; the old bundle and its approvals remain in the record, superseded.

### Data model / schema

```jsonc
{
  "bundleId": "bundle_<uuid>",
  "matterId": "matter_<uuid>",
  "releaseRequestRef": "record_<uuid>",
  "artifactVersionIds": ["record_<uuid>"],
  "claimIds": ["claim_<uuid>"],
  "evidenceIds": ["record_<uuid>"],
  "openContradictionIds": ["contradiction_<uuid>"],   // RFC-078 records
  "redactionReviewIds": ["record_<uuid>"],
  "advisoryRecordIds": ["record_<uuid>"],
  "snapshotHash": "sha256:<hex>"                       // the hash approvals bind to
}
```

### Invariants and fail-closed behaviour

- Any change to a bundled object invalidates the bundle; a new bundle is required.
- Approval against a stale bundle does not satisfy the gate.
- The bundle is a projection of the snapshot, never a parallel source of truth.

### Verifier implications

The bundle hash is a natural evidence-package member. Adding it to the package is an evidence-format change: `core/verify-core.js` AND `verifier/python/aletheia_verify.py` in the same commit, tests in both suites, v1/v2 fixtures verifying unchanged.

### Surface and programme slot

Core + Console (the approval screen presents the bundle). Programme slot: **Batch 7 (kernel cluster)**. Mobile: none (mobile verifies packages; bundle hashes ride inside them if the format change lands).

### Demonstration (synthetic data only)

Approve a bundle on a synthetic matter, then edit one claim; the gate reports the approval no longer covers the release, naming the changed object.

### Risks and constraints

Overlap with the existing snapshot builder is the named risk; the projection-not-parallel rule above is the mitigation, and the build must demonstrate it reuses the builder rather than duplicating it.
