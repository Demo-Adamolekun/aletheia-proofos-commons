# Amendment 001 — Dataset version promotion (PREPARED, NOT EXECUTED)

**Status:** prepared 2026-12-31 with the Phase 7 stage-2 execution
infrastructure. **Not executed.** No dataset byte has changed: the
three dataset files still hash to the values recorded 2026-12-27 in
`HASH-RECORD.json` (verified at preparation time:
`scenarios.json` d6bd121c…, `benchmark_ground_truth.json`
039a6386…, `splits.json` 1e049710…). Executing this amendment is
part of the BM2-2 founder gate; until then the dataset remains
`bm2-1.0-staging` and this document is a draft amendment held beside
the hash record it would change.

## Purpose

The freeze is cryptographic (hashes, recorded before any run) but
not yet nominal: `scenarios.json` still designates itself
`bm2-1.0-staging` / "STAGING — authored, not executed", and the
scenario index likewise says "authored staging only" (inspection
gap 9). Before the principal run, the dataset is promoted to a
release designation so the run is recorded against a versioned,
non-staging dataset (freeze list (b)), and the governing spec is
hash-recorded alongside the dataset (freeze list (a)).

## The amendment, exactly

Executed as **one commit**, containing all of the following and
nothing else:

1. `benchmarks/v2/scenarios.json`:
   - `datasetVersion`: `"bm2-1.0-staging"` → `"bm2-1.0"`.
   - `status`: `"STAGING — authored, not executed. No benchmark result exists from this set."`
     → `"Version bm2-1.0 — frozen for the principal run. No benchmark result exists from this set."`
   - No scenario record changes. (Any change to a scenario, an
     expected outcome, or a ground-truth entry is a different
     amendment and voids this one.)
2. `benchmarks/v2/scenario-index.md`: the status line
   "authored staging only" → "version bm2-1.0, frozen for the
   principal run". No index entry changes.
3. `benchmarks/v2/ground-truth/HASH-RECORD.json`: re-recorded
   atomically in the same commit —
   - new SHA-256 values for `scenarios.json`,
     `benchmark_ground_truth.json` (unchanged content; re-recorded
     anyway so the record is a single atomic snapshot), and
     `splits.json` (unchanged content);
   - an added entry for the governing spec:
     `docs/benchmarks/BENCHMARK-SPEC-v2.md` —
     SHA-256 of the file as committed (with its recovery preamble):
     `8766c7073fa7be2b793d05ab9dfb3248d8ee5db7e544357f1595cb2dff55a5fb`
     (the staging original it was recovered from, preamble excluded,
     hashes to `b24219a4daf6733ecf0e3cad81ed88a91b192e98c2e0d1808562b46f7da5ea8a`;
     both values are recorded so the chain of custody is checkable
     from either end);
   - an added entry for the run protocol:
     `docs/benchmarks/BENCHMARK-V2-RUN-PROTOCOL.md` at the version
     in force for the run;
   - `recorded` updated to the execution date, with an amendment
     note naming this document. The 2026-12-27 pre-run record is
     preserved in git history; the amendment rule in the original
     record ("any change after a run begins requires a written
     amendment") is satisfied by this document, executed before the
     principal run begins.
4. Run-input transduction regenerated in the same commit:
   `node tools/benchmark-v2/transduce.mjs` rewrites
   `benchmarks/v2/run-inputs/` and its `HASH-RECORD.json` (the
   source-file hash changes with `scenarios.json`; the run inputs
   themselves carry no version string, but their hash record binds
   them to the promoted source).
5. `docs/benchmarks/BENCHMARK-V2.md`: the Status section's dataset
   version references updated to `bm2-1.0`, with the promotion
   recorded in its deviations log. No other wording changes.

Post-amendment dataset hashes are **not** stated here: they are
unknowable until the edited bytes exist, and pre-stating them would
fabricate a record. They are computed and entered at execution,
in the same commit, by the executor.

## Execution checklist (for the BM2-2 gate)

- [ ] Founder approval for BM2-2 recorded (the gate this amendment
      rides on).
- [ ] Working tree clean at the frozen main; the B5 build's frozen
      commit identified for the run manifest.
- [ ] Edits 1–2 applied exactly as written above; diff reviewed to
      contain no scenario, outcome, or ground-truth change
      (`git diff` on the ground-truth store must be empty except
      `HASH-RECORD.json`).
- [ ] Transduction regenerated (edit 4); `transduce.mjs --check`
      passes.
- [ ] New hashes computed and entered into `HASH-RECORD.json`
      (edit 3); every recorded hash re-verified against its file
      before commit.
- [ ] §2.1 proving tests pass (`tools/benchmark-v2/test-label-isolation.mjs`
      on the built tree); infrastructure self-tests pass
      (`tools/benchmark-v2/test-scoring.mjs`).
- [ ] Single commit, message naming Amendment 001; the commit hash
      is the dataset-freeze reference the principal run records.

## What this amendment does not do

It does not run the benchmark, unseal the held-out split, change any
expected outcome, or alter the acceptance criteria in the run
protocol. It makes the already-frozen dataset nominally a release,
and puts the governing spec under the same hash discipline as the
data it governs.
