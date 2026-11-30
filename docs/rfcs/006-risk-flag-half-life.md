# RFC-006 — Risk Flag Half-Life


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Suppose a reviewer doubts a document in a case file: its source looks unclear, or another record disagrees with it. Today that worry may sit in a comment and be forgotten. This document proposes a signed risk flag attached to the case, document, or claim. The flag states its type, how serious it is, and whether the evidence is still unchecked, has been checked, or has been damaged or contradicted. A flag ends only in two ways: someone signs a reason for dismissing it, or a decision record that names it closes. It never quietly expires. The main measure is simple: how long it takes for half of all raised flags to clear. Flags describe evidence, never a person's character. This is a proposal on paper, not something the software does today, and nothing in it can approve anything by itself. Reviewers and case staff would use it if built.

### Summary

This adds a risk flag: a signed note attached to a case, document, or claim, with a type, a seriousness level, and a state showing whether the evidence has been checked. A flag ends only when someone signs a reason for dismissing it, or a decision record that names it closes. It never fades away on its own. Its main measure is how long it takes for half of raised flags to clear.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **Shadow Flags** — unresolved risk markers raised during the decision loop, tracked until they clear — combined with **FigState** (labels for how ready a piece of evidence looks: Unripe / Ripe / Bruised), a confidence state attached to observations in the source material's Cognitive Pattern Unit schema. The source material also specifies a "Shadow Flag half-life" metric: the time by which half of raised flags have cleared, with a target reduction after the first Resolution Path.

### Problem

ProofOS records evidence and decisions, but has no first-class representation of an *unresolved concern*: a document whose provenance (where it came from and how it has been handled) is doubtful, a claim awaiting corroboration, a reviewer note that something looks wrong. Such concerns currently live in comments and memory. They are not counted, not aged, and not visibly connected to the decision that eventually resolved them — so an institution cannot answer "how long do our doubts stay open, and are we getting faster at resolving them?"

### Proposal

Introduce a **risk flag**: a signed object raised against a matter, document, or claim, carrying a category, a severity, and an **evidence confidence state** mapped from FigState:

- `unripe` → **unassessed**: raised, not yet examined.
- `ripe` → **assessed**: examined; the concern is substantiated or dismissed with reasons.
- `bruised` → **impaired**: the underlying evidence is damaged, contradicted, or withdrawn (interacts with RFC-007).

A flag's lifecycle ends in one of two ways: **dismissed** (assessed, with a signed reason) or **resolved**, which happens only when a ResolutionPath (RFC-001) that references the flag closes. Flags do not expire silently.

The headline metric is **flag half-life**: using the Kaplan–Meier estimator (a standard statistical method that estimates timing while counting still-open cases fairly) over flag lifetimes (raised → dismissed/resolved, with still-open flags treated as censored observations), the time by which 50% of flags have cleared. The dashboard shows half-life per scope and per period, alongside open-flag counts by age band. This is an **operational metric only**. A flag describes the state of evidence about a matter; it is not, and must never be presented as, a psychological assessment of any person.

### Data model / schema

```jsonc
{
  "type": "risk_flag",
  "flagId": "flag_<uuid>",
  "matterId": "matter_<uuid>",
  "targetRef": "string",               // document, claim, or packet the flag attaches to
  "category": "provenance",            // provenance | contradiction | corroboration_pending | completeness | custom
  "severity": "medium",                // low | medium | high | critical
  "confidenceState": "unripe",         // unripe (unassessed) | ripe (assessed) | bruised (impaired)
  "state": "open",                     // open | dismissed | resolved
  "raisedBy": "actor_<uuid> | stage:observe",
  "raisedAt": "RFC3339",
  "assessment": null,                  // { "assessedBy", "at", "notes", "signedEventId" } when assessed
  "dismissal": null,                   // { "dismissedBy", "at", "reason", "signedEventId" } — reason required
  "resolution": null,                  // { "resolutionPathId", "closedEventId", "at" } — set only by RFC-001 closure
  "history": ["ev_<uuid>"]             // every state change is a signed chain event
}
```

Derived metric (computed, not stored as truth):

```jsonc
{
  "type": "flag_half_life_report",
  "scopeId": "scope_<uuid>",
  "period": { "from": "RFC3339", "to": "RFC3339" },
  "estimator": "kaplan-meier",
  "flagsRaised": 0,
  "flagsCleared": 0,
  "flagsCensoredOpen": 0,
  "halfLifeDays": 0.0,                 // null if fewer than half the cohort cleared
  "openByAgeBand": { "0-7d": 0, "8-30d": 0, "31-90d": 0, "90d+": 0 }
}
```

Invariants:

- `resolution` can be set only by the gate at ResolutionPath closure; no API sets it directly.
- A `critical` flag in state `open` is surfaced on the matter view and in any export manifest for that matter.
- Confidence-state transitions are signed events; `bruised` requires a reason referencing the damaging evidence (for example a failed verification under RFC-007).

### Gate & Proof Spine integration

- **Flags authorise nothing and block nothing by themselves in this RFC.** Whether an open critical flag should block release is deliberately left to policy (see Open questions); the Mint Guard (RFC-002) can be configured to include open critical flags in its evidence-adequacy computation, but that is a configuration choice, not a default claimed here.
- Flag events are Ed25519-signed (signed using Ed25519, a digital signature method) chain events in the Merkle log (a sealed list where later changes show); exports include open and historical flags for the matter, and the offline verifiers check flag lifecycle consistency (no resolution without a corresponding closure event; no dismissal without a reason event).
- Half-life reports are computed from the signed event history, so a verifier — or any reviewer with an export — can recompute them.

### API sketch

```
POST   /api/v1/matters/{id}/risk-flags                -> 201 RiskFlag
POST   /api/v1/risk-flags/{id}/assessments            -> 201 signed assessment event
POST   /api/v1/risk-flags/{id}/dismissals             -> 201 signed dismissal event (reason required)
GET    /api/v1/matters/{id}/risk-flags?state=open     -> 200 [RiskFlag]
GET    /api/v1/scopes/{id}/flag-metrics               -> 200 flag_half_life_report
```

Feature flag: `risk_flags_enabled`, default off outside pilot matters.

### Security & threat considerations

- **Flag flooding:** an actor (or a compromised Observe stage, RFC-004) could raise flags to bury a matter in process. Mitigations: raising is rate-limited per actor, all raises are signed and attributable, and dismissal with reason is cheap — the cost asymmetry is intentional and visible in the metrics.
- **Silent clearing:** because clearing requires either a signed dismissal-with-reason or a gate-executed ResolutionPath closure, a flag cannot disappear quietly; the half-life computation treats any flag lacking a clearing event as still open.
- **Stigmatisation risk:** flags attach to evidence and matters, never to a person's character. Exports show category and state, and UI copy must describe evidence state ("provenance unconfirmed"), not people. This is a correctness requirement, not a courtesy: a flag misread as a personal judgement would be a false claim about what the system measures.
- **Severity inflation/deflation:** severity changes are signed events with reasons, so post-hoc severity edits to improve half-life figures are detectable.

### Tests & conformance

- Lifecycle tests: raise → assess → dismiss with reason; raise → resolve via RFC-001 closure; attempt direct resolution via API (must refuse); dismissal without reason (must refuse).
- Metric tests: Kaplan–Meier half-life computed over synthetic cohorts with known clearance times, including censored (still-open) flags and the fewer-than-half-cleared case (must return null, not an estimate presented as fact).
- Evidence v2 conformance vectors (standard test cases that check the rules are followed): export containing flags in each state, verified by both offline verifiers; an export with a flag marked resolved but no closure event (both verifiers must reject).
- Adversarial tests: backdated raise; severity edited in store (signature failure); flag deleted from store (chain/Merkle inconsistency).

### Rollout

1. Flag schema and lifecycle API behind the flag, pilot matters only.
2. Dashboard metrics for one scope; half-life figures reviewed manually against the event log for one cycle before being relied on.
3. Optional Mint Guard configuration to count open critical flags in EADR (the share of claims checked and confirmed), decided after step 2 evidence.

### Non-goals

- No psychological diagnosis, profiling, or "shadow work" on clients, users, or staff — the source concept is used only as an operational pattern for unresolved-risk tracking.
- No automatic flag raising by AI classifiers in this RFC; flags are raised by humans or by defined verification failures (RFC-007).
- No flag-based blocking of releases by default.

### Open questions

- Should an open `critical` flag block export under the Mint Guard by default for pilot matters?
- What categories beyond the initial five do pilot matters actually need?
- Should half-life be reported per category, or only in aggregate, at pilot scale (small cohorts make per-category estimates unstable)?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
