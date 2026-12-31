"""Tests for predictive modeling under the admission protocol.

Pins: (1) the generator recovers its known signal through the baseline,
(2) on the no-signal variant the endpoint must abstain to the baseline,
(3) the OpenAPI surface publishes the three prediction endpoints, and
(4) determinism — same seed, identical output.
"""

from __future__ import annotations

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.prediction import get_comparison, predict
from app.prediction_data import GENERATORS

client = TestClient(app)

RECURRENCE_ROW = {
    "prior_failure_count": 2.0,
    "windows_since_last_failure": 1.0,
    "evidence_coverage": 0.35,
    "remediation_in_prior_window": 0.0,
    "organisation_log_size": 6.1,
    "family_base_rate": 0.10,
    "period_fraction": 0.5,
    "seasonal_sin": 0.0,
    "control_family": "access_control",
}
REMEDIATION_ROW = {
    "severity": 4.0,
    "evidence_coverage": 0.4,
    "effort_log_days": 3.0,
    "prior_failure_count": 2.0,
    "implementation_window_days": 60.0,
    "organisation_log_size": 6.1,
    "intervention_type": "technical",
}
FORECAST_ROW = {
    "horizon_days": 60.0,
    "historical_volatility": 0.6,
    "evidence_coverage": 0.4,
    "trend_magnitude": 1.0,
    "organisation_log_size": 6.1,
    "forecast_log_value": 5.0,
    "control_family": "access_control",
}


def test_generator_reproducible_and_known_signal_recoverable():
    a = GENERATORS["recurrence"](123)
    b = GENERATORS["recurrence"](123)
    assert a.hash() == b.hash()
    # Known-signal check: rows with repeated recent failures under low
    # coverage recur materially more often than rows with none — the DGP's
    # headline term, visible in the raw data before any model is fit.
    hi = (a.X_numeric[:, 0] >= 2) & (a.X_numeric[:, 2] < 0.5)
    lo = a.X_numeric[:, 0] == 0
    assert hi.sum() > 20 and lo.sum() > 20
    assert a.y[hi].mean() > a.y[lo].mean() + 0.10
    # No-signal variant: the same contrast must (approximately) vanish.
    ns = GENERATORS["recurrence"](123, signal=False)
    hi_ns = (ns.X_numeric[:, 0] >= 2) & (ns.X_numeric[:, 2] < 0.5)
    lo_ns = ns.X_numeric[:, 0] == 0
    assert abs(ns.y[hi_ns].mean() - ns.y[lo_ns].mean()) < 0.12


def test_no_signal_variant_abstains_to_baseline():
    # On data with no learnable signal, no candidate may serve: the
    # endpoint must report the baseline with an abstention reason.
    out = predict("forecast_error", [FORECAST_ROW], seed=99, signal=False)
    assert out["servedBy"] == "baseline", out
    assert out["abstentionReason"]
    comp = get_comparison("forecast_error", 99, signal=False)
    assert comp["decision"]["servedBy"] == "baseline"
    assert all(not d["admitted"] for d in comp["candidateDecisions"].values())


def test_openapi_publishes_prediction_endpoints():
    spec = client.get("/openapi.json").json()
    for path in (
        "/v1/prediction/recurrence",
        "/v1/prediction/remediation-outcome",
        "/v1/prediction/forecast-error",
    ):
        assert path in spec["paths"]


def test_endpoints_serve_with_comparison_reference():
    res = client.post("/v1/prediction/recurrence", json={"inputs": [RECURRENCE_ROW]})
    assert res.status_code == 200
    body = res.json()
    assert body["servedBy"] in ("ml", "baseline")
    assert body["servingModel"]
    assert body["comparisonReference"]["datasetHash"]
    pred = body["predictions"][0]
    assert 0.0 <= pred["probability"] <= 1.0

    res = client.post("/v1/prediction/remediation-outcome", json={"inputs": [REMEDIATION_ROW]})
    assert res.status_code == 200
    assert 0.0 <= res.json()["predictions"][0]["probability"] <= 1.0

    res = client.post("/v1/prediction/forecast-error", json={"inputs": [FORECAST_ROW]})
    assert res.status_code == 200
    assert res.json()["predictions"][0]["predictedAbsoluteError"] >= 0.0


def test_prediction_deterministic_same_seed():
    first = predict("remediation_outcome", [REMEDIATION_ROW], seed=7)
    second = predict("remediation_outcome", [REMEDIATION_ROW], seed=7)
    # The computation is deterministic for a given seed: identical
    # predictions, decision, and receipt computation id (which is
    # derived from the input/output hashes). Only the receipt's
    # wall-clock timestamp may differ between the two calls.
    first_receipt = first.pop("receipt")
    second_receipt = second.pop("receipt")
    assert first == second
    assert first_receipt["computationId"] == second_receipt["computationId"]
    assert first_receipt["inputHash"] == second_receipt["inputHash"]
    assert first_receipt["outputHash"] == second_receipt["outputHash"]


def test_comparison_artifact_fields_complete():
    comp = get_comparison("forecast_error", 20261226)
    assert comp["dataset"]["hash"]
    assert comp["primaryMetric"] == "mae"
    assert "statsmodels_ols" in comp["models"]
    assert "pytorch_mlp" in comp["models"]
    assert "per-person" in comp["outOfScope"]
    assert comp["decision"]["servedBy"] in ("ml", "baseline")


def test_prediction_validation_errors():
    res = client.post("/v1/prediction/recurrence", json={"inputs": [{"prior_failure_count": 1.0}]})
    assert res.status_code == 422
    with pytest.raises(ValueError):
        predict("recurrence", [{"prior_failure_count": 1.0}])
