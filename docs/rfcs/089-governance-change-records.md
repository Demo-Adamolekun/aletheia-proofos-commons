# RFC-089 — Governance Change Records with Human Ratification

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 14 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S14 (2026-12-04). Extends RFC-062 (Rule Template System) and the existing policy-version machinery. Consumed by RFC-083 (recipes), RFC-084 (profiles), and RFC-088 (materiality rules).

### In plain words

The rules that govern releases can themselves change — a recipe drops a required source, a profile relaxes a check. If that change is silent, the whole proof chain is only as strong as whoever edited a config file. This RFC makes governance changes records: what changed, before and after, who proposed it, and — for anything that weakens a blocking rule — a ratification by a human who is not the proposer.

### Summary

A change record for every mutation of recipes, release profiles, review policies, materiality rules, and gate-rule templates: before/after hashes, a diff summary, the proposer, and a ratification reference where required. Unratified changes do not take effect.

### Problem

- Policy versions exist for gate evaluation; the *act of changing* governing configuration is not itself a first-class, ratified record across all configuration types.
- Solo-tenant reality must be handled honestly: where no second human exists, the change is recorded as single-ratifier and labelled as such — never dressed up as independent ratification.

### Proposal

- **Change record** as sketched below, written by every governance-configuration write path.
- **Ratification rule:** a change that weakens a blocking rule requires ratification by a human other than the proposer, where a second human exists in the tenant. Where none exists, the record is labelled `single-ratifier`.
- **Effectivity:** a change takes effect at its recorded `effectiveAt`, only after any required ratification; until then the prior version remains in force.
- **Tiering:** changes that do not touch a blocking rule take effect on recording, without ratification ceremony.

### Data model / schema

```jsonc
{
  "changeId": "change_<uuid>",
  "tenantId": "tenant_<uuid>",
  "changedObjectType": "recipe | release_profile | review_policy | gate_rule_template | materiality_rules",
  "changedObjectRef": "string",
  "beforeHash": "sha256:<hex>",
  "afterHash": "sha256:<hex>",
  "diffSummary": "string",
  "changedBy": "user_<uuid>",
  "ratificationRef": "record_<uuid> | null",   // required for blocking-rule changes
  "ratifierClass": "independent | single_ratifier | not_required",
  "effectiveAt": "RFC3339"
}
```

### Invariants and fail-closed behaviour

- Unratified change (where ratification is required) ⇒ prior version remains in force.
- A single-ratifier change is labelled as such in every view; it is never presented as independently ratified.
- Change records are append-only; a change is reversed by a new change record, never by editing history.

### Verifier implications

None. Governance records are server-side; gate evaluations continue to record the policy version they ran under (unchanged behaviour).

### Surface and programme slot

Core + Enterprise configuration. Programme slot: **Batch 12 (records/governance cluster)** — but note RFC-083/084 builds should emit these records from their first version where the write paths exist, rather than retrofitting. Mobile: none.

### Demonstration (synthetic data only)

A recipe edit removing a required source type is proposed; without ratification the old recipe still governs a new synthetic matter; with ratification by a second human, the change takes effect and both records are visible.

### Risks and constraints

Ceremony overhead for trivial edits — tiering by whether the change touches a blocking rule is the mitigation, and the tier boundary is itself a blocking-rule change when altered.
