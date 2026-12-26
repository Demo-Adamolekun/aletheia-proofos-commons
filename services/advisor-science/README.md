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

## Libraries, and why

- **NumPy / SciPy** — descriptives, effect sizes, the bootstrap, and
  Welch's test.
- **Statsmodels** — the OLS adjusted-effect model, with standard errors
  and confidence intervals.
- **CVXPY** — the portfolio optimization, stated as the convex problem
  it is rather than a hand-rolled heuristic.
- **scikit-learn / PyTorch are deliberately not used.** No function in
  this service trains a predictive model: the measurement path is
  classical statistical inference and the recommendation path is convex
  optimization. A machine-learning library is added when a function
  genuinely justifies it, and the justification is recorded here when
  that happens.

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

The console reaches the service at `ADVISOR_SCIENCE_URL`. A compose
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
service needs no secrets and no volumes: it is stateless, and it is not
reachable from outside the deployment unless the operator publishes it.
