"""Resolution Book recommendation (the optimization path).

Given candidate interventions for the Resolution Book — each with an
expected benefit, a cost, a risk, and an uncertainty on the benefit
estimate, all recorded by humans — choose the portfolio that maximises
total uncertainty-adjusted benefit subject to a budget and a portfolio
risk cap. Excluded candidates (withdrawn, ineligible, or ruled out by a
human) are fixed out of the portfolio before solving.

This is a mixed-integer convex problem, solved with CVXPY. The solver's
answer is a recommendation: a human still decides, through the governed
workflow, which interventions are actually adopted. The function also
returns the totals a reviewer needs to check the recommendation by hand.
"""

from __future__ import annotations

from dataclasses import dataclass

import cvxpy as cp
import numpy as np

from .receipts import build_receipt, library_versions


@dataclass(frozen=True)
class Candidate:
    id: str
    benefit: float
    cost: float
    risk: float
    uncertainty: float
    excluded: bool = False


def _validate(candidates: list[Candidate], budget: float, risk_cap: float, uncertainty_penalty: float) -> None:
    if not candidates:
        raise ValueError("at least one candidate is required")
    ids = [c.id for c in candidates]
    if len(set(ids)) != len(ids):
        raise ValueError("candidate ids must be unique")
    for c in candidates:
        for field_name, value in (("benefit", c.benefit), ("cost", c.cost), ("risk", c.risk), ("uncertainty", c.uncertainty)):
            if not np.isfinite(value):
                raise ValueError(f"candidate {c.id}: {field_name} must be a finite number")
        if c.cost < 0 or c.risk < 0 or c.uncertainty < 0:
            raise ValueError(f"candidate {c.id}: cost, risk and uncertainty must be non-negative")
    if not np.isfinite(budget) or budget < 0:
        raise ValueError("budget must be a non-negative finite number")
    if not np.isfinite(risk_cap) or risk_cap < 0:
        raise ValueError("riskCap must be a non-negative finite number")
    if not np.isfinite(uncertainty_penalty) or uncertainty_penalty < 0:
        raise ValueError("uncertaintyPenalty must be a non-negative finite number")


def optimize_resolution(
    candidates: list[Candidate],
    *,
    budget: float,
    risk_cap: float,
    uncertainty_penalty: float = 1.0,
) -> dict:
    """Solve the portfolio problem. Deterministic for a given input."""
    _validate(candidates, budget, risk_cap, uncertainty_penalty)
    n = len(candidates)
    benefit = np.array([c.benefit for c in candidates], dtype=float)
    cost = np.array([c.cost for c in candidates], dtype=float)
    risk = np.array([c.risk for c in candidates], dtype=float)
    uncertainty = np.array([c.uncertainty for c in candidates], dtype=float)
    adjusted = benefit - uncertainty_penalty * uncertainty

    x = cp.Variable(n, boolean=True)
    constraints = [cost @ x <= budget, risk @ x <= risk_cap]
    for i, c in enumerate(candidates):
        if c.excluded:
            constraints.append(x[i] == 0)
    problem = cp.Problem(cp.Maximize(adjusted @ x), constraints)
    problem.solve(solver=cp.ECOS_BB)

    if problem.status not in (cp.OPTIMAL, cp.OPTIMAL_INACCURATE):
        result = {
            "status": str(problem.status),
            "selectedIds": [],
            "objectiveValue": None,
            "totalBenefit": 0.0,
            "totalAdjustedBenefit": 0.0,
            "totalCost": 0.0,
            "totalRisk": 0.0,
            "budget": budget,
            "riskCap": risk_cap,
            "uncertaintyPenalty": uncertainty_penalty,
            "candidates": [
                {"id": c.id, "adjustedBenefit": float(adjusted[i]), "selected": False, "excluded": c.excluded}
                for i, c in enumerate(candidates)
            ],
        }
        return _with_receipt(result, candidates, budget, risk_cap, uncertainty_penalty)

    chosen = np.array(x.value).reshape(-1) > 0.5
    result = {
        "status": str(problem.status),
        "selectedIds": [c.id for i, c in enumerate(candidates) if chosen[i]],
        "objectiveValue": float(adjusted @ chosen),
        "totalBenefit": float(benefit @ chosen),
        "totalAdjustedBenefit": float(adjusted @ chosen),
        "totalCost": float(cost @ chosen),
        "totalRisk": float(risk @ chosen),
        "budget": budget,
        "riskCap": risk_cap,
        "uncertaintyPenalty": uncertainty_penalty,
        "candidates": [
            {"id": c.id, "adjustedBenefit": float(adjusted[i]), "selected": bool(chosen[i]), "excluded": c.excluded}
            for i, c in enumerate(candidates)
        ],
    }
    return _with_receipt(result, candidates, budget, risk_cap, uncertainty_penalty)


def _with_receipt(result: dict, candidates: list[Candidate], budget: float, risk_cap: float, uncertainty_penalty: float) -> dict:
    result["receipt"] = build_receipt(
        algorithm_id="resolution.optimize",
        input_obj={
            "candidates": [
                {
                    "id": c.id,
                    "benefit": c.benefit,
                    "cost": c.cost,
                    "risk": c.risk,
                    "uncertainty": c.uncertainty,
                    "excluded": c.excluded,
                }
                for c in candidates
            ],
            "budget": budget,
            "riskCap": risk_cap,
            "uncertaintyPenalty": uncertainty_penalty,
        },
        output_obj=result,
        libraries=library_versions("numpy", "cvxpy", "ecos"),
    )
    return result
