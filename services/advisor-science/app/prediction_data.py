"""Synthetic demonstration data for predictive modeling.

The platform has no real organisational outcome history to train on yet,
so the predictive functions in :mod:`app.prediction` are developed and
admitted against a *synthetic* demonstration dataset whose
data-generating process (DGP) is documented here, in code, with known
ground-truth signal. Because the signal is known, recovery is checkable:
a model that cannot beat the interpretable baseline on data generated
with a real (partly non-linear / interaction) signal has no claim to
serve, and on the ``signal=False`` variant — where outcomes are drawn
independently of every feature — no candidate may legitimately beat the
baseline at all. The test suite asserts both directions.

Units are organisational only: organisations, control families,
interventions, and recorded forecasts. There is no per-person data and
no per-person score anywhere in this module — that is a hard boundary
of the platform, not a parameter.

Reproducibility: one root ``SeedSequence`` per dataset, spawned into one
child stream per sub-generator (numpy-scipy research note §3). No global
seed is set anywhere. ``dataset_hash`` fingerprints the exact arrays a
comparison ran on, so the comparison artifact can be checked against a
regeneration.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass

import numpy as np

GENERATOR_VERSION = "1.0.0"
DEFAULT_SEED = 20261226
LOOKBACK = 3  # windows of history used by recurrence features; the CV gap

CONTROL_FAMILIES = (
    "access_control",
    "audit_logging",
    "change_management",
    "data_protection",
    "incident_response",
    "vendor_management",
)
INTERVENTION_TYPES = ("governance", "process", "technical", "training")
N_ORGANISATIONS = 12
N_PERIODS = 48


@dataclass
class Dataset:
    """One predictive function's table, as plain arrays plus names."""

    function: str
    numeric_features: list[str]
    categorical_feature: str | None
    categorical_values: list[str]  # rows of the categorical feature ("" if none)
    X_numeric: np.ndarray  # (n, p) float64
    y: np.ndarray  # (n,) float64 (0/1 for classification)
    time: np.ndarray  # (n,) int64 period index, non-decreasing
    group: np.ndarray  # (n,) organisation id strings
    target_name: str

    @property
    def n(self) -> int:
        return int(self.y.shape[0])

    def hash(self) -> str:
        h = hashlib.sha256()
        h.update(GENERATOR_VERSION.encode())
        h.update(json.dumps(self.numeric_features).encode())
        h.update(self.X_numeric.tobytes())
        h.update(json.dumps(self.categorical_values).encode())
        h.update(self.y.tobytes())
        h.update(self.time.tobytes())
        h.update(json.dumps(list(self.group)).encode())
        return h.hexdigest()


def _organisations(rng: np.random.Generator) -> tuple[list[str], np.ndarray]:
    orgs = [f"org-{i + 1:02d}" for i in range(N_ORGANISATIONS)]
    log_size = rng.normal(6.0, 0.7, size=N_ORGANISATIONS)
    return orgs, log_size


def generate_recurrence(seed: int = DEFAULT_SEED, *, signal: bool = True) -> Dataset:
    """Will a control family that failed recur within the next window?

    One row per organisation x control family x period. Features use only
    the LOOKBACK windows before the period (available at prediction time);
    the label is a failure in the *next* window.

    Ground truth (signal variant): the log-odds of recurrence rise with
    the recent failure count, fall with time since the last failure and
    with a remediation in the prior window, and contain two terms a
    purely additive logit cannot represent exactly: an interaction
    between recent failures and low evidence coverage, and a threshold
    term for repeated failure under low coverage. The interpretable
    baseline should recover the additive part; a candidate earns its
    place only by capturing materially more than that.
    """
    root = np.random.SeedSequence(seed)
    rng_org, rng_dyn = (np.random.default_rng(s) for s in root.spawn(2))
    orgs, log_size = _organisations(rng_org)
    family_base = {f: float(v) for f, v in zip(CONTROL_FAMILIES, rng_org.normal(0.0, 0.25, len(CONTROL_FAMILIES)))}

    rows_x: list[list[float]] = []
    cats: list[str] = []
    y: list[float] = []
    times: list[int] = []
    groups: list[str] = []
    for oi, org in enumerate(orgs):
        for family in CONTROL_FAMILIES:
            failures: list[int] = []
            coverage = float(rng_dyn.uniform(0.3, 0.8))
            remediation_recent = 0
            for t in range(N_PERIODS):
                coverage = float(np.clip(coverage + rng_dyn.normal(0.0, 0.05), 0.05, 0.98))
                prior_count = float(sum(failures[-LOOKBACK:]))
                since = float(min(12, _windows_since(failures, t)))
                season = float(np.sin(2.0 * np.pi * t / 12.0))
                if signal:
                    logit = (
                        -2.6
                        + 0.45 * prior_count
                        - 0.12 * since
                        + family_base[family]
                        + 1.15 * prior_count * (1.0 - coverage)
                        + (0.9 if (prior_count >= 2 and coverage < 0.5) else 0.0)
                        - 0.7 * remediation_recent
                        + 0.25 * season
                    )
                    p_fail = 1.0 / (1.0 + np.exp(-logit))
                else:
                    p_fail = 0.13
                failed_next = int(rng_dyn.random() < p_fail)
                rows_x.append(
                    [
                        prior_count,
                        since,
                        coverage,
                        float(remediation_recent),
                        float(log_size[oi]),
                        float(0.08 + 0.02 * CONTROL_FAMILIES.index(family)),  # recorded family base rate
                        float(t) / N_PERIODS,
                        season,
                    ]
                )
                cats.append(family)
                y.append(float(failed_next))
                times.append(t)
                groups.append(org)
                # Advance the state with this window's own failure, which is
                # drawn from the same process (it is next window's history).
                failures.append(failed_next)
                remediation_recent = int(failed_next and rng_dyn.random() < 0.6)
    order = np.lexsort((np.array(groups), np.array(times)))
    return Dataset(
        function="recurrence",
        numeric_features=[
            "prior_failure_count",
            "windows_since_last_failure",
            "evidence_coverage",
            "remediation_in_prior_window",
            "organisation_log_size",
            "family_base_rate",
            "period_fraction",
            "seasonal_sin",
        ],
        categorical_feature="control_family",
        categorical_values=[cats[i] for i in order],
        X_numeric=np.array(rows_x, dtype=float)[order],
        y=np.array(y, dtype=float)[order],
        time=np.array(times, dtype=np.int64)[order],
        group=np.array(groups)[order],
        target_name="failure_in_next_window",
    )


def _windows_since(failures: list[int], t: int) -> int:
    for i, v in enumerate(reversed(failures)):
        if v:
            return i
    return t  # no failure yet: windows since observation began


def generate_remediation(seed: int = DEFAULT_SEED, *, signal: bool = True) -> Dataset:
    """Will an intervention achieve its recorded acceptance criterion?

    One row per intervention episode. Ground truth (signal variant):
    success falls with severity, rises with evidence coverage, has an
    inverted-U in log effort (too little does nothing, too much stalls —
    a quadratic term), and a threshold penalty for severe problems
    attempted under low coverage.
    """
    root = np.random.SeedSequence(seed)
    rng_org, rng_ep = (np.random.default_rng(s) for s in root.spawn(2))
    orgs, log_size = _organisations(rng_org)
    n = 1400
    org_idx = rng_ep.integers(0, N_ORGANISATIONS, size=n)
    fam_idx = rng_ep.integers(0, len(CONTROL_FAMILIES), size=n)
    type_idx = rng_ep.integers(0, len(INTERVENTION_TYPES), size=n)
    severity = rng_ep.integers(1, 6, size=n).astype(float)
    coverage = rng_ep.beta(2.0, 2.0, size=n)
    effort_log = rng_ep.normal(3.0, 0.5, size=n)
    effort_z = (effort_log - 3.0) / 0.5
    prior_failures = rng_ep.poisson(1.5, size=n).astype(float)
    window_days = rng_ep.integers(14, 121, size=n).astype(float)
    time = np.sort(rng_ep.integers(0, N_PERIODS, size=n)).astype(np.int64)
    # Keep rows grouped by time after sorting: reorder every column by time.
    order = np.argsort(time, kind="stable")
    if signal:
        logit = (
            0.9
            - 0.38 * severity
            + 1.5 * coverage
            - 0.5 * effort_z**2
            + np.where(type_idx == 2, 0.35, 0.0)  # technical interventions
            - np.where((severity >= 4) & (coverage < 0.45), 0.9, 0.0)
            - 0.08 * prior_failures
        )
        p = 1.0 / (1.0 + np.exp(-logit))
    else:
        p = np.full(n, 0.55)
    success = (rng_ep.random(n) < p).astype(float)
    X = np.column_stack(
        [severity, coverage, effort_log, prior_failures, window_days, log_size[org_idx]]
    )[order]
    return Dataset(
        function="remediation_outcome",
        numeric_features=[
            "severity",
            "evidence_coverage",
            "effort_log_days",
            "prior_failure_count",
            "implementation_window_days",
            "organisation_log_size",
        ],
        categorical_feature="intervention_type",
        categorical_values=[INTERVENTION_TYPES[i] for i in type_idx[order]],
        X_numeric=X,
        y=success[order],
        time=time[order],
        group=np.array([orgs[i] for i in org_idx])[order],
        target_name="acceptance_criterion_met",
    )


def generate_forecast_error(seed: int = DEFAULT_SEED, *, signal: bool = True) -> Dataset:
    """Predict the absolute error of the platform's recorded forecasts.

    One row per recorded forecast. Ground truth (signal variant): the
    error scale grows exponentially with horizon and with the *square*
    of historical volatility, shrinks with evidence coverage, and has a
    horizon x volatility interaction; realised errors multiply that
    scale by log-normal noise. The target is the absolute error itself
    (regression, MAE is the primary metric).
    """
    root = np.random.SeedSequence(seed)
    rng_org, rng_fc = (np.random.default_rng(s) for s in root.spawn(2))
    orgs, log_size = _organisations(rng_org)
    n = 1800
    org_idx = rng_fc.integers(0, N_ORGANISATIONS, size=n)
    fam_idx = rng_fc.integers(0, len(CONTROL_FAMILIES), size=n)
    horizon = rng_fc.choice([7.0, 14.0, 30.0, 60.0, 90.0], size=n)
    volatility = rng_fc.beta(2.0, 3.0, size=n)
    coverage = rng_fc.beta(2.0, 2.0, size=n)
    trend = np.abs(rng_fc.normal(0.0, 1.0, size=n))
    forecast_log = rng_fc.normal(5.0, 0.8, size=n)
    time = np.sort(rng_fc.integers(0, N_PERIODS, size=n)).astype(np.int64)
    order = np.argsort(time, kind="stable")
    if signal:
        log_scale = (
            -1.2
            + 0.012 * horizon
            + 1.5 * volatility**2
            - 0.9 * coverage
            + 0.45 * trend
            + 1.2 * (horizon >= 60) * volatility
        )
        abs_error = np.exp(log_scale) * np.exp(rng_fc.normal(0.0, 0.35, size=n))
    else:
        abs_error = np.exp(rng_fc.normal(-0.6, 0.5, size=n))
    X = np.column_stack([horizon, volatility, coverage, trend, log_size[org_idx], forecast_log])[order]
    return Dataset(
        function="forecast_error",
        numeric_features=[
            "horizon_days",
            "historical_volatility",
            "evidence_coverage",
            "trend_magnitude",
            "organisation_log_size",
            "forecast_log_value",
        ],
        categorical_feature="control_family",
        categorical_values=[CONTROL_FAMILIES[i] for i in fam_idx[order]],
        X_numeric=X,
        y=abs_error[order],
        time=time[order],
        group=np.array([orgs[i] for i in org_idx])[order],
        target_name="absolute_forecast_error",
    )


GENERATORS = {
    "recurrence": generate_recurrence,
    "remediation_outcome": generate_remediation,
    "forecast_error": generate_forecast_error,
}
