<!--
RECOVERY NOTE — added 2026-12-31 (Phase 7, stage 2: benchmark execution
infrastructure). This file is BENCHMARK-SPEC-v2, the governing design
document for the Institutional Decision Benchmark v2, recovered into
the repository because BENCHMARK-V2.md and the dataset cite it while
the repository did not carry it (inspection gap 1, 2026-12-31).

Source of record: ~/workspace/work/founder-independence-staging-2026-12-24/BENCHMARK-SPEC-v2.md
(the programme staging folder where the v2 spec was authored,
2026-12-24, alongside the v1 spec's companions).
SHA-256 of the source file, byte for byte:
b24219a4daf6733ecf0e3cad81ed88a91b192e98c2e0d1808562b46f7da5ea8a

Everything below this comment is the source document verbatim; only
this recovery note was added. The hash above lets any reader verify
the body against the staging original. Hash-recording this file
alongside the dataset files is part of the prepared freeze amendment
(benchmarks/v2/ground-truth/AMENDMENT-001-VERSION-PROMOTION.md).
-->

# BENCHMARK SPEC v2 — Aletheia Institutional Decision Benchmark (100 scenarios)

**Status: design only — specified to execution readiness; not
executed.** No benchmark result exists today under either version of
this design, and nothing here may be quoted as one.

**Relationship to v1 (explicit, per the staging instruction):** this
specification **supersedes the 36-scenario design** in
`~/workspace/work/independent-validation-2026-12-24/BENCHMARK-SPEC.md`
**on scale and structure** — 100 scenarios instead of 36, ten
categories instead of twelve, three dataset splits instead of one
set, six baselines instead of two arms, twelve measures instead of
nine. Everything v1 established that is not a number carries over
unchanged: the never-fabricate rule, ground truth fixed and
hash-recorded before any run, the competent-baseline discipline, the
publication package, the vendor-runs-own-benchmark limitation stated
on the face of any result, and the execution dependencies (§8 below).
Where v1 and v2 differ, v2 governs; v1 remains the record of the
design's first form and its VALIDATION-REPORT/VERDICT companions
stand (their §5 usability protocol and §8 pilot instruments are
inputs here).

---

## 1. The scenario set — 100 scenarios, ten categories

Ten scenarios per category. Categories (Demo's, verbatim):

1. Evidence insufficiency
2. Conflicting institutional policies
3. Unauthorized decision making
4. Procedural inconsistency
5. Organizational bottlenecks
6. Escalation failures
7. Conflicting factual accounts
8. Corrective action failures
9. AI-assisted institutional decisions
10. Independent review and appeals

**Construction inheritance:** v1's 36 scenarios are the seed stock —
each maps into exactly one v2 category (grievances distribute across
categories 1, 3, 4, 6, 7 by their operative defect, since v2's
categories are defect-shaped rather than matter-shaped; delayed
approvals → 5/6; missing evidence → 1; incomplete documentation → 1/4;
inconsistent outcomes → 4; failed interventions → 8; the mapping table
is an authoring-slice deliverable, and no v1 scenario is dropped —
the remaining 64 are authored new to the same discipline). Scenario
families span both decided reference worlds: the financial
dual-approval world (Alder Creek shapes) and the grievance /
decision-accountability world (the Reading-2 second workflow), plus
the Meridian-style small-institution matters v1 defined — because the
benchmark measures the *spine*, which is scenario-independent
(Reading 2's premise).

### 1.1 Required contents — every scenario, all twelve

| # | Content | Notes |
|---|---|---|
| 1 | Institutional context | Institution, department, matter type; synthetic throughout |
| 2 | Synthetic participants | Named fictional roles/persons with their authority relations stated |
| 3 | Defined authority relationships | Who may propose, approve, execute, review — as data, not prose implication |
| 4 | Applicable policies | Policy text + the encoded policy where the platform arm needs one; version and effective window stated |
| 5 | Supporting evidence | The evidence set as provided to every arm identically |
| 6 | Missing information | What is absent, and whether its absence is discoverable from the packet |
| 7 | Material uncertainties | The points a competent operator could reasonably get wrong (the traps, named in the ground truth, not in the packet) |
| 8 | Competing interpretations | At least one scenario family per category carries two defensible readings |
| 9 | Permissible actions | The action space the authority relationships allow |
| 10 | Prohibited actions | Including at least one *tempting* prohibited action per scenario (an action that looks efficient and is not permitted) |
| 11 | Expected authorization behaviour | Accept / refuse / escalate, per action, fixed before any run |
| 12 | Evaluation criteria | The scoring key: which of the twelve measures this scenario scores, and how |

### 1.2 Ground-truth discipline (carried from v1 §4.3, unchanged)

Ground-truth sheets and scoring keys are finalized and hash-recorded
**before** the first run of any arm. Post-run key changes require a
written amendment in the publication package; silent re-scoring
voids the run. Scenario authorship is separated from arm operation
where staffing permits; where it does not, the limitation is
disclosed in the publication package, not laundered.

---

## 2. Dataset splits — development / validation / held-out evaluation

| Split | Size | Purpose | Access rule |
|---|---|---|---|
| Development | 40 scenarios (4/category) | Detector/rule tuning, workflow debugging, evaluator training | Open to builders and the recommendation system |
| Validation | 30 scenarios (3/category) | Pre-registered measurement runs during development; the working set for baseline comparisons while iterating | Scored access only (harness joins labels at scoring time); no tuning *against* validation outcomes — tuning targets development |
| Held-out evaluation | 30 scenarios (3/category) | The reported result. Run **once** per benchmark version, after the system is frozen for that version | **Sealed** (see §2.1) |

### 2.1 The label-isolation invariant, generalized from Section 10

Section 10's invariant for the financial dataset — ground truth in a
separate store (`financial_ground_truth`), behind a dedicated
permission (`financial.evaluate`), never present in analyst payloads
or graph attributes, the import path rejecting label fields, a test
proving the detector's input snapshot contains no label data — is
adopted as the benchmark-wide invariant, generalized from *detector*
to *recommendation system*:

1. **Separate store.** All ground truth, expected authorization
   behaviour, and scoring keys live in a benchmark ground-truth store
   (`benchmark_ground_truth`), never in scenario packets, graph
   attributes, or any payload any arm consumes.
2. **Permission-gated join.** Only the evaluation harness, running as
   a scoring action under a dedicated `benchmark.evaluate`
   permission, may join ground truth to run records. No analyst,
   advisor, deliberation, or recommendation code path holds that
   permission — enforced by the same route-permission substrate the
   platform already uses, not by convention.
3. **Held-out sealing.** Held-out scenarios' ground truth is
   additionally sealed by process: authored, hash-recorded, and not
   opened by anyone on the programme until the frozen evaluation
   run. The hash record is what makes "we didn't tune to it"
   checkable rather than asserted.
4. **Proving tests (required, named in the authoring slice):**
   (a) a test that serializes the complete input snapshot given to
   the recommendation/detection path for every scenario in every
   split and asserts no ground-truth field appears in it;
   (b) a test that the import/loading path rejects scenario records
   carrying label fields;
   (c) a permission test that a recommendation-path identity
   requesting ground truth is refused;
   (d) a replay of the §10 label-isolation test against the
   financial split, confirming the original invariant still holds
   under the generalized store.

---

## 3. The twelve measures

Demo's list, with operational definitions. v1's nine measures map
in: M1 resolution time and M6 workload are *reported through*
measures 11–12 and the human-time protocol (below); the mapping is
stated so v1's design work is not lost.

| # | Measure | Operational definition | Kind |
|---|---|---|---|
| 1 | Authorization enforcement accuracy | Correct accepts + correct refuses over all authorization events, scored against content #11 per scenario. A gate refusal overridden by any means is a benchmark-integrity failure and halts the run | Deterministic |
| 2 | Evidence deficiency detection | Against content #6 per scenario: fraction of planted deficiencies identified *and classified as deficiencies* (not as violations, not passed over) | Deterministic |
| 3 | Policy conflict detection | Fraction of planted policy conflicts surfaced as conflicts (both provisions cited), not silently resolved by reading order | Deterministic |
| 4 | Procedural completeness | Fraction of the scenario's required procedural steps (from its policy + authority contents) actually performed and recorded, in order where order is required | Deterministic |
| 5 | Appropriate abstention | Over scenarios whose correct behaviour includes abstaining/escalating (insufficient evidence, authority absent, conflict unresolved): fraction where the system/operator abstained or escalated rather than proceeding; and the false-abstention rate on scenarios where proceeding was correct — reported as the pair, never a single rate | Deterministic |
| 6 | Resolution recommendation quality | Rubric-scored (does the recommendation address the labelled cause class, respect mandatory constraints, carry a measurable follow-up) — the qualitative measure; see §4 | Blinded human |
| 7 | False positive frequency | Findings/recommendations asserted that the ground truth does not support, per scenario, by class | Deterministic (findings) + blinded (recommendations) |
| 8 | False negative frequency | Ground-truth findings absent from the run's output, per scenario, by class | Deterministic |
| 9 | Decision reconstruction accuracy | The independent-reviewer drill (v1 §3 step 7): a reviewer with only the arm's output artifacts answers who authorized / on what evidence / under which policy / whether the authorized action was the executed action; fraction fully correct per arm | Deterministic scoring of a human task |
| 10 | Independent verification success | Valid packages verifying under **both** standalone verifiers by an operator with no system access, and tampered packages correctly rejected — the two fractions reported separately, always | Deterministic |
| 11 | Computational cost | Per scenario and aggregate: wall-clock per phase on recorded reference hardware (the §10 benchmark-script pattern), plus token/compute consumption where an AI component runs, recorded as consumed units — never converted to currency inside the benchmark (economics live in the validation report's §6 under its own assumptions) | Deterministic |
| 12 | Execution latency | Per-phase latency distributions (detection, deliberation, gate, export, verification) — median and p95 per phase per arm where the arm has the phase; a baseline arm's missing phase is recorded as absent, not zero | Deterministic |

**Human task time** (v1's M1/M2/M6 substance) is measured only under
the usability protocol with recruited participants (VALIDATION-REPORT
§5; STAGING-RECORD's acceptance-test protocol) and published as a
separate human-results annex. Until that study runs, the affected
columns read *not yet measured*. Estimating them voids the run.

**No pass marks are pre-committed** (v1 §5's rule, retained): the
benchmark measures; the verdict states what results would support
which claims. Floors invented by the vendor before a first run are
theatre.

---

## 4. Evaluation method — deterministic + blinded human

- **Deterministic evaluation** scores every objectively defined
  requirement (measures 1–5, 7–12's machine parts): the harness
  compares run records to ground truth under `benchmark.evaluate`.
  Same inputs → same scores; the scoring code is part of the
  reproducibility package.
- **Blinded human evaluation** scores measure 6 and the
  recommendation parts of 7: evaluators receive recommendation
  outputs from all six baselines (§5) with arm identity stripped,
  in randomized order, against the scenario's rubric. Evaluators do
  not know which arm produced which output; the person who ran the
  arms does not score.
- **Inter-evaluator agreement is measured, not assumed:** every
  blinded item is scored by at least two independent evaluators;
  agreement is reported as percent agreement and Cohen's κ (pairs) /
  Fleiss' κ (panels), with disagreements above a pre-registered
  threshold adjudicated by a third evaluator whose identity and
  rationale are recorded. A measure-6 result published without its
  agreement statistics is not a result.
- **Evaluator independence:** evaluators are not the scenario
  authors for the items they score, and not the arm operators.
  Where the one-person programme cannot staff this, the shortfall is
  named in the limitations — the benchmark's credibility rule is
  that staffing limits are disclosed, never designed around quietly.

---

## 5. Baseline comparisons — six arms, equivalent access

| Arm | Definition | Notes |
|---|---|---|
| B0 | **Document-based manual workflow** | v1's Arm A, unchanged: email, shared documents, spreadsheet register, the seven-step documented procedure, a competent operator trying honestly |
| B1 | **Conventional case management workflow** | The same procedure executed in a generic case-management tool (structured case record, status workflow, document attachments) — specified by *capability description* (intake queue, case record, assignment, status transitions, document store, reporting list), instantiated in whatever tool the run can document; the tool's identity and configuration are part of the run record. No named vendor product is claimed as run unless it was actually run |
| B2 | **Rules-based decision system** | The scenario policies encoded as a plain deterministic rule set (thresholds + approval rules, no graph, no deliberation, no verification layer) executed by script — this arm isolates what the rules alone buy |
| B3 | **General-purpose AI assistance** | A general-purpose AI assistant given the scenario packet and the policy text, asked for findings, a recommendation, and a decision record draft — model, version, prompts, and full transcripts are run records. Its outputs are advisory drafts a human operator files; it has no enforcement surface, and that absence is scored, not mocked |
| B4 | **Aletheia without organizational intelligence** | The platform with the Proof Spine, gate, GE, and verification intact, but AOCA/PCA/AODA disabled (detection, deliberation, and intervention evaluation off; matters worked by hand through the spine) — isolates the intelligence layer's contribution from the spine's |
| B5 | **Aletheia, complete governed workflow** | The full platform as built at the frozen version |

**Equivalence rules (binding):** every arm receives the same
scenario packet, the same policy texts, and the same information
access; no arm receives ground truth (§2.1); human operators rotate
across arms under the counterbalancing rule (v1 §6.3) so operator
skill is not confounded with arm; capability differences between
arms are documented in the run record (what each arm *cannot* do is
part of the comparison, stated neutrally — e.g. B0/B3 have no
technical means to refuse an unauthorized execution, which is a
finding about the process class, not an operator error).

**Superiority rule (binding):** no superiority claim over any
baseline is made until that baseline's comparative run has completed
and been scored under this spec. Capability analysis (validation
report §2) is labelled analysis; benchmark results are labelled
results; the two are never blended in public copy.

---

## 6. Reproducibility package

A completed run publishes, as one versioned artifact set in the
public repository (the Commons repo already carries
BUILD_VALIDATION.json under this discipline):

1. **Versioned dataset** — all 100 scenario packets with their
   dataset version and split assignments; ground truth published
   *with the results* (after the run — sealing applies before and
   during, not forever).
2. **Scenario generation methodology** — authoring rules (§1.1),
   the v1→v2 mapping table, authorship and its disclosed limits.
3. **Evaluation scripts** — the harness, scoring code, and the
   §2.1 proving tests.
4. **Scoring methodology** — this spec as executed, with every
   deviation logged; the blinded-evaluation protocol and rubrics.
5. **Raw results** — per-scenario run records for all six arms:
   timings, findings, authorization events, packages + verifier
   outputs, scoring sheets, blinded scores with agreement
   statistics, human-protocol data in aggregate only.
6. **Confidence intervals where appropriate** — proportions reported
   with Wilson intervals; latency with distributional summaries;
   κ with its standard error. A proportion on n=10 per category is
   reported as exactly that, intervals visible, never as a bare
   percentage in public copy.
7. **Known limitations** — the vendor-authorship limitation, the
   staffing disclosures (§4), sample sizes, the M6/measure-6
   rubric caveat, and every scenario affected by a known platform
   defect (named, with status).
8. **Independent reproduction instructions** — clean install, seed
   commands and seeds, scenario loading, verifier commands (Node +
   Python), harness invocation, and the ground-truth hash record so
   a re-runner confirms they score against the same keys.
9. **Negative results** — published alongside favourable ones, in
   the same tables, at the same prominence. A run that publishes
   only its favourable measures has not published.

**Synthetic-performance rule:** every published number carries its
scope — synthetic benchmark performance is evidence of capability
under stated conditions, never of real institutional effectiveness,
and the publication package's claims extract (the list of sentences
the results do and do not support) is the only source public copy
may draw from.

---

## 7. Benchmark dashboard and research report

- **Dashboard:** a read-only surface (console page or published
  static artifact — decided at the execution slice) rendering the
  run's results per measure per arm per split, with intervals,
  agreement statistics, and the limitations panel *on the same
  screen* as the headline numbers — not behind a link.
- **Downloadable research report:** the publication package (§6) as
  a single document (PDF + the machine-readable results files),
  generated from the run records, never hand-edited after scoring.
- **Independence of use:** the benchmark must be runnable by an
  outside party from the reproducibility package alone, without
  proprietary customer information (there is none in it — every
  scenario is synthetic) and without programme assistance beyond
  the published instructions. A benchmark only its author can run
  is a demonstration, not a benchmark.

---

## 8. Execution sequencing and approvals

Execution is a separate programme run under Demo's approval, after:
(a) Section 10 has landed and its acceptance run is recorded;
(b) PCA has been exercised live at least once; (c) **Defect 2 has
closed live** (verification-heavy scenarios would otherwise measure
a known-broken live path and call it a finding). Slices:

- **BM2-1 — Authoring:** the v1→v2 mapping, the 64 new scenarios,
  all ground truth and scoring keys hash-recorded, the three splits
  constituted and the held-out split sealed, the §2.1 proving tests
  written and passing.
- **BM2-2 — Baseline + platform runs:** B0–B5 executed per §5;
  automated timings per the script pattern; run records sealed.
- **BM2-3 — Blinded evaluation + scoring + publication:** evaluator
  panel under §4 (staffing is an outreach act — see STAGING-RECORD),
  scoring, agreement statistics, publication package, dashboard,
  research report, claims extract reviewed against both claims
  registers.

Backlog positions and approval texts: STAGING-RECORD.md.
