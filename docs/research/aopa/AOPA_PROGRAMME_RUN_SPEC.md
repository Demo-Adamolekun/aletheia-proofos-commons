# AOPA Programme Run — Mathematical Specification

**Specification version:** `aopa-programme-run-spec/1`
**Method version:** `aopa-programme/1`
**Status:** research specification. This document specifies a
research computation over synthetic data. It authorizes no
trading, no order path, and no use of client capital, and no
result produced under it is a claim about any real market,
security, issuer, or institution.

This specification is written to the Mathematical Engineering
Standard (Section 09): each of the seventeen required fields is
stated in its own section. It extends method `aopa-research/1`
(the single-split engine in `src/server/domain/research/aopa.ts`,
specified by `AOPA_PROGRAMME.md`) with the programme-run machinery
Milestone 15 requires: multiple walk-forward folds, timestamped
point-in-time feature observations, delisting-aware survivorship,
regime segmentation, and a recorded, reproducible run artefact.
`aopa-research/1` is unchanged.

## 1. Purpose

To measure, on a fixed synthetic dataset, whether adding
organizational indicator values (the OII research programme's
values) to a conventional governance-informed portfolio model
changes that model's out-of-sample results, under point-in-time
discipline, transaction costs, and survivorship control. The
computation exists to test the programme's machinery and to
produce a reproducible research record. A result in either
direction — including a null result — is a valid output and is
reported as computed.

## 2. Inputs

One dataset object:

- `datasetKind` — the constant string `"synthetic"`. Any other
  value is refused.
- `datasetId` — non-empty string identifier.
- `seed` — integer generation seed of the synthetic dataset.
- `generatorVersion` — string identifying the dataset generator
  (`aopa-dataset-generator/1` for the in-repository generator).
- `periods` — integer number of periods, at least 24.
- `regimes` — one regime label per period, each from the fixed
  enumeration `expansion`, `contraction`, `stress`, `recovery`.
- `instruments` — at least four instrument records, each with:
  - `instrumentId` — synthetic label identifying no real security
    or issuer;
  - `delistedAtPeriod` — the first period in which the instrument
    no longer trades, or `null` if it trades in every period;
  - `returnsBps` — one integer basis-point return per period;
    returns at and after `delistedAtPeriod` must be exactly 0;
  - `features` — feature observations, each with `kind`
    (`governance` or `oii`), `describesPeriod` (the period the
    value describes), `availableAtPeriod` (the first decision
    period at which the value may be used), and `value` (integer
    0–100). At most one observation per (kind, describesPeriod)
    pair per instrument.

And one parameter object:

- `initialTrainPeriods` — integer, at least 8 and less than
  `periods`.
- `foldStepPeriods` — integer, at least 1.
- `costBpsPerTurnover` — integer basis points charged per unit
  turnover; the programme value is 10 (the `aopa-research/1`
  constant). It is a parameter so the cost mechanism is testable;
  recorded runs state the value used.

No other fields exist. Unknown fields at any level are refused:
the input shape has no capital, account, custody, or execution
field, and supplying one is an error, not an ignored extra.

## 3. Outputs

One result object, constants first: `methodVersion`
(`aopa-programme/1`), `specVersion`
(`aopa-programme-run-spec/1`), `datasetId`, `seed`,
`researchOnly: true`, `liveCapital: false`,
`validationStatus: "unvalidated"`, `claimScope: "research_only"`.
Then:

- `folds` — the walk-forward fold boundaries actually used
  (train end and test end per fold).
- `oosPeriods` — the number of out-of-sample periods.
- `models` — one entry per model (A, B, C), each with:
  per-period out-of-sample net returns (basis points, rounded);
  total return, volatility, maximum drawdown, risk-adjusted
  figure, and total transaction cost over the out-of-sample span;
  total return per fold; and per-regime entries (period count,
  total return, mean return, volatility, maximum drawdown) for
  each regime present in the out-of-sample span.
- `pairedDifferences` — for C−B and C−A: the mean per-period
  difference (basis points), the share of periods in which the
  difference is positive (permille), and the standard error of
  the mean difference (basis points). These are descriptive
  statistics of the recorded run, not significance tests.
- `verdict` — one of `incremental_value_demonstrated`,
  `not_demonstrated`, `inconclusive`, computed by the rule in §8.
- A run summary object containing only integers, strings, and
  booleans, whose canonical hash (`summaryHash`) identifies the
  run's results for reproducibility comparison.

There is no claim field and no free-text field anywhere in the
output. The only evaluative output is the verdict enumeration.

## 4. Variable definitions

- `t` — a decision period, `0 ≤ t < periods`. The weights applied
  to period `t` are computed from information available strictly
  before period `t` (see §11).
- `w[i,t]` — portfolio weight of instrument `i` in period `t`;
  weights over all instruments sum to 1 in every period.
- `tradable(i,t)` — true iff instrument `i` has
  `delistedAtPeriod = null` or `t < delistedAtPeriod`.
- `var_i(t)` — population variance of instrument `i`'s returns
  over periods `[0, t)`.
- `gov(i,t)`, `oii(i,t)` — the value of the latest feature
  observation of that kind for instrument `i` with
  `availableAtPeriod ≤ t`, or "absent" if none exists yet.
- `turnover(t)` — `0.5 × Σ_i |w[i,t] − w[i,t−1]|`, with
  `w[i,−1] = 0` before the first out-of-sample period (initial
  establishment counts as turnover, as in `aopa-research/1`).
- `net(t)` — a model's period return after costs:
  `Σ_i w[i,t] × returnsBps[i,t] − turnover(t) × costBpsPerTurnover`.

## 5. Measurement units

Returns, costs, differences, and drawdowns are in integer basis
points at every input and reported output boundary (per-period
returns are carried unrounded internally and rounded once, at
output). Indicator values are integers 0–100. Weights are
dimensionless and sum to 1. The risk-adjusted figure is the mean
period return per unit volatility, scaled ×1000 and rounded to
an integer (0 when volatility is 0). Win shares are permille.
Time is measured in dataset periods; feature timestamps are
period indices, not clock times.

## 6. Permitted domains

Dataset periods at least 24; instruments at least 4;
`delistedAtPeriod` either `null` or an integer in
`[8, periods − 1]`; returns are safe integers; indicator values
are integers in `[0, 100]`; `availableAtPeriod` is an integer
with `describesPeriod < availableAtPeriod ≤ periods`. Inputs
outside these domains are refused (§13), never clamped or
repaired.

## 7. Normalization procedures

Model weights are normalized to sum to 1 over the universe in
every period: raw scores are computed for tradable instruments
only, non-tradable instruments receive weight 0, and each model's
weights are its raw scores divided by their sum. No other
normalization is applied anywhere in the method; returns are not
rescaled, winsorized, or adjusted.

## 8. Weighting methodology

All three models are computed over the same dataset, the same
folds, and the same cost parameter. They differ only in the raw
score assigned to a tradable instrument `i` at period `t`:

- **Model A** (financial only): score `1` for every tradable
  instrument — the equal-weight baseline.
- **Model B** (financial + conventional governance): score
  `invVar × tilt(gov)`, where `invVar = 1 / (var_i(t) + 1)` and
  `tilt(v) = 0.5 + v/100` when a governance value is available,
  `1` when absent.
- **Model C** (financial + governance + organizational): score
  `invVar × tilt(gov) × tilt(oii)`, with the same tilt function
  and the same absent-value rule applied to the OII value.

Model C is therefore Model B with the organizational tilt
multiplied in, so the C−B paired difference isolates the added
organizational signal against the governance baseline. This
differs from `aopa-research/1`, whose Model C applies the OII
tilt instead of the governance tilt; the change is deliberate
and is recorded here so the two methods are never conflated.

**Verdict rule** (stated in advance, identical in form to
`aopa-research/1` §3): the verdict is
`incremental_value_demonstrated` only if the mean C−B paired
difference is positive, C beats B in at least 600 permille of
out-of-sample periods, and C's risk-adjusted figure exceeds B's.
Fewer than four out-of-sample periods is `inconclusive`.
Anything else is `not_demonstrated`.

## 9. Missing data behavior

An instrument with no available observation of a kind at period
`t` receives the neutral tilt factor `1` for that kind at that
period — absence is neither zero nor an error. An instrument
that has delisted is not missing data: it remains in the
universe with weight 0 and return 0 from its delisting period
onward (§12). A dataset with a missing series, a missing regime
label, or a feature observation outside its domain is refused
(§13); there is no imputation anywhere in the method.

## 10. Uncertainty representation

Every result carries the paired-difference standard errors (§3)
and the win shares beside the means they describe, and carries
`validationStatus: "unvalidated"` as a constant. The standard
error is a descriptive measure of the dispersion of the recorded
paired differences; it is not a confidence interval, no
significance level is attached to it, and the verdict rule is a
pre-stated decision rule, not a statistical test. Synthetic-data
results demonstrate the machinery; their uncertainty figures
describe this dataset only.

## 11. Assumptions

- Feature timestamps are truthful: a value with
  `availableAtPeriod = a` was genuinely knowable at the start of
  period `a`. The method enforces the discipline mechanically
  (weights at `t` read only observations with
  `availableAtPeriod ≤ t`, returns over `[0, t)`, and the dataset
  is refused unless `availableAtPeriod > describesPeriod`), but
  it cannot audit a dataset whose timestamps lie.
- Returns at and after delisting are 0: a delisted position is
  liquidated at its last trading period's return (which is where
  any delisting loss appears in the series) and the proceeds earn
  nothing thereafter. No reinvestment return is modelled.
- The generator's data-generating process (for the recorded run:
  latent per-instrument quality driving drift, with governance
  and OII values as noisy point-in-time observations of that
  quality) is an **illustrative research parameter set**, chosen
  so the signals genuinely carry information; it is not an
  empirical estimate of any market relationship, and a favourable
  verdict under it demonstrates the machinery, not investment
  value. All generator parameters are recorded in the run
  artefact and labelled illustrative.

## 12. Constraints

- The instrument universe is fixed at dataset creation for the
  whole run. Instruments are never added; delisted instruments
  are never removed (survivorship control). A survivors-only
  recomputation is a different dataset and a different run.
- Folds are walk-forward with an expanding training window: fold
  `k` tests on `[trainEnd_k, trainEnd_k + step)` with
  `trainEnd_{k+1} = trainEnd_k + step`; test blocks are disjoint
  and their union is the out-of-sample span `[initialTrain,
  periods)`. No shuffled or random-split validation exists in
  this method.
- Costs are identical for all three models: the same turnover
  definition and the same `costBpsPerTurnover`.
- No code path in the method reads a feature observation with
  `availableAtPeriod > t`, a return at or after `t`, or a regime
  label for any purpose other than segmenting reported results.

## 13. Failure conditions

The computation refuses (throws, producing no result) on:
non-object input; any unknown field at any level; a dataset kind
other than `"synthetic"`; a non-integer or out-of-domain value
in any field; series lengths inconsistent with `periods`;
nonzero returns at or after a delisting period; a feature
observation with `availableAtPeriod ≤ describesPeriod`
(the publication-lag rule — a value usable in the period it
describes is a leakage-shaped input); a duplicate (kind,
describesPeriod) observation for one instrument; a regime label
outside the enumeration; parameters outside their domains; and
a period in which no instrument is tradable.

## 14. Abstention conditions

The computation abstains — returns a result whose verdict is
`inconclusive` rather than a demonstrated/not-demonstrated
reading — when the out-of-sample span has fewer than four
periods. Abstention is a property of the verdict only; the
per-model figures are still computed and recorded. There is no
input for which the method returns a score-free result of the
OII kind; AOPA's abstention is the inconclusive verdict.

## 15. Complexity

Dataset validation is O(total observations). Weight computation
is O(periods × instruments²) in the worst case (the expanding
variance window is recomputed per period; the reference
implementation favours clarity over speed and the recorded
dataset sizes — 12 instruments, 120 periods — run in
milliseconds). Metric and regime aggregation is
O(periods × instruments). Memory is O(periods × instruments).

## 16. Reproducibility requirements

A run is reproducible from three recorded values: the dataset
seed, the generator version, and the method/specification
versions, plus the parameter object. The generator uses a
seeded deterministic pseudorandom generator (mulberry32) and a
deterministic Gaussian transform; it reads no clock, no
environment, and no external data. The run artefact records the
dataset's canonical hash, the integer run summary, and the
summary's canonical hash; re-running the recorded seed must
reproduce the identical summary hash, and a unit test enforces
exactly that against the committed artefact. All arithmetic that
feeds a hashed value is integer arithmetic; unrounded internal
floats never enter a hash.

## 17. Validation methodology

The method is validated by unit tests, one family per control:
leakage (a feature usable in its own period is refused; mutating
any feature or return at or after period `t` leaves every output
for periods before `t` unchanged); point-in-time selection (a
value affects weights only from its `availableAtPeriod`);
survivorship (the generated universe is constant, delisted
instruments persist with zero returns, and a survivors-only
dataset produces a different result); cost application (zero
cost parameter reproduces gross returns; the programme cost
parameter reduces totals by exactly the recorded cost);
walk-forward integrity (folds are disjoint, expanding, and cover
the out-of-sample span exactly once); determinism (same seed,
identical dataset hash and identical run summary); and a
reference-calculation comparison (§16 of the build record: a
naive independent recomputation of each model's total
out-of-sample return agrees with the engine within the recorded
tolerance of 1 basis point). No test asserts a favourable
verdict; the recorded run's verdict is whatever the rule computes.

## 18. Known limitations

- Synthetic data only: the recorded run demonstrates machinery
  on generated data whose signals carry information by
  construction (§11). It is not evidence about real markets, and
  no verdict under this specification may be presented as one.
- The verdict rule is a decision rule, not a significance test
  (§10). Regime segmentation is descriptive reporting, not
  regime inference: regime labels are dataset inputs, not
  estimated states.
- Model C's organizational inputs are OII research values, which
  are themselves unvalidated; results inherit that status, and
  every result records it (`validationStatus: "unvalidated"`).
- Delisting is modelled as liquidation at the last trading
  period's return with zero thereafter (§11); partial recovery,
  suspension-and-resumption, and corporate actions are not
  modelled.
- The tilt function and the inverse-variance base are
  illustrative research parameters carried from
  `aopa-research/1`, not estimated quantities.
