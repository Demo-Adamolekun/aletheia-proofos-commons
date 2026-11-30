# RFC-009 — Pre-Analysis Plan Registry


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a clinic tests a new way of handling cases and, at the end, the results look mixed. Without a plan written in advance, the team might, quite honestly, pick the measure, group, or time period that makes the test look best. Afterwards, no reviewer could tell whether the team predicted success or simply found a flattering story. This document proposes a register where, before any test begins, the team signs and locks in its plan: the groups studied, how many cases, what counts as success or failure, and how results will be measured. Later changes are kept as new versions, and any change made after the test starts is clearly marked. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, pilot teams, reviewers, and anyone asked to trust a pilot's results would use it or be affected by it.

### Summary

Before a pilot project starts, the team must write down and sign its plan, and lock it with a fingerprint that is time-stamped and entered in a public sealed list. The plan sets the groups studied, sample sizes, pass or fail limits, and how results will be measured. Because success is fixed before results exist, a reviewer can tell a real prediction from a story fitted afterwards.

### Source concept

The Santa Barbara Legal Clinic's proprietary ChessmanOS **Validation Playbook**: before a major intervention, publish a pre-analysis plan — define cohorts and sample sizes, set go/no-go thresholds per module, log all randomization seeds and trace IDs for reproducibility — so that product decisions are evaluated against criteria fixed in advance rather than criteria chosen after the results are known.

### Problem

RFC-005 lets a pilot register a forecast and later score it against realised results, and RFC-002 lets a release be gated on an Evidence Adequacy Ratio. Neither prevents the oldest failure mode in evaluation: deciding what counts as success *after* seeing the data. A pilot team can — honestly, and without noticing — choose the metric, the cohort, the window, or the threshold that happens to flatter the intervention. Once the intervention has run, there is no way for a reviewer to distinguish a prediction that was confirmed from a narrative that was fitted. For a system whose entire claim is that its records can be trusted after the fact, an evaluation that can be quietly re-specified after the fact is a structural gap.

### Proposal

Add a **Pre-Analysis Plan Registry**. Before any pilot intervention begins, the team registers a plan as a signed chain event. The plan is **hash-locked**: its canonical form is hashed, the hash is committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show), and the registration event is timestamped with an RFC 3161 CMS/X.509 token. The plan states, in advance:

- the **cohorts** in scope and how membership is determined,
- the **sample sizes and power assumptions** the evaluation is designed around,
- the **metric definitions**, by reference to the definitions established for RFC-005 and RFC-006 (a plan names the metric definition version it uses; it does not redefine metrics locally),
- the **go/no-go thresholds** that will decide the outcome,
- the **randomization seeds** (or seed commitments, revealed at evaluation time) and **trace IDs** for any randomized or encouraged-assignment design,
- the **intervention window** the plan covers.

A forecast (RFC-005) or pilot result can only be marked **verified** if it references a registered plan whose anchored hash **predates the intervention window** it covers. Plans are never edited: an amendment is a new signed plan version that supersedes the earlier one, and any amendment registered after the intervention window has opened is **flagged as post-hoc** in every evaluation and export that relies on the amended plan. All registered plans for a scope are enumerable by anyone with read access to the scope, so registering several plans and reporting only the favourable one is visible.

### Data model / schema

```jsonc
// PreAnalysisPlan + PlanEvaluationLink — canonical JSON, signed chain events
{
  "type": "pre_analysis_plan",
  "planId": "plan_<uuid>",
  "scopeId": "scope_<uuid>",          // matter, pilot, or programme scope
  "version": 1,
  "supersedesPlanId": "plan_<uuid> | null",
  "cohorts": [
    { "cohortId": "string", "definitionRef": "string", "plannedSize": 0 }
  ],
  "powerAssumptions": {
    "alpha": 0.05,
    "targetPower": 0.8,
    "minimumDetectableEffect": "string"  // per primary metric, as recorded by the authors
  },
  "metrics": [
    {
      "metricId": "string",              // e.g. an RFC-005 / RFC-006 metric
      "definitionVersion": "string",     // version of the shared definition referenced
      "role": "primary"                  // primary | secondary | guardrail
    }
  ],
  "thresholds": [
    { "metricId": "string", "goAtLeast": 0.0, "noGoBelow": 0.0 }
  ],
  "randomization": {
    "design": "string",                  // none | randomized | encouragement | stepped-wedge
    "seedCommitment": "sha256:<hex> | null",  // hash of the seed; seed revealed at evaluation
    "traceIds": ["string"]
  },
  "interventionWindow": { "opensAt": "RFC3339", "closesAt": "RFC3339" },
  "registeredBy": "actor_<uuid>",
  "registeredAt": "RFC3339",
  "planHash": "sha256:<hex>",            // hash of the canonical plan body
  "merkleLeafRef": "string",
  "tsaTokenRef": "string"
}

{
  "type": "plan_evaluation_link",
  "linkId": "pel_<uuid>",
  "planId": "plan_<uuid>",
  "planVersion": 1,
  "resultRef": "string",                 // the forecast evaluation or pilot result being judged
  "planPredatesWindow": true,            // computed by the gate from anchored timestamps
  "postHocAmendments": ["plan_<uuid>"],  // amendment versions registered after window open
  "seedReveal": "string | null",         // revealed seed, checked against seedCommitment
  "verdict": "verified"                  // verified | unverifiable — set only by the gate
}
```

Invariants:

- A plan body is immutable once registered. Any change produces a new `planId`/`version` with `supersedesPlanId` set; the earlier version remains in the chain.
- `planPredatesWindow` is computed by the gate from the Merkle/TSA-anchored registration time and the declared window — never asserted by the plan's author.
- A result whose only supporting plan was registered after its intervention window opened can be recorded, but cannot carry `verdict: "verified"`.

### Gate & Proof Spine integration

- The registry is a **record and precondition layer inside the existing server-decides gate**, not a parallel authority: the gate computes `plan_evaluation_link` verdicts; authors register plans and submit results but cannot set verdicts.
- Registration events are Ed25519-signed (Ed25519 is a widely used digital-signature method) chain events in canonical JSON; the plan hash is committed to the RFC 9162 Merkle log and the registration is anchored with an RFC 3161 timestamp token verified as a CMS/X.509 object, so the registration time does not rest on the server's clock alone.
- RFC-005 forecast evaluations and pilot result exports gain a plan check: the offline JavaScript and Python verifiers recompute the plan hash, verify the Merkle inclusion and TSA token, compare the anchored registration time against the intervention window, and reproduce the `verified` / `unverifiable` verdict and the post-hoc amendment flag.
- The registry itself authorises nothing: it neither approves an intervention nor releases a result. It only determines whether a result may carry the "verified against a pre-registered plan" mark, and the gate makes that determination.

### API sketch

```
POST   /api/v1/scopes/{scopeId}/pre-analysis-plans            -> 201 PreAnalysisPlan (signed, hash-locked)
GET    /api/v1/scopes/{scopeId}/pre-analysis-plans            -> 200 [PreAnalysisPlan] (all versions, enumerable)
GET    /api/v1/pre-analysis-plans/{planId}                    -> 200 PreAnalysisPlan + anchoring refs
POST   /api/v1/pre-analysis-plans/{planId}/amendments         -> 201 PreAnalysisPlan (new version, supersedes set)
POST   /api/v1/results/{resultId}/plan-evaluation             -> 200 PlanEvaluationLink (gate-computed)
```

### Security & threat considerations

- **Backdating:** an operator could try to register a plan "before" an intervention that has already run. Mitigation: the operative time is the Merkle-committed, TSA-anchored registration time, not the `registeredAt` field in the body; a plan anchored after the window opened fails `planPredatesWindow` regardless of what its body claims.
- **Plan-shopping:** registering many plans and reporting the one that fits. Mitigation: all plans for a scope are enumerable, supersession is explicit, and evaluations must name the plan version they rely on; an unreported sibling plan is discoverable by any reviewer.
- **Seed manipulation:** choosing a randomization seed after seeing outcomes. Mitigation: the seed is committed by hash at registration and revealed at evaluation; the verifiers check the reveal against the commitment.
- **Threshold drift by amendment:** amending thresholds mid-window. Mitigation: amendments are new versions, and any version registered after window open is flagged post-hoc in the evaluation link and in exports — the flag cannot be removed.
- **Definition drift:** quietly redefining a metric inside a plan. Mitigation: plans reference shared metric definition versions (RFC-005/RFC-006); a plan that embeds a local redefinition is invalid.

### Tests & conformance

- Evidence v2 conformance vectors: plan anchored before window with matching result (must verify); plan anchored after window open (must be `unverifiable`); amended plan registered mid-window (evaluation must carry the post-hoc flag); seed reveal that does not match the commitment (must fail); result referencing a superseded plan version (verifiers must use the named version and show the supersession).
- Adversarial tests: plan body modified after registration (hash mismatch → rejected by both verifiers); registration event with a forged TSA token (rejected); two plans for one scope with only the favourable one reported (enumeration endpoint must return both).
- Property test: for randomised plan/result pairs, gate-computed verdicts equal verifier-recomputed verdicts in both offline verifiers.

### Rollout

1. Registry available for voluntary use; evaluations computed and logged, "verified" mark not yet required anywhere.
2. RFC-005 forecast evaluations for pilot scopes require a plan link; results without one are labelled unverifiable rather than rejected.
3. Exports (RFC-010) display plan status, including post-hoc flags, by default.

### Non-goals

- No statistical judgement is automated: the registry records the authors' power assumptions and thresholds; it does not certify that a design is adequately powered or that a threshold is sensible.
- No enforcement of any particular experimental design — observational plans are registrable, labelled as such by their `design` field.
- The registry does not approve, fund, or authorise any intervention; it governs only how results may be described.

### Open questions

- Should seed commitments be mandatory for all randomized designs, or only where the seed influences assignment?
- How long must plans be retained and enumerable after a scope closes?
- Should a scope be allowed to register a plan with no primary metric, for purely exploratory work, and how is that labelled in exports?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
