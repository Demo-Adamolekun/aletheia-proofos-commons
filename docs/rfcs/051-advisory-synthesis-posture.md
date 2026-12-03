# RFC-051 — Advisory Synthesis Posture & Review-Ready Policy


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine four separate checks have been run on the advice the software wants to show a reviewer: was the planner's desk overloaded, has the case taken shape, is the work moving calmly, and did the simulation pass its quality checks? This document proposes combining them into one verdict, worked out in a fixed order so the most basic problem is always the one reported: the desk was overloaded; the case has not taken shape yet; the work is too unsettled; the simulation failed a quality check — or, only if none of those is true, ready for a human to review. Each verdict comes with the next thing a person should do. A signed policy, set in advance, states what "ready" requires, and ready means only that a person may be asked to look — it approves nothing, starts nothing, and is not a judgement that the case is right. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers and the advisory planner would use it.

### Summary

This proposes one posture verdict for the advisory layer, worked out in a fixed order from the workspace, formation, pressure and quality records: not ready for a stated reason, with the next human instruction, or ready for human review. Readiness is set by a signed policy and means only that a person may be asked to look at the advice — nothing more.

### Source concept

The tenth body of ChessmanOS material — **Aletheia AI Liaise** — composes its four advisory computations in a **synthesis kernel** (`advisory-synthesis-kernel.ts`): a precedence-ordered verdict over the workspace snapshot, the formation (morphology) state, the flow field, and the simulation quality record. The order is the doctrine: workspace overload first (`needs_cognitive_compression`), then early formation (`needs_morphology_stabilization` while the phase is intake or patterning), then flow instability (`needs_flow_damping` when the stability check fails or turbulent energy reaches 0.75), then a blocked quality record (`simulation_quality_blocked`), and only otherwise `review_ready` — each verdict carrying a rationale and a **next human instruction**, with `advisoryOnly: true` and `humanReviewRequired: true` fixed. The follow-on **governed synthesis** material adds the policy layer (`governed-synthesis.regulated-production.json`): minimum scores per dimension, and fail-closed switches — review-ready is not permitted when the invariant evaluation failed, when quality is blocked, when the workspace is overloaded, or when flow is unstable — plus requirements that a recommendation lineage and a decision boundary map exist. This RFC adopts the precedence composition and the policy layer, wired to this series' own records: RFC-047's snapshot, RFC-048's phase, RFC-049's field, RFC-050's quality record, the RFC-004 invariant evaluation and boundary map (tenth-review amendments), and the RFC-011 recommendation lineage (tenth-review amendment). The source's own closing line for the layer is adopted as this RFC's: the synthesis "cannot authorize release" — it can only say whether advice is ready to be looked at.

### Problem

The advisory layer's signals are about to multiply: a workspace can be overloaded, a case unformed, a field unstable, and a simulation blocked — four records, four vocabularies, no single answer to the only question the reviewer asks first: **is this ready for me to look at, and if not, what do I do next?** Without a composition rule, each surface invents its own: one console shows the simulation's confident output and buries its block, another refuses to show anything whenever any signal is amber, and the planner itself cannot state its own posture in the record. The deeper risk is order: a system that reports the *last* problem found, or the *mildest*, will happily declare readiness over an overloaded desk because the simulation happened to pass. A precedence composition — most basic precondition first, fail-closed at every step — makes the verdict a deterministic function of four cited records, so two implementations, two consoles, and the two offline verifiers all reach the same verdict from the same chain, and a verdict can be argued with by pointing at the exact input that forced it. Per RFC-031's novelty test, this RFC's target is a **coherence improvement**: one citable posture for the advisory plane, composed by rule, where today there would be four signals and local discretion.

### Proposal

Adopt the **advisory synthesis posture**: a derived verdict record over four cited inputs, governed by a signed review-ready policy.

- **The precedence.** The verdict is computed in exactly this order, first match wins:
  1. `needs_cognitive_compression` — the cited RFC-047 snapshot carries any overload warning.
  2. `needs_morphology_stabilization` — the cited RFC-048 phase is `undifferentiated_intake` or `source_patterning`.
  3. `needs_flow_damping` — the cited RFC-049 field's stability check failed, or its turbulent energy is at or above the policy threshold (0.75 in the source).
  4. `simulation_quality_blocked` — the cited RFC-050 quality record is blocked.
  5. `review_ready` — none of the above, **and** the policy's additional conditions hold (below).
- **Fail-closed inputs.** A missing, stale (not current over the matter's record heads), or non-verifying input record yields the earliest verdict that input could have forced — a missing workspace snapshot yields `needs_cognitive_compression` with the rationale "workspace state unavailable", and so on down the order. Absence of evidence is never readiness. The posture record cites each input by hash and chain position, so staleness is checkable, not a matter of timing luck.
- **The review-ready policy.** A signed, versioned policy record per profile (demo / pilot / regulated-production classes, as adopted in the ninth review) states: the turbulence threshold; the minimum quality minimum-score and mean-score a non-blocked record must also meet for `review_ready`; and the fail-closed switches, all fixed false-to-ready in any profile this RFC contemplates — review-ready is not permitted when the RFC-004 invariant evaluation over the advisory subject failed, when quality is blocked, when the workspace is overloaded, or when flow is unstable — plus two existence requirements: an RFC-011 recommendation lineage for the recommendation being postured, and an RFC-004 decision boundary map for the matter. The posture record cites the policy version it was computed under.
- **The verdict record.** Each evaluation emits a signed chain record: the verdict, a rationale naming the forcing input (or, for `review_ready`, naming all four inputs and the policy), the **next human instruction** (a stated action from the fixed per-verdict table — compress the working set to the highest-salience release-critical objects; complete source binding and timeline construction; resolve the dominant pressure source; review the failed quality checks and repair their inputs; or, for `review_ready`, proceed to supervised human review), the four input citations, the policy citation, and a canonical hash. `advisoryOnly` and `humanReviewRequired` are fixed true values.
- **What `review_ready` means.** Exactly one thing: the advisory output may be *presented to a human reviewer as ready for their review*. It does not start a review, assign a reviewer, satisfy any supervision requirement (RFC-039's record is the reviewer's own, made when they actually review), or say anything about the underlying case. Surfaces must label the verdict as advisory posture wherever it appears (RFC-026 wording discipline), and RFC-036 listings do not carry it.
- **The posture authorises nothing.** It is a statement about advice, computed from advisory records, for the attention of humans. The gate never reads it; a matter whose advice is `review_ready` is in exactly the authorisation position of a matter with no advisory layer at all.

### Data model / schema

```jsonc
// AdvisorySynthesisPosture — signed chain event; a derived verdict
{
  "type": "advisory_synthesis_posture",
  "postureId": "asp_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "verdict": "needs_flow_damping",
  // needs_cognitive_compression | needs_morphology_stabilization |
  // needs_flow_damping | simulation_quality_blocked | review_ready
  "rationale": "string",             // names the forcing input, or all
                                     // four inputs + policy for review_ready
  "nextHumanInstruction": "string",  // from the fixed per-verdict table
  "inputs": {
    "workspaceSnapshotHash": "sha256:<hex>",   // RFC-047
    "formationHash": "sha256:<hex>",           // RFC-048
    "flowFieldHash": "sha256:<hex>",           // RFC-049
    "qualityHash": "sha256:<hex>",             // RFC-050
    "invariantEvaluationHash": "sha256:<hex>", // RFC-004 (tenth-review amd.)
    "lineageHash": "sha256:<hex>"              // RFC-011 (tenth-review amd.)
  },
  "policyRef": "string",             // signed review-ready policy + version
  "advisoryOnly": true,              // literal; any other value is non-conformant
  "humanReviewRequired": true,       // literal; any other value is non-conformant
  "postureHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}

// ReviewReadyPolicy — signed configuration record (per profile)
{
  "type": "review_ready_policy",
  "policyId": "string",
  "profile": "regulated_production", // demo | pilot | regulated_production
  "turbulenceThreshold": 0.75,
  "minimumQualityMinimumScore": 0.55,
  "minimumQualityMeanScore": 0.72,
  "allowReviewReadyWhenInvariantFailed": false,  // fixed false (see Proposal)
  "allowReviewReadyWhenQualityBlocked": false,   // fixed false
  "allowReviewReadyWhenWorkspaceOverloaded": false, // fixed false
  "allowReviewReadyWhenFlowUnstable": false,     // fixed false
  "requireRecommendationLineage": true,
  "requireDecisionBoundaryMap": true,
  "version": "string"
}
```

Invariants:

- The verdict recomputes from the six cited inputs under the cited policy, identically in both verifiers; a posture record whose verdict does not follow the precedence from its own citations is non-conformant.
- The four `allowReviewReadyWhen*` switches are false in the schema's permitted configuration space for every profile: a policy record setting any of them true is invalid on its face, not merely discouraged. (Profile variation lives in the numeric thresholds, never in the fail-closed switches.)
- `review_ready` requires all six inputs present and verifying; any missing input yields its fail-closed verdict (Proposal), so no code path reaches `review_ready` over an incomplete input set.
- Posture records are append-only and point-in-time: a later input produces a new posture; a posture is never edited to match newer inputs.

### Gate & Proof Spine integration

- The gate does not consume posture, and posture consumes nothing from the gate except — through RFC-048 — the already-public fact of a gate outcome at a chain position. Authorisation flow is exactly as elsewhere; the advisory plane's internal readiness is its own concern.
- Posture records are Ed25519-signed chain events committed to the RFC 9162 Merkle log; both offline verifiers gain the recomputation, so an exported packet's advisory claims — "this was presented as review-ready" — are checkable against the inputs and policy that allegedly produced them.
- RFC-045's supervision replay can replay posture alongside supervision quality: a reviewer disputing a past presentation can recompute what the posture *should* have been from the cited inputs and compare it with what was shown.
- Policy records are configuration under RFC-015 and, where they function as institutional rule, RFC-028's lifecycle: versioned, signed, and never edited in force.

### API sketch

```
POST   /api/v1/matters/{matterId}/advisory/posture        -> 201 AdvisorySynthesisPosture
                                                                 (evaluation over current
                                                                 inputs + cited policy)
GET    /api/v1/matters/{matterId}/advisory/posture/latest -> 200 AdvisorySynthesisPosture
POST   /api/v1/matters/{matterId}/advisory/posture/{postureId}/verify
                                                            -> 200 Recomputation report
                                                                 (verifier path)
GET    /api/v1/policies/review-ready/{profile}            -> 200 ReviewReadyPolicy + version
                                                                 history
```

### Security & threat considerations

- **Verdict shopping by re-evaluation:** re-running posture until a friendlier input set appears (e.g. after quietly re-routing the workspace). Mitigation: every posture cites its inputs by hash and chain position; the sequence of postures is itself the record, and a presentation must cite the posture it relied on — an earlier, worse verdict remains in the chain, visible to RFC-045 replay.
- **Stale-input readiness:** presenting a `review_ready` computed before a contradiction landed. Mitigation: inputs must be current over the matter's record heads at presentation time; a posture whose cited inputs are no longer current is displayed as stale, and re-evaluation is cheap and deterministic.
- **Policy weakening:** numeric thresholds lowered until everything is ready. Mitigation: policies are signed, versioned, and cited; the fail-closed switches cannot be set true at all; threshold changes are configuration events with the same visibility as RFC-050's threshold sets.
- **Readiness inflation in outward language:** "review-ready" quoted externally as "approved" or "verified". Mitigation: the term's permitted meaning is fixed in this RFC and registered under RFC-026; RFC-010 export profiles and RFC-036 listings do not carry posture, so the word cannot travel on the artefacts outsiders receive.

### Tests & conformance

- Evidence v2 conformance vectors: one matter per verdict (five vectors), each with the forcing input identifiable from the citations; a matter failing two preconditions (the earlier one is the verdict); a matter with a missing formation record (fail-closed verdict, rationale naming the absence); a policy record with an `allowReviewReadyWhen*` switch true (invalid on its face).
- Adversarial tests: a posture claiming `review_ready` over a blocked quality record (recomputation rejects); input hashes substituted from a different matter (rejected); a posture edited after a new input lands (append-only violation; the original stands and the edit is not a chain event).
- Property test: for randomised input combinations, the precedence is a total function — exactly one verdict per input set — and both verifiers agree on it in every case.

### Rollout

1. Posture computed and recorded in observation mode behind the feature flag: verdicts logged with their inputs, consoles still presenting the four underlying records, divergence between posture and reviewer behaviour logged for evaluation.
2. Presentation rule enabled: advisory output may be labelled review-ready only under a current `review_ready` posture, in the pilot profile; consoles show the verdict and its next human instruction with the advice.
3. Policy thresholds reviewed against pilot evidence under an RFC-009 pre-registered plan (including the false-block rate — readiness refused where reviewers judge it was warranted); changes ship as new policy versions with the evaluation cited.

### Non-goals

- No workflow authority: a `review_ready` verdict does not open, assign, or complete any human task. Task routing belongs to the deployment's own systems; this RFC governs a label and its evidence, not a queue.
- No case judgement: posture is about the advisory layer's readiness to be read. It is not a readiness index for the matter (that is RFC-041, computed from supervision and proof records), and the two must never be displayed as interchangeable — a case can be proof-ready with unready advice, and the reverse.
- No composition beyond the four inputs: new advisory signals join the precedence only by amendment to this RFC, with their position in the order argued, not by configuration.

### Open questions

- Should staleness have a time bound as well as a record-head bound (a posture computed from current inputs but long ago), or is record-head currency sufficient?
- The source's policy sets a minimum mean quality score (0.72) above every individual threshold: is a mean floor the right second condition, or should `review_ready` require a floor on the two lowest checks instead?
- When the false-block rate is measured in the pilot, what rate justifies reordering or re-thresholding — and is that criterion itself pre-registered under RFC-009 before the pilot starts?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
