# Benchmark v2 arm drivers

One driver per arm the spec (BENCHMARK-SPEC-v2 §5) defines as
executable by script, plus the record path for the arms it defines as
human or external. The runner (`../runner.mjs`) drives the automated
arms; the scorer (`../score-benchmark.mjs`) scores every arm's
records identically.

| Arm | Kind | Driver |
|---|---|---|
| B0 Document-based manual workflow | Human operator, documented seven-step procedure | None — by design. Records entered on `manual-run-record.template.json` by the operator at run time (BM2-2). An automated B0 would be a simulated human, which the spec's never-fabricate rule prohibits. |
| B1 Conventional case management workflow | Human operator in an external tool, specified by capability description | None — by design. The tool's identity and configuration are part of the run record when BM2-2 instantiates it. Records on the same template. |
| B2 Rules-based decision system | Deterministic script | `arm-b2.mjs` — plain rule set (prohibited-action, evidence-threshold, conflict, authority rules) over the transduced run input. |
| B3 General-purpose AI assistance | External AI + human operator | None — by design in this infrastructure. Model, version, prompts and full transcripts are run records (§5); they are produced by an actual AI session at BM2-2 time, not by this repository. Records on the same template, with `aiUnits` carrying the recorded token consumption. |
| B4 Aletheia without organizational intelligence | Platform, core-driver level | `arm-b4.mjs` over `gate-driver.mjs` — the release gate with no detection layer: no findings, no contradiction in the snapshot. |
| B5 Aletheia, complete governed workflow | Platform, core-driver level | `arm-b5.mjs` over `gate-driver.mjs` — detection pass files the planted defect as an open material contradiction; the gate refuses while it stands. |

The platform arms execute the platform's own gate decision function
(`core/gate-decision.js`) on snapshots built from genuinely hashed
records (`gate-driver.mjs`). They do not exercise the HTTP server
workflow or evidence-package export; see the run protocol
(`docs/benchmarks/BENCHMARK-V2-RUN-PROTOCOL.md`) §5 for the stated
bounds, including what that means for measure 10.
