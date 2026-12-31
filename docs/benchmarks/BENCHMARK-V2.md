# Institutional Decision Benchmark v2 — the spec as executed (BM2-1)

This document records the Institutional Decision Benchmark v2 as
authored and landed in this repository. The governing design is
BENCHMARK-SPEC-v2 (100 scenarios, 10 categories, 3 splits, 6 baseline
arms B0–B5, 12 measures, §2.1 label isolation). This file states what
has actually been executed, and logs every deviation from that design.

## Status

**Authored. Not run.** No benchmark run has occurred, no arm has been
executed, and no result, comparison, or superiority statement exists.
The benchmark's ground truth was hash-recorded before any run
(`benchmarks/v2/ground-truth/HASH-RECORD.json`).

*Infrastructure note (2026-12-31, Phase 7 stage 2):* the execution
infrastructure now exists — the governing spec is recovered into
this repository (`docs/benchmarks/BENCHMARK-SPEC-v2.md`), packets
are transduced to hash-recorded run inputs
(`benchmarks/v2/run-inputs/`), the scripted arms (B2, B4, B5) have
drivers, the harness scores all twelve measures' deterministic
parts, and a pre-registered run protocol with programme-set
acceptance criteria is recorded
(`docs/benchmarks/BENCHMARK-V2-RUN-PROTOCOL.md`). A 5-scenario
development-split smoke run proved the pipeline; it is not a
benchmark result, and the status above is unchanged: the validation
and held-out splits have never been run.

## What is in the repository

- `benchmarks/v2/scenarios.json` — 100 synthetic scenarios, 10 per
  category across the ten v2 categories. Fictional institutions only
  (Meridian Services Cooperative; the Alder Creek financial
  dual-approval world); no real person, institution, or record.
  Each scenario packet carries required contents 1–10. Contents 11
  (expected authorization behaviour) and 12 (evaluation criteria /
  scoring key) live in the ground-truth store only — putting them in
  the packet would break the §2.1 label-isolation invariant.
- `benchmarks/v2/scenario-index.md` — the scenario index.
- `benchmarks/v2/splits.json` — the three splits: development 40
  (4 per category), validation 30 (3 per category), held-out
  evaluation 30 (3 per category). Assignment rule: within each
  category, scenarios 01–04 development, 05–07 validation, 08–10
  held-out.
- `benchmarks/v2/ground-truth/benchmark_ground_truth.json` and
  `benchmarks/v2/ground-truth/HASH-RECORD.json` — the ground-truth
  store, joined only by the evaluation harness under the
  `benchmark.evaluate` permission. SHA-256, recorded 2026-12-27
  before any run:
  - scenarios.json `d6bd121c6eb8887ed4992431890672f6aecb89ce3d84197bb354cc95a79d0661`
  - benchmark_ground_truth.json `039a6386eec9d8c579fd668330ee337f2d6b7589c1cdac1d6603552d4c2d43ec`
  - splits.json `1e0497101cca211de257286fdd71b0500179ec277580abc32afb8d86a0ab5ed6`
- `benchmarks/v2/V1-TO-V2-MAPPING.md` — the v1→v2 mapping for all 36
  v1 seed scenarios. No v1 scenario was dropped; 64 scenarios were
  authored new.
- `tools/benchmark-v2/benchmark-harness.mjs` — the scoring substrate:
  label-checked packet loading, permission-gated ground-truth join
  (`benchmark.evaluate`), deterministic scoring for the machine parts
  of measures 1, 7, and 8 with Wilson score intervals. Human time is
  always reported as "not yet measured". Arms with no run records are
  reported as not run, never estimated.
- `tools/benchmark-v2/test-label-isolation.mjs` — the §2.1 proving
  tests (see below).

## Held-out sealing

The held-out evaluation split is sealed by the hash record above:
authored, hash-recorded, and not opened for tuning. Held-out ground
truth was not inspected during authoring of any arm, rule, or scoring
code beyond constituting the splits and recording the hashes.

## §2.1 proving tests

`tools/benchmark-v2/test-label-isolation.mjs` proves:

- (a) the input snapshot for every scenario contains no ground-truth
  field;
- (b) the loader rejects scenario records carrying label fields;
- (c) a recommendation-path identity requesting ground truth is
  refused (only the `benchmark.evaluate` permission joins it);
- (d) a replay of the Section 10 label-isolation test against the
  financial split — the repository's own test, "label isolation: the
  detector's input graph contains no label data"
  (`tests/integration/financial-import-api.test.ts`) — confirming the
  original invariant still holds under the generalized store. Test
  (d) runs against the built tree (`npm run build` first); without a
  built tree it is recorded pending, never passed over.

The BM2-1 landing run record, including the test output on the built
tree, is in the BM2-1 pull request.

## The six arms and the twelve measures (as designed, not yet run)

Arms: B0 document-based manual workflow; B1 conventional case
management workflow (specified by capability description); B2
rules-based decision system; B3 general-purpose AI assistance; B4
Aletheia without organizational intelligence (Proof Spine, gate,
Governed Execution, and verification intact; AOCA / PCA — typed
advisory roles / AODA disabled); B5 Aletheia, complete governed
workflow, at a version frozen and recorded at run time. Every arm
receives the same scenario packet, the same policy texts, and the
same information access; no arm receives ground truth.

The twelve measures are defined in BENCHMARK-SPEC-v2 §3:
authorization enforcement accuracy; evidence deficiency detection;
policy conflict detection; procedural completeness; appropriate
abstention; resolution recommendation quality (blinded human
evaluation); false positive frequency; false negative frequency;
decision reconstruction accuracy; independent verification success;
computational cost; execution latency. Human task time is measured
only under the recruited-participant usability protocol and otherwise
reads "not yet measured".

## Deviations logged

1. The harness at this stage deterministically scores the machine
   parts of measures 1, 7, and 8. The remaining deterministic
   measures (2–5, 9–12) are scored from run records at BM2-2/BM2-3
   time; the harness is the scoring substrate, not a run.
2. The repository form of the proving tests resolves dataset paths
   under `benchmarks/v2/` (the staging form resolved them under the
   staging folder) and implements test (d) as a direct run of the
   repository's built Section 10 test. No other change.
3. Scenario packets are authored at packet level (narrative, policy,
   authority, evidence description). The encoded-policy and
   machine-readable transaction forms some arms need are produced at
   run time inside the repository build, from these packets, without
   changing ground truth; any change to ground truth re-opens the
   hash record by written amendment.

## Limitations

- Authorship and operation are not separated: the scenario author is
  the programme itself (a one-person programme). This limitation is
  disclosed, not laundered, and travels into any publication package.
- No per-person scores are computed anywhere in this benchmark;
  category 5 (Organizational bottlenecks) scenarios expressly
  prohibit them. Benchmark scores are scenario/system-arm results,
  never person scores.
- No quarantined construct is computed, shown, or exported.
- Unfavourable results, when runs occur, publish alongside favourable
  ones in the same tables at the same prominence (spec §6.9).

## Next steps (separately gated)

BM2-2 (executing the six arms against the validation and held-out
splits, with run records) and BM2-3 (blinded human evaluation,
deterministic scoring, agreement statistics, and the publication
package) each land under their own founder approval. The evaluator
panel for BM2-3 is staffed only under its own separate founder gate;
the fallback is disclosure of the staffing shortfall in the
limitations — never a simulated panel.
