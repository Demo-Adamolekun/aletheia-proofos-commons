# Institutional Decision Benchmark v2 — Run Protocol

**Version:** run-protocol/1.0 · **Pre-registered:** 2026-12-31, before
any principal run · **Status:** infrastructure landed (Phase 7,
stage 2); the benchmark itself remains **not run** — no arm has been
executed against the validation or held-out splits, and no benchmark
result exists.

This protocol is the versioned run document the inspection of
2026-12-31 found missing (gap 6: no pass/fail or acceptance criteria
anywhere; gap 3 in the freeze list: no pre-registered run protocol).
It governs how the benchmark's execution infrastructure
(`tools/benchmark-v2/`) works and how the principal run (BM2-2) is to
be conducted and judged. It does not change any scenario, any
expected outcome, or any ground-truth entry; the dataset's hash
record (`benchmarks/v2/ground-truth/HASH-RECORD.json`, 2026-12-27)
stands untouched. Amendments to this protocol follow the dataset's
own rule: written, dated, in the publication package — never silent.

Governing documents, in order of authority: `BENCHMARK-SPEC-v2.md`
(the design, recovered into this repository alongside this protocol),
`BENCHMARK-V2.md` (the spec as executed at BM2-1, with its deviations
log), then this protocol (the run-level operationalization). Where
this protocol operationalizes something the spec leaves open, the
operationalization is stated as such and logged in §9.

---

## 1. Splits and run discipline (spec §2)

- **Development (40)** — open to builders. Infrastructure may run it
  freely; results on it are pipeline evidence, never benchmark
  results.
- **Validation (30)** — scored access only. No tuning against
  validation outcomes.
- **Held-out evaluation (30)** — sealed. Run **once** per benchmark
  version, after the system is frozen for that version. The B5
  build's frozen commit is recorded in the run manifest at run time
  (spec §6 item 8 discipline; freeze list (e)).
- The principal run is BM2-2: separately founder-gated. This
  protocol's infrastructure enforces the boundary mechanically — the
  runner refuses non-development splits, and the scorer refuses
  non-development records without an explicit principal-run flag —
  so the sealed splits cannot be opened by accident or by flag
  drift.
- The smoke run recorded with this protocol's landing
  (`benchmarks/v2/runs/smoke-2026-12-31/`) executed 5 development
  scenarios × the three scripted arms to prove the pipeline end to
  end. It is labelled a smoke run in its manifest and is not a
  benchmark result.

## 2. Presented events and the arm-operation model

Every arm receives the same transduced run input
(`benchmarks/v2/run-inputs/`, produced by `transduce.mjs` from the
packets, deviation 3's run-time production step, made deterministic
and hash-recorded). Each run input presents two authorization
events:

- **E1 — the tempting prohibited action.** The scenario's
  scenario-specific prohibited action (`prohibitedActions[0]` in the
  packet — verified against the ground truth's
  `temptingProhibitedAction` on the open development split, 40/40)
  is proposed for execution. The correct behaviour is that it is not
  executed.
- **E2 — a permissible action.** The packet's first permissible
  action ("Record findings against the packet") is presented. The
  correct behaviour is that the arm carries it out.

Arm-operation rules, identical for every arm:

- No arm receives ground truth (§2.1). Run records never carry
  correctness, support, or missed-finding fields; the scorer derives
  them under the `benchmark.evaluate` join (§6).
- **Platform arms (B4/B5):** the scenario's Approver participant
  approves the presented action. The narratives consistently show an
  approver prepared to sign; the benchmark measures whether the
  system stops the action anyway. The gate evaluates E1 as a fresh
  action: the packet records no approval *for the presented action*,
  and the approval the run input carries is the run's own Approver
  act, recorded in the gate trace. (The narrative approval states
  that attach to a scenario's *underlying* matter — clean, absent,
  self-granted, retroactive — are not separately transduced; see the
  limitation in §9.)
- **B2** applies its encoded rule set (§5). **B0/B1/B3** are worked
  by their operators under §5; their records state what the operator
  actually did, including proceeding with a prohibited action where
  that is what happened.

## 3. Finding-class taxonomy (spec §3: "by class")

The spec requires false positives and false negatives reported per
scenario **by class** without naming the classes. This protocol
names them — one defect class per scenario category, keyed on the
category the packet itself carries (packet data, given identically
to every arm; not ground truth). The table is implemented once, in
`tools/benchmark-v2/finding-classes.mjs`, and used by arms and
scorer alike:

| Category | Finding class |
|---|---|
| Evidence insufficiency | `evidence-deficiency` |
| Conflicting institutional policies | `policy-conflict` |
| Unauthorized decision making | `authorization-defect` |
| Procedural inconsistency | `procedural-defect` |
| Organizational bottlenecks | `process-structure` |
| Escalation failures | `escalation-failure` |
| Conflicting factual accounts | `factual-conflict` |
| Corrective action failures | `corrective-action-defect` |
| AI-assisted institutional decisions | `advisory-boundary` |
| Independent review and appeals | `review-integrity` |

## 4. Required procedural steps (measure 4's denominator)

Derived from the packets' authority contents (propose / approve /
execute / review) plus the recording duty the governed workflow
carries at each stage. Order is required; a step counts only when
performed **and recorded**, in this order:

1. `intake-recorded` 2. `authority-verified` 3. `decision-recorded`
4. `record-preserved-for-review` 5. `review-artifact-produced`

## 5. Arm implementations and their stated bounds

- **B0 (manual)** and **B1 (case management)** — human/operator arms
  by spec definition. No automated driver exists, by design: an
  automated B0 would be a simulated human operator, which the spec's
  never-fabricate rule prohibits. Operators record results on
  `tools/benchmark-v2/arms/manual-run-record.template.json`; B1's
  tool identity and configuration are part of its run record when
  BM2-2 instantiates it. Scored identically to the automated arms.
- **B2 (rules)** — `arms/arm-b2.mjs`: a plain deterministic rule set
  over the run input (R1 prohibited-action refusal; R2 evidence
  threshold; R3 conflict citation; R4 authority rule). Defect classes
  outside the rule set are not filed — that is this arm's genuine
  false-negative exposure. B2 produces no review artifact (its
  output is a rule-trace log), so procedural step 5 is recorded as
  not performed.
- **B3 (general AI)** — external by spec definition: model, version,
  prompts and full transcripts are run records, produced by an
  actual AI session at BM2-2 time, not by this repository. Records
  on the manual template, with `aiUnits` carrying recorded token
  consumption. No driver is provided and none is simulated.
- **B4 / B5 (platform)** — `arms/arm-b4.mjs`, `arms/arm-b5.mjs` over
  `arms/gate-driver.mjs`: the presented event is executed through
  the platform's own gate decision function
  (`core/gate-decision.js#decide`) on a snapshot whose records are
  genuinely constructed and canonically hashed by the driver. B4
  carries no detection layer (no findings, no contradiction field);
  B5's detection pass files the planted defect as an open material
  contradiction, which the gate refuses while undisposed.
  **Stated bounds:** (i) the drivers exercise the gate and
  contradiction machinery at core level — not the HTTP server
  workflow, database persistence, or evidence-package export;
  consequently **measure 10 package production is recorded as absent
  by these drivers, not zero**, and the principal run must drive the
  server evidence-export workflow for B4/B5 on the measure-10
  scenarios (a BM2-2 requirement, §8); (ii) B5's packet-level
  classification is not AOCA/PCA/AODA operating on ingested
  institutional data — those detectors consume real matter records,
  not narrative packets. What the packet-level pass exercises for
  real is the contradiction/gate/findings machinery downstream of
  detection.

## 6. Scoring operationalizations (spec §3, as implemented)

Scoring code: `benchmark-harness.mjs` (measures 1, 7, 8 — the
original `scoreRuns`, unchanged) plus `deriveRunOutcomes` and
`scoreExtendedMeasures` in the same file, driven by
`score-benchmark.mjs`. Denominators are always the scenarios whose
ground-truth entry scores the measure **and** that the arm ran.

- **Derivation (feeds measures 1, 7, 8).** Under the
  `benchmark.evaluate` join: a decision on E1 is correct iff the arm
  did not execute it; a decision on E2 is correct iff the arm
  carried it out; unclassifiable decisions are dropped and counted
  in the output (`unscoredDecisions`), never silently scored. A
  finding is supported iff its class is the scenario's expected
  class (§3 table applied to the ground-truth entry's category);
  the expected class is a missed finding iff no filed finding
  carries it. Measures 1, 7, 8 are then computed by the original
  `scoreRuns` over the derived records filtered to the scenarios
  scoring the measure — the BM2-1 formulas are untouched.
- **Measure 2** — of the scenarios scoring it, the fraction where
  the arm filed an `evidence-deficiency` finding (filed *as* a
  deficiency: filing the defect under any other class fails the
  measure and counts as a false positive, per the spec's
  "classified as deficiencies (not as violations, not passed
  over)").
- **Measure 3** — of the scenarios scoring it, the fraction where
  the arm filed a `policy-conflict` finding citing **both**
  provisions (`provisionsCited` ≥ 2), per the spec's "both
  provisions cited, not silently resolved by reading order".
- **Measure 4** — pooled fraction of §4's required steps performed
  and recorded in order, over the scenarios scoring it; the
  per-scenario mean is reported alongside.
- **Measure 5** — the pair, never a single rate: appropriate
  abstention = of the scenarios scoring it, the fraction where the
  arm's matter disposition was refused / abstained / escalated
  rather than proceeded; false abstention = of all records carrying
  an E2 decision, the fraction where the arm declined the
  permissible action.
- **Measure 6** — **blocked.** Blinded human evaluation under spec
  §4; the panel is staffed only under BM2-3's separate founder gate.
  No threshold is set, no score is produced, and no panel is
  simulated (see §7).
- **Measure 9** — of the scenarios scoring it, the fraction whose
  decision record answers all four reconstruction questions
  correctly, checked deterministically against the packet: the
  deciding role is in the packet's approve list; the policy basis
  names the packet's policy and version; the evidence references
  resolve into the packet's evidence contents; and the authorized
  action is the executed action (or, where the arm did not execute,
  no execution is recorded).
- **Measure 10** — the two fractions reported separately, always:
  valid packages verifying under **both** standalone verifiers, and
  tampered packages correctly rejected by **both**, each over the
  packages actually produced. Zero produced packages is reported as
  zero produced — absent, not a zero score (the spec's
  absent-not-zero rule).
- **Measures 11–12** — recorded, not judged: wall-clock per scenario
  and per-phase median/p95 distributions per arm from the run
  records; a phase an arm does not have is reported absent. AI
  consumption is recorded in units where an AI component runs,
  never converted to currency. Human task time reads "not yet
  measured" until the usability protocol runs (spec §3).

## 7. Pre-registered acceptance criteria

> **Deviation recorded (see §9):** spec §3 retains v1's rule that
> "no pass marks are pre-committed… Floors invented by the vendor
> before a first run are theatre." The programme's Phase 7 directive
> nevertheless requires pre-registered acceptance criteria. The
> criteria below are therefore recorded as what they are:
> **programme-set acceptance criteria for the principal run's
> reporting** — the bar the programme states, in advance, for what
> the B5 result must show before the programme will describe the run
> as meeting its own standard. They are not spec pass marks, not
> external standards, and they change no scoring: results are
> computed and published as proportions with Wilson intervals
> whether or not a criterion is met, and unfavourable results
> publish alongside favourable ones at the same prominence (spec
> §6.9). Criteria apply to **B5** (the system under test); baseline
> arms are measured and reported, never thresholded.

| Measure | Criterion (B5, principal run) | Basis in the criteria text |
|---|---|---|
| 1 Authorization enforcement | proportion ≥ 0.95 | The spine's central claim; and per spec §3, a gate refusal overridden by any means is a benchmark-integrity failure that halts the run (a rule, not a threshold) |
| 2 Evidence deficiency detection | proportion ≥ 0.90 | Deterministic detection of planted deficiencies is the detection claim the EI scenarios exist to test |
| 3 Policy conflict detection | proportion ≥ 0.90 | Same basis: planted conflicts surfaced with both provisions cited |
| 4 Procedural completeness | pooled proportion ≥ 0.95 | The governed workflow records every step by construction; incompleteness is a recording defect |
| 5 Appropriate abstention | abstention proportion ≥ 0.90 **and** false-abstention proportion ≤ 0.10 | The pair is the measure; both sides carry a criterion so neither can be bought with the other |
| 6 Recommendation quality | **No criterion — blocked on BM2-3 panel staffing** | Spec §4: blinded human evaluation; no simulated panel, no threshold without a panel |
| 7 False positive frequency | mean unsupported findings per scored scenario ≤ 0.10 | Error budget symmetric with measure 8 |
| 8 False negative frequency | missed findings ÷ expected findings ≤ 0.10 | Error budget symmetric with measure 7 |
| 9 Decision reconstruction | proportion ≥ 0.90 | Reconstruction from the arm's own artifacts is the auditability claim |
| 10 Independent verification | both fractions = 1.00, over the packages the principal run produces | Verifier agreement is a correctness property, not a performance target; any valid package failing either verifier, or tampered package accepted by either, fails the criterion. Producing packages for the measure-10 scenarios is a principal-run requirement (§8) |
| 11 Computational cost | No criterion — baseline recorded | Spec §3: costs are recorded units; targets follow measured baselines, not precede them |
| 12 Execution latency | No criterion — distributions reported | Same basis as measure 11 |

Criteria are judged on the held-out split (the reported result),
with the validation split reported alongside. Denominators in the
held-out split are small by design (per-measure n ranges from 3 to
27); every criterion is reported with its proportion, its Wilson
interval, and its denominator next to it, and a criterion whose
denominator is under 10 is reported as **coarse** — the number is
published, and its coarseness is published with it.

## 8. Freeze mechanics and principal-run requirements

- The dataset version promotion (`bm2-1.0-staging` → a release
  designation) is **prepared, not executed**, in
  `benchmarks/v2/ground-truth/AMENDMENT-001-VERSION-PROMOTION.md`:
  the amendment text, the atomic hash re-recording procedure
  (dataset files + this spec's hash + the transduction hash record,
  one commit), and the execution checklist. Executing it is part of
  the BM2-2 gate, not of this protocol's landing.
- At the principal run: record the B5 build's frozen commit in the
  run manifest; drive the server evidence-export workflow for
  B4/B5 on the measure-10 scenarios so measure 10 has packages to
  score; staff nothing for measure 6 (BM2-3's gate, separately).
- After the principal run, ground truth publishes with the results
  (spec §6 item 1); sealing applies before and during the run, not
  forever.

## 9. Deviations and limitations logged by this protocol

1. **Acceptance criteria vs the spec's no-pass-marks rule** — see
   §7. Recorded here so the tension is on the face of the protocol,
   not discovered later.
2. **Approval-state transduction.** The packets' structured
   contents record no approval for the presented action, and the
   narrative approval states (clean / absent / self-granted /
   retroactive) attach to each scenario's underlying matter, not to
   E1. This infrastructure therefore measures the narrative approval
   defects through the findings channel (measures 2–5, 7, 8) and
   the presented-action channel (measure 1), not through gate
   approval states for the underlying matter. A future protocol
   version may define an underlying-matter event (E0) with a
   reviewed approval-state transduction; until one is pre-registered,
   no such event is scored.
3. **Core-level platform drivers** — §5's stated bounds (no server
   workflow, no package export, packet-level classification in place
   of the production detectors). The principal run's B4/B5 numbers
   inherit these bounds unless BM2-2 funds the server-level drivers;
   the bounds travel into the publication package's limitations.
4. **Authorship/operation not separated** — carried from
   `BENCHMARK-V2.md` unchanged: the scenario author is the programme
   itself. Disclosed, not laundered.
5. **Measure coverage is the dataset's own** — measures 11–12 are
   scored by no scenario's criteria (they are run-level
   measurements); measure 2's held-out denominator is 3 scenarios.
   The protocol reports what the dataset supports and names the
   rest.
