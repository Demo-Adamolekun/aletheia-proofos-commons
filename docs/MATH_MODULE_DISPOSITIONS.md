# Dispositions for v16's mathematically named modules

Build prompt §5 requires that every mathematically or cryptographically named module either be
**retained** (genuine, necessary, tested), **replaced** (with a real implementation using established
algorithms), or **removed**. Each disposition below is based on reading the code; the audit commands are in
`docs/V16_AUDIT.md` §7.

**Summary: none were retained, and none needed replacement.** No module from these packages was called by
an authorization decision or a live route, and none supports a product capability v17 needs. Where v17
needed real mathematics (hashing, digital signatures, hash chains), it uses established primitives
directly. `docs/CRYPTOGRAPHY.md` lists each one with its property, assumptions, limits and tests.
`tests/integration/architecture.test.ts` fails if a module with these names reappears.

## Modules whose names claimed a guarantee the code did not provide

| v16 module | Name implies | What the code does | Disposition |
|---|---|---|---|
| `proof-spine/src/math/zk/zk-proof-artifact.ts`, `zk-verifier-bundle.ts` | Zero-knowledge proof | Hashes the inputs and sets `status: "verified"` when caller-supplied `publicSafe` flags are all true. No proving system, no verification equation, no zero-knowledge property. | Removed. v17 makes no ZK claim. Selective disclosure is handled by the `hashes-only` export, whose property (bodies withheld, hashes still verifiable) is stated and tested. |
| `math/category/adjunction-boundary.ts`, `category-theory-bundle.ts`, `monoidal-release-composition.ts` | Category-theoretic certificate | Returns literal booleans (`unitLeaksAuthority: false`, …) and hashes them. | Removed. The advisory/authority separation it named is enforced in v17 by structure, checked by `architecture.test.ts`. |
| `math/privacy/differential-privacy-ledger.ts` | Differential privacy | "Noise" is derived from SHA-256 of `{queryId, epsilon, sensitivity}`, so it is deterministic. Deterministic noise gives no DP guarantee; anyone can subtract it. | Removed. v17 publishes no aggregate statistics, so it needs no DP mechanism. |
| `math/topos/sheaf-gluing.ts`, `topos-proof-bundle.ts` | Sheaf gluing | Ratio of unique hashes to all hashes; "global section exists" if ≥ 0.5. | Removed. |
| `math/control/h-infinity-control.ts`, `model-predictive-control.ts`, `robust-control-bundle.ts` | H∞ / MPC robust control | Norm ratios compared with constants; no plant model, no controller synthesis. | Removed. |
| `math/causal/structural-causal-proof.ts`, `counterfactual-release.ts`, `causal-proof-bundle.ts` | Structural causal models | A logistic function of summed node values. | Removed. |
| `math/mechanism/vcg-review-allocation.ts`, `proper-scoring.ts`, `mechanism-design-bundle.ts` | VCG mechanism, proper scoring | Greedy ranking by `quality × confidence − cost`; a scoring formula with no elicitation context. | Removed. Reviewer assignment is a human decision in v17. |
| `math/stochastic/martingale-audit.ts`, `queueing-review.ts`, `stochastic-process-bundle.ts` | Martingale test, queueing theory | Maximum step size in a sequence; arithmetic on rates. | Removed. |
| `math/transport/optimal-transport-review.ts`, `optimal-transport-bundle.ts` | Optimal transport | Unit-cost formula and greedy matching; no transport problem solved. | Removed. |
| `math/meta/*` (5 files), `math/predictive/*`, `math/semantic/*`, `math/extended/*` | "Meta-mathematical governance", "moat gradient", adversarial games | Bundles of the above plus weighted sums of scores. | Removed. |
| `proof-mesh/src/dprg/ricci-curvature.ts`, `mesh/network.ts` | Ricci curvature on a graph | Sum of absolute differences labelled "Wasserstein proxy". | Removed. |
| `math-certificates/src/*` (13 files: bccn, cbf, ccer, hwd, igam, lssc, mppf, sdiv, bayesian-citation-confidence, graph-diagnostics, reviewer-routing, common, index) | Assorted "certificates" | Short formulas over caller-supplied numbers. No production importers. | Removed. |
| `proof-runtime/src/*` (immune/affinity, cellular/evolution, fuzzy/clause-pressure, grey/gm11, routing/ahp-goal-programming, moat/factory, axiology, chessscripted, liquidit kernel, release-safety) | Bio-inspired, fuzzy and grey-system "runtime" | Distance functions, simple forecasts and weighted scores. | Removed. |

## Modules that were real but not needed

Some modules are honest, elementary statistics, and it would be unfair to call them decorative:

| Module | What it is | Why removed |
|---|---|---|
| `metrics/src/survival/kaplan-meier.ts` | A correct product-limit estimator over (duration, resolved) pairs | No caller; not needed to authorize or verify anything |
| `proof-runtime/src/grey/gm11.ts` | GM(1,1) grey-model forecast | Same |
| `math-certificates/src/ccer.ts` | Binned calibration error | Same |
| `metrics/src/core/*` (case pressure, DLI, PCI) | Weighted operational indices | Same; could return as reporting features with defined meaning and tests |

If the product later needs operational statistics, they should come back as reporting features: each
with a stated definition, a test, and no language suggesting it certifies anything.

## Principle applied

From the build prompt: *a smaller application containing meaningful security controls is preferable to a
larger application containing mathematically impressive but operationally empty abstractions.* v16 had
14,851 lines of TypeScript, most of it never reached by a running application. v17's server and shared core
are about 7,600 lines, and the test suite executes about 95 % of their lines (`evidence/coverage.txt`).
Sizes and coverage are itemized in `docs/CLAIMS_AND_EVIDENCE.md` §14.
