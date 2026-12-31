# Aletheia Advisor Science Service

The scientific layer behind the Aletheia AI Advisor. The advisor does not
do its own mathematics: it calls this service as a tool, and cites the
service's numbers — with their uncertainty — in its recommendations.

The service is stateless and read-only with respect to the outside world.
It accepts recorded numbers, computes, and returns numbers. It has no
route that writes, executes, approves, or dispatches anything, and no
result it returns authorizes anything: every value is advisory input to
a human decision recorded in the Proof Spine.

## What it computes

**Intervention-effect measurement** — `POST /v1/measurement/intervention-effect`

The COP/AODA measurement path. Given recorded outcome observations for an
intervention group and a comparison group (with any recorded covariates),
it returns group descriptives, Welch's t-test, Hedges' g, a seeded
bootstrap confidence interval for the mean difference (a recorded call
reproduces exactly), and a Statsmodels OLS regression of outcome on
group membership plus covariates — the adjusted effect estimate.
Interventions are measured, never people: the unit of analysis is the
intervention, matching AODA's discipline.

**Resolution Book optimization** — `POST /v1/resolution/optimize`

Given candidate interventions with human-recorded expected benefit, cost,
risk, and benefit uncertainty, it solves (CVXPY, mixed-integer) for the
portfolio that maximises total uncertainty-adjusted benefit subject to a
budget and a portfolio risk cap, with human-excluded candidates fixed
out. It returns the selected portfolio and the totals a reviewer needs
to check the recommendation by hand. The solver recommends; a human
decides, through the governed workflow.

The OpenAPI document generated from the code is the published
specification: `GET /openapi.json` on a running instance.

## Predictive modeling (baseline-first admission)

Three predictive functions, all over organisational outcomes:

- `POST /v1/prediction/recurrence` — will a control family that failed
  recur within the next window? (binary classification)
- `POST /v1/prediction/remediation-outcome` — will an intervention
  achieve its recorded acceptance criterion? (binary classification)
- `POST /v1/prediction/forecast-error` — predict the absolute error of
  the platform's recorded forecasts. (regression)

**The admission rule, as executed** (ADVISOR_DESIGN §4.3): a machine
learning method serves only after (a) the interpretable baseline exists
and is recorded — Statsmodels Logit for the classifiers, Statsmodels
OLS for the regression, with a depth-3 decision tree as a second
baseline; (b) an evaluation against that baseline shows material
improvement; and (c) the comparison is preserved in the research
record. Concretely, per `research/ml-methodology.md`: headline
evaluation is TimeSeriesSplit (gap = the 3-window feature look-back),
robustness is groupKFold by organisation, preprocessing is refit
inside every training fold, the pre-registered primary metrics are
PR-AUC (classifiers) and MAE (regression), and a candidate serves only
if its improvement exceeds the 95% cluster-bootstrap CI of the
difference and — for classifiers — its post-calibration Brier score
(sigmoid `CalibratedClassifierCV`) is no worse than the baseline's.
Otherwise the endpoint **abstains to the baseline** and the response
says so (`servedBy: "baseline"` with the abstention reason).

**Data.** There is no real organisational outcome history yet, so the
functions are developed and admitted against a synthetic demonstration
dataset (`app/prediction_data.py`) whose data-generating process is
documented in code — known ground-truth signal (additive terms plus
interactions and threshold/quadratic terms a purely additive baseline
cannot represent exactly) plus noise, fully seeded and reproducible.
A no-signal variant, in which outcomes are independent of every
feature, is used by the test suite to prove the abstention path: on
that variant no candidate may serve, and none does.

**Comparison artifact.** The full comparison is recorded in
`research/model-comparison.json` with a rendered summary in
`research/model-comparison.md` — dataset description and hash, seeds,
library versions, per-function per-model metrics, the admission
decision per function, and the out-of-scope statement. Regenerate it
byte-stably with `python scripts/run_model_comparison.py`.

**Headline results (recorded run, seed 20261226).**

- *Recurrence* — **baseline serves.** Statsmodels Logit PR-AUC 0.483;
  random forest 0.490 (improvement +0.007, 95% CI [-0.052, +0.062] —
  inside the margin, and its post-calibration Brier 0.0469 was worse
  than the baseline's 0.0431); gradient boosting 0.454. Neither
  candidate was admitted; the grouped-CV robustness numbers (forest
  0.290, boosting 0.221 vs logit 0.434) point the same way.
- *Remediation outcome* — **baseline serves.** Logit PR-AUC 0.613;
  random forest 0.602 (improvement -0.011, CI [-0.047, +0.033]);
  gradient boosting 0.569 (CI entirely below zero). Neither candidate
  was admitted.
- *Forecast error* — **ML serves (random forest).** Statsmodels OLS
  MAE 0.599; random forest 0.382 (improvement +0.217, 95% CI
  [+0.191, +0.245]); gradient boosting 0.405 and the PyTorch MLP
  0.403 were also admitted but did not lead, so the forest serves.
  The MLP beating the linear baseline but losing to both tree
  ensembles is the outcome the tabular-DL literature predicts at this
  dataset size, recorded as run.

Two of three functions abstaining to the baseline is the protocol
working as specified, not a defect: the comparison, not a preference
for ML, decides what serves.

**Serving design.** Each endpoint re-runs its function's recorded
comparison on the synthetic demonstration data (cached per seed),
takes the serving model from that comparison's admission decision,
refits it on the full demonstration dataset (with sigmoid calibration
when an ML classifier serves), and predicts the caller's recorded
input rows. Responses carry the serving model's identity, the
comparison reference (artifact id/version and dataset hash), the
calibrated probability where applicable, and `servedBy: ml|baseline`
with the abstention reason where the baseline serves. Deterministic
for a given seed. First call for a function pays the comparison cost
(tens of seconds on CPU); later calls reuse the cache.

**Boundary.** Organisational outcomes only. No per-person data is
generated, accepted, or scored anywhere in this service, and these
functions are not validated on real organisational outcomes — the
recorded results show the protocol operating as specified on synthetic
data, nothing more.

**Integration determination (Phase 4 review, 2026-12-31).** The three
prediction endpoints are implemented, tested, and served by this
service, and they are deliberately **not integrated into the product**:
the console has no client for them and no screen presents their
output. The determination is the same for each endpoint, for reasons
that are properties of the present system, not of the endpoints'
quality:

1. **No product workflow produces their inputs.** Each endpoint takes
   caller-supplied feature rows (for recurrence: prior failure counts,
   windows since last failure, evidence coverage, family base rate,
   and the control family; for remediation outcome: severity, effort,
   implementation window, intervention type; for forecast error:
   horizon, historical volatility, trend, the forecast's log value).
   Nothing in the application derives those features from its recorded
   matters, controls, or evidence — the feature definitions exist only
   in this service's synthetic data generators. An integration would
   have to invent a feature pipeline and a data source, not wire an
   existing one.
2. **The serving models are trained on synthetic demonstration
   data.** By the serving design above, the model that answers is
   refit on the synthetic dataset. Presenting its predictions inside
   an operational product surface would put synthetic-data predictions
   in front of users in a context that invites operational reliance,
   before any validation on real organisational outcomes exists.
3. **Admission is a software property, not validation.** The
   baseline-first protocol guarantees a candidate serves only when it
   beats the frozen baseline by more than the bootstrap CI (and passes
   the calibration gate) *on the synthetic data*. That is the protocol
   operating as specified; it is not evidence about real institutions.

The endpoints therefore remain what they are documented to be:
research and evaluation instruments, available on the service to any
caller the deployment chooses to give the service's token, returning
receipts like every other computation, and abstaining to the baseline
— with the reason stated — whenever no candidate earns admission.
Integration becomes justified when a real workflow records the
outcomes these functions predict (so features can be derived from
recorded data rather than supplied by hand) and a validation exercise
on real organisational data exists to label the output with. Until
then, adding a console surface for them would manufacture a use case
to raise a coverage number, which this project does not do.

Per endpoint: **recurrence** (`/v1/prediction/recurrence`) — the
probability that a control family fails again in the next window,
from its recorded failure history. **Remediation outcome**
(`/v1/prediction/remediation-outcome`) — the probability that a
remediation achieves its intended outcome, from severity, effort, and
window features. **Forecast error** (`/v1/prediction/forecast-error`)
— the predicted absolute error of an organisational forecast; the
only function whose candidate zoo includes the PyTorch MLP, and the
only one affected when torch is unavailable (the candidate is then
omitted and the comparison says so).

## Libraries, and why

- **NumPy / SciPy** — descriptives, effect sizes, the bootstrap, and
  Welch's test.
- **Statsmodels** — the OLS adjusted-effect model, with standard errors
  and confidence intervals.
- **CVXPY** — the portfolio optimization, stated as the convex problem
  it is rather than a hand-rolled heuristic.
- **scikit-learn / PyTorch** — the predictive functions below, admitted
  only under the baseline-first protocol described there. (Before the
  January 2027 build this service deliberately used neither: no function
  trained a predictive model. The predictive functions are the recorded
  justification for adding them.)

## Run it

```bash
docker build -t aletheia-advisor-science services/advisor-science
docker run -p 8080:8080 aletheia-advisor-science
# or, with the dependencies installed:
uvicorn app.main:app --app-dir services/advisor-science --port 8080
```

## Tests

```bash
cd services/advisor-science
python -m pytest -q tests
```

The suite pins the computations to known answers — including a
brute-force check of the optimizer over every feasible portfolio — not
just the plumbing. The tests also run inside the Docker image build (a
failing suite fails the build) and in the service's CI workflow.

## Deploy alongside the console

The console reaches the service at `ADVISOR_SCIENCE_URL`. In the
hosted (Replit Reserved VM) deployment the service runs as a sibling
process inside the same deployment — `deploy/demo-science-service.sh`,
started by `deploy/replit-run.sh`, bound to localhost, authenticated
with a per-deployment bearer token (`ADVISOR_SCIENCE_TOKEN`) that the
console presents on every call; `/health` stays open for readiness
probes. See `docs/DEMO_DEPLOYMENT.md` §1a. A compose
service definition for a deployment that wants it:

```yaml
  advisor-science:
    build: ./services/advisor-science
    image: aletheia-advisor-science:1.0.0
    restart: unless-stopped
    ports:
      - "127.0.0.1:8081:8080"
```

with `ADVISOR_SCIENCE_URL: "http://advisor-science:8080"` in the app
service's environment when both run on the same compose network. The
service is stateless and needs no volumes. It holds one secret only
when the deployment sets one: if `ADVISOR_SCIENCE_TOKEN` is set in the
service's environment, every `/v1/` route requires it as a bearer
token (the hosted deployment sets it; the compose overlay and local
development do not). It is not reachable from outside the deployment
unless the operator publishes it.
