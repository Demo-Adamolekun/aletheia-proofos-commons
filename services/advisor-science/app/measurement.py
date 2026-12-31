"""Intervention-effect measurement (the COP/AODA measurement path).

Given recorded outcome observations for an intervention group and a
comparison group, estimate the intervention's effect with the classical
inferential toolkit:

- group descriptives (NumPy),
- Welch's two-sample t-test (SciPy),
- Hedges' g standardised effect size (NumPy),
- a bootstrap confidence interval for the mean difference (NumPy, seeded
  so a recorded call reproduces exactly), and
- an ordinary least squares regression of outcome on group membership
  plus any recorded covariates (Statsmodels), which is the adjusted
  effect estimate the advisor cites.

Nothing here scores a person or an organisation. The unit of analysis is
the intervention, matching AODA's discipline: interventions are measured,
never people.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import statsmodels.api as sm
from scipy import stats

from .receipts import build_receipt, library_versions

GROUPS = ("intervention", "comparison")
DEFAULT_BOOTSTRAP_RESAMPLES = 2000


@dataclass(frozen=True)
class Observation:
    group: str
    outcome: float
    covariates: dict[str, float]


def _validate(observations: list[Observation]) -> tuple[list[Observation], list[Observation], list[str]]:
    if not observations:
        raise ValueError("at least one observation is required")
    covariate_names: list[str] | None = None
    for obs in observations:
        if obs.group not in GROUPS:
            raise ValueError(f"unknown group {obs.group!r}; expected one of {GROUPS}")
        if not np.isfinite(obs.outcome):
            raise ValueError("outcome values must be finite numbers")
        names = sorted(obs.covariates.keys())
        if covariate_names is None:
            covariate_names = names
        elif names != covariate_names:
            raise ValueError("every observation must carry the same covariate set")
        for value in obs.covariates.values():
            if not np.isfinite(value):
                raise ValueError("covariate values must be finite numbers")
    intervention = [o for o in observations if o.group == "intervention"]
    comparison = [o for o in observations if o.group == "comparison"]
    if len(intervention) < 2 or len(comparison) < 2:
        raise ValueError("each group needs at least two observations")
    return intervention, comparison, covariate_names or []


def hedges_g(intervention: np.ndarray, comparison: np.ndarray) -> float:
    """Hedges' g: Cohen's d with the small-sample correction factor."""
    n1, n2 = len(intervention), len(comparison)
    s1 = float(np.var(intervention, ddof=1))
    s2 = float(np.var(comparison, ddof=1))
    pooled = np.sqrt(((n1 - 1) * s1 + (n2 - 1) * s2) / (n1 + n2 - 2))
    if pooled == 0.0:
        return 0.0
    d = (float(np.mean(intervention)) - float(np.mean(comparison))) / pooled
    correction = 1.0 - 3.0 / (4.0 * (n1 + n2) - 9.0)
    return float(d * correction)


def intervention_effect(
    observations: list[Observation],
    *,
    seed: int = 20261226,
    bootstrap_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
) -> dict:
    """Estimate the intervention effect. Deterministic for a given seed."""
    intervention, comparison, covariate_names = _validate(observations)
    y1 = np.array([o.outcome for o in intervention], dtype=float)
    y0 = np.array([o.outcome for o in comparison], dtype=float)

    mean_difference = float(np.mean(y1) - np.mean(y0))
    welch = stats.ttest_ind(y1, y0, equal_var=False)

    rng = np.random.default_rng(seed)
    boot = np.empty(bootstrap_resamples, dtype=float)
    for i in range(bootstrap_resamples):
        b1 = rng.choice(y1, size=len(y1), replace=True)
        b0 = rng.choice(y0, size=len(y0), replace=True)
        boot[i] = float(np.mean(b1) - np.mean(b0))
    ci_low, ci_high = (float(x) for x in np.percentile(boot, [2.5, 97.5]))

    # Adjusted estimate: OLS of outcome on group membership + covariates.
    # With no covariates the group coefficient is exactly the difference of
    # group means; the test suite pins that identity.
    rows = intervention + comparison
    design = []
    outcome = []
    for obs in rows:
        row = [1.0, 1.0 if obs.group == "intervention" else 0.0]
        row.extend(float(obs.covariates[name]) for name in covariate_names)
        design.append(row)
        outcome.append(obs.outcome)
    model = sm.OLS(np.array(outcome, dtype=float), np.array(design, dtype=float)).fit()
    # The design is a plain ndarray (no pandas input), so conf_int returns
    # an ndarray, not a DataFrame — index it positionally, not with .iloc.
    conf_int = np.asarray(model.conf_int(alpha=0.05), dtype=float)

    result = {
        "interventionCount": len(intervention),
        "comparisonCount": len(comparison),
        "interventionMean": float(np.mean(y1)),
        "comparisonMean": float(np.mean(y0)),
        "interventionStd": float(np.std(y1, ddof=1)),
        "comparisonStd": float(np.std(y0, ddof=1)),
        "meanDifference": mean_difference,
        "welchT": float(welch.statistic),
        "welchPValue": float(welch.pvalue),
        "hedgesG": hedges_g(y1, y0),
        "bootstrapCi95": [ci_low, ci_high],
        "bootstrapResamples": bootstrap_resamples,
        "seed": seed,
        "adjustedEffect": {
            "coefficient": float(model.params[1]),
            "stdError": float(model.bse[1]),
            "tValue": float(model.tvalues[1]),
            "pValue": float(model.pvalues[1]),
            "ci95": [float(conf_int[1, 0]), float(conf_int[1, 1])],
            "covariates": covariate_names,
            "rSquared": float(model.rsquared),
        },
    }
    result["receipt"] = build_receipt(
        algorithm_id="measurement.intervention-effect",
        input_obj={
            "observations": [
                {"group": o.group, "outcome": o.outcome, "covariates": o.covariates} for o in observations
            ],
            "seed": seed,
            "bootstrapResamples": bootstrap_resamples,
        },
        output_obj=result,
        libraries=library_versions("numpy", "scipy", "statsmodels"),
    )
    return result
