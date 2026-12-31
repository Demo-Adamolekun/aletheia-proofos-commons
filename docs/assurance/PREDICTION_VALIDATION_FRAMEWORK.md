# Empirical Validation Framework — Advisor-Science Prediction Functions

**Status:** Framework document. **Nothing in this document has been executed.**
No dataset described here has been collected, no evaluation described here has
been run, and no conclusion about real organisational outcomes is stated or
implied anywhere in it.

**Scope:** the three predictive functions of the Advisor Science Service
(`services/advisor-science/app/prediction.py`):

| Function | Endpoint | Target (as implemented) | Task |
|---|---|---|---|
| Recurrence | `POST /v1/prediction/recurrence` | `failure_in_next_window` | Binary classification |
| Remediation outcome | `POST /v1/prediction/remediation-outcome` | `acceptance_criterion_met` | Binary classification |
| Forecast error | `POST /v1/prediction/forecast-error` | `absolute_forecast_error` | Regression |

**Standing determination (unchanged by this document):** all three functions
are research-only. They are developed and admitted against a synthetic
demonstration dataset (`app/prediction_data.py`, generator version 1.0.0);
their serving models are refit on that synthetic data; no product workflow
produces their inputs; and no TypeScript client for them exists. The Phase 4
determination recorded in PR #460 stands in full: the endpoints are **not**
integrated into the product, their outputs must not be exposed as validated
institutional intelligence, and this framework does not authorise integration.
It defines, in advance, what evidence would have to exist before integration
could be reconsidered — and what evidence would retire a capability instead.

**Companion artefacts:** `services/advisor-science/research/model-comparison.json`
(comparison artifact `advisor-science-model-comparison` v1.0.0, the recorded
synthetic run), `services/advisor-science/research/model-comparison.md`,
`services/advisor-science/README.md`. Where this framework states a fact about
the implementation, it is a fact about the code at the time of writing; where
it states a threshold or quantity for a future evaluation, that quantity is
an **illustrative operating point** unless the text says otherwise, and every
such quantity must be fixed by pre-registration (Section 7) before any real
evaluation begins. Illustrative values are labelled *(illustrative)*.

---

## 1. What the implemented protocol already fixes

The framework builds on the admission protocol as implemented in
`app/prediction.py`; a real-data evaluation inherits these elements unchanged,
because changing them mid-evaluation would void comparability with the
recorded synthetic run:

- **Frozen interpretable baseline, fit first.** Statsmodels Logit for the two
  classifiers (with the implemented separation fallback to a regularised fit,
  `alpha = 0.1`), Statsmodels OLS (HC3 covariance) for the regression. A
  depth-3 decision tree is recorded as a second baseline in both cases.
- **Candidate zoo.** Random forest (80 trees) and histogram gradient boosting
  (100 iterations) for all three functions; a deterministic PyTorch MLP
  (hidden 24, 80 epochs, CPU, deterministic algorithms enforced) for forecast
  error only. On current main, `run_comparison` imports torch unconditionally
  (for a version string); the torch-optional behaviour exists only in held
  PR #460. A real evaluation must run under one declared torch posture.
- **Pre-registered primary metrics.** PR-AUC (average precision) for the
  classifiers; MAE for forecast error. Operating threshold 0.5 where a hard
  classification is reported.
- **Admission rule.** A candidate serves only if its improvement over the
  frozen baseline exceeds the 95% cluster-bootstrap confidence interval of
  the difference (cluster = organisation; 1,000 resamples; percentile method;
  lower bound > 0) and — classifiers only — its post-calibration Brier score
  is no worse than the baseline's. Otherwise the endpoint abstains to the
  baseline and says so.
- **Evaluation geometry.** Headline: `TimeSeriesSplit` (4 splits, gap = the
  3-window feature look-back). Robustness: `StratifiedGroupKFold` (3 splits,
  grouped by organisation) for classifiers, `GroupKFold` for the regression.
- **Preprocessing discipline.** The design matrix (standardisation; one-hot
  with the first level dropped) is refit inside every training fold.
- **Calibration.** Sigmoid calibration (`CalibratedClassifierCV`, cv = 3),
  cross-fit so a calibrator never sees the base model's own training rows as
  calibration data. The implementation notes that isotonic calibration
  requires at least 1,000 calibration rows and is not used at the current
  dataset size.
- **Determinism and fingerprinting.** Seeded throughout (root `SeedSequence`,
  spawned streams); each dataset carries a SHA-256 fingerprint over its exact
  arrays; the comparison artifact records dataset hash, library versions, and
  the admission decision per function.

The recorded synthetic outcomes (seed 20261226) are: recurrence — baseline
serves (no candidate admitted); remediation outcome — baseline serves (no
candidate admitted); forecast error — random forest admitted and serves on
synthetic data. Section 8 classifies what those outcomes are evidence of.

---

## 2. Recurrence prediction

*Question the function answers: will a control family that failed, in a given
organisation, fail again in the next evaluation window? Unit of analysis: one
organisation × one control family × one evaluation window. The platform's
six control families as implemented: `access_control`, `audit_logging`,
`change_management`, `data_protection`, `incident_response`,
`vendor_management`.*

### 2.1 Required observational data

A real workflow must record, for every organisation × family × window, the
fields below. Every feature must be computable from records timestamped
strictly before the prediction window opens — the availability rule the code
already states (`featureAvailability`: look-back = 3 windows).

| Code feature | Recorded field(s) required | Timing / provenance rule |
|---|---|---|
| *(label)* `failure_in_next_window` | The family's pass/fail determination for the **next** window, with the assessment record reference and the determination timestamp | Label matures only when the next window's assessment is complete; the determination method (test, review, attestation) is recorded with it |
| `prior_failure_count` | Fail determinations for the 3 immediately preceding windows for this organisation × family | Derived from the determination records; windows with no assessment are **missing**, not passes |
| `windows_since_last_failure` | The same determination history | Convention fixed before collection: windows elapsed since the most recent failed window; where no failure has occurred, windows since observation began (the synthetic convention); any cap is stated in the data specification |
| `evidence_coverage` | Count of required evidence items present and current for the family in the look-back window, over the count required | The denominator (required items per family) is fixed by policy in the data specification, never inferred from the data |
| `remediation_in_prior_window` | Whether a remediation episode for this organisation × family was recorded in the immediately preceding window | From the episode register, by episode start timestamp |
| `organisation_log_size` | The organisation size measure and its logarithm | The measure itself (e.g. staff count, controlled-asset count) is named in the data specification and recorded as observed, with its as-of date |
| `family_base_rate` | The family's failure rate over a defined historical reference period | Computed only from records before the prediction window; the reference period is fixed in the data specification. This is a recorded statistic, not a model output |
| `period_fraction`, `seasonal_sin` | Window index and calendar position | Deterministic transforms of the window timestamp; no source record needed beyond the window calendar |
| `control_family` (categorical) | The family identifier | Closed vocabulary: the six implemented families; any new family is a specification change, not new data |

Identifiers carried on every row: organisation identifier (the cluster unit),
family, window identifier with start/end timestamps, and an as-of timestamp
for the row itself. No per-person fields are recorded, accepted, or derived —
the platform boundary applies to the validation dataset exactly as to the
service.

### 2.2 Minimum data-quality requirements

- **Completeness.** Every organisation × family × window in scope has either
  a determination or an explicit missing-assessment record. Silent gaps are
  treated as missing data, never as passes. *(Illustrative gate: ≥ 98% of
  in-scope windows carry determinations; the evaluation set itself must be
  100% determination-complete.)*
- **Label verification.** A pre-registered random sample *(illustrative:
  ≥ 5%)* of determinations is independently re-determined from the underlying
  evidence; disagreement above the pre-registered rate *(illustrative: > 2%)*
  fails the dataset.
- **Timestamp integrity.** Feature source records all precede the window
  open; any row violating as-of discipline is excluded and counted, and a
  violation rate above zero in the evaluation set fails the dataset (see
  Section 2.11).
- **Vocabulary and range conformance.** Family ∈ the six implemented values;
  `evidence_coverage` ∈ [0, 1]; counts are non-negative integers; the size
  measure is positive.
- **Cluster coverage.** Rows span at least the minimum number of distinct
  organisations set by the sample-size determination (Section 2.3); a dataset
  dominated by one organisation fails regardless of row count.

### 2.3 Sample-size determination

Method, in order of authority:

1. **Riley et al. criteria** for prediction-model evaluation (target global
   shrinkage, bounded optimism between apparent and adjusted performance,
   precise estimation of the overall outcome proportion) — the governing
   method, computed at pre-registration from the anticipated event rate.
2. **Events-per-variable floor** (Peduzzi et al.) as a check, applied to the
   effective parameter count: 8 numeric features + 5 family dummy variables
   = 13 slope parameters. At *(illustrative)* EPV = 20, the floor is 260
   outcome events.
3. **Precision sizing for the admission difference.** The dataset must be
   large enough that the cluster-bootstrap 95% CI of the primary-metric
   improvement has a pre-registered maximum half-width *(illustrative:
   0.05 PR-AUC)*, inflated by the clustering design effect
   DEFF = 1 + (m − 1)ρ, where m is windows per organisation and ρ the
   intra-organisation correlation estimated from a pilot extract.

Worked illustration *(illustrative throughout)*: at an event rate of 0.13
(the synthetic no-signal base rate), 260 events require ≈ 2,000
organisation-family-windows. The cluster requirement binds harder: the
synthetic set has 12 organisations, and cluster-bootstrap intervals over
12 clusters are fragile; the framework requires *(illustrative)* ≥ 30
organisations, each contributing ≥ 24 windows, before an evaluation may be
run. The temporal holdout (Section 2.6) must itself contain ≥ 100 events
*(illustrative)*, sized within the totals above, not in addition by
assumption.

### 2.4 Baseline comparisons

The frozen baselines of Section 1, refit on the real training data only.
No coefficient, threshold, or fitted quantity from the synthetic run carries
over; the synthetic baseline's PR-AUC of 0.483 is a property of the synthetic
data-generating process and is not a comparator for real data. The prevalence
( event-rate) reference — PR-AUC of a no-skill ranker equals the event rate —
is reported alongside every real PR-AUC figure.

### 2.5 Out-of-sample evaluation design

Two axes, both mandatory, mirroring the implemented geometry:

- **Temporal axis:** the final contiguous block of windows is the holdout;
  a gap equal to the look-back (3 windows) separates training from holdout,
  as in the implemented `TimeSeriesSplit`.
- **Organisation axis:** leave-organisations-out evaluation
  (`StratifiedGroupKFold` by organisation, as implemented), so no
  organisation appears on both sides of any split.

Random row-level splits are prohibited: rows within an organisation are
autocorrelated by construction (features are functions of the same failure
history that generates the label).

### 2.6 Temporal validation

Rolling-origin evaluation over at least *(illustrative)* 4 origins within the
training span, then the single frozen temporal holdout. Performance is
reported per window-block, not only pooled, so degradation across time is
visible. The holdout spans at least *(illustrative)* 12 consecutive windows
(one full seasonal cycle at the implemented 12-window seasonality).

### 2.7 Calibration requirements

Sigmoid calibration as implemented, fit on training data only. On each
holdout axis: calibration intercept and slope reported; *(illustrative
tolerances: slope within [0.8, 1.25], intercept within ±0.1 on the logit
scale)*; post-calibration Brier no worse than the baseline's (the implemented
admission gate, retained); the reliability curve is published with the
evaluation. Isotonic calibration may be substituted only when ≥ 1,000
calibration rows exist (the implementation's own stated requirement) and the
substitution is pre-registered.

### 2.8 Uncertainty estimation

- **Evaluation level:** the implemented organisation-cluster bootstrap
  (1,000 resamples, percentile) around every headline figure and every
  model difference.
- **Prediction level:** a served probability is accompanied by an interval
  obtained by bootstrapping the full serving pipeline (design matrix,
  calibration, model) over organisation clusters *(method named; exact
  construction fixed at pre-registration)*.
- **Abstention envelope:** inputs outside the validated envelope — a family,
  coverage range, or history pattern absent from the evaluation data — return
  an abstention, extending the endpoint's existing abstention semantics from
  model selection to input scope.

### 2.9 Subgroup performance

Reported, with cluster-bootstrap intervals, for: each control family;
organisation size bands (terciles of the recorded size measure,
*(illustrative)*); and window blocks. A subgroup is reportable only above a
pre-registered floor *(illustrative: ≥ 30 events)*; subgroups below the floor
are named as unvalidated, not silently pooled. A subgroup that fails the
validity floor of Section 2.13 while the global criteria pass produces a
scoped abstention for that subgroup, not a global pass.

### 2.10 Distribution-shift monitoring

Reference distributions for every feature are frozen from the evaluation
dataset. In any future serving period: per-feature population stability
index with pre-registered alert thresholds *(illustrative: PSI > 0.1
investigate, > 0.25 suspend)*; event-rate tracking once labels mature (one
window behind, by construction); family-mix and organisation-mix tracking.
Response ladder: alert → investigation → scoped abstention → revalidation
under this framework or retirement under Section 2.13. Monitoring cadence is
the window cadence.

### 2.11 Data-leakage prevention

- As-of discipline per Section 2.1, enforced by construction of the extract
  query, not by inspection after the fact.
- Label-maturation discipline: a training row is built only after its label
  window has closed and its determination is final.
- `family_base_rate` computed strictly from pre-window records.
- Preprocessing refit inside folds (implemented discipline, retained).
- Organisation-axis separation per Section 2.5.
- A leakage checklist — one line per feature, naming its latest permissible
  source timestamp relative to the window open — is signed at
  pre-registration and published with the evaluation.

### 2.12 Reproducibility requirements

The evaluation dataset extract is frozen and fingerprinted with the
implemented SHA-256 dataset-hash pattern; code, generator/extractor version,
and library versions are recorded in the evaluation artifact in the
`model-comparison.json` shape. (Cautionary record: the committed synthetic
artifact's library block does not match the versions `requirements.txt`
pins, so the artifact never reproduced byte-for-byte even though every
computed value did — see PR #460. A real evaluation artifact must record the
versions actually installed, verified at run time.) The full evaluation is
re-run independently from the frozen snapshot by an engineer other than the
one who produced it before any acceptance decision (Section 7).

### 2.13 Acceptance and rejection criteria

**Integration becomes justified only if ALL of the following hold:**

- **A1 (Data).** A real observational dataset meeting Sections 2.1–2.2, at
  or above the Section 2.3 sizes, including the minimum organisation count.
- **A2 (Pre-registration).** The evaluation protocol — this section
  instantiated with concrete thresholds — was frozen and versioned before
  any model was fit on the real evaluation data.
- **A3 (Validity).** On **both** holdout axes, the serving model selected by
  the unchanged admission rule achieves the pre-registered validity floor:
  *(illustrative form)* PR-AUC exceeding the event-rate reference by a
  pre-registered margin, with the cluster-bootstrap 95% CI lower bound above
  that margin.
- **A4 (Calibration).** Section 2.7 tolerances met on both axes.
- **A5 (Subgroups).** Section 2.9 floors met, or scoped abstentions
  implemented for every failing or unvalidated subgroup.
- **A6 (Uncertainty).** Prediction-level intervals and the abstention
  envelope of Section 2.8 are implemented and exercised.
- **A7 (Monitoring).** Section 2.10 monitoring is operational, with the
  response ladder assigned to named owners.
- **A8 (Reproduction).** Section 2.12 independent re-run reproduces the
  evaluation.
- **A9 (Serving).** The serving model is fit exclusively on real data under
  the admission protocol; the synthetic-fit serving path for this endpoint
  is retired.

**The capability is retired if ANY of the following hold:**

- **R1.** On a dataset meeting A1, no model — baseline included — meets A3.
  The negative result is recorded in the research record with the same
  prominence as the synthetic abstentions.
- **R2.** The recording workflow cannot meet Section 2.2 after a defined
  remediation period *(illustrative: two full collection cycles)*. The gates
  are not lowered to fit the data.
- **R3.** Calibration or subgroup failures that recalibration and scoped
  abstention cannot correct.
- **R4.** Two consecutive failed revalidations under shift monitoring
  suspend serving; a third retires the capability.
- **R5.** Discovery that evaluation data was leakage-contaminated voids the
  affected results; the capability returns to unvalidated status pending a
  clean re-evaluation, or is retired.

---

## 3. Remediation-outcome prediction

*Question the function answers: will an intervention episode achieve the
acceptance criterion recorded for it? Unit of analysis: one intervention
episode. Implemented intervention types: `governance`, `process`,
`technical`, `training`. Note, from the code: the synthetic generator draws
a control family per episode but does **not** consume it as a feature; the
framework follows the implementation — family is recorded for subgroup
reporting (Section 3.9) but is not a model input unless a future,
separately pre-registered specification change adds it.*

### 3.1 Required observational data

| Code feature | Recorded field(s) required | Timing / provenance rule |
|---|---|---|
| *(label)* `acceptance_criterion_met` | The episode's acceptance criterion (text or structured reference) **and** its assessed outcome, assessor, and assessment timestamp | The criterion must be recorded **before** the episode's outcome is known; a criterion written or amended after outcome assessment is not a label and the episode is excluded |
| `severity` | The severity rating at episode opening, on the workflow's 1–5 rubric as implemented | Rated at opening under the rubric in force; rubric version recorded |
| `evidence_coverage` | Coverage as defined in Section 2.1, measured at episode opening | As-of the opening timestamp |
| `effort_log_days` | Log of effort in days | **Specification decision required before collection:** if the prediction point is episode opening, this is *planned* effort recorded at opening; *actual* effort is knowable only later and using it would move the prediction point. The framework fixes the prediction point at opening and therefore requires planned effort; an in-flight variant would be a different function requiring its own framework instantiation |
| `prior_failure_count` | Count of prior failed determinations for the organisation, over the scope fixed in the data specification (organisation-wide or organisation × family — one, named) | From records before the opening timestamp |
| `implementation_window_days` | The scheduled implementation window in days (synthetic range 14–120) | As scheduled at opening; later schedule changes are recorded separately and are not features |
| `organisation_log_size` | As Section 2.1 | As-of opening |
| `intervention_type` (categorical) | The episode's type | Closed vocabulary: the four implemented types |

Identifiers: episode identifier, organisation identifier, opening and
closing timestamps, criterion reference. No per-person fields (assessor is
recorded as a role, not an identity, in the validation extract).

### 3.2 Minimum data-quality requirements

Section 2.2 applies, with these endpoint-specific gates:

- **Criterion integrity.** 100% of evaluation episodes have a criterion
  timestamp preceding the outcome-assessment timestamp; this is checkable
  mechanically and admits no sampling.
- **Rubric stability.** Severity ratings span at least two rubric versions
  only if a mapping is pre-registered; otherwise the dataset is restricted
  to one rubric version.
- **Outcome verification.** Independent re-assessment sample as in
  Section 2.2 *(illustrative: ≥ 5% sample, > 2% disagreement fails)*.
- **Range conformance.** Severity ∈ {1, 2, 3, 4, 5}; window days positive;
  coverage ∈ [0, 1]; effort positive.

### 3.3 Sample-size determination

Same method hierarchy as Section 2.3. Effective parameters: 6 numeric +
3 intervention-type dummies = 9 slopes. EPV floor at *(illustrative)*
EPV = 20: 180 minority-class events; at an *(illustrative)* minority rate
of 0.45, ≈ 400 episodes. Precision sizing for the admission difference and
the design effect apply as in Section 2.3, with episodes clustered by
organisation; *(illustrative)* ≥ 30 organisations, and the temporal holdout
must contain ≥ 80 minority-class events *(illustrative)*. Episodes from a
single organisation may not exceed *(illustrative)* 25% of the dataset.

### 3.4 Baseline comparisons

Section 2.4 applies unchanged (Statsmodels Logit frozen baseline; depth-3
tree second baseline; prevalence reference reported with every PR-AUC).

### 3.5 Out-of-sample evaluation design

Both axes of Section 2.5: temporal holdout = the final contiguous block of
episodes by opening timestamp (episodes are not windowed, so the look-back
gap applies to the history-derived features: no training episode's feature
window may extend into the holdout period); organisation axis =
`StratifiedGroupKFold` by organisation, as implemented.

### 3.6 Temporal validation

Rolling-origin evaluation over episode cohorts ordered by opening
timestamp; performance reported per cohort block *(illustrative: quarterly
blocks)* to expose drift in practice, rubric application, or case mix.

### 3.7 Calibration requirements

Section 2.7 applies unchanged, including the Brier gate against the
baseline and the isotonic row-count condition.

### 3.8 Uncertainty estimation

Section 2.8 applies unchanged (cluster bootstrap at evaluation level;
pipeline bootstrap intervals at prediction level; abstention envelope —
here including severity/coverage combinations absent from the evaluation
data, e.g. severity-5 episodes under low coverage if the data contains
too few to validate).

### 3.9 Subgroup performance

Reported for: each intervention type; severity bands (1–2, 3, 4–5,
*(illustrative)*); control family (recorded, not a feature — see the
section head); organisation size bands. Floors, scoped abstention, and
naming of unvalidated subgroups as in Section 2.9.

### 3.10 Distribution-shift monitoring

Section 2.10 applies, with case-mix monitoring added: the joint
distribution of severity × intervention type is itself a monitored
quantity, since a shift toward harder episodes degrades pooled metrics
without any model change. Label lag here is the episode duration plus
assessment lag, and monitoring accounts for it explicitly.

### 3.11 Data-leakage prevention

Section 2.11 applies, plus the two endpoint-specific hazards:

- **Criterion leakage.** Any criterion edited after work began is flagged;
  edited-after-start episodes are excluded from evaluation (the criterion
  as first recorded is the only admissible label basis).
- **Effort leakage.** Actual effort, actual duration, and any field
  recorded at or after closing are prohibited as features under the
  opening-time prediction point fixed in Section 3.1.

### 3.12 Reproducibility requirements

Section 2.12 applies unchanged.

### 3.13 Acceptance and rejection criteria

Sections 2.13 A1–A9 and R1–R5 apply, with A3's floor instantiated for this
endpoint (PR-AUC against the event-rate reference, both axes) and one
addition:

- **A10 (Criterion audit).** The criterion-integrity gate of Section 3.2
  passes mechanically on 100% of evaluation episodes. An evaluation built
  on post-hoc criteria is void regardless of its metrics (an instance of
  R5).

---

## 4. Forecast-error prediction

*Question the function answers: how large is the absolute error of a
recorded forecast likely to be? Unit of analysis: one recorded forecast.
This is the one function whose synthetic run admitted a candidate (random
forest, MAE 0.382 vs OLS baseline 0.599, 95% CI of improvement
[+0.191, +0.245]). That is a synthetic benchmark result; Section 8 states
exactly what it is and is not evidence of. The serving model is fit on
synthetic data and the function remains research-only.*

### 4.1 Required observational data

| Code feature | Recorded field(s) required | Timing / provenance rule |
|---|---|---|
| *(label)* `absolute_forecast_error` | The forecast value, the realised actual value, and \|actual − forecast\| in the forecast's own units | Label matures at the forecast horizon; the actual's source record is referenced |
| `horizon_days` | Target date minus issue date | From the forecast record's own timestamps |
| `historical_volatility` | The recorded volatility measure of the forecast quantity over the look-back fixed in the data specification | Computed from records before the issue timestamp; the measure's definition (e.g. standard deviation of period-over-period changes) is fixed in the specification |
| `evidence_coverage` | As Section 2.1, at issue | As-of issue |
| `trend_magnitude` | Absolute recorded trend of the quantity over the look-back | Definition fixed in the specification; computed pre-issue |
| `organisation_log_size` | As Section 2.1 | As-of issue |
| `forecast_log_value` | Log of the forecast quantity | The quantity and its units are recorded with the forecast; forecasts of unlike quantities are separate validation strata (Section 4.9) |
| `control_family` (categorical) | The family the forecast concerns | Closed vocabulary as Section 2.1 |

Identifiers: forecast identifier, organisation identifier, issue timestamp,
horizon timestamp. No per-person fields.

### 4.2 Minimum data-quality requirements

Section 2.2 applies, plus:

- **Actual-value provenance.** 100% of evaluation labels trace to a source
  record for the actual; forecasts whose actuals were never recorded are
  counted and reported (a missing-actual rate above *(illustrative)* 5%
  fails the dataset, because missingness in actuals is plausibly
  outcome-dependent).
- **Unit conformance.** All forecasts in a stratum share the quantity and
  units; mixed-unit pooling is prohibited.
- **Horizon conformance.** Horizon > 0 and computed from timestamps, not
  transcribed.

### 4.3 Sample-size determination

Method hierarchy as Section 2.3, with the regression form of the Riley
criteria (precise estimation of residual variance and of the model's
explained variance) governing. Effective parameters: 6 numeric + 5 family
dummies = 11. Precision sizing targets the MAE difference: the dataset is
sized so the cluster-bootstrap 95% CI of the MAE improvement has a
pre-registered maximum half-width *(illustrative: 10% of the baseline's
MAE estimated from a pilot extract)*, inflated by the organisation design
effect. *(Illustrative floors: ≥ 30 organisations; ≥ 600 forecasts in the
evaluation dataset; the temporal holdout ≥ 150 forecasts spanning every
horizon band in Section 4.9.)*

### 4.4 Baseline comparisons

The frozen baselines of Section 1 (Statsmodels OLS with HC3 covariance;
depth-3 regression tree as second baseline), refit on real training data
only. Two additional no-skill references are reported with every MAE
figure: the historical mean absolute error, and the MAE of predicting the
stratum's median historical absolute error. A model that does not beat the
no-skill references has no validity claim regardless of the admission
outcome.

### 4.5 Out-of-sample evaluation design

Both axes of Section 2.5 (temporal holdout with the look-back gap applied
to the history-derived features; organisation axis via `GroupKFold`, the
implemented robustness splitter for this function).

### 4.6 Temporal validation

Rolling-origin evaluation as Section 3.6, reported per issue-period block
and per horizon band, since error scales with horizon by construction of
the quantity being predicted.

### 4.7 Calibration requirements

No probability calibration applies. In its place, **interval calibration**:
the serving output is accompanied by a prediction interval (Section 4.8),
and empirical coverage of the nominal *(illustrative: 90%)* interval on
each holdout axis must fall within a pre-registered tolerance
*(illustrative: ±5 percentage points)*, overall and per horizon band.

### 4.8 Uncertainty estimation

- **Evaluation level:** organisation-cluster bootstrap as implemented,
  around MAE and every MAE difference.
- **Prediction level:** split-conformal prediction intervals, with the
  calibration split drawn from training organisations only and conformity
  scores computed out-of-fold; organisation-conditional coverage is
  checked, not only marginal coverage. (Conformal is named here as the
  method; its exact construction is fixed at pre-registration.)
- **Abstention envelope:** horizons, volatility ranges, or quantities
  outside the evaluation data return an abstention, as in Section 2.8.

### 4.9 Subgroup performance

Reported for: horizon bands (the implemented synthetic horizons
7/14/30/60/90 days suggest the banding; real banding fixed at
pre-registration); control family; forecast-quantity stratum;
organisation size bands. MAE is scale-dependent, so subgroup comparisons
report MAE relative to the subgroup's no-skill reference (Section 4.4),
never raw MAE alone. Floors and scoped abstention as in Section 2.9.

### 4.10 Distribution-shift monitoring

Section 2.10 applies, with volatility-regime monitoring added: the
distribution of `historical_volatility` and of realised absolute errors
(labelled one horizon behind) are primary monitored quantities, because
this function's target is itself a dispersion measure and regime change
attacks it directly.

### 4.11 Data-leakage prevention

Section 2.11 applies, plus: volatility and trend features computed
strictly from pre-issue records; the realised actual is never available
to any feature (it defines the label); forecasts revised after issue are
evaluated against the **first issued** value, with revisions recorded
separately — evaluating against revised forecasts would leak the actual
into the input.

### 4.12 Reproducibility requirements

Section 2.12 applies unchanged, including the recorded caution about
library-version fidelity in the artifact.

### 4.13 Acceptance and rejection criteria

Sections 2.13 A1–A9 and R1–R5 apply, with these instantiations:

- **A3′ (Validity).** On both axes, the serving model selected by the
  unchanged admission rule beats the OLS baseline by the pre-registered
  MAE margin (CI lower bound above the margin) **and** beats both
  no-skill references of Section 4.4.
- **A4′ (Interval calibration).** Section 4.7 coverage tolerances met
  overall and per horizon band.
- **R6 (Scale failure).** If the model validates only within a single
  forecast-quantity stratum, integration — if any — is scoped to that
  stratum; presenting pooled validity across strata retires the claim,
  not merely the endpoint.

---

## 5. Cross-cutting requirements

- **One framework, three instantiations.** Sections 2–4 share Sections
  2.2–2.13 by reference where stated; any deviation for an endpoint must
  be written into that endpoint's pre-registration with its reason.
- **The admission protocol is not renegotiated by results.** If a real
  evaluation suggests the protocol itself is wrong (for example, the
  primary metric mis-ranks models against a decision-relevant criterion),
  the remedy is a new framework version and a fresh pre-registration —
  never a post-hoc metric change inside a running evaluation.
- **Negative results are results.** An evaluation ending in R1 is
  published in the research record alongside the synthetic comparison,
  in the same format. The synthetic record already models this: two of
  three functions abstain to their baselines, and the abstentions are
  reported as the protocol working, not as failures to be edited away.
- **No silent scope growth.** Validating one endpoint validates one
  endpoint. Nothing in a successful recurrence evaluation says anything
  about remediation outcome or forecast error.

## 6. Evidence categories — what exists, and what this framework would produce

The programme distinguishes six categories of evidence. They are not
interchangeable, and no artefact may be cited as belonging to a category
it does not belong to.

| Category | Meaning | Current state for the three prediction functions |
|---|---|---|
| **Computational correctness** | The code computes what its specification says, deterministically, with known-answer tests | **Established.** The test suite pins generator reproducibility, known-signal recovery, abstention on the no-signal variant, determinism, and input validation (`tests/test_prediction.py`) |
| **Synthetic benchmark performance** | Measured performance on data from a documented, synthetic data-generating process | **Established, and only this.** `model-comparison.json` is exactly this category: the admission protocol operating as specified on synthetic data (two abstentions; one admission) |
| **Statistical significance** | An effect distinguishable from noise **in the population sampled** | **Established only within the synthetic process.** The bootstrap intervals quantify variation under the synthetic DGP; they license no statement about any real population |
| **Predictive validity** | Demonstrated accuracy and calibration on real organisational outcomes the model did not train on | **Not established.** No real outcome data exists. This is the category a completed execution of this framework would produce — scoped to the evaluated organisations, period, and subgroups |
| **Causal inference** | Evidence that changing an input changes the outcome | **Not established, and not produced by this framework.** Associations a validated model uses (e.g. coverage and recurrence) must not be read as effects of changing them. Causal questions belong to the measurement path and require their own designs |
| **Demonstrated institutional effectiveness** | Evidence that using the capability improves institutional decisions or outcomes in deployment | **Not established, and out of this framework's scope.** It would require deployment studies beyond predictive validation |

A completed framework execution therefore moves a function from category 2
to category 4 — nothing further. Any document, page, or statement that
presents a synthetic benchmark result as predictive validity, or predictive
validity as institutional effectiveness, misstates the record and must be
corrected wherever it appears.

## 7. Governance of an evaluation under this framework

1. **Pre-registration.** Before any model is fit on real evaluation data,
   the endpoint's protocol — dataset specification, quality gates, sizes,
   thresholds replacing every *(illustrative)* marker, splits, metrics,
   subgroup floors, acceptance and rejection criteria — is written,
   versioned, and frozen. Deviations after freezing are reported as
   deviations, with their direction of likely bias stated.
2. **Single accountable owner** per endpoint evaluation; the evaluator who
   runs the acceptance evaluation is not the engineer who built the
   serving path being evaluated, where staffing permits, and the
   independent re-run of Section 2.12 is mandatory regardless.
3. **Research-environment containment.** Until A1–A9 are met for an
   endpoint, its code, data, and outputs remain in the research
   environment: no product client, no product surface, no citation of its
   outputs in institutional materials except as synthetic research
   results labelled as such.
4. **Review cadence.** This framework is reviewed when any of: the
   feature set changes; the admission protocol changes; a real dataset
   first becomes available; or a retirement criterion fires.

## 8. Limitations of this framework

- This framework is a protocol, not evidence. It has not been executed,
  and its existence does not raise the evidentiary status of any
  prediction function by any amount.
- Its illustrative quantities are starting points for pre-registration,
  reasoned from the implemented parameter counts and standard methods;
  they are not established constants, and a pre-registration that adopts
  them must re-derive them against the actual anticipated event rates
  and cluster structure.
- The framework assumes the recording workflow can be extended to
  capture the fields of Sections 2.1, 3.1, and 4.1 with the required
  timing discipline. Whether it can is an empirical question about the
  workflow, answered by attempting collection — and R2 covers the case
  where the answer is no.
- The framework does not address per-person prediction of any kind.
  None exists in the service, and none is contemplated here.
