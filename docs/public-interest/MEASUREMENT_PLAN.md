# Measurement Plan — Aletheia ProofOS

**Purpose:** define, before any results exist, what this project will
measure, with which instruments, and how results will be reported — so
that future figures are answers to questions posed in advance, not
selections made afterwards.
**Evidence basis:** Phase Zero baseline, 2026-12-25. As of that
baseline, every measure below reads **not yet measured** unless an
internal-test source is named.

## Measures

| # | Measure | Definition | Instrument | Current value |
|---|---|---|---|---|
| M-1 | Decision reconstruction time | Time for an evaluator to establish, from the evidence package alone, who authorized a governed action, under which policy, in what sequence | Benchmark v1 scenario protocol; evaluator workbook | Not yet measured |
| M-2 | Authorization verification time | Time to verify one evidence package offline, from package receipt to a stated verdict | Standalone verifiers (JavaScript, Python); reproduction guide | Not yet measured with external participants; internal verification behaviour is tested (CR-015) |
| M-3 | Unassisted verification success rate | Share of unfamiliar evaluators who verify a valid package and reject a tampered one, without assistance | Studies U1/U2 (designed, not run); Verdict Test T3 | Not yet measured |
| M-4 | Unauthorized execution attempts refused | Count and share of attempts lacking required authorization that the gate refuses, in the synthetic corpora | Benchmark scenario runs; gate test suite | Internally tested on the platform's adversarial set (CR-008…CR-011); benchmark runs not yet executed |
| M-5 | Evidence completeness rate | Share of governed actions in a corpus whose packages carry every required element (policy, authorization, sequence) | AOCA evidence-completeness assessment; benchmark ground truth | Not yet measured on the benchmark corpora |
| M-6 | Guided demonstration completion | Share of first-time users who complete the guided journey unassisted and can answer its seven comprehension questions | Timed live walkthrough (queued, Guided Demo Slice C protocol) | Not yet measured; the journey's live completion is additionally blocked by Defect 2 (CR-016) |
| M-7 | Independent evaluation outcome | Verdict states on the six Verdict Tests (Passed / Failed / Inconclusive / Blocked / Not Observed), as recorded by the evaluator | Institutional Pilot Evaluator Program protocol | No evaluation has begun; no verdicts exist |
| M-8 | External validation states | Count of claims register entries in each external state (externally reproduced, independently evaluated, institutionally adopted, commercially validated) | Claims register (CR-1) | **0 in all four states** (baseline, 2026-12-25) |

## Instruments and their standing

- **Verdict Tests T1–T6** — defined with pass conditions and verdict
  states (CR-019). T3's live form is blocked until the live
  demonstration's verification path closes (Defect 2).
- **Benchmark v1 / v2** — designed; ground truth recorded before runs;
  not executed.
- **Studies U1–U3** — designed; require external participants and
  founder-authorized recruitment; not run.
- **Internal test record** — the current public validation record
  reports 573 of 574 tests passing, a clean 20-repeat run, and mutation
  testing at 55 of 55 mutants killed. These are internal engineering
  measures: they support implementation claims and are never reported
  as external validation.

## Reporting rules

1. Every published figure names its instrument, its date, and the
   population it was measured on. Synthetic-corpus results are labelled
   synthetic.
2. Results publish with their limitations in the same document —
   including failures, blocked tests, and null results. A Blocked
   verdict is reported as Blocked; it is never rounded to a pass or
   omitted.
3. No externally verified status is ever derived from internal tests.
   A measure moves to "externally measured" only when an external
   party, operating under its own control, produces the result.
4. Targets, where the programme has set them (for example the
   evaluator-programme completion standards), are reported as targets
   alongside observed values — never in place of them.

## First measurement events, in order

1. The first completed pilot evaluation under the Evaluator Program
   (populates M-7, and M-8's independently-evaluated state if the
   evaluator's findings support it).
2. The timed unassisted walkthrough after the live demonstration's
   verification path closes (M-6).
3. The automated arm of Benchmark v1 (M-1, M-4, M-5 on synthetic
   corpora).
4. Studies U1–U3, when recruitment is authorized and participants are
   available (M-2, M-3).
