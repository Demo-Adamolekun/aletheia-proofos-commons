# RFC-080 — Refused Action Records for Denied and Out-of-Authority Attempts

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 5 of 35 (recommended first tranche). Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S5 (2026-12-04). Aletheia records gate denials in audit trails and typed refusal in release dispatch (the release-replay work); no single cross-cutting refusal record exists. This RFC unifies them.

### In plain words

The system can prove what it did. This RFC lets it prove what it *refused*: every denied consequential action — a gate denial, an advisory actor attempting something only a human may do, an out-of-scope access — written once, append-only, with the policy reason, so refusal is evidence rather than absence.

### Summary

An append-only, cross-cutting refusal record written by every refusing subsystem (gate, dispatch, access control, advisor boundary), carrying actor, attempted action, refusing policy, and reasons — and no protected content beyond identifiers and hashes.

### Problem

- Refusals today are scattered: gate reasons in evaluations, dispatch refusals in the dispatcher, access denials in logs. An auditor asking "show me everything the system refused this quarter, and why" has no single answer.
- The refusal record is also the substrate other RFCs point at (RFC-076 access refusals, RFC-090 screening quarantines, RFC-091 refused overrides, RFC-109 refused emergency activations).

### Proposal

- **One record type** as sketched below; every refusing subsystem writes it at the point of refusal.
- **Write-failure semantics:** if the refusal record cannot be written, the *operation* fails — the refusal itself always stands. A refusal is never lost because its record failed; the surrounding transaction aborts instead.
- **Severity classes** from the start (informational | policy | authority) to control volume and noise.
- **Content discipline:** identifiers and hashes only; no document bodies, no claim text.

### Data model / schema

```jsonc
{
  "refusalId": "refusal_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid> | null",
  "actorRef": "string",
  "actorClass": "human | advisor | system | external_reviewer",
  "attemptedAction": "string",
  "refusingPolicy": "string",                // policy/check name + version where applicable
  "reasons": ["string"],
  "severity": "informational | policy | authority",
  "occurredAt": "RFC3339"
}
```

### Invariants and fail-closed behaviour

- Append-only; a refusal record cannot be edited or deleted by the actor refused (or by anyone, short of retention-governed crypto-shredding of the tenant).
- Failure to write the record fails the operation, never the refusal.
- Records carry no protected content beyond identifiers and hashes.

### Verifier implications

None initially. A refusal *summary* may join the audit packet later; if it does, that is an evidence-format change under the both-verifiers rule (same commit, both suites, fixtures unchanged).

### Surface and programme slot

Core. Console surfacing rides the audit views. Programme slot: **Batch 7 (kernel cluster)**. Mobile: none.

### Demonstration (synthetic data only)

The template advisor attempts to finalize a release on a synthetic matter; the refusal appears in the matter's record with its policy reason, and the tamper bench shows the refusal record itself is tamper-evident.

### Risks and constraints

Log volume and noise — severity classes and the identifiers-only content rule are specified from the start, not retrofitted.
