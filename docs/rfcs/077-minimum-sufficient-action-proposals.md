# RFC-077 — Minimum Sufficient Action Proposals for Advisory Output

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 2 of 35 (recommended first tranche). Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S2 (2026-12-04; external source document, mechanisms only). Extends the Constitutional Deliberation Engine (RFC-012), Typed Advisory Roles (RFC-073), the Supervision Record (RFC-039), and Advisory Synthesis Posture (RFC-051), which produce recommendations but not this bounded-action object.

### In plain words

Instead of open-ended advice, the advisor proposes the *smallest next action* that stays within authority, evidence, and consent — naming what it needs, what it deliberately does not do, and what it is blocked by. A human accepts or rejects the proposal; the proposal itself can never be the thing that releases anything.

### Summary

A structured advisory object: one bounded proposed action with its purpose, required artifacts and approvals, consent and evidence basis, blockers, expected benefit, and risks reduced/introduced. Acceptance is a recorded human decision. A proposal may never name a release as its action.

### Problem

- Advisory output today is recommendation text; review routing and the gate cannot consume it as a typed object.
- Unbounded suggestions ("send the appeal") skip the authority analysis the institution actually needs: what is the least this step may lawfully and safely do?

### Proposal

- **Proposal object** as sketched below, produced by an advisory role (RFC-073) inside the deliberation flow (RFC-012).
- **Lifecycle:** proposed → accepted | rejected | superseded. Acceptance and rejection are recorded human decisions with reasons.
- **Consumption:** review routing may present accepted proposals as the review's working item; the gate never reads proposals as authority.
- **Unsupported labelling:** a proposal whose evidence basis is empty is labelled `unsupported`; it cannot be accepted without the accepting human recording an override of that label (the override is a decision record, not an edit).

### Data model / schema

```jsonc
{
  "proposalId": "proposal_<uuid>",
  "matterId": "matter_<uuid>",
  "proposedAction": "string",              // bounded action, never a release
  "purpose": "string",
  "requiredArtifacts": ["string"],
  "requiredApprovals": ["string"],
  "consentBasis": "string",
  "evidenceBasis": ["evidence_<uuid>"],    // empty ⇒ status label "unsupported"
  "blockedUntil": ["string"],
  "expectedBenefit": "string",
  "risksReduced": ["string"],
  "risksIntroduced": ["string"],
  "status": "proposed | accepted | rejected | superseded",
  "decidedBy": "user_<uuid> | null",
  "decisionRef": "record_<uuid> | null"
}
```

### Invariants and fail-closed behaviour

- Advisory only: no proposal, accepted or not, authorizes a release.
- A proposal naming a release (or any gate-governed send) as its action is invalid at write time and is refused with a Refused Action Record (RFC-080) where available.
- `unsupported` proposals cannot be silently accepted; acceptance requires the recorded label override.

### Verifier implications

None while proposals remain advisory records. If a proposal is later attached to an evidence package, that is an evidence-format change: both verifiers in the same commit, tests in both suites, v1/v2 fixtures verifying unchanged.

### Surface and programme slot

Console (advisor panel) + core advisory record. Programme slot: **Batch 3** (Constitutional Deliberation support). Mobile: none.

### Demonstration (synthetic data only)

On a synthetic dispute matter, the advisor proposes "bind the missing policy source and request review" instead of "send the appeal"; the proposal, its evidence basis, and the human's acceptance appear in the audit trail.

### Risks and constraints

Degeneration into a fancy to-do list. The schema earns its place only if review routing and (later) Recommended Next Proof Actions (RFC-095) consume it; RFC-095 must be generated from these proposals, not built as a parallel system.
