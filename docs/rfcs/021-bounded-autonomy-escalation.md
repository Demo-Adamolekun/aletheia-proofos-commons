# RFC-021 — Bounded Autonomy & Escalation Ladder


### Status

Proposal. Tier 1 — build next.

### In plain words

Some tasks are low risk, like sending a document to a review queue. Others, like sending a letter to a client or moving money, should always need a person. This document sets four levels to keep that difference clear. At the lowest levels the system only watches, or suggests and a person decides. At the next level it may act alone, but only for tasks listed in a signed permission, with limits and an expiry date, and each act is still recorded and checked. Some tasks are on a never-alone list and no permission can cover them. If warning signs appear, work at that level stops and a person takes over. Any authorised signer can cancel a permission at once. This is a proposal on paper, not something the software does today, and it cannot approve or authorise anything by itself. If built, it would affect staff who grant permissions, staff who respond when work is handed to them, and clients whose cases involve the tasks covered.

### Summary

This sets four levels for how much the system may do, set per kind of action. Level 0 is watch only. Level 1 is suggest only, the usual limit. Level 2 may act only for kinds in a signed permission, recorded and checked. Level 3 may never act alone: adopting rules, sending to clients, money, and filings. Warning signs hand control to a person. Any authorised signer can cancel a permission at once.

### Source concept

The later phases of the Santa Barbara Legal Clinic's proprietary ChessmanOS **SBLC Co-Pilot Deployment** document (the fourth body of source material), principally Phases 10–13, propose progressively autonomous operation: "autonomous decision orchestration" over live telemetry, Recursive Option Ranking with preemptive **Shadow Contracts**, automatic corrective interventions when deviation exceeds risk-entropy thresholds, dynamic allocation of Milestone Tokens to incentivise adoption, and a "fully autonomous, self-optimizing operational system" as the stated end state. This RFC takes that ambition seriously and replaces its mechanism: autonomy in a proof system is not a phase you arrive at, it is a set of scoped, signed, revocable exceptions to human decision-making — each one narrower than the rhetoric that proposed it.

### Problem

Left unaddressed, the source's autonomy language contradicts the foundations this series is built on. RFC-012 says only a signed human Commit advances a path; RFC-015 fixes which computations may be model-driven; the governing principle says the Proof Spine authorises. "Automatic corrective intervention" and "preemptive Shadow Contracts" describe a system that acts first and records later — the exact inversion of the packet-binding rule (RFC-014), under which an action with no packet and no authorisation behind it is not supposed to be representable at all. Yet a flat "no autonomy ever" is also wrong: pilots generate high volumes of low-risk, reversible, well-understood actions (routing a document to a review queue, opening a flag-review card) where requiring a human signature per instance adds latency without adding judgement. What is missing is a ladder: named levels of permitted autonomy, a signed instrument that grants each level per action class, hard classes that no grant can cover, and escalation (handing control to a named person) that fires on defined triggers rather than on the system's confidence.

### Proposal

Adopt a four-level **Autonomy Ladder**, applied per action class, per scope:

- **L0 — Observe.** Ingest, compute, display. No recommendations leave the system. (RFC-019 Phase C begins here; RFC-020 ingestion operates here.)
- **L1 — Recommend.** Advisory outputs under RFC-012: ranked paths, flags, draft proposals. Humans decide everything; the system executes nothing. This is the default ceiling for any new scope, action class, or pilot.
- **L2 — Act Within Envelope.** The system may execute **only** action classes enumerated in a signed, versioned **Autonomy Envelope**. Each envelope entry names: the action class; scope limits; preconditions that must hold at execution time; maximum blast radius (the largest effect a single execution may have, stated in the class's own units); expiry; and the human signer who granted it. Every L2 execution still writes a Proof Packet and passes the server-decides gate — the envelope is a standing, bounded pre-authorisation checked by the gate, not a bypass of it. An action whose class, scope, or preconditions are not covered does not execute; it falls back to L1.
- **L3 — Never Autonomous.** An explicit, non-grantable list: policy or clause adoption and supersession; any client-facing send (see RFC-017); anything touching funds, payments, or financial state; any legal filing or submission to a court or agency; changes to envelopes, thresholds, or RFC-015 policy themselves; and any action recorded as irreversible in its RFC-019 Phase D plan. No envelope may enumerate an L3 class, and an envelope purporting to do so is invalid in full, not merely in that entry.

Escalation and revocation:

- **Escalation triggers** halt L2 execution in the affected scope and route to a named human: a Risk Entropy threshold crossing (RFC-020); an RFC-016 shadow-review escalation; a dual-verifier divergence (RFC-003); an envelope precondition failure at execution time; or an Integration Health failure on a connector the action depends on. Escalation is itself recorded as a packet; L2 resumes only on a recorded human decision.
- **Kill switch.** Any authorised signer may revoke an envelope, in whole or per entry, with immediate effect. The revocation (cancelling a signed permission, so it no longer allows action) is a signed packet; executions after the revocation timestamp fail at the gate even if already queued.
- **Envelope lifecycle.** Grants and revocations are signed configuration under RFC-015's policy-versioning rule: versioned, timestamped, attributable to a named human, and never edited in place.

Two statements this RFC makes without qualification:

- **Autonomy is a scoped exception granted by the Proof Spine, never a default, a phase, or an emergent property of good metrics.** A scope with no envelope operates at L1 at most, however well its pilot is going.
- **No token or incentive mechanism is involved.** The source's dynamic Milestone Token allocation is excluded (see RFC-008's non-goals and the fourth-review amendments in the series README); envelopes are granted by humans for operational reasons and recorded as configuration, not earned, staked, or traded.

### Data model / schema

```jsonc
// Autonomy Envelope — signed, versioned configuration (RFC-015 policy rule)
{
  "envelope_id": "ENV_...",
  "version_id": 1,
  "lineage_parent": "envelope version | null",
  "tenant_id": "TEN_001",
  "scope": "string",
  "granted_by": "actor_id",            // named human signer
  "granted_at": "RFC3339",
  "grant_packet": "PKT_...",
  "entries": [
    {
      "action_class": "string",         // must not be an L3 class
      "scope_limits": "object",         // class-specific bounds
      "preconditions": ["string"],      // checked by the gate at execution time
      "max_blast_radius": "object",     // largest permitted single effect
      "expires_at": "RFC3339"
    }
  ],
  "revocation": null                    // or { "revoked_by": "actor_id",
                                        //      "revoked_at": "RFC3339",
                                        //      "revocation_packet": "PKT_...",
                                        //      "entries": "all | [indices]" }
}

// L2 execution record — an ordinary Proof Packet, classified for audit
{
  "packet_type": "execution",
  "autonomy": {
    "level": "L2",
    "envelope_id": "ENV_...",
    "envelope_version": 1,
    "entry_index": 0,
    "preconditions_checked": ["string"],  // with the values observed
    "blast_radius_observed": "object"     // must be <= entry.max_blast_radius
  }
}
```

Invariants:

- An L2 execution packet is valid only if the envelope version it cites was unrevoked and unexpired at execution time, the action class matches an entry, and `blast_radius_observed` is within the entry's maximum.
- An envelope containing an L3 action class is invalid in full; the gate rejects every execution citing it.
- Escalation state is per scope: while a scope is escalated, L2 executions in that scope fail at the gate until a resumption decision packet exists.
- Envelope versions form a lineage (RFC-014 supersession rule); the gate evaluates against exactly one version — the latest unrevoked one at execution time.

### Gate & Proof Spine integration

- The gate remains the decision point for every execution, L2 included: the envelope is an input the **server-decides** gate checks, alongside preconditions and blast radius — it is not a client- or agent-held capability.
- Grants, revocations, escalations, and resumptions are Ed25519-signed (Ed25519 is a digital signature method that lets others check who signed) chain events, anchored in the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); envelope versions are configuration under RFC-015's signed policy-versioning rule, so "what autonomy existed at time T" is answerable from the chain alone.
- Execution packets are ordinary packets: the offline JavaScript and Python verifiers can check, for any L2 action, which envelope version authorised it, who granted that envelope, and whether it was live at the time — without trusting the executing service.
- Escalation triggers consume existing machinery rather than inventing new signals: RFC-020 entropy crossings, RFC-016 escalations, RFC-003 divergences. This RFC defines what those signals *do* to autonomy, not the signals themselves.
- Nothing in this RFC moves any computation across RFC-015's determinism boundary: envelope checks, precondition evaluation, and blast-radius comparison are deterministic gate-path computations.

### API sketch

```
POST   /api/v1/autonomy/envelopes                -> 201 Envelope (signed grant;
                                                     L3 entries reject the whole grant)
GET    /api/v1/autonomy/envelopes                -> 200 [Envelope] (?scope=&live=true)
POST   /api/v1/autonomy/envelopes/{id}/revoke    -> 201 Revocation packet (immediate)
POST   /api/v1/autonomy/scopes/{scope}/resume    -> 201 Resumption decision packet
                                                     (named human; clears escalation)
GET    /api/v1/autonomy/scopes/{scope}/state     -> 200 { ceiling, escalated, triggers }
```

There is deliberately no API for executing an action: execution flows through the existing gate endpoints, which consult envelope state. Autonomy has no side door.

### Security & threat considerations

- **Envelope creep:** grants widening entry by entry until L2 covers what was meant to stay human. Mitigation: envelopes are versioned and diffable, expiry is mandatory, blast radius is per entry, and every widening is a new signed version attributable to a named signer — creep is possible only in the open, on the record.
- **Precondition gaming:** an actor (human or model) arranging conditions so a check passes formally while its intent fails. Mitigation: preconditions are evaluated by the gate over packet-backed state, not over caller-supplied values; precondition failures escalate rather than retry silently.
- **Stale authorisation:** queued executions landing after revocation or expiry. Mitigation: the gate checks envelope liveness at execution time, not at queue time; post-revocation executions fail.
- **Escalation fatigue:** triggers firing so often that humans resume reflexively. Mitigation: escalation and resumption are both packets, so resumption patterns are auditable; a scope whose resumptions outpace its executions is visible in RFC-018 read models and is itself a Phase E concern under RFC-019.
- **L3 laundering:** decomposing a never-autonomous act (e.g. a client-facing send) into L2-sized pieces (draft, address, attach, transmit). Mitigation: action classes are defined by effect, not by step; the gate classifies by the effect the execution produces, and class definitions are part of the signed envelope configuration reviewers see.

### Tests & conformance

- Evidence v2 conformance vectors (test cases that check a system follows the rules in this document): an execution citing an expired envelope (must fail); an execution citing a revoked envelope version (must fail); an envelope grant containing an L3 class (grant must be rejected in full); an execution whose observed blast radius exceeds its entry maximum (must fail and escalate); an L2 execution attempted in an escalated scope (must fail until a resumption packet exists).
- Verifier test: given a fixture chain, both offline verifiers reconstruct the autonomy state of a scope at an arbitrary past timestamp — ceiling, live envelope version, escalation status — and agree exactly.
- Fallback test: an action whose class is absent from the live envelope produces an L1 advisory output and no execution, across all fixture action classes.
- Kill-switch test: revocation issued while executions are queued results in zero post-revocation executions in the fixture run.

### Rollout

1. Ladder and L3 list published; all existing and pilot scopes explicitly recorded at L0/L1 (the current de facto state) so the absence of autonomy is a recorded fact, not an assumption.
2. Envelope machinery built and conformance-tested with synthetic action classes only.
3. First real envelope, if any, granted for a single low-risk reversible class in a single pilot scope during RFC-019 Phase D, with a short expiry, and reviewed at that pilot's Phase E before any renewal or widening.

### Non-goals

- No "Shadow Contracts": preemptive instruments that bind parties or trigger effects ahead of a human decision are not adopted in any form. What the source reaches for — preparation before a decision point — is served by L1 advisory drafts and RFC-013 counterfactual replay, which bind nothing.
- No autonomy roadmap toward a "self-optimizing system": this RFC defines a ceiling structure, not a trajectory. Future widening requires future signed grants, each argued on its own evidence.
- No token, staking, or incentive mechanism participates in granting, exercising, or revoking autonomy.

### Open questions

- What is the right default expiry for a first envelope — days, or the remainder of the pilot phase that granted it?
- Should resumption after escalation require a different human than the one who granted the envelope (separation of duties), or is a named decision sufficient?
- How should blast radius be expressed for action classes whose effect is informational (e.g. notifications) rather than stateful?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
