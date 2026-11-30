# RFC-001 — ResolutionPath Ledger


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a clinic decides to change how a case is handled. Today that decision may live in email or memory, so later no one can show who agreed, who objected, or whether it worked. This document proposes a signed decision record for each case. The record states the decision, the result expected, the risk accepted, and clear tests for success. It names who approved and who disagreed. Disagreement stays in the record forever; it can be answered, but not edited or deleted. The record can close only when the tests pass against a later signed snapshot of the case. This does not make decisions, predict results, or approve anything by itself. It is a proposal on paper, not something the software does today. If it were ever built, staff who make and review case decisions, and anyone later checking that work, would use it.

### Summary

This adds a signed decision record for a case, tied to its evidence packets. It states what was decided, what effect was expected, how much risk was accepted, and tests a computer can check. It lists who approved and who disagreed. Disagreement can be answered but never edited or deleted. The record closes only when those tests pass against a later signed snapshot of the case.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **ResolutionPath** object (with `predictedMetricDeltas`, `riskBudget`, `acceptanceTests`, `approvers`, `dissenters`) combined with the ProofOS **ProofPacket** — the signed evidence package the baseline already produces.

### Problem

A ProofPacket proves what happened: which records existed, who signed what, and whether the chain verifies. It does not record what was *decided* about a matter, what outcome was expected, what risk was accepted, who approved, who disagreed, or whether the expected outcome actually occurred. Decisions therefore live in email, memory, and meeting notes — outside the proof system whose purpose is to make institutional decisions auditable. A reviewer can verify the evidence and still be unable to reconstruct the decision.

### Proposal

Add a `ResolutionPath` as a first-class signed chain object. A ResolutionPath is opened against a matter and one or more ProofPackets, states a decision and its predicted effects, carries an explicit risk budget and machine-checkable acceptance tests, and records approvers and dissenters. It closes only when its acceptance tests verify against a later signed snapshot of the matter state (see Gate & Proof Spine integration). Dissent is a permanent part of the record: a dissenting entry can be answered, but never edited or deleted.

Proposed module: `core/resolution-path.ts`, with migrations for both supported stores following the baseline's existing migration conventions.

### Data model / schema

```jsonc
// ResolutionPath — canonical JSON, signed as a chain event
{
  "type": "resolution_path",
  "resolutionPathId": "rp_<uuid>",
  "matterId": "matter_<uuid>",
  "scopeId": "scope_<uuid>",
  "version": 1,
  "state": "open",               // open | pending_verification | closed | closed_with_exceptions | withdrawn
  "title": "string",
  "decisionStatement": "string",
  "proofPacketRefs": [
    { "packetId": "pp_<uuid>", "packetHash": "sha256:<hex>", "merkleLeafIndex": 0 }
  ],
  "predictedMetricDeltas": [
    {
      "metric": "string",        // e.g. "median_days_to_file"
      "unit": "string",
      "baselineValue": 0,
      "predictedValue": 0,
      "direction": "increase",   // increase | decrease
      "horizonDays": 14
    }
  ],
  "riskBudget": {
    "maxAcceptableRisk": "string",
    "riskNotes": "string",
    "reversible": true,
    "rollbackPlanRef": "string | null"
  },
  "acceptanceTests": [
    {
      "testId": "at_<uuid>",
      "kind": "metric_threshold", // metric_threshold | document_present | approval_recorded | custom_predicate
      "expression": "string",     // evaluated server-side against a signed snapshot; see Security
      "expected": "string",
      "evaluatedAgainstSnapshotId": "snap_<uuid> | null",
      "result": null              // null | "pass" | "fail" — set only by the gate at closure attempt
    }
  ],
  "approvers": [
    { "actorId": "actor_<uuid>", "role": "string", "decision": "approve", "signedEventId": "ev_<uuid>", "at": "RFC3339" }
  ],
  "dissenters": [
    { "actorId": "actor_<uuid>", "role": "string", "statement": "string", "signedEventId": "ev_<uuid>", "at": "RFC3339" }
  ],
  "openedBy": "actor_<uuid>",
  "openedAt": "RFC3339",
  "tsaTokenRef": "string | null",      // RFC 3161 CMS/X.509 token anchoring openedAt
  "closure": null                       // set at closure: { "closedBy", "closedAt", "snapshotId", "testResults": [...], "tsaTokenRef" }
}
```

Invariants:

- `approvers` and `dissenters` are append-only arrays; entries are references to independently signed chain events, not free text inserted by the object owner.
- `state` transitions are themselves signed chain events; the object above is the materialised view of those events.
- A `ResolutionPath` with any recorded dissent can still close, but closure records the dissent refs it closed over.

### Gate & Proof Spine integration

- **The ResolutionPath authorises nothing.** Opening, approving, or dissenting on a path does not release, export, or alter any matter record.
- **Closure is a gate decision.** The server-side gate evaluates each `acceptanceTests` expression against a *later signed snapshot* — a snapshot whose chain head and Merkle inclusion proof (proof that an entry belongs in a sealed list where later changes show) post-date the path's opening event. If any test fails or cannot be evaluated, the gate refuses closure and records the refusal as a signed event with the failing test IDs.
- Opening and closure events are Ed25519-signed (signed using Ed25519, a digital signature method) chain events; opening and closure times are anchored by RFC 3161 CMS/X.509 timestamp tokens verified through the baseline path.
- The offline JS and Python verifiers gain a `resolution_path` check: given an export, they verify the signature chain, the snapshot ordering (closure snapshot strictly after opening), and that every acceptance test marked `pass` is consistent with the snapshot contents included in the export.

### API sketch

```
POST   /api/v1/matters/{matterId}/resolution-paths            -> 201 ResolutionPath (state: open)
GET    /api/v1/matters/{matterId}/resolution-paths            -> 200 [ResolutionPath]
GET    /api/v1/resolution-paths/{id}                          -> 200 ResolutionPath
POST   /api/v1/resolution-paths/{id}/approvals                -> 201 signed approval event
POST   /api/v1/resolution-paths/{id}/dissent                  -> 201 signed dissent event
POST   /api/v1/resolution-paths/{id}/closure-attempts         -> 200 { decision: "closed" | "refused", testResults: [...] }
POST   /api/v1/resolution-paths/{id}/withdraw                 -> 200 ResolutionPath (state: withdrawn)
```

All mutating endpoints require an authenticated session and the matter-level permission the baseline already enforces; closure attempts additionally require step-up authentication, consistent with other gate actions.

### Security & threat considerations

- **Acceptance-test expressions are an injection surface.** Expressions must be a restricted predicate language (comparisons over named snapshot fields), parsed and evaluated server-side — never `eval`, never client-supplied code. Unknown fields or operators fail closed.
- **Snapshot substitution.** Closure must bind to a snapshot ID whose hash (a short fingerprint of the exact contents) and Merkle inclusion proof are recorded in the closure event; otherwise an operator could close a path against a favourable stale snapshot. The ordering invariant (snapshot after opening) is verifier-checked, not merely server-asserted.
- **Dissent suppression.** Because dissent entries are independent signed events referenced by the path, deleting a reference is detectable: verifiers check that every dissent event in the chain for the matter appears in exactly one path's `dissenters` list or is explicitly marked out of scope by a signed event.
- **Approval forgery.** Approvals count only if the referenced signed event verifies under the approver's registered key and the actor held the named role at that time.

### Tests & conformance

- Evidence v2 conformance vectors (standard test cases that check the rules are followed): valid open/approve/close path; closure against a pre-opening snapshot (must refuse); closure with a failing test (must refuse); path closed over recorded dissent (must verify, dissent present in export); tampered `predictedMetricDeltas` after signing (both verifiers must reject).
- Mutation/adversarial tests: flip a test `result` in the store (verifier must reject — results are derived, not stored as truth); replay an approval event onto a second path (must reject — events bind `resolutionPathId`); attempt closure via direct database write bypassing the gate (chain verification must fail).
- Unit tests for the predicate evaluator, including malformed expressions failing closed.

### Rollout

1. Schema and migrations behind a feature flag, `resolution_paths_enabled`.
2. Read/write API with gate-enforced closure; console shows paths read-only.
3. Conformance vectors merged; both verifiers updated in the same change.
4. Flag enabled for pilot matters only; closure refusals logged and reviewed before general enablement.

### Non-goals

- No automatic decision-making: a ResolutionPath records human decisions; it does not generate or execute them.
- No prediction engine: `predictedMetricDeltas` are human-stated expectations (forecast scoring is RFC-005).
- No deletion or editing workflow for dissent, approvals, or closed paths.

### Open questions

- Should `closed_with_exceptions` require a higher approval quorum (the required number of approvers) than ordinary closure?
- What predicate vocabulary is sufficient for pilot matters without growing into a general rule engine?
- Should withdrawal of an open path require a stated reason as a signed event?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
