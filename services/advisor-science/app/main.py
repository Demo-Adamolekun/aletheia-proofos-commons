"""HTTP surface of the Advisor Science Service (FastAPI).

The OpenAPI document FastAPI generates from these models is the service's
published specification (GET /openapi.json). The service is stateless and
read-only with respect to the outside world: it accepts recorded numbers,
computes, and returns numbers with their uncertainty. It has no route
that writes, executes, approves, or dispatches anything.
"""

from __future__ import annotations

import hmac
import os
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import __version__
from .measurement import Observation, intervention_effect
from .optimization import Candidate, optimize_resolution
from .prediction import predict as run_prediction
from .telemetry import setup_telemetry

app = FastAPI(
    title="Aletheia Advisor Science Service",
    version=__version__,
    description=(
        "Scientific layer for the Aletheia AI Advisor: intervention-effect "
        "measurement (COP/AODA measurement path) and Resolution Book "
        "portfolio optimization. Computes and recommends only; it cannot "
        "execute, approve, or write anything."
    ),
)


# OpenTelemetry: explicit FastAPI instrumentation, environment-only
# configuration, and a no-op when OTEL_EXPORTER_OTLP_ENDPOINT is unset
# (off-safe). See docs/observability/OPENTELEMETRY.md.
setup_telemetry(app)


# Inter-service authentication. When ADVISOR_SCIENCE_TOKEN is set in the
# service's environment, every /v1/ computation route requires the
# caller to present it as a bearer token — the single-deployment
# topology (the app and this service are sibling processes inside one
# deployment; see deploy/demo-science-service.sh) shares one generated
# secret between exactly two processes, mirroring the key service's
# KEY_SERVICE_TOKEN posture. When the variable is unset — local
# development, CI, the compose demo overlay — no check is applied and
# behaviour is exactly as before. /health stays unauthenticated: it
# exposes only the service name and version, and readiness probes (the
# deployment run script) must be able to poll it before they hold the
# token. The token is read from the environment per request so tests
# and operators can rotate it without code changes.
@app.middleware("http")
async def require_bearer_token(request: Request, call_next):
    token = os.environ.get("ADVISOR_SCIENCE_TOKEN", "")
    if token and request.url.path.startswith("/v1/"):
        presented = request.headers.get("authorization", "")
        if not hmac.compare_digest(presented, f"Bearer {token}"):
            return JSONResponse(status_code=401, content={"detail": "unauthorized"})
    return await call_next(request)


@app.exception_handler(ValueError)
async def value_error_handler(_: Request, exc: ValueError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": str(exc)})


class ObservationIn(BaseModel):
    group: Literal["intervention", "comparison"]
    outcome: float
    covariates: dict[str, float] = Field(default_factory=dict)


class InterventionEffectIn(BaseModel):
    observations: list[ObservationIn]
    seed: int = 20261226
    bootstrap_resamples: int = Field(default=2000, ge=100, le=20000)


class CandidateIn(BaseModel):
    id: str = Field(min_length=1, max_length=200)
    benefit: float
    cost: float
    risk: float
    uncertainty: float
    excluded: bool = False


class ResolutionOptimizeIn(BaseModel):
    candidates: list[CandidateIn]
    budget: float
    risk_cap: float = Field(alias="riskCap")
    uncertainty_penalty: float = Field(default=1.0, alias="uncertaintyPenalty")

    model_config = {"populate_by_name": True}


class RecurrenceRowIn(BaseModel):
    prior_failure_count: float
    windows_since_last_failure: float
    evidence_coverage: float
    remediation_in_prior_window: float
    organisation_log_size: float
    family_base_rate: float
    period_fraction: float
    seasonal_sin: float
    control_family: str = Field(min_length=1, max_length=100)


class RemediationRowIn(BaseModel):
    severity: float
    evidence_coverage: float
    effort_log_days: float
    prior_failure_count: float
    implementation_window_days: float
    organisation_log_size: float
    intervention_type: str = Field(min_length=1, max_length=100)


class ForecastErrorRowIn(BaseModel):
    horizon_days: float
    historical_volatility: float
    evidence_coverage: float
    trend_magnitude: float
    organisation_log_size: float
    forecast_log_value: float
    control_family: str = Field(min_length=1, max_length=100)


class RecurrenceIn(BaseModel):
    inputs: list[RecurrenceRowIn]
    seed: int = 20261226


class RemediationIn(BaseModel):
    inputs: list[RemediationRowIn]
    seed: int = 20261226


class ForecastErrorIn(BaseModel):
    inputs: list[ForecastErrorRowIn]
    seed: int = 20261226


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "advisor-science", "version": __version__}


@app.post("/v1/measurement/intervention-effect")
def post_intervention_effect(body: InterventionEffectIn) -> dict:
    observations = [
        Observation(group=o.group, outcome=o.outcome, covariates=dict(o.covariates))
        for o in body.observations
    ]
    return intervention_effect(observations, seed=body.seed, bootstrap_resamples=body.bootstrap_resamples)


@app.post("/v1/prediction/recurrence")
def post_prediction_recurrence(body: RecurrenceIn) -> dict:
    return run_prediction("recurrence", [r.model_dump() for r in body.inputs], seed=body.seed)


@app.post("/v1/prediction/remediation-outcome")
def post_prediction_remediation(body: RemediationIn) -> dict:
    return run_prediction("remediation_outcome", [r.model_dump() for r in body.inputs], seed=body.seed)


@app.post("/v1/prediction/forecast-error")
def post_prediction_forecast_error(body: ForecastErrorIn) -> dict:
    return run_prediction("forecast_error", [r.model_dump() for r in body.inputs], seed=body.seed)


@app.post("/v1/resolution/optimize")
def post_resolution_optimize(body: ResolutionOptimizeIn) -> dict:
    candidates = [
        Candidate(
            id=c.id,
            benefit=c.benefit,
            cost=c.cost,
            risk=c.risk,
            uncertainty=c.uncertainty,
            excluded=c.excluded,
        )
        for c in body.candidates
    ]
    return optimize_resolution(
        candidates,
        budget=body.budget,
        risk_cap=body.risk_cap,
        uncertainty_penalty=body.uncertainty_penalty,
    )
