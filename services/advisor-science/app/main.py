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
from .measurement import Observation, intervention_effect
from .optimization import Candidate, optimize_resolution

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
