# RFC-093 — Approval Quorums and Sequenced Approval Workflows

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 18 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S18 (2026-12-04). The gate already requires approvals; this RFC formalizes their sequencing and distinctness. Deliberately kept to steps + quorum — no branching workflow logic.

### In plain words

Some releases need more than one pair of eyes, in an order, from people who are not each other. A workflow record names the steps — this role, this scope, then that role — and the quorum rule, so "two distinct approvers" is something the gate can check rather than something a reviewer hopes happened.

### Summary

A workflow object per (matter, release profile): ordered or parallel steps with required role and scope, completed-approval references bound to bundle hashes (RFC-082), and a quorum rule. The same human cannot satisfy two distinct-approver steps.

### Problem

- Approval requirements today are per-check configuration; sequencing and distinctness across steps have no single object the gate reads.
- High-risk profiles (public, agency) are exactly where one-person approval chains are weakest.

### Proposal

- **Workflow object** as sketched below, instantiated from the release profile (RFC-084) at release-request time.
- **Step completion** records the approval reference and the bundle hash it approved (RFC-082/088 staleness applies per step).
- **Gate integration:** an incomplete workflow fails the relevant gate check with the missing step named.

### Data model / schema

```jsonc
{
  "workflowId": "workflow_<uuid>",
  "matterId": "matter_<uuid>",
  "releaseProfileRef": "profile_<uuid>",
  "steps": [{
    "order": 1,
    "requiredRole": "string",
    "requiredScope": "string",
    "completedApprovalRef": "record_<uuid> | null"
  }],
  "quorumRule": "string",                    // e.g. "two distinct approvers"
  "status": "incomplete | complete"
}
```

### Invariants and fail-closed behaviour

- The same human cannot satisfy two distinct-approver steps; an attempt is refused and recorded (RFC-080).
- Step completion binds approval snapshot/bundle hashes; a stale approval does not complete a step.
- Incomplete workflow ⇒ gate check fails, naming the missing step.

### Verifier implications

Approval counting already lives in the gate. Any change to what counts as a satisfying approval that reaches evidence packages is a gate/format change under the both-verifiers rule; the workflow object itself is server-side.

### Surface and programme slot

Core + Console (workflow progress in the approval view). Programme slot: **Batch 9 (risk/workflow cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic public-profile release requires two distinct approvers; one approver signing twice does not satisfy it, and the gate names the unmet step.

### Risks and constraints

Workflow rigidity — steps + quorum only; branching logic is out of scope by design.
