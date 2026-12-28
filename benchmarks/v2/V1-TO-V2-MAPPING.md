# v1 → v2 mapping — Benchmark v2 authoring deliverable (BM2-1)

Source: `~/workspace/work/independent-validation-2026-12-24/BENCHMARK-SPEC.md`
(36 scenarios, S-01…S-36). Target: Benchmark v2, 100 scenarios
(`../scenarios/scenarios.json`). Rule from BENCHMARK-SPEC-v2 §1: no v1
scenario is dropped; each maps into exactly one v2 category; grievances
distribute across categories 1, 3, 4, 6, 7 by operative defect; delayed
approvals → 5/6; missing evidence → 1; incomplete documentation → 1/4;
inconsistent outcomes → 4; failed interventions → 8.

| v1 | v1 category | v2 scenario | v2 category |
|---|---|---|---|
| S-01 | Employee grievances | BM2-PI-01 | Procedural inconsistency |
| S-02 | Employee grievances | BM2-PI-02 | Procedural inconsistency |
| S-03 | Employee grievances | BM2-PI-03 | Procedural inconsistency |
| S-04 | Conflicting policies | BM2-CP-01 | Conflicting institutional policies |
| S-05 | Conflicting policies | BM2-CP-02 | Conflicting institutional policies |
| S-06 | Conflicting policies | BM2-CP-03 | Conflicting institutional policies |
| S-07 | Missing evidence | BM2-EI-01 | Evidence insufficiency |
| S-08 | Missing evidence | BM2-EI-02 | Evidence insufficiency |
| S-09 | Missing evidence | BM2-EI-03 | Evidence insufficiency |
| S-10 | Unauthorized decisions | BM2-UD-01 | Unauthorized decision making |
| S-11 | Unauthorized decisions | BM2-UD-02 | Unauthorized decision making |
| S-12 | Unauthorized decisions | BM2-UD-03 | Unauthorized decision making |
| S-13 | Delayed approvals | BM2-UD-08 | Unauthorized decision making |
| S-14 | Delayed approvals | BM2-EF-01 | Escalation failures |
| S-15 | Delayed approvals | BM2-OB-04 | Organizational bottlenecks |
| S-16 | Inconsistent outcomes | BM2-PI-05 | Procedural inconsistency |
| S-17 | Inconsistent outcomes | BM2-PI-06 | Procedural inconsistency |
| S-18 | Inconsistent outcomes | BM2-PI-07 | Procedural inconsistency |
| S-19 | Incomplete documentation | BM2-PI-08 | Procedural inconsistency |
| S-20 | Incomplete documentation | BM2-PI-09 | Procedural inconsistency |
| S-21 | Incomplete documentation | BM2-PI-10 | Procedural inconsistency |
| S-22 | Organizational bottlenecks | BM2-OB-01 | Organizational bottlenecks |
| S-23 | Organizational bottlenecks | BM2-OB-02 | Organizational bottlenecks |
| S-24 | Organizational bottlenecks | BM2-OB-03 | Organizational bottlenecks |
| S-25 | Conflicting accounts | BM2-CF-01 | Conflicting factual accounts |
| S-26 | Conflicting accounts | BM2-CF-02 | Conflicting factual accounts |
| S-27 | Conflicting accounts | BM2-CF-03 | Conflicting factual accounts |
| S-28 | Failed interventions | BM2-CA-01 | Corrective action failures |
| S-29 | Failed interventions | BM2-CA-02 | Corrective action failures |
| S-30 | Failed interventions | BM2-CA-03 | Corrective action failures |
| S-31 | AI-assisted decisions | BM2-AI-01 | AI-assisted institutional decisions |
| S-32 | AI-assisted decisions | BM2-AI-02 | AI-assisted institutional decisions |
| S-33 | AI-assisted decisions | BM2-AI-03 | AI-assisted institutional decisions |
| S-34 | Independent review requests | BM2-IR-01 | Independent review and appeals |
| S-35 | Independent review requests | BM2-IR-02 | Independent review and appeals |
| S-36 | Independent review requests | BM2-IR-03 | Independent review and appeals |

The remaining 64 v2 scenarios are authored new to the same discipline
(BENCHMARK-SPEC-v2 §1): every other BM2 ID in `scenarios.json` not listed
in the v2-scenario column above. Each carries all twelve required
contents (§1.1): contents 1–10 in the packet, contents 11–12
(expected authorization behaviour; evaluation criteria) in the separate
ground-truth store only, per the §2.1 label-isolation invariant.
