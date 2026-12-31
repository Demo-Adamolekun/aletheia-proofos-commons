"""Tests for computation receipts and inter-service authentication.

Receipts: every computation response carries the Section 09 receipt
block (algorithm id/version, service version, deterministic computation
id, timestamp, input/output SHA-256 hashes over canonical JSON, and the
library versions used), and the hashes actually recompute from the
inputs and the receipt-less result.

Auth: with ADVISOR_SCIENCE_TOKEN set, /v1/ routes require the bearer
token and /health stays open; with it unset, behaviour is unchanged.
"""

from __future__ import annotations

import re

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.measurement import Observation, intervention_effect
from app.optimization import Candidate, optimize_resolution
from app.receipts import canonical_json
import hashlib

client = TestClient(app)

HEX64 = re.compile(r"^[0-9a-f]{64}$")
EFFECT_OBS = [Observation("comparison", v, {}) for v in (1.0, 2.0, 3.0)] + [
    Observation("intervention", v, {}) for v in (4.0, 5.0, 6.0)
]
EFFECT_BODY = {
    "observations": [{"group": o.group, "outcome": o.outcome, "covariates": {}} for o in EFFECT_OBS],
    "seed": 20261226,
    "bootstrap_resamples": 200,
}
OPT_CANDS = [
    Candidate("a", benefit=10.0, cost=4.0, risk=1.0, uncertainty=1.0),
    Candidate("b", benefit=8.0, cost=3.0, risk=2.0, uncertainty=0.5),
]


def _check_receipt(receipt, algorithm_id, libraries):
    assert receipt["algorithmId"] == algorithm_id
    assert receipt["algorithmVersion"] == "1.0.0"
    assert receipt["serviceVersion"] == "1.0.0"
    assert receipt["computationId"].startswith(f"{algorithm_id}:")
    assert receipt["computedAt"].endswith("+00:00")
    assert HEX64.match(receipt["inputHash"])
    assert HEX64.match(receipt["outputHash"])
    for name in libraries:
        assert receipt["libraries"][name] not in ("", "not-installed")


def test_measurement_receipt_fields_and_hashes():
    out = intervention_effect(EFFECT_OBS, bootstrap_resamples=200)
    receipt = out["receipt"]
    _check_receipt(receipt, "measurement.intervention-effect", ("numpy", "scipy", "statsmodels"))
    # The input hash recomputes from the canonical form of the inputs.
    expected_input = {
        "observations": [
            {"group": o.group, "outcome": o.outcome, "covariates": {}} for o in EFFECT_OBS
        ],
        "seed": 20261226,
        "bootstrapResamples": 200,
    }
    assert receipt["inputHash"] == hashlib.sha256(canonical_json(expected_input)).hexdigest()
    # The output hash recomputes from the result without the receipt.
    without_receipt = {k: v for k, v in out.items() if k != "receipt"}
    assert receipt["outputHash"] == hashlib.sha256(canonical_json(without_receipt)).hexdigest()


def test_measurement_receipt_deterministic_id():
    first = intervention_effect(EFFECT_OBS, bootstrap_resamples=200)
    second = intervention_effect(EFFECT_OBS, bootstrap_resamples=200)
    assert first["receipt"]["computationId"] == second["receipt"]["computationId"]
    assert first["receipt"]["inputHash"] == second["receipt"]["inputHash"]
    assert first["receipt"]["outputHash"] == second["receipt"]["outputHash"]
    changed = intervention_effect(EFFECT_OBS, seed=7, bootstrap_resamples=200)
    assert changed["receipt"]["computationId"] != first["receipt"]["computationId"]


def test_optimization_receipt_on_optimal_and_infeasible():
    out = optimize_resolution(OPT_CANDS, budget=11.0, risk_cap=5.0, uncertainty_penalty=1.0)
    _check_receipt(out["receipt"], "resolution.optimize", ("numpy", "cvxpy", "ecos"))
    infeasible = optimize_resolution(OPT_CANDS, budget=-0.0, risk_cap=5.0, uncertainty_penalty=1.0)
    # budget 0 with positive costs: solver returns a non-optimal status
    # path or an empty selection; either way the receipt must be present.
    assert "receipt" in infeasible
    _check_receipt(infeasible["receipt"], "resolution.optimize", ("numpy", "cvxpy"))


def test_receipts_present_over_http():
    res = client.post("/v1/measurement/intervention-effect", json=EFFECT_BODY)
    assert res.status_code == 200
    assert res.json()["receipt"]["algorithmId"] == "measurement.intervention-effect"
    res = client.post(
        "/v1/resolution/optimize",
        json={
            "candidates": [
                {"id": "x", "benefit": 5.0, "cost": 1.0, "risk": 1.0, "uncertainty": 0.0},
            ],
            "budget": 5.0,
            "riskCap": 5.0,
        },
    )
    assert res.status_code == 200
    assert res.json()["receipt"]["algorithmId"] == "resolution.optimize"


def test_auth_required_when_token_set(monkeypatch):
    monkeypatch.setenv("ADVISOR_SCIENCE_TOKEN", "test-token-123")
    # No header -> 401 with the typed detail shape.
    res = client.post("/v1/measurement/intervention-effect", json=EFFECT_BODY)
    assert res.status_code == 401
    assert res.json()["detail"] == "unauthorized"
    # Wrong token -> 401.
    res = client.post(
        "/v1/measurement/intervention-effect",
        json=EFFECT_BODY,
        headers={"authorization": "Bearer wrong"},
    )
    assert res.status_code == 401
    # Correct token -> the computation runs.
    res = client.post(
        "/v1/measurement/intervention-effect",
        json=EFFECT_BODY,
        headers={"authorization": "Bearer test-token-123"},
    )
    assert res.status_code == 200
    # Health stays open for readiness probes.
    res = client.get("/health")
    assert res.status_code == 200


def test_auth_absent_when_token_unset(monkeypatch):
    monkeypatch.delenv("ADVISOR_SCIENCE_TOKEN", raising=False)
    res = client.post("/v1/measurement/intervention-effect", json=EFFECT_BODY)
    assert res.status_code == 200
