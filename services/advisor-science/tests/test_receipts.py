"""Computation receipts (docs/COMPUTATION_RECEIPTS.md).

The receipt is the Section 09 record of a computation: what ran, on
what inputs, with which dependency versions, producing a result whose
hash is bound into the receipt. These tests pin the four properties the
receipt exists for — envelope integrity, hash binding of inputs and
outputs, reproducibility of the hashes across identical calls, and
refusal (never silent acceptance) when any of it is tampered with.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.receipts import (
    RECEIPT_FORMAT,
    ReceiptError,
    build_receipt,
    recompute_input_hash,
    recompute_output_hash,
    verify_receipt,
)

client = TestClient(app)

EFFECT_REQUEST = {
    "observations": [
        {"group": "comparison", "outcome": 1.0, "covariates": {}},
        {"group": "comparison", "outcome": 2.0, "covariates": {}},
        {"group": "comparison", "outcome": 3.0, "covariates": {}},
        {"group": "intervention", "outcome": 4.0, "covariates": {}},
        {"group": "intervention", "outcome": 5.0, "covariates": {}},
        {"group": "intervention", "outcome": 6.0, "covariates": {}},
    ],
    "seed": 20261226,
    "bootstrap_resamples": 500,
}

OPTIMIZE_REQUEST = {
    "candidates": [
        {"id": "a", "benefit": 10.0, "cost": 4.0, "risk": 1.0, "uncertainty": 0.5},
        {"id": "b", "benefit": 8.0, "cost": 3.0, "risk": 6.0, "uncertainty": 0.25},
        {"id": "c", "benefit": 9.0, "cost": 5.0, "risk": 2.0, "uncertainty": 0.0, "excluded": True},
    ],
    "budget": 8.0,
    "riskCap": 5.0,
    "uncertaintyPenalty": 1.0,
}


def _effect_input_record(request: dict) -> dict:
    return {
        "observations": request["observations"],
        "seed": request["seed"],
        "bootstrapResamples": request["bootstrap_resamples"],
    }


def _optimize_input_record(request: dict) -> dict:
    return {
        "candidates": [
            {
                "id": c["id"],
                "benefit": c["benefit"],
                "cost": c["cost"],
                "risk": c["risk"],
                "uncertainty": c["uncertainty"],
                "excluded": c.get("excluded", False),
            }
            for c in request["candidates"]
        ],
        "budget": request["budget"],
        "riskCap": request["riskCap"],
        "uncertaintyPenalty": request["uncertaintyPenalty"],
    }


def _result_without_receipt(body: dict) -> dict:
    return {k: v for k, v in body.items() if k != "receipt"}


def test_measurement_response_carries_a_verifying_receipt():
    body = client.post("/v1/measurement/intervention-effect", json=EFFECT_REQUEST).json()
    receipt = body["receipt"]
    assert receipt["format"] == RECEIPT_FORMAT
    assert receipt["algorithmId"] == "aletheia.measurement.intervention-effect"
    assert receipt["status"] == "completed"
    assert receipt["randomSeed"] == EFFECT_REQUEST["seed"]
    assert receipt["parameters"] == {"seed": EFFECT_REQUEST["seed"], "bootstrapResamples": 500}
    assert receipt["inputReferences"]["observationCount"] == 6
    assert set(receipt["dependencies"]) == {"python", "numpy", "scipy", "statsmodels"}
    assert verify_receipt(receipt)["valid"] is True
    # The hashes bind the actual records, recomputed from the parsed
    # response — the JSON round trip preserves the canonical bytes.
    assert recompute_input_hash(_effect_input_record(EFFECT_REQUEST)) == receipt["inputHash"]
    assert recompute_output_hash(_result_without_receipt(body)) == receipt["outputHash"]


def test_optimization_response_carries_a_verifying_receipt():
    body = client.post("/v1/resolution/optimize", json=OPTIMIZE_REQUEST).json()
    receipt = body["receipt"]
    assert receipt["format"] == RECEIPT_FORMAT
    assert receipt["algorithmId"] == "aletheia.resolution.optimize"
    assert receipt["randomSeed"] is None  # deterministic solver: no seed exists to record
    assert receipt["parameters"] == {"solver": "ECOS_BB"}
    assert receipt["numericalTolerance"]["solver"] == "ECOS_BB"
    assert receipt["uncertainty"] is None  # no inferential interval is produced
    assert receipt["inputReferences"]["candidateIds"] == ["a", "b", "c"]
    assert receipt["inputReferences"]["excludedCandidateIds"] == ["c"]
    assert set(receipt["dependencies"]) == {"python", "numpy", "cvxpy", "ecos"}
    assert verify_receipt(receipt)["valid"] is True
    assert recompute_input_hash(_optimize_input_record(OPTIMIZE_REQUEST)) == receipt["inputHash"]
    assert recompute_output_hash(_result_without_receipt(body)) == receipt["outputHash"]


def test_receipt_hashes_reproduce_across_identical_calls():
    first = client.post("/v1/measurement/intervention-effect", json=EFFECT_REQUEST).json()["receipt"]
    second = client.post("/v1/measurement/intervention-effect", json=EFFECT_REQUEST).json()["receipt"]
    # Numerical reproducibility is a property of the input/output hashes,
    # not of the receipt's identity: ids and timestamps differ per run.
    assert first["inputHash"] == second["inputHash"]
    assert first["outputHash"] == second["outputHash"]
    assert first["computationId"] != second["computationId"]


def test_a_changed_result_no_longer_matches_the_output_hash():
    body = client.post("/v1/measurement/intervention-effect", json=EFFECT_REQUEST).json()
    tampered = _result_without_receipt(body)
    tampered["meanDifference"] = 99.0
    assert recompute_output_hash(tampered) != body["receipt"]["outputHash"]


def test_a_changed_input_no_longer_matches_the_input_hash():
    body = client.post("/v1/resolution/optimize", json=OPTIMIZE_REQUEST).json()
    record = _optimize_input_record(OPTIMIZE_REQUEST)
    record["budget"] = 800.0
    assert recompute_input_hash(record) != body["receipt"]["inputHash"]


def test_tampered_envelope_fails_verification():
    receipt = client.post("/v1/measurement/intervention-effect", json=EFFECT_REQUEST).json()["receipt"]
    for field, value in (("algorithmVersion", "9.9.9"), ("status", "failed"), ("executedAt", "1970-01-01T00:00:00.000Z")):
        forged = {**receipt, field: value}
        outcome = verify_receipt(forged)
        assert outcome["valid"] is False, field
        assert any(c["id"] == "receipt.receipt-hash" and not c["ok"] for c in outcome["checks"])


def test_malformed_receipts_fail_verification():
    assert verify_receipt(None)["valid"] is False
    assert verify_receipt({})["valid"] is False
    receipt = client.post("/v1/measurement/intervention-effect", json=EFFECT_REQUEST).json()["receipt"]
    assert verify_receipt({**receipt, "format": "aletheia.computation-receipt/v2"})["valid"] is False
    assert verify_receipt({**receipt, "model": {"name": "invented"}})["valid"] is False


def test_builder_refuses_a_float_in_the_envelope():
    with pytest.raises(ReceiptError):
        build_receipt(
            algorithm_id="aletheia.test",
            algorithm_version="1.0.0",
            implementation_version="1.1.0",
            input_record={},
            input_references={"kind": "test", "weight": 1.5},
            result={},
            dependencies={"python": "3.12.3"},
            parameters={},
            random_seed=None,
            numerical_tolerance=None,
            uncertainty=None,
            reproduction_instructions="none",
        )


def test_pinned_fixture_receipt_verifies_and_recomputes():
    # The shared fixture is one real service response, pinned so the
    # TypeScript client's suite can assert the same envelope hash from
    # the other implementation of the canonical form. Its envelope must
    # verify here, and its hashes must recompute from the known request.
    fixture_path = Path(__file__).resolve().parents[3] / "tests" / "fixtures" / "science-receipt-intervention-effect.json"
    body = json.loads(fixture_path.read_text(encoding="utf-8"))
    receipt = body["receipt"]
    assert verify_receipt(receipt)["valid"] is True
    assert recompute_input_hash(_effect_input_record(EFFECT_REQUEST)) == receipt["inputHash"]
    assert recompute_output_hash(_result_without_receipt(body)) == receipt["outputHash"]
