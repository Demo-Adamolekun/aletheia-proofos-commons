# RFC-079 — Release Preflight: Non-Authoritative Gate Evaluation Records

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 4 of 35 (recommended first tranche). Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S4 (2026-12-04). Extends the console's existing gate preview into a durable, comparable record. The gate itself (`aletheia.gate-input/v1`, 11 checks) is unchanged by this RFC.

### In plain words

A full dress rehearsal of the release gate: the same checks, the same blocker list a real evaluation would produce — but recorded as a *preflight*, a type the manifest builder is forbidden to consume. Staff can see exactly what would block a release, fix it, and rehearse again, without any rehearsal ever being mistaken for an authorization.

### Summary

A durable dry-run gate evaluation against a named release profile (RFC-084), producing check results and predicted blockers, bound to the evaluated snapshot hash, labelled preflight in its type, and stale-checked: a preflight whose snapshot hash no longer matches displays as expired, never as passing.

### Problem

- The console gate preview is ephemeral; there is no comparable record of "what blocked us last Tuesday" versus today.
- Any dry-run mechanism carries a confusion risk — a rehearsal mistaken for a real pass. That risk is managed by type separation enforced in code, specified here.

### Proposal

- **Preflight record** as sketched below, produced by running the gate's evaluation logic in a non-authoritative mode against a snapshot.
- **Type separation:** preflight objects carry a distinct type tag end to end (record, API, UI). The manifest builder rejects preflight objects as gate evidence; that rejection is a tested behaviour, not a convention.
- **Staleness:** a preflight is evaluated against `evaluatedSnapshotHash`; any later snapshot change marks it expired in every view.

### Data model / schema

```jsonc
{
  "preflightId": "preflight_<uuid>",
  "type": "release_preflight",               // distinct from gate evaluation types
  "matterId": "matter_<uuid>",
  "releaseProfileRef": "profile_<uuid>",
  "checkResults": [{ "check": "string", "result": "pass | block | warn", "reasons": ["string"] }],
  "predictedBlockers": ["string"],
  "evaluatedSnapshotHash": "sha256:<hex>",
  "createdAt": "RFC3339",
  "createdBy": "user_<uuid>"
}
```

### Invariants and fail-closed behaviour

- A preflight can never be consumed by manifest creation, approval satisfaction, or release — enforced by type checks in the manifest builder and approval path, with adversarial tests.
- A stale preflight displays as expired, never as passing.
- Preflight results confer no authority and change no matter state.

### Verifier implications

None, provided the type separation holds. That separation is itself the critical test surface: a test must prove a preflight object presented where a gate evaluation is expected is rejected by both the server and (if ever package-bound) the verifiers. Preflight objects do not enter evidence packages under this RFC.

### Surface and programme slot

Console + core. Programme slot: **Batch 7 (kernel cluster)** with console surfacing. Mobile: none.

### Demonstration (synthetic data only)

Preflight on a synthetic matter lists three blockers; after they are fixed, a second preflight passes and the real gate evaluation follows — and a test demonstrates the manifest builder refusing the passing preflight when offered in place of the real evaluation.

### Risks and constraints

User confusion between preflight and authorization. Mitigation is the type separation and labelling enforced in code, plus UI copy that never uses the word "approved" for a preflight.
