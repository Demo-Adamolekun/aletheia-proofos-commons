# RFC-066 — Correlation Identifiers Across the Custody Chain


### Status

Proposal. Tier 1 — build next. **Directed to build 2026-12-02 (superseding the Hold logged in Annex B, 2026-12-01); implemented in the change that adds this document to the published series.**

### Provenance

Source: the pasted "ALETHEIA PROOFOS v16.0.0 — Definitive GitHub Codespaces Build and Verification Guide" (prepared 4 November 2026; pasted 2026-12-01; unverified lineage — a reconstruction source, not verified original source code). The guide's acceptance criterion 1 requires that "every action is scoped to a tenant, matter, attributable actor, **and correlation identifier**," and its Work Package 02 (WP02) requires correlation identification and request provenance at the edge. The current codebase satisfies the tenant, matter and actor scoping; the correlation identifier is the one unmet quarter of that criterion. This Request for Comments (RFC) specifies it, in the current codebase's terms.

### In plain words

One piece of institutional work rarely happens inside one request. A caseworker uploads a document; the system scans it; a reviewer is notified; the reviewer approves; a worker process dispatches the release; an auditor later exports the package. Today each of those steps is recorded, but nothing ties the *steps of one piece of work* together: every web request gets its own short-lived request number, and the steps that happen later — in background processes, hours afterwards — carry no link back to the step that started them. When something goes wrong, or when an auditor asks "show me everything that happened because of *this* submission," the answer is archaeology: timestamps, guesswork, and hope. This document proposes one correlation identifier (a correlation ID: a single reference code) issued when a piece of work begins, carried by every record, log line, background job and export that the work touches, so the whole story of one piece of work can be pulled from the record by one lookup. The identifier is a label, not a key: it grants nothing, proves nothing by itself, and knowing it gives nobody any power. It exists so that the records the system already keeps can be *followed*. The change that publishes this document also implements it: the identifier is issued at the edge, carried in chain-event payloads, inherited by the dispatchers from the record they act on, listed in every export's manifest, and checked by both independent verifiers.

### Summary

This proposes a correlation identifier issued at the edge when a unit of work begins, propagated through chain events, logs, asynchronous jobs and exports, with a coverage audit that fails on any record in the chain that lacks one — completing the scoping requirement (tenant, matter, actor, correlation identifier) that the rest of the system already meets.

### Source concept

The guide treats the correlation identifier as part of an action's *scope*, on the same level as tenant and matter: not a debugging nicety but a property every action must have, established at the edge (WP02: "tenant, actor, role, matter scope, correlation ID, and request provenance at the edge"). The current codebase establishes the other three at the edge and generates only a per-request `requestId` in the HTTP layer, which dies with the request. Every downstream artefact of the same work — chain events written by the worker, dispatcher deliveries, exports — is therefore correlatable only by matter and time. This RFC adopts the guide's placement of the identifier (edge-issued, scope-level) and its level (a requirement with a coverage test), not any v16 format.

### Problem

- **Work outlives requests.** The release flow spans interactive requests, an in-process dispatcher, and asynchronous jobs. A per-request identifier cannot name that span; the most consequential steps (dispatch, delivery, export) are exactly the ones it does not reach.
- **Incident reconstruction is manual.** "Everything that happened because of this submission" is currently answered by matter-scoped queries plus time-window guessing across logs and chain events — slow, and silently incomplete when a step falls outside the guessed window.
- **No coverage obligation exists.** Even where identifiers are carried, nothing in the test suite asserts that *every* chain event carries one, so propagation decays one new code path at a time, invisibly.

### Proposal

Specify **correlation identifiers** as a chain-wide scoping field.

- **Issued at the edge, once per unit of work.** When a request begins a unit of work, the edge issues a correlation identifier (or honours an inbound one from a trusted internal caller, recorded as supplied). Every subsequent request that continues the same unit of work — the review of the draft the first request created, the approval, the dispatch trigger — carries the same identifier, linked through the records it acts on: a step acting on a record inherits that record's originating correlation identifier unless the profile declares the step a new unit of work, in which case the new identifier records its parent.
- **Carried everywhere the work goes.** The identifier is a field on: every chain event; every structured log line (alongside the existing per-request `requestId`, which stays); every asynchronous job and outbox/dispatch record; and every exported evidence package, whose VerificationManifest lists the correlation identifiers its contents span.
- **Provenance is recorded.** Each identifier's record states where it came from: edge-issued, inherited from a named record, or supplied by a named internal caller. An identifier that appears from nowhere is a conformance finding.
- **Coverage is audited.** A conformance check — in the architecture/coverage test family the codebase already runs — enumerates chain events and fails on any event, job, or export lacking a correlation identifier or a recorded provenance. The guide's criterion is a test, not an intention.
- **The identifier authorises nothing and identifies no one.** It names a unit of work, not a person; it is not a credential, not a capability, and possession of it grants no access. Access to the records it correlates remains governed by tenant scope and role, exactly as today.

### Data model / schema

```jsonc
// CorrelationScope — carried by chain events, jobs, logs and exports
{
  "correlationId": "corr_<uuid>",
  "origin": "edge",                  // edge | inherited | internal_caller
  "parentCorrelationId": "corr_<uuid> | null",
  "originatingRecordRef": "string | null"  // the record a continuation
                                           // step inherited from
}

// VerificationManifest gains:
//   "correlationIds": ["corr_<uuid>", …]   // every unit of work the
                                           // package's contents span
```

Invariants:

- Every chain event carries exactly one correlation identifier; an event with none is unrepresentable in the schema, not merely unusual.
- Inheritance is by record, not by clock: a step's identifier is determined by the record it acts on or by an explicit new-unit declaration — never by "the most recent identifier seen."
- Identifiers are never reused, and a parent link, where present, always resolves.

### Gate & Proof Spine integration

- The gate neither reads nor requires correlation identifiers to decide; they are scope metadata on the records it already evaluates. A release whose records span two units of work is ordinary (drafted Tuesday, approved Friday) and the manifest says so.
- Both offline verifiers gain the enumeration check only: a package lists its correlation identifiers, and every included record's identifier is in the list.
- Replay (RFC-013, ReplayVerification) gains a natural unit: replaying one correlation identifier replays one unit of work end to end, which is the granularity auditors actually ask for.

### API sketch

```
GET    /api/v1/correlation/{correlationId}
                                   -> 200 Every chain event, job and export
                                          carrying the identifier, in order
                                          (tenant-scoped; role-checked)
GET    /api/v1/matters/{matterId}/correlation-coverage
                                   -> 200 Coverage report: records with and
                                          without identifiers, by kind
```

### Security & threat considerations

- **Identifier as capability creep:** a correlation identifier treated as a lookup key that bypasses authorisation ("I have the ID, show me the work"). Mitigation: the lookup endpoint is tenant-scoped and role-checked like every other; the identifier confers nothing, and its schema names it a label.
- **Cross-tenant correlation:** one identifier spanning two tenants would weld their records together. Mitigation: identifiers are tenant-scoped at issuance; inheritance across a tenant boundary is refused and recorded, and federation (RFC-022) exchanges artefacts, never identifiers.
- **Provenance forgery:** an internal caller supplying identifiers to stitch unrelated work into one story. Mitigation: supplied identifiers are recorded as supplied, by whom; the coverage audit reports supplied-origin identifiers distinctly, so stitching is visible rather than silent.

### Tests & conformance

- Propagation vectors: a full release flow (submit → review → approve → dispatch → deliver → export) in which every chain event, job and manifest entry carries the originating identifier.
- Inheritance vectors: a step acting on an existing record inherits its identifier; a declared new unit of work carries a parent link that resolves.
- Coverage vectors: an event written by a new code path without the field fails the conformance check; a cross-tenant inheritance attempt is refused and recorded.
- Verifier vectors: a package whose manifest omits an included record's identifier (non-conformant); a package listing exactly its records' identifiers (accepted).

### Rollout

1. Field added and populated at the edge and in the event writer; historical records are *not* backfilled — coverage is reported from adoption forward, and pre-adoption records are reported as pre-adoption, never silently assigned identifiers.
2. Propagation through jobs, dispatcher and exports; the correlation lookup enabled for operators.
3. Coverage audit enforced in CI; strict verifier profile requires the manifest enumeration.

### Non-goals

- Not a tracing system: no spans, no timings, no vendor telemetry format. The identifier correlates records; performance observability stays with the existing metrics machinery.
- Not a session or workflow identifier: it names a unit of work for the record, and workflow state remains the authorisation state machine's business.
- No retroactive history: the past stays unlabelled rather than acquiring invented labels.

### Open questions

- What is the right default granularity of a "unit of work" — one submission's full journey to delivery, or one actor's one sitting? The inheritance-by-record rule makes either expressible; a profile default must be chosen, and chosen defaults shape what auditors learn to ask for.
- Should evidence packages *require* a single correlation identifier (forcing exports to be per-unit-of-work), or is the spanning list the right permanent form?

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — not implemented. Staged privately per the standing practice of 2026-11-30; publication is a separate, recorded decision.
