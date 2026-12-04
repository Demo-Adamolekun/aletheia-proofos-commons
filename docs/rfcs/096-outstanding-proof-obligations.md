# RFC-096 — Outstanding Proof Obligations Register and Aggregate Snapshots

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 21 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S21 (2026-12-04). ("Proof debt" in the source document; renamed to institutional language.) **Sequencing dependency recorded:** the register's contents are projections of RFC-078 (contradictions) and RFC-081 (gaps) plus gate state — building it before those exist would make it a hand-maintained list. It is sequenced after them.

### In plain words

Everything a matter still owes its proof chain — an unsupported claim, an unresolved contradiction, a missing approval, an unbound source — in one register, each item with its severity and age, created and cleared by system events rather than by anyone's bookkeeping. Across matters, only counts and trends, suppressed below the cohort floor.

### Summary

A per-matter obligations register (projection, never hand-edited) plus a tenant-level aggregate snapshot of counts and trend, with minimum-cohort suppression under the RFC-046 discipline when surfaced across matters.

### Problem

- Proof completeness is currently knowable matter-by-matter only by reading each matter; there is no register of what is outstanding, ageing, and blocking.
- Hand-maintained registers rot; this one is a projection of objects that already carry the truth (RFC-078, RFC-081, gate state).

### Proposal

- **Obligation object** as sketched below, created and resolved exclusively by system events from its source objects.
- **Aggregate snapshot:** tenant-level counts (open, critical) and trend, computed under RFC-046's minimum-cohort rules when the surface crosses matters; below-floor aggregates are suppressed, named as suppressed.

### Data model / schema

```jsonc
{
  "obligationId": "obligation_<uuid>",
  "matterId": "matter_<uuid>",
  "type": "unsupported_claim | unresolved_contradiction | missing_approval | missing_redaction | unbound_source | stale_policy | unreplayed_release", // closed set
  "severity": "low | medium | high | critical",
  "createdAt": "RFC3339",
  "resolvedAt": "RFC3339 | null",
  "blocksRelease": true,
  "sourceObjectRef": "record_<uuid>"        // the RFC-078/081/gate object it projects
}
// Aggregate snapshot
{ "tenantId": "tenant_<uuid>", "openCount": 0, "criticalCount": 0, "trend": "string", "suppressed": false }
```

### Invariants and fail-closed behaviour

- Obligations are created and resolved by system events, never hand-edited; a register entry without a live source object is a defect.
- Aggregates respect minimum-cohort suppression (RFC-046) on cross-matter surfaces.
- Blocking obligations feed the gate only through their source objects — the register itself is not a gate input (no double-counting of blocks).

### Verifier implications

None.

### Surface and programme slot

Console + core projection. Programme slot: **Batch 9 (risk/workflow cluster) — after RFC-078 and RFC-081**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic portfolio view shows obligations ageing on two matters and clearing as sources are bound and contradictions resolve.

### Risks and constraints

Building before its source objects exist — the sequencing dependency above is the mitigation and is binding on the build order.
