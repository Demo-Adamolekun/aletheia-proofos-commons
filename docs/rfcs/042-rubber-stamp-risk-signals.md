# RFC-042 — Rubber-Stamp Risk Signals & Added Friction


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine an approval that took eleven seconds: nothing read closely, nothing changed, a doubtful claim waved through, the computer's suggestion accepted without a word of explanation. No single fact proves the reviewer was careless — but the pattern is exactly what a rubber stamp looks like. This document proposes that the system notice that pattern in the approval record itself and respond with proportionate extra steps: ask one real question, require a reason for one change, bring in a second reviewer, re-check the contradiction that was brushed past. The signal is about this one approval's record — never a score attached to the reviewer, never a league table of staff. And the response is friction, not punishment: a pause that makes genuine supervision the easiest path. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers and release authorities would feel it as well-timed extra questions, and auditors would use it to find weak approvals.

### Summary

This proposes watching each approval record for the pattern of a rubber stamp — no engagement, no correction, shaky content accepted silently, a suggestion taken without a reason — and answering with proportionate extra steps: a real question, a second review, a re-check. The signal describes an approval's record, never the reviewer's worth, and it prompts friction, not a verdict on a person.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — calls its third kernel object "the category defining object": an **Automation Complacency Risk** assessment, computed per approval target from typed factors (approval without edit, approval without engagement, low confidence accepted, planner suggestion accepted without reason, short rationale, repeat override pattern, reviewer unassessed, contradiction dismissed without source, deadline pressure, high model agreement with low source support), weighted into a score and band, and answered with **recommended friction** — ask one engagement question, require an edit rationale, require a second review, require release-authority review, require a contradiction recheck, block export at the critical band. This RFC adopts the mechanism — record-pattern detection answered by friction — with two deliberate changes recorded here. First, the name: the assessed object is an *approval record*, not a person's mental state, so the series names it for what it measures — the rubber-stamp pattern in a record — in the same spirit as the third review's SCLF/CLI rename. Second, two source factors are not adopted as specified: "reviewer unassessed" is a property of a person, replaced here by the record fact that the competence-context snapshot is missing (already an RFC-040 failure code, not double-counted as a risk factor); and "repeat override pattern" is computed within the target matter's records only, never across a reviewer's history — cross-matter patterns belong to RFC-046's aggregate, non-attributed signals.

### Problem

RFC-039 captures supervision and RFC-040 checks its completeness, but completeness is binary in a way behaviour is not: a record can satisfy every formal requirement while the approval still shows the temporal and substantive shape of non-review — instant, unedited, unquestioning. Institutions currently detect that shape, if at all, by accident: a bad outcome triggers a look backwards, and the look finds what a pattern check would have flagged at the time. The cost of detecting it late is that the friction arrives after release, as remediation, instead of before, as a second look. The cost of detecting it *wrongly* is just as real: a fast approval of a clean, low-risk draft is good work, and a system that treats speed as guilt will train reviewers to perform slowness. So the detection must be a *signal with a proportionate response*, computed from the record, framed as "this approval deserves one more step" — and it must be structurally incapable of becoming a staff-monitoring tool, because the moment reviewers believe the signal grades *them*, the engagement it exists to protect becomes performance. Per RFC-031's novelty test, this RFC declares itself a **detection-and-response measure**: its target is that weak-pattern approvals attract timely, recorded friction, and its Tier 2 placement reflects that the factor weights are behavioural claims requiring pilot evidence under RFC-026's discipline.

### Proposal

Specify **Rubber-Stamp Risk Signals**: a per-approval assessment over the supervision record, producing a band and a set of recommended added steps.

- **Factors (record facts only).** A closed set, each a fact about the target approval's record within its matter: approval with no engagement response where a gap required one; approval with no edit delta and no recorded reason for none; a low-confidence path accepted with no disclosure; a machine suggestion accepted with an empty reason; a contradiction dismissed with no source cited; rationales uniformly minimal against the profile's stated floor; deadline pressure in force at approval time (a context fact from the matter, recorded as such). Factors are computed from RFC-039 records and RFC-027 confidence bands — no timers on a person's screen, no keystroke or attention telemetry, no input from outside the signed record.
- **Band, not person score.** Factors combine by weights held as signed, versioned configuration registered under RFC-026, into bands: low, moderate, high, critical. The band attaches to the *assessment of this approval* and is stored with the matter. It is never stored on, or retrievable as, a property of the reviewer; there is no reviewer field in the object, by the same construction as RFC-040.
- **Recommended friction.** Each band and factor set maps to recommended added steps from a closed list — ask one engagement question, require an edit rationale, require a second review, require a contradiction recheck, require release-authority review. Recommendations are advisory objects: they take effect only where a policy profile adopts them (as gate conditions via RFC-044, or as workflow prompts), and the adoption is the profile's recorded decision, not the assessment's.
- **The critical band and export.** At critical, the source recommends blocking export. In this series that recommendation reaches the gate only through RFC-044's release verdict under a strict profile (ninth review amendment 2's discipline); the assessment itself blocks nothing.
- **The signal authorises nothing and accuses no one.** A high band is a statement that a record pattern resembles non-review and warrants another step. It is not a finding of misconduct, not a competence judgement, and not evidence in any personnel process defined by this series — profiles and institutions that use it otherwise are outside this specification, and the object is designed (no person key, matter-scoped retention) to make such use a deliberate misuse rather than a feature.

### Data model / schema

```jsonc
// RubberStampRiskAssessment — about one approval's record, in its matter
{
  "type": "rubber_stamp_risk_assessment",
  "assessmentId": "rsr_<uuid>",
  "matterId": "matter_<uuid>",
  "approvalRef": "string",
  "supervisionRecordRef": "string",     // RFC-039 record assessed
  "assessedAt": "string",
  "factors": ["string"],                // closed typed set (see Proposal)
  "factorEvidence": {                   // record refs backing each factor
    "approval_without_engagement": ["string"]
  },
  "weightsVersion": "string",           // signed configuration version
  "riskBand": "low",                    // low | moderate | high | critical
  "recommendedFriction": ["string"],    // closed list (see Proposal)
  "internalOnly": true                  // invariant: always true
  // NOTE: no reviewer identifier field exists in this object.
}
```

Invariants:

- Every listed factor cites the record entries that evidence it (`factorEvidence`); a factor without evidence is non-conformant.
- The object contains no reviewer identifier, and no join key by which a per-reviewer series can be assembled from assessments alone; cross-matter pattern work is RFC-046's, under its cohort rules.
- Identical record inputs and weights version yield an identical assessment in any conformant implementation (RFC-015).
- `internalOnly` is always true; the band may surface externally only as an input already consumed inside RFC-044's public summary discipline — the assessment itself is never exported.

### Gate & Proof Spine integration

- Assessments are derived evaluations over signed records, in RFC-018's read-model sense: recomputable, cited by hash, never written back into the record they assess.
- Friction recommendations integrate at two points, both outside this RFC: as prompts in the review workflow (a second reviewer's engagement is itself an RFC-039 record), and — only under strict profiles — as an input to RFC-044's release verdict. There is no direct path from this assessment to the gate.
- Factor and friction vocabularies are closed sets extended only by amendment, so assessments remain comparable across the corpus and across time; weights changes are new configuration versions under RFC-026's register.
- Deadline-pressure context is read from the matter's recorded state (RFC-023 loop context), not from any monitoring of the reviewer.

### API sketch

```
POST   /api/v1/matters/{matterId}/approvals/{approvalId}/rubber-stamp-assessment
                                                   -> 201 Assessment over the current
                                                      supervision record
GET    /api/v1/matters/{matterId}/approvals/{approvalId}/rubber-stamp-assessment
                                                   -> 200 Latest assessment + factor
                                                      evidence (internal scopes only)
POST   /api/v1/matters/{matterId}/approvals/{approvalId}/friction/{stepId}/satisfy
                                                   -> 200 Record that a recommended step
                                                      was completed (its own RFC-039
                                                      record is the satisfaction proof)
```

### Security & threat considerations

- **Function creep into staff monitoring:** the gravest risk, addressed structurally (no person key, matter-scoped, internal-only) and normatively (Non-goals). Residual risk is real — an institution holding the underlying records could misuse them outside this system — and is stated plainly rather than designed away on paper: the specification's duty is to provide no ranking surface, no per-person query, and no export, and to name misuse as non-conformance.
- **Friction fatigue:** over-sensitive factors taxing every approval until reviewers route around the system. Mitigation: bands and weights are pilot-calibrated (Rollout), burden is itself controlled by RFC-043, and a friction step once satisfied is recorded so it is not re-demanded for the same approval.
- **Gaming the pattern:** reviewers adding token edits and boilerplate reasons to keep bands low. Mitigation: boilerplate is detectable in aggregate (RFC-046 watches rationale-diversity patterns at process level), and the known limitation is restated — this signal catches the *unperformed* review, and makes performed-looking review the remaining human problem, visible to human supervisors through the record itself.
- **Deadline-pressure excuse:** the context factor read as blaming reviewers for institutional overload. Mitigation: deadline pressure is recorded as a property of the matter's circumstances; where it recurs, it is an institutional learning signal (RFC-046), not an individual one.

### Tests & conformance

- Factor vectors: records exhibiting each factor singly and in combination, with the expected band under a fixed weights version, recomputed identically by server and verifiers; a fast approval of a clean draft with a recorded no-edit reason (no factors, low band) — the true-negative case the design must protect.
- Evidence vectors: an assessment listing a factor without record evidence (non-conformant); an assessment object containing a reviewer identifier field (schema rejection).
- Friction vectors: a satisfied second-review step closing its recommendation, with the satisfying record linked; an unsatisfied critical-band recommendation reaching RFC-044 as an input under a strict profile, and having no gate effect under a standard one.
- Determinism vectors: identical inputs and weights version, identical assessment, across implementations.

### Rollout

1. Silent computation: assessments are computed in a pilot scope and shown to no one but the evaluation team, while factor precision is measured against human reviewers' own judgements of the same records (a pre-registered RFC-009 design; the catalogue's observer-blind audit fits).
2. Prompt mode: recommendations appear as workflow prompts (never as blocks), and RFC-043's burden control is active so friction lands inside a question budget.
3. Strict-profile consequence, if the evidence supports it: critical-band input to RFC-044 under regulated profiles only, adopted as a recorded policy decision citing the pilot evaluation.

### Non-goals

- **No per-person complacency, diligence, or competence scoring — in any form.** No reviewer rankings, no reviewer trend lines, no "repeat offender" flags keyed to a person. The source's per-target framing is adopted only as far as the target is an approval record; where the source's factors reach for the person (reviewer unassessed, cross-matter repeat patterns), they are replaced or rescoped as recorded in the Source concept section.
- The assessment is not a disciplinary instrument and defines no consequence for any individual; consequences, where policy adopts them, attach to the *matter's* path (more review before release), never to the reviewer's standing.
- No behavioural telemetry: nothing here instruments attention, timing, or interaction beyond what the signed supervision record already contains.

### Open questions

- What false-positive rate on the true-negative case (fast, clean approvals) is acceptable before the signal does more harm than good, and who sets that threshold — the pilot evaluation design needs the number before data collection, per RFC-009.
- Should satisfied friction expire if the underlying record later changes by supersession, re-raising the band — or is satisfaction a permanent fact about that approval's history?
- How are factors weighted for profiles where no-edit approvals are the norm (e.g. routine filings under RFC-017), so the baseline pattern of good work is not permanently "moderate"?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
