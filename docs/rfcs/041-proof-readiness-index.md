# RFC-041 — Proof Readiness Index


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a case file with a readiness gauge on the cover. Not "is this case right?" — only: is the file itself in shape to stand behind? Are the sources intact, the timeline consistent, the contradictions dealt with, the approvals properly supervised, the final package sealed correctly, and can the whole thing be re-checked from scratch? This document proposes that gauge: a small set of named parts, each measured from the file, combined into one of four plain bands — not ready, ready for review, ready for release, verified. Hard problems override the gauge: one unresolved blocker means "not ready" whatever the average says. The gauge is for the institution's own use, never a public score, and it cannot release anything — it only tells the people and the release check how much work the file still needs. This is a proposal on paper, not something the software does today. If it were built, caseworkers, reviewers, and auditors would use it.

### Summary

This proposes a readiness gauge for a case file: named parts — sources, timeline, contradictions, supervised approvals, sealed package, re-checkability — each measured from the file itself and combined into four bands from not ready to verified. A single hard blocker forces "not ready" whatever the average says. The gauge is internal only, never a public score, and it releases nothing.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — defines a **Proof Readiness Index**: "not a vanity score," but an internal release-control metric stating whether a matter is ready to become a finalized record. It computes a weighted score from six components — source integrity, timeline integrity, contradiction resolution, approval quality, manifest integrity, replay integrity — maps it to bands (not ready below 0.58, review ready, release ready at 0.78, verified at 0.92), lets any blocking reason force the lowest band regardless of score, and marks the object `internal_only`. Its policy profiles set different minimum scores per deployment class (demo, pilot, regulated production). This RFC adopts the index with three series disciplines the source states but does not enforce: the weights are signed, versioned configuration registered as claims under RFC-026 (the third review's weight discipline for RFC-008, applied here); the approval-quality component is derived exclusively from RFC-040 verdicts over supervision *records*, never from any property of a reviewer; and the numeric score never leaves the institution — external surfaces may carry at most the band, and only inside an RFC-044 public quality summary.

### Problem

Release preparation today is a judgement call assembled from scattered signals: the binder knows what is missing (RFC-032), the gate knows its own conditions (RFC-002), replay knows whether the record recomputes (RFC-013) — but nobody, and nothing, answers the preparatory question in one place: *how ready is this matter, and what exactly is holding it back?* The practical consequences are familiar: matters reach the gate half-prepared and bounce, consuming release-authority attention; preparers over-polish matters that were ready and under-prepare ones that were not, because readiness was a feeling; and "readiness" claims in reporting are uncheckable, because no definition exists against which to check them. A defined index converts readiness into a recomputable function of the file: the same matter, evaluated anywhere, reports the same band and the same blocking reasons. Per RFC-031's novelty test, this RFC declares itself a **measurement measure**, and accepts the burden that comes with that: a metric whose weights are unjustified is a claim, so the weights and thresholds enter RFC-026's register and this RFC sits at Tier 2 until a pre-registered evaluation (RFC-009) shows the bands track real release outcomes.

### Proposal

Specify a **Proof Readiness Index**: a per-matter, internal-only evaluation computed from the matter's own records.

- **Components.** Six named components, each a defined function of record facts: *source integrity* (sources present and hash-intact in the binder), *timeline integrity* (the matter's event sequence is complete and consistently ordered), *contradiction resolution* (open versus resolved contradictions under RFC-007), *approval quality* (the share of approvals whose RFC-040 verdict is quality_passed, with warned and blocked verdicts weighted as the policy version states), *manifest integrity* (the verification manifest's refs resolve and verify), *replay integrity* (the latest replay result under RFC-013/RFC-045, where one exists). Each component's definition is part of this specification; a component an implementation cannot compute from records is reported as absent, not estimated.
- **Score and bands.** Components combine by weights held as signed, versioned configuration. The combined score maps to four bands — not_ready, review_ready, release_ready, verified — at thresholds the policy profile sets. Any blocking reason (an unresolved hard blocker from any component, enumerated in the result) forces not_ready regardless of the score: the average may never outvote a blocker.
- **Internal only.** The index object is internal. The numeric score is never exported, published, or shared across institutions; the band may appear externally only as part of RFC-044's public quality summary. This is enforced by the export profiles (ninth review amendment 3), not by convention.
- **Recomputation, not storage of truth.** The index is a derived evaluation: it is recomputed from the matter's current records, cites the record heads it was computed over, and is superseded — never edited — when those records change. A stored index that disagrees with recomputation is a defect the verifiers report.
- **The index authorises nothing.** A verified band does not release, export, or finalize anything, and a not_ready band blocks nothing by itself. RFC-044's release verdict consumes the band as one input; the gate (RFC-002) decides. The index informs preparation; it holds no power.

### Data model / schema

```jsonc
// ProofReadinessIndex — internal-only derived evaluation of one matter
{
  "type": "proof_readiness_index",
  "indexId": "pri_<uuid>",
  "matterId": "matter_<uuid>",
  "calculatedAt": "string",
  "inputHeads": {                       // record heads the computation read
    "binderHead": "sha256:<hex>",
    "chainHead": "sha256:<hex>",
    "verdictSetHash": "sha256:<hex>"
  },
  "components": {
    "sourceIntegrity": 0.0,             // each 0..1, or null where the
    "timelineIntegrity": 0.0,           // component is not computable
    "contradictionResolution": 0.0,     // from the matter's records
    "approvalQuality": 0.0,
    "manifestIntegrity": 0.0,
    "replayIntegrity": 0.0
  },
  "weightsVersion": "string",           // signed configuration version
  "readinessScore": 0.0,                // 0..1, internal only
  "readinessBand": "not_ready",         // not_ready | review_ready |
                                        // release_ready | verified
  "blockingReasons": ["string"],        // non-empty forces not_ready
  "advisoryNotes": ["string"],
  "internalOnly": true                  // invariant: always true
}
```

Invariants:

- `internalOnly` is always true; an index object with any other value is non-conformant, and export machinery must refuse the object rather than flip the flag.
- If `blockingReasons` is non-empty, `readinessBand` is `not_ready`, whatever the score.
- The approval-quality component is a function of RFC-040 verdicts over approvals in this matter only; it reads no reviewer attribute and no other matter's records.
- Identical input heads and weights version yield an identical index in any conformant implementation (RFC-015); the weights version is part of the cited configuration, so a retune is a visible new version, never a silent change in reported readiness.

### Gate & Proof Spine integration

- The index is a derived read model in RFC-018's sense: computed from signed records, verifiable by recomputation, and never a source of truth other components write back into.
- RFC-044 consumes the band (not the score) as one of its three joined inputs; the gate consumes RFC-044. The index has no direct gate path, by the same one-integration-path discipline as RFC-040.
- Component definitions reuse existing machinery rather than duplicating it: contradiction state from RFC-007, binder completeness from RFC-032, verdicts from RFC-040, replay outcomes from RFC-013 and RFC-045.
- The weights, thresholds, and component definitions are registered in RFC-026's claims register as internal advisory metrics with stated validity limits; any external statement about readiness (for example in a pilot report under RFC-019) must cite bands and definitions, never bare scores.

### API sketch

```
GET    /api/v1/matters/{matterId}/proof-readiness
                                                   -> 200 Current index, recomputed
                                                      over the matter's present heads
                                                      (internal scopes only)
POST   /api/v1/matters/{matterId}/proof-readiness/recompute
                                                   -> 200 Index + drift report where
                                                      a stored index disagreed
GET    /api/v1/matters/{matterId}/proof-readiness/history
                                                   -> 200 Prior indexes with the input
                                                      heads each was computed over
```

### Security & threat considerations

- **Score leakage:** the numeric score escaping into exports, listings (RFC-036), or cross-institution sharing (RFC-025), where it would read as a public grade of the institution's work. Mitigation: the export-profile rule (amendment 3) strips scores by construction; conformance tests include a packet with an index present, asserting no score field survives export.
- **Threshold gaming:** preparers optimising the cheapest component to lift the band while a real weakness stands. Mitigation: blocking reasons are component-independent and cannot be averaged away; component definitions are part of the specification, so a component that rewards cosmetics is a specification defect to amend openly.
- **False precision:** a four-decimal score implying measurement rigour the components do not have. Mitigation: the band is the operative output; the score is retained for trend computation inside the institution and must be displayed, where displayed at all, with its weights version and component set.
- **Readiness as reputation:** aggregating bands into league tables of teams or reviewers. Mitigation: aggregation is RFC-046's, under its non-attribution and minimum-cohort rules; per-person aggregation of the approval-quality component is prohibited by RFC-040's non-goals and restated here.

### Tests & conformance

- Computation vectors: synthetic matters with known component values and weights versions, yielding known scores and bands, recomputed identically by server and verifiers — including a high-score matter with one blocking reason (band not_ready) and a matter with an uncomputable component (component null, band capped as the policy version states).
- Boundary vectors: scores at each band threshold under each policy profile class (demo, pilot, regulated) as recorded from the source's profiles.
- Export vectors: a matter at verified band exported under each RFC-010 profile — no numeric score present in any exported artefact; band present only where RFC-044's summary carries it.
- Drift vectors: a stored index whose input heads no longer match recomputation is flagged, never silently replaced.

### Rollout

1. Feature-flagged computation in observation mode: indexes are computed and shown to preparers, with no consumer depending on them, while component definitions are validated against real matters.
2. A pre-registered evaluation under RFC-009 compares bands against actual gate outcomes (bounces, blocks, clean releases) across a pilot cohort; the weights and thresholds are amended, if at all, on that evidence and recorded as a new weights version.
3. Only after that evaluation may RFC-044 consume the band as a release input, and the index remains internal-only at every stage.

### Non-goals

- The index is not a quality judgement of the matter's *merits* — a legally weak case with impeccable records scores verified, and the band must be presented as readiness of the proof, never soundness of the position.
- No public, external, or cross-institution numeric score. There is no "readiness leaderboard," and the index is not an input to RFC-008's snapshot or any score-sharing under RFC-025 beyond the band discipline stated there.
- The index does not prioritise work by itself: any queue ordering built on it is a consumer's policy decision, recorded as such, not a property of the metric.

### Open questions

- Should the verified band require a successful replay (RFC-045) as a hard condition, or is replay integrity as a weighted component sufficient? The source's band name promises more than a weighted average may deliver.
- How should the approval-quality component treat matters whose approvals predate RFC-039 (no supervision records, hence no verdicts)? Exclusion, a neutral value, or a blocking reason each distort differently; pilot data should decide.
- Do the six components suffice across profiles, or do domain profiles (RFC-017, RFC-024) need additional components — and if so, how are cross-profile band comparisons kept honest?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
