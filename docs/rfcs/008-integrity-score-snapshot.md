# RFC-008 — Integrity Score Snapshot


### Status

Proposal. Tier 3 — specification only. **Do not build in the core repository.** This RFC specifies the permissible core-adjacent behaviour (a computed, decaying score snapshot) and places everything beyond it outside the core, in a separate perimeter-adapter specification that does not yet exist and is not authorised by this document.

### In plain words

Imagine two partner organisations use the system. One has a long recent record of packets that check out, questions answered quickly, and disagreements settled openly. The other does not. Today, staff judging how much extra checking each partner needs must rely on memory, so similar cases may be treated differently. This document proposes a regular signed snapshot: a score for an organisation, worked out only from records that can be checked, with older results fading over time. People could use it to help set how often extra identity checks are needed, which reviews come first, or whether a partner may be ready for wider work. It is never a score for a private person. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, partner organisations and the staff who review them would use it and be affected by it.

### Summary

This plan creates a signed score snapshot for an organisation, worked out regularly from records that can be checked, showing recent trustworthy behaviour. The score can help people decide checks and review order, but it decides nothing alone. The source's token schemes (a kind of digital coin), called ICM, IBL and ChessmanDEX, are ruled out completely, not just delayed.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **Integrity-weighted Autonomous Org template** (voting weight from a rolling, proof-backed integrity score, with decay and a human board/regulator backstop), together with the **Integrity-Collateral Multiplier (ICM)**, **Integrity-Backed Liquidity (IBL)**, and the integrity-weighted exchange concept **ChessmanDEX** (these three are token schemes — ways of turning a trust score into tradable digital coins or credit), in which fees and priority are shaped by an integrity oracle score.

### Problem

Institutions working with ProofOS accumulate a track record: packets that verify, forecasts that are borne out (RFC-005), flags that clear quickly (RFC-006), divergences resolved transparently (RFC-003). Today that track record has no compact, comparable representation, so every trust decision — how much step-up authentication to require, which reviews to prioritise, whether a pilot partner is ready for expanded scope — is made ad hoc, from memory, without an auditable basis. A score computed from signed proof artefacts could give those decisions a consistent, reviewable input.

The same idea, extended carelessly, becomes a token economy. That extension is the principal risk this RFC exists to foreclose (see the hard non-goals below).

### Proposal

Define an **Integrity Score Snapshot**: a periodic, server-computed, signed snapshot of a rolling score for an institution or partner scope, derived **only** from verifiable ProofOS artefacts:

- verification outcomes (share of claims verified, as in RFC-002's EADR (Evidence Adequacy Ratio — the share of claims that have been checked and passed) inputs),
- forecast accuracy where RFC-005 is enabled (supported vs. missed, with indeterminate excluded),
- risk-flag behaviour where RFC-006 is enabled (clearance times relative to cohort),
- divergence conduct where RFC-003 applies (halts resolved with tiebreaks vs. unresolved).

The score **decays**: contributions age out over a defined window, so the score reflects recent proof-backed behaviour, not ancient history. Each snapshot records its inputs and computation version, so any reviewer with the underlying export can recompute it.

Within the core system, a snapshot may be used only as an **advisory input** to:

- **step-up authentication frequency** (higher demonstrated integrity → fewer step-ups within policy bounds; lower → more),
- **review priority** (human reviewers see lower-scoring scopes earlier),
- **pilot eligibility assessment** (humans deciding partner scope may consult it).

Every such use is bounded by policy floors and ceilings that the score cannot move, and every consequential decision remains a human decision with a **human board / regulator backstop**: a person or body that can inspect the inputs, override the score's effect, and record that override as a signed event.

### Data model / schema

```jsonc
{
  "type": "integrity_score_snapshot",
  "snapshotId": "iss_<uuid>",
  "subjectScopeId": "scope_<uuid>",    // an institution/partner scope — never a private individual
  "computedAt": "RFC3339",
  "windowDays": 90,
  "decayModel": "exponential_half_life_45d",
  "computationVersion": "string",
  "inputs": {
    "verifiedClaimRatio": 0.0,
    "forecastSupported": 0,
    "forecastMissed": 0,
    "medianFlagClearanceDays": 0.0,
    "divergencesResolved": 0,
    "divergencesOpen": 0,
    "inputRefs": ["string"]            // refs to the signed artefacts each input derives from
  },
  "score": 0.0,                        // 0.0 – 1.0
  "previousSnapshotId": "iss_<uuid> | null",
  "tsaTokenRef": "string | null"
}

// Any operational effect of a score is a separate, human, signed event:
{
  "type": "score_effect_decision",
  "decisionId": "sed_<uuid>",
  "snapshotId": "iss_<uuid>",
  "effect": "step_up_frequency",       // step_up_frequency | review_priority | pilot_eligibility_input
  "decision": "string",
  "decidedBy": "actor_<uuid>",         // a human; the score itself decides nothing
  "overrideOfScoreImplication": false,
  "reasons": "string",
  "signedEventId": "ev_<uuid>"
}
```

Invariants:

- Subjects are institutional/partner scopes. The score is **never** computed for a private individual, a client, or a named staff member.
- Every input traces to signed artefacts via `inputRefs`; a snapshot with an untraceable input is invalid.
- Snapshots are append-only and chained via `previousSnapshotId`; a changed score is a new snapshot, never an edit.

### Gate & Proof Spine integration

- **The score authorises nothing.** It is not an input to the release gate's pass/fail logic, the Mint Guard's conditions (RFC-002), or ResolutionPath closure (RFC-001). Those remain artefact- and human-based. The score's permitted effects (step-up frequency within policy bounds, review ordering, eligibility *input*) are operational conveniences, each exercised through a human `score_effect_decision`.
- Snapshots are Ed25519-signed (Ed25519 is a widely used digital-signature method) chain events, timestamped via RFC 3161 CMS/X.509, with inputs committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show) — precisely so that the score itself is provable and contestable.
- The offline verifiers gain a recomputation check: given the referenced inputs, both verifiers recompute the score under the stated `computationVersion` and confirm the snapshot. A score that cannot be recomputed from proof artefacts must not be displayed or used.

### API sketch

```
GET    /api/v1/scopes/{id}/integrity-score            -> 200 latest IntegrityScoreSnapshot + inputs
GET    /api/v1/scopes/{id}/integrity-score/history    -> 200 [IntegrityScoreSnapshot]
POST   /api/v1/scopes/{id}/score-effect-decisions     -> 201 ScoreEffectDecision (human, step-up auth)
```

No write endpoint exists for the score itself; it is computed by a scheduled server job from signed inputs.

### Security & threat considerations

- **Risk reasoning — why the token mechanisms are excluded.** A legal proof system sells one thing: that its records can be trusted because nothing about them is for sale. Introducing a token, a collateral multiplier (ICM), integrity-backed liquidity (IBL), or an integrity-priced exchange (ChessmanDEX) inside that system would (a) create a financial incentive to inflate the very scores and verification outcomes the system exists to keep honest; (b) make the integrity measure a tradable asset, after which Goodhart's law applies with money behind it; (c) expose a legal-services institution to financial-regulatory obligations unrelated to its mission; and (d) hand any critic a one-line rebuttal — "their proof system has a coin" — that no amount of correct cryptography answers. The trust story is the product. Token economics inside the proof system would spend it.
- **Score gaming without tokens:** even unmonetised, inputs can be gamed (for example, registering only easy forecasts). Mitigations: inputs are ratios and medians over the full artefact set for the scope, snapshots expose their inputs, and eligibility decisions remain human.
- **Function creep:** an advisory score tends to become a gate. The invariants above (no gate input, institutional subjects only, human effect decisions) are the control; any proposal to widen the score's effects requires a new RFC that names this one and argues the change explicitly.
- **Reputational harm:** a low score about an institution, if published carelessly, is a claim the Santa Barbara Legal Clinic must be able to prove. Snapshots are therefore internal by default; publication of a scope's score requires that scope's consent and a human decision, recorded as a signed event.

### Tests & conformance

Because this RFC is specification-only, the tests below are the acceptance bar for any *future* implementation proposal; they are not tests that exist today.

- Recomputation tests: for fixture artefact sets, the computed score matches an independent implementation byte-for-byte on inputs and to stated precision on the score; decay behaviour verified at window boundaries.
- Invariant tests: attempt to compute a snapshot for an individual subject (must be refused by schema); attempt to feed a snapshot into a gate decision (no such code path — test asserts gate decisions are identical with and without snapshots present).
- Evidence v2 conformance vectors (future): a snapshot plus its input artefacts, recomputed identically by both offline verifiers; a snapshot with one untraceable input (both verifiers must reject).
- Adversarial tests: edited historical snapshot (chain inconsistency); score-effect decision without a human signature; override recorded without reasons (must refuse).

### Rollout

1. **None in core.** This RFC is adopted as a specification and a boundary marker only.
2. If a future proposal implements snapshots, it proceeds: computation in observe-only mode (snapshots computed, never displayed or used) → input audit against artefacts → display to operators with human effect decisions → review after one cycle.
3. ICM, IBL, and any exchange mechanism are not on this rollout at any step. If ever pursued, they require a separate perimeter-adapter specification, a separate repository, and independent legal and regulatory review, none of which this RFC authorises.

### Non-goals

Hard non-goals — these are exclusions, not deferrals:

- **No token or coin** of any kind in the core repository.
- **No collateral multiplier (ICM)** and **no integrity-backed liquidity (IBL)** in the core repository.
- **No exchange or DEX (including ChessmanDEX)** in the core repository.
- No score for private individuals, clients, or named staff.
- No use of the score as a gate, mint, closure, or release input.
- No automated voting weight or governance power derived from the score within ProofOS itself; the autonomous-org voting template from the source material is out of scope for this system.

### Open questions

- Which body is the human backstop for score-effect decisions in a pilot deployment — the Santa Barbara Legal Clinic's board, a named reviewer panel, or the partner's own governance for partner scopes?
- What decay window fits pilot cadence: is a 90-day window with a 45-day half-life meaningful at pilot volumes?
- Should a subject scope be able to see its own snapshot and inputs in real time, and to append a signed response to a snapshot it disputes?
- At what input volume does a score become statistically meaningful rather than noise — and should snapshots be suppressed below that volume?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
