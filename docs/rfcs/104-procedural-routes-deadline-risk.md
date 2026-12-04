# RFC-104 — Procedural Routes and Deadline Risk Records

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 29 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S29 (2026-12-04). Extends the inputs of the Matter Risk Mode Controller (RFC-056). Route *content* is recipe data (RFC-083); this RFC specifies the engine-side objects only — jurisdiction-specific procedure is field content, never engine code.

### In plain words

A matter moves along a path: request records, wait, respond, file, appeal. This RFC keeps that path as data — the steps, their states, what's blocking each — and keeps deadlines honest: each one carries where it came from and how sure it is. A near deadline may hurry the *review*; it may never dilute the *proof*.

### Summary

A route object (ordered steps with completion states and blocker references) and deadline objects carrying source basis and confidence (confirmed | estimated | uncertain). Deadline proximity escalates review priority and can raise the matter's risk mode (RFC-056); gate checks are identical under deadline pressure.

### Problem

- Procedural position today lives in reviewer knowledge and matter notes; blockers on future steps are invisible until reached.
- Deadline pressure is the classic solvent of process discipline; the invariant must be structural, not cultural.

### Proposal

- **Route + deadline objects** as sketched below, instantiated from recipe data (RFC-083) at matter creation.
- **Escalation path:** approaching deadlines raise review priority and feed RFC-056's mode inputs; nothing else changes.

### Data model / schema

```jsonc
{
  "routeId": "route_<uuid>",
  "matterId": "matter_<uuid>",
  "steps": [{ "label": "string", "requiredBeforeRelease": true, "status": "pending | complete | blocked", "blockerRefs": ["record_<uuid>"] }]
}
{
  "deadlineId": "deadline_<uuid>",
  "matterId": "matter_<uuid>",
  "at": "RFC3339",
  "type": "string",
  "confidence": "confirmed | estimated | uncertain",
  "sourceBindingRefs": ["record_<uuid>"],
  "recommendedAction": "string"
}
```

### Invariants and fail-closed behaviour

- Deadline urgency changes routing priority only; the gate's checks are identical under deadline pressure. Any implementation in which a deadline weakens a check is out of spec (cf. RFC-109's minimum set, which is a separate, governed mechanism — deadlines do not invoke it).
- A required step blocked ⇒ dependent releases blocked via the gate's existing checks.
- A deadline without a source binding is confidence `uncertain` by construction.

### Verifier implications

None.

### Surface and programme slot

Console + core. Programme slot: **Batch 9 (risk/workflow cluster; RFC-056 inputs)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic appeal route shows the records-request step blocked and the deadline escalating review priority, with the release still fully gated.

### Risks and constraints

Jurisdiction-specific content creeping into the engine — recipes carry content; the engine stays generic.
