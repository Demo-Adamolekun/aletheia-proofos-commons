# COP Measurement Package — Version 1

**Status:** Version 1, 2026-12-30. Covers the four models running in the
Aletheia Advisor Science Service (`services/advisor-science`) at
v23.0.0, and no others.
**Machine-readable companion:** `evidence/cop-constructs/constructs.json`
(schema: `evidence/cop-constructs/constructs.schema.json`).
**Register entry:** CR-036.

Computational Organizational Psychology is this programme's method
layer: a formal model of how organizations decide, computed over the
institution's own records. Until this package, the constructs were
embodied inside the AOCA and AODA implementations and the science
service's code, with no measurement documentation of their own — the
register recorded the gap directly ("no constructs/observations/
measurement package exists"). This package is that documentation for
the models that actually run. It specifies, per model: an operational
definition, the unit of analysis, the outcome and its units, the
inputs, the missingness treatment, the named confounders, and the
falsifiable hypotheses the model carries.

**Scope limit, stated plainly.** Version 1 covers four models: the
intervention-effect measurement and the three prediction functions
(recurrence, remediation outcome, forecast error). It is not a metric
dictionary for the whole platform, and it does not document models
that are specified but not running (the Organizational Integrity
Index and AOPA carry their own build specifications under
`docs/research/oii/` and `docs/research/aopa/`). Extending the
package means adding a construct entry per running model, under the
same discipline.

**Validation status, stated plainly.** Every model in this package is
experimental. The prediction functions were developed and admitted
against a synthetic demonstration dataset with a documented
data-generating process, because no real organisational outcome
history exists yet. Admission under the baseline-first protocol is a
software property — a candidate serves only after beating the frozen
interpretable baseline by a pre-registered margin — and it is not
scientific validation of any model on real institutions. No statement
in this package should be read as claiming otherwise.

## 1. The labelling discipline

The package keeps four kinds of statement distinct, and the
distinction is executable (`services/advisor-science/app/labelling.py`,
tested by `services/advisor-science/tests/test_labelling.py`):

| Label | Meaning | Earned by |
|---|---|---|
| `observed_fact` | A value read from a recorded artefact. | Provenance naming the artefact it was read from. |
| `computational_prediction` | A value produced by a model computation. | Provenance naming the model and what it computed over. |
| `hypothesis` | A stated, falsifiable proposition, not yet evaluated. | The statement itself, carried in the record. |
| `independently_verified_event` | An event whose record was checked by a verifier independent of the producing system. | Provenance naming the verifier and the verification artefact. |

A label is part of a record's identity: serialisation is canonical, a
round trip preserves the record exactly, and parsing re-validates. An
observation relabelled as an independently verified event — without
verification provenance naming an independent verifier and the
artefact it checked — is refused at validation and again at parse.
The label is earned by the verification, never asserted by the record
itself.

Two consequences worth stating. First, every output of the four
models below is a `computational_prediction`, including the
intervention-effect estimate: an estimate computed over recorded
observations does not become an observation by being computed
carefully. Second, the science service emits no
`independently_verified_event` records at all. Verification in this
system is performed by the standalone verifiers over evidence
packages; the measurement layer does not grade its own work.

## 2. Intervention-effect measurement

**Code:** `services/advisor-science/app/measurement.py`
(`intervention_effect`); `POST /v1/measurement/intervention-effect`.

**Operational definition.** The estimated difference in a recorded
outcome between cases where an intervention was applied and cases
where it was not, computed from recorded outcome observations: the
difference of group means, Welch's two-sample t-test, Hedges' g, a
seeded bootstrap 95% confidence interval for the mean difference
(2,000 resamples by default; a recorded call reproduces exactly), and
an adjusted estimate from an OLS regression of outcome on group
membership plus recorded covariates. The adjusted coefficient is the
estimate the advisor cites.

**Unit of analysis.** The intervention. Observations are recorded
outcomes of intervention and comparison cases. Nothing here scores a
person or an organisation, matching AODA's discipline: interventions
are measured, never people.

**Outcome and units.** The recorded outcome value supplied by the
caller, in its own units; the estimator is unit-agnostic. Hedges' g
is unitless (standard deviations).

**Missingness.** Complete-case by refusal; nothing is imputed. A
non-finite outcome or covariate is rejected; an observation whose
covariate set differs from the others is rejected; a group with
fewer than two observations is rejected. A record that cannot be
used whole is not used at all.

**Confounders.** Recorded covariates are adjusted for in the OLS
estimate. Three confounders are named and *not* adjusted, and any
citation of an estimate from this model must carry them: selection
into intervention (operators choose which cases receive
interventions, so the estimate is associational unless assignment
was controlled); secular trend over the recording window; and
outcome-recording drift between groups, which this estimator cannot
distinguish from an effect.

**Falsifiable hypotheses.**

- **IE-1.** For a recorded intervention family, the adjusted effect
  differs from zero in the direction claimed for it. Falsified when
  the adjusted estimate's 95% confidence interval covers zero on
  that family's recorded observations.
- **IE-2.** With no covariates, the adjusted coefficient equals the
  unadjusted difference of group means exactly. Falsified by any
  recorded call where the two differ; the service's test suite pins
  this identity.

## 3. Recurrence prediction

**Code:** `services/advisor-science/app/prediction.py`, function
`recurrence`; data in `prediction_data.py` (`generate_recurrence`);
`POST /v1/prediction/recurrence`.

**Operational definition.** The predicted probability that a tracked
control family records a failure in the next window. Features are
computed from the three look-back windows strictly before the window
being predicted — a feature may never see the window it predicts.

**Unit of analysis.** One organisation x control family x window.
Organisations are the grouping unit for grouped cross-validation.

**Outcome and units.** `failure_in_next_window`, binary. The
prediction is a probability in [0, 1]; the pre-registered primary
metric is PR-AUC (average precision).

**Inputs.** Prior failure count (count); windows since last failure
(windows, capped at 12); evidence coverage (proportion); remediation
in the prior window (binary); organisation log size; family base
rate (proportion); period fraction; seasonal sine; control family
(category: the six control families).

**Missingness.** No imputation at any stage. The development dataset
is complete by construction. At serving time every feature is a
required field: a row missing a feature is rejected (HTTP 422)
rather than scored, and a feature that cannot be computed from
recorded history makes the row unscoreable, not estimated.

**Confounders.** Evidence coverage is the load-bearing one: higher
coverage records more failures, so coverage predicts *recorded*
recurrence partly because it produces the record — its coefficient
must not be read as a pure risk effect. Also named: organisation
size (feature and cross-validation grouping unit, so a model cannot
earn its score by memorising one organisation); control-family base
rate (inside the model, not hidden in the error term); seasonality;
and remediation in the prior window, whose coefficient mixes the
remediation effect with the selection of what got remediated.

**Falsifiable hypotheses.**

- **RP-1 (admission).** A candidate serves only if its out-of-fold
  PR-AUC improvement over the frozen Statsmodels-logit baseline
  exceeds the 95% cluster-bootstrap confidence interval of the
  difference (lower bound > 0) and its post-calibration Brier score
  is no worse than the baseline's; otherwise the endpoint abstains
  to the baseline and says so. Falsified by any comparison run in
  which a candidate serves without meeting both conditions; the rule
  is executed in code and the decision recorded in the comparison
  artefact.
- **RP-2 (no-signal).** On the no-signal variant of the
  demonstration data — outcomes drawn independently of every
  feature — no candidate legitimately beats the baseline. Falsified
  by an admission on that variant; the test suite asserts this
  direction.
- **RP-3 (recovery).** On the signal variant, the interpretable
  baseline recovers the additive part of the documented
  data-generating process: recent failures raise, time since failure
  and prior remediation lower, the log-odds of recurrence. Falsified
  by baseline coefficients contradicting those signs.

## 4. Remediation-outcome prediction

**Code:** `prediction.py`, function `remediation_outcome`; data in
`prediction_data.py` (`generate_remediation`);
`POST /v1/prediction/remediation-outcome`.

**Operational definition.** The predicted probability that an
intervention episode achieves its recorded acceptance criterion.

**Unit of analysis.** One intervention episode.

**Outcome and units.** `acceptance_criterion_met`, binary. The
prediction is a probability in [0, 1]; primary metric PR-AUC.

**Inputs.** Severity (recorded scale 1-5); evidence coverage
(proportion); effort (natural log of days); prior failure count;
implementation window (days); organisation log size; intervention
type (governance | process | technical | training).

**Missingness.** As recurrence: no imputation; complete by
construction in development; every serving field required, absence
rejected rather than scored.

**Confounders.** The severity x coverage interaction is named in
advance: severe problems attempted under low coverage carry a
threshold penalty in the generating process, so the coverage effect
must be read conditional on severity. Effort has an inverted-U in
the generating process (too little does nothing, too much stalls);
a purely linear reading of effort is a specification error.
Organisation size is a feature and the grouping unit. Intervention-
type mix confounds raw success-rate comparisons between sets of
episodes.

**Falsifiable hypotheses.** RO-1 and RO-2: the admission rule and
the no-signal rule of section 3, applied to this function (primary
metric PR-AUC, calibration gate as stated there). Falsified as
stated there.

## 5. Forecast-error prediction

**Code:** `prediction.py`, function `forecast_error`; data in
`prediction_data.py` (`generate_forecast_error`);
`POST /v1/prediction/forecast-error`.

**Operational definition.** The predicted absolute error of a
recorded forecast, from the forecast's horizon and recorded
context. The model predicts how wrong a forecast is expected to be;
it does not adjust the forecast.

**Unit of analysis.** One recorded forecast.

**Outcome and units.** `absolute_forecast_error`, in the forecast's
own units, non-negative. Primary metric MAE.

**Inputs.** Horizon (days); historical volatility (index);
evidence coverage (proportion); trend magnitude; organisation log
size; forecast log value; control family (category).

**Missingness.** As recurrence: no imputation; complete by
construction in development; every serving field required.

**Confounders.** The horizon x volatility interaction: in the
generating process the error scale grows with the square of
volatility and with a horizon x volatility term at long horizons,
so horizon effects read without conditioning on volatility are
misleading. Evidence coverage plays two roles this model does not
separate: it shrinks the error scale, and it governs how much
history exists to compute volatility from. Forecast magnitude:
absolute error scales with the size of what is forecast, so
cross-series comparisons must be read relative to magnitude.

**Falsifiable hypotheses.** FE-1: the admission rule of section 3
with MAE as the primary metric (no calibration gate; that gate is
for classifiers). FE-2: the no-signal rule. FE-3: on the signal
variant, the frozen baseline's fitted horizon coefficient is
positive — expected absolute error grows with horizon. Falsified by
a baseline fit whose horizon coefficient is zero or negative,
contradicting the documented generating process.

## 6. What would extend this package

A model joins the package when it runs — not when it is specified.
Each new entry requires the same fields as the four above, a
constructs-schema entry, and at least one falsifiable hypothesis the
model's own machinery can actually falsify. Claims the package
cannot yet support — a platform-wide metric dictionary, scientific
validation on real institutional data — remain recorded as
limitations in the register (CR-036) until the evidence exists.
