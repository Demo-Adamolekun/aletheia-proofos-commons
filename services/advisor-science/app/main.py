"""HTTP surface of the Advisor Science Service (FastAPI).

The OpenAPI document FastAPI generates from these models is the service's
published specification (GET /openapi.json). The service is stateless and
read-only with respect to the outside world: it accepts recorded numbers,
computes, and returns numbers with their uncertainty. It has no route
that writes, executes, approves, or dispatches anything.
"""

from __future__ import annotations

from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import __version__
from . import measurement as measurement_module
from . import optimization as optimization_module
from .measurement import Observation, intervention_effect
from .optimization import Candidate, optimize_resolution
from .prediction import predict as run_prediction
from .receipts import build_receipt, dependency_versions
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
    result = intervention_effect(observations, seed=body.seed, bootstrap_resamples=body.bootstrap_resamples)
    # The receipt's input record is the request in canonical shape
    # (docs/COMPUTATION_RECEIPTS.md): observations in request order,
    # with the computation's parameters. Rebuilding this record from a
    # re-sent request is the reproduction step for the input hash.
    input_record = {
        "observations": [
            {"group": o.group, "outcome": o.outcome, "covariates": dict(o.covariates)}
            for o in body.observations
        ],
        "seed": body.seed,
        "bootstrapResamples": body.bootstrap_resamples,
    }
    receipt = build_receipt(
        algorithm_id=measurement_module.ALGORITHM_ID,
        algorithm_version=measurement_module.ALGORITHM_VERSION,
        implementation_version=__version__,
        input_record=input_record,
        input_references={
            "kind": "recorded-observations",
            "observationCount": len(observations),
            "interventionCount": sum(1 for o in observations if o.group == "intervention"),
            "comparisonCount": sum(1 for o in observations if o.group == "comparison"),
            "covariates": sorted({name for o in observations for name in o.covariates}),
        },
        result=result,
        dependencies=dependency_versions("numpy", "scipy", "statsmodels"),
        parameters={"seed": body.seed, "bootstrapResamples": body.bootstrap_resamples},
        random_seed=body.seed,
        numerical_tolerance=None,
        uncertainty={
            "bootstrapCi95": "result.bootstrapCi95",
            "adjustedEffectCi95": "result.adjustedEffect.ci95",
            "welchPValue": "result.welchPValue",
        },
        reproduction_instructions=(
            "Re-send the identical request body to POST /v1/measurement/intervention-effect. "
            "Rebuild the input record from the request (observations in request order, seed, "
            "bootstrapResamples) and recompute both hashes with app/receipts.py "
            "(recompute_input_hash / recompute_output_hash over the result without its receipt). "
            "The hashes match when the dependency versions in this receipt match the "
            "recomputing environment."
        ),
    )
    return {**result, "receipt": receipt}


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
    result = optimize_resolution(
        candidates,
        budget=body.budget,
        risk_cap=body.risk_cap,
        uncertainty_penalty=body.uncertainty_penalty,
    )
    # The receipt's input record is the request in canonical shape
    # (docs/COMPUTATION_RECEIPTS.md): candidates in request order, with
    # the budget, risk cap and uncertainty penalty that constrained the
    # solve. Those numeric parameters are bound by the input hash; the
    # receipt envelope itself stays float-free.
    input_record = {
        "candidates": [
            {
                "id": c.id,
                "benefit": c.benefit,
                "cost": c.cost,
                "risk": c.risk,
                "uncertainty": c.uncertainty,
                "excluded": c.excluded,
            }
            for c in body.candidates
        ],
        "budget": body.budget,
        "riskCap": body.risk_cap,
        "uncertaintyPenalty": body.uncertainty_penalty,
    }
    receipt = build_receipt(
        algorithm_id=optimization_module.ALGORITHM_ID,
        algorithm_version=optimization_module.ALGORITHM_VERSION,
        implementation_version=__version__,
        input_record=input_record,
        input_references={
            "kind": "resolution-candidates",
            "candidateCount": len(candidates),
            "candidateIds": [c.id for c in candidates],
            "excludedCandidateIds": [c.id for c in candidates if c.excluded],
        },
        result=result,
        dependencies=dependency_versions("numpy", "cvxpy", "ecos"),
        parameters={"solver": "ECOS_BB"},
        random_seed=None,
        numerical_tolerance={"solver": "ECOS_BB", "source": "solver-defaults", "setByCaller": False},
        uncertainty=None,
        reproduction_instructions=(
            "Re-send the identical request body to POST /v1/resolution/optimize. "
            "Rebuild the input record from the request (candidates in request order, budget, "
            "riskCap, uncertaintyPenalty) and recompute both hashes with app/receipts.py "
            "(recompute_input_hash / recompute_output_hash over the result without its receipt). "
            "The hashes match when the dependency versions in this receipt match the "
            "recomputing environment."
        ),
    )
    return {**result, "receipt": receipt}
