# RFC-046 — Institutional Learning Signals & Aggregate Benchmarks


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a clinic noticing, over a quarter, that its reviewers keep correcting the same kind of machine mistake, that one kind of case keeps arriving with a missing document, and that approvals bunch up against deadlines every Friday. No single case shows any of that — only the pattern across cases does. This document proposes a periodic report that surfaces exactly those patterns: where the machine repeatedly overreaches, where evidence repeatedly falls short, where the process itself creates pressure. The report counts matters and patterns, never people: it cannot name a reviewer, rank one, or single anyone out, and it refuses to compute a pattern at all when the group behind it is small enough that someone could be identified. Its findings go to the people who can change the process — a checklist, a form, a rule — and it changes nothing by itself. This is a proposal on paper, not something the software does today. If it were built, supervisors, auditors, and the institution's leadership would use it.

### Summary

This proposes a periodic learning report: patterns across its cases — the machine's repeated overreaches, recurring missing evidence, deadline bunching, corrections landing in the same place — counted over matters, never over people. No pattern is computed when the group behind it is small enough to identify anyone. It advises the people who own the process; it changes nothing by itself.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — closes its first layer with an **Institutional Learning Loop** (periodic, per-tenant signals: recurring contradiction, planner overreach pattern, frequent edit delta, low-confidence cluster, reviewer training need, policy gap, source quality issue, release gate false positive and false negative, each with source counts and a recommended action, surfaced to supervisors, auditors, and administrators) and devotes its fifth layer to an **Institutional Learning and Quality Benchmark Kernel**: learning signals with severity, supervision patterns over periods, planner correction patterns (where reviewers repeatedly correct the machine), quality benchmarks, and benchmark redaction for sharing. The fifth layer states its own boundary, which this RFC adopts verbatim as the design's centre: the layer exists "without turning the product into surveillance, public scoring, or planner theater," because "the point is not to rank humans" but "to detect where the institution repeatedly fails, where the planner repeatedly overreaches, where reviewers repeatedly correct the machine." Two source elements are bounded in adoption: the "reviewer training need" signal survives only as an aggregate *engagement quality gap* — a statement that a class of questions is being answered thinly across a cohort, from which training themes may be inferred by humans — never as a flag on any reviewer; and benchmark sharing across institutions is permitted only as redacted aggregates under this RFC's cohort rules, through RFC-025's interface and RFC-022's sequencing.

### Problem

Everything else in this series is per-matter: a record, a verdict, a release. But the most valuable supervision knowledge is not in any matter — it is in the repetition across matters. A planner that overreaches in the same way forty times is a different problem from forty unrelated corrections, and it is invisible to every per-matter mechanism in this series: each correction is proper, each record complete, each verdict passed. Institutions today learn such patterns anecdotally, late, and usually from the worst instance. The obvious remedy — aggregate the supervision data — is also the obvious hazard: the same data, aggregated carelessly, becomes staff surveillance with a learning vocabulary, and the moment reviewers believe their records feed rankings, the records themselves become performances and every mechanism in this round degrades. So the learning loop must be specified with its guardrails as load-bearing parts of the design, not as policy garnish: aggregation over matters and processes only, minimum cohorts below which nothing is computed, no person key anywhere in the pipeline, and outputs addressed to process owners about processes. Per RFC-031's novelty test, this RFC declares itself a **learning measure** — and, following RFC-030's precedent for aggregation, the one whose non-goals carry as much normative weight as its proposal.

### Proposal

Specify **Institutional Learning Signals & Aggregate Benchmarks**: periodic, per-tenant reports computed from supervision and quality records under strict non-attribution rules.

- **Signal types.** A closed set, each a statement about a process, planner behaviour, or evidence pattern: recurring contradiction (the same contradiction class unresolved across matters); planner overreach pattern (suggestions of a class repeatedly rejected or corrected); correction cluster (human edit deltas concentrating on one artefact class or clause type); low-confidence cluster (low-confidence paths concentrating in one domain); engagement quality gap (a question class answered thinly across the cohort — the bounded form of the source's training-need signal); source quality issue (a source class repeatedly failing integrity or adequacy); policy gap (matters repeatedly requiring acts no profile describes); gate false positive / false negative (release decisions later shown, by correction or replay, to have been wrong in either direction, as later determined by recorded outcomes — never asserted at detection time); replay drift pattern (RFC-045 drift recurring with one cause).
- **Patterns and benchmarks.** Over each period, the report carries supervision patterns (aggregate counts: matters, operations, deltas, blocked exports, by pattern type) and quality benchmarks (distributions — not single numbers — of readiness bands, verdict outcomes, and risk bands across the period's matters, with period-over-period movement stated as intervals under the third review's reporting discipline). Benchmarks describe the institution's *process*; there is no benchmark of any person or team smaller than the cohort floor.
- **Minimum cohorts (hard rule).** No signal, pattern, or benchmark cell is computed over fewer matters than the profile's cohort floor, and none where fewer than the floor's number of distinct reviewers contributed records — the floor exists so that "aggregate" can never be a cohort of one wearing a plural. Below the floor, the report states that the cell was suppressed for cohort size; suppression is itself reported, so silence cannot be mistaken for health. Floors are profile configuration with a series minimum set by amendment, never zero.
- **No person key.** The computation pipeline takes matter records as input and has no access to reviewer identity beyond the distinct-contributor *count* needed for the cohort check — a count computed inside the pipeline and not retained per person. Outputs contain no reviewer field, no per-reviewer breakdown, and no join key by which one could be reconstructed.
- **Recommended actions.** Each signal carries a recommended action addressed to a process owner (amend a checklist, repair a source integration, re-register a planner's scope under RFC-004, open an RFC-028 amendment, commission a pre-registered evaluation under RFC-009). Actions are recommendations recorded in the report; the loop executes none of them.
- **The loop authorises nothing and changes nothing.** A signal does not amend a profile, retrain a model, reassign a reviewer, or alter any gate. It is evidence for the humans and lifecycles (RFC-019 phase reviews, RFC-028 amendments) that hold those powers.

### Data model / schema

```jsonc
// InstitutionalLearningReport — periodic, per tenant, aggregate only
{
  "type": "institutional_learning_report",
  "reportId": "ilr_<uuid>",
  "tenantId": "tenant_<uuid>",
  "periodStart": "string",
  "periodEnd": "string",
  "cohortFloor": { "minMatters": 10, "minContributors": 3 },
  "signals": [
    { "signalType": "planner_overreach_pattern", // closed set (see Proposal)
      "severity": "watch",              // info | watch | material | critical
      "signalSummary": "string",
      "sourceCounts": { "matters": 0, "editorialOperations": 0,
                        "editDeltas": 0, "lowConfidencePaths": 0,
                        "blockedExports": 0 },
      "recommendedAction": "string",
      "surfacedTo": ["supervisor"] }    // supervisor | auditor | admin
  ],
  "benchmarks": {
    "readinessBandDistribution": { "type": "object" },  // bands x counts,
    "verdictOutcomeDistribution": { "type": "object" }, // never point scores
    "riskBandDistribution": { "type": "object" }
  },
  "suppressedCells": ["string"],        // cells withheld for cohort size,
                                        // named by type, never by content
  "generatedAt": "string",
  "internalOnly": true
  // NOTE: no reviewer identifier exists anywhere in this object or its
  // inputs as retained; contributor counts are computed, not stored.
}
```

Invariants:

- A signal whose supporting cohort falls below the floor is not computed; the cell appears in `suppressedCells` by type only.
- Every signal's `sourceCounts` are counts of matters and record objects; no count is keyed to a person, and no signal names an individual in any field, including free text — summaries are generated from templates over counts, not from per-matter narratives.
- Benchmark figures are distributions and intervals; a report containing a single-point institutional quality score is non-conformant.
- Reports are signed chain artefacts, retained with the tenant's records; a report is corrected only by a superseding report for the same period, with the correction visible.

### Gate & Proof Spine integration

- The report is a derived aggregate over signed records (RFC-030's aggregation discipline is the governing precedent: institution-scope rollups, averages as registered metrics under RFC-026, zones describing matters and processes, never people). Where this RFC and RFC-030 overlap, RFC-030's prohibitions control.
- Inputs are the round's own objects — RFC-039 records, RFC-040 verdicts, RFC-041 bands, RFC-042 factor *counts* (aggregated over matters, with the person-key prohibition inherited), RFC-044 outcomes, RFC-045 drift results — read as counts and distributions only.
- Reports feed named human processes: RFC-019 pilot phase reviews (as phase evidence), RFC-028 amendment proposals (a policy-gap signal is a standing agenda item), and RFC-009 evaluation design (a signal is how a hypothesis earns a pre-registered study — it is never itself the study's result).
- Cross-institution sharing of benchmarks, if ever, travels only as redacted aggregates through RFC-025's interface under a Sharing Policy, sequenced after RFC-022 federation exists — and a shared benchmark must satisfy the *stricter* of the two institutions' cohort floors.

### API sketch

```
POST   /api/v1/learning/reports                    -> 201 Report generated for a
                                                      period (tenant admin scope)
GET    /api/v1/learning/reports/{reportId}         -> 200 Report, with suppressed
                                                      cells named by type
GET    /api/v1/learning/signals?period=…           -> 200 Signals across reports in
                                                      the period (aggregate only)
POST   /api/v1/learning/reports/{reportId}/acknowledge
                                                   -> 200 Process owner's recorded
                                                      acknowledgement + intended action
                                                      (a human act, on the record)
```

### Security & threat considerations

- **Re-identification by small cells:** the central threat, met by the cohort floor, suppression reporting, and distribution-only benchmarks. Residual risk: combining multiple periods or signal types to triangulate a small team. Mitigation: floors apply per cell *and* the contributor floor is checked against the union of a report's cells; profiles in small institutions should set floors that make most person-adjacent cells simply never compute — a report that is mostly suppressions is the honest output for a five-person office, and the specification says so.
- **Surveillance by configuration:** an administrator lowering floors to expose small cohorts. Mitigation: floors have a series minimum set by amendment; lowering toward it is a signed configuration act, visible and attributable — the system makes the choice governable even where it cannot make it impossible.
- **Signal as verdict:** a "planner overreach pattern" read as proven misconduct by the model's operators, or a "gate false negative" asserted before outcomes are known. Mitigation: false positive/negative signals may be emitted only from recorded later outcomes (corrections, replay failures, supersessions), and every signal's summary is templated language that states counts and periods, not culpability.
- **Benchmark leakage:** period distributions revealing a single sensitive matter's state in a small tenant. Mitigation: the same cohort floor governs benchmark cells; public or cross-institution forms pass through benchmark redaction (the source's own sixth schema family) under RFC-025's rules.

### Tests & conformance

- Cohort vectors: a dataset engineered so one signal's cohort falls below the floor (cell suppressed, named by type, no partial counts leaked); a dataset at exactly the floor (computed); contributor-floor cases where matters suffice but distinct contributors do not (suppressed).
- Attribution vectors: schema- and output-level assertions that no field in the report, its signals, or its retained inputs carries a reviewer identifier; a template summary containing a name (generation rejected).
- Signal vectors: record sets exhibiting each signal type, yielding the expected signals with expected counts; a gate false-negative case asserted only after a recorded correction establishes the outcome, and absent before it.
- Benchmark vectors: distributions computed from known band sets, with period movement reported as intervals; a single-point score rendering (non-conformant).
- Determinism vectors: identical record sets and configuration yield identical reports across implementations (RFC-015), including identical suppression sets.

### Rollout

1. Internal-only reporting in pilot scopes, reviewed by the process owners it addresses, while signal precision is assessed: did the named patterns correspond to real, actionable process facts?
2. Signal set calibration: types that fire constantly or never are amended on that evidence (a signal that always fires is noise; the amendment record says which and why).
3. Benchmarks join RFC-019 phase-review evidence; cross-institution sharing is considered only after RFC-022/RFC-025 machinery exists and two institutions both want it — in that order, and not before.

### Non-goals

- **No ranking, scoring, or profiling of people — the series' standing rule, restated at the aggregation layer where the pressure is strongest.** No reviewer leaderboards, no team comparisons below the cohort floor, no per-person trends, no "training need" attached to an individual. An implementation producing any of these from supervision data is non-conformant with this RFC and with RFC-030.
- The loop does not close itself: it does not retrain models, tune weights, amend profiles, or adjust gates. Every action it recommends requires a human process with its own authority — that separation is the design, not a missing feature.
- No external publication of benchmarks is defined here; what an institution chooses to publish about itself is its own act, outside this specification, and RFC-026's claims discipline governs the wording if it does.

### Open questions

- What should the series-level minimum cohort floor be, and should it differ for signals (pattern claims) versus benchmark cells (distributions)? The numbers in the schema are the source's scale, not a settled answer.
- How should gate false-positive/negative signals handle long-latency outcomes — matters whose wrongness surfaces years later — without keeping periods permanently provisional?
- Should process owners' acknowledgements and taken actions be tracked to closure inside the report series (a learning-loop ResolutionPath under RFC-001), or is the standing agenda at phase reviews sufficient?

---

### Implementation note — 2026-12-02

The aggregation core of this RFC is implemented in `src/server/learning/post-release-learning.ts`, with tests in `tests/unit/post-release-learning.test.ts`. Landed: the closed signal set; a hard series-minimum cohort floor (5 matters, 3 distinct contributors) below which a profile floor may not be set; suppression of below-floor cells by type only, with no partial counts leaked; rejection of any input or output carrying a person key; gate false positive / false negative signals emitted only when a recorded later outcome is asserted; templated summaries and recommended actions addressed to process owners; deterministic report construction. Carve-out, recorded under the standing no-computed-scores rule: this RFC's "benchmarks" land as band distributions — counts and states only. No single-figure institutional quantity is computed, stored, or displayed, and a test asserts no score-like field exists in the report. Not yet landed: persistence, scheduled report generation, the HTTP endpoints in the API sketch, and cross-institution sharing (which remains sequenced behind the federation and sharing machinery this RFC names).

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
