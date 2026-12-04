# RFC-100 — Proof Degradation Signals and Maintenance Tasks

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 25 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S25 (2026-12-04). Extends revocation/supersession handling from events into ongoing state. Consumes RFC-085 (custody mismatches); feeds public verification status through the existing revocation/supersession channels only.

### In plain words

Proof can rot. A bound source gets superseded, an external artifact's hash stops matching, a receipt is replaced. Today those are events in a log. This RFC makes each one a *signal* — here is what decayed, how badly, and what to do — with a maintenance task attached, so a matter's proof state is something the institution tends, not something it assumes.

### Summary

Degradation signals (typed, severity-bearing, with a recommended action) emitted when proof state decays, each spawning a maintenance task (re-verify custody, refresh policy source, re-run replay, update verifier status). Degradation changes current-state views and can re-block dependent releases; it never edits history.

### Problem

- A released matter whose bound policy source is superseded keeps presenting as fully current until someone re-reads it.
- Public verification status has revocation/supersession channels; nothing upstream decides *when* a decay should travel down them — that decision is this RFC's signal review.

### Proposal

- **Signal + task objects** as sketched below, emitted by the subsystems that detect decay (custody re-verification, supersession handling, replay scheduling).
- **Effect discipline:** signals change current-state views and may re-block dependent releases; the historical record is untouched.
- **Public-status path:** a critical degradation on a released matter flags its public verification status *for review* through the existing channels — the signal itself does not rewrite public status.

### Data model / schema

```jsonc
{
  "signalId": "signal_<uuid>",
  "type": "custody_mismatch | source_superseded | source_unavailable | receipt_superseded | replay_failed",
  "severity": "low | medium | high | critical",
  "matterRef": "matter_<uuid>",
  "recommendedAction": "string"
}
// Maintenance task
{ "taskId": "task_<uuid>", "signalId": "signal_<uuid>", "type": "string", "dueAt": "RFC3339", "status": "open | done | waived" }
```

### Invariants and fail-closed behaviour

- Degradation never silently edits history; supersession is the only past-facing mechanism, as today.
- A critical degradation on a released matter flags its public verification status for review rather than leaving it clean.
- Dependent releases block while a critical signal on their inputs is unresolved.

### Verifier implications

Verifier-facing status changes ride the existing revocation/supersession channels — no new format without the both-verifiers rule.

### Surface and programme slot

Core + Console (matter health view). Programme slot: **Batch 11 (aggregation/external cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A bound policy source is superseded by a newer version; the matter shows a staleness signal and a refresh task until the new version is bound and the dependent claims re-checked.

### Risks and constraints

Alert fatigue — severities and task batching are specified from the start.
