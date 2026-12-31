"""Tests for the COP epistemic labelling discipline (measurement package v1).

Pins: (1) a labelled record survives a serialisation round trip
exactly, for each of the four labels; (2) an observation mislabelled
as an independently verified event is refused — at validation and
again at parse, so the mislabel cannot ride through a round trip;
(3) a prediction mislabelled as an observed fact is refused; and
(4) the constructs schema shipped with the package documents every
running model with the fields the package requires.

Standard library only: this suite runs wherever the service's
scientific stack is not installed.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.labelling import LABELS, LabellingError, from_json, to_json, validate_record

OBSERVATION = {
    "label": "observed_fact",
    "subject": "matter M-2026-0001 outcome recording",
    "payload": {"outcome": 1, "recorded_at": "2026-12-20T09:30:00Z"},
    "provenance": {"source_artefact": "evidence package pkg_01, matter ledger record 14"},
}

PREDICTION = {
    "label": "computational_prediction",
    "subject": "recurrence probability, org-04 / access_control / window 41",
    "payload": {"probability": 0.37},
    "provenance": {
        "model": "statsmodels_logit (recurrence baseline)",
        "computed_from": "synthetic demonstration dataset, generator 1.0.0, seed 20261226",
    },
}

HYPOTHESIS = {
    "label": "hypothesis",
    "subject": "recurrence and evidence coverage",
    "payload": {
        "statement": "Windows with evidence coverage below 0.5 show a higher next-window "
        "failure rate than windows at or above 0.5, holding prior failures constant.",
    },
    "provenance": {"authored_by": "COP measurement package v1"},
}

VERIFIED_EVENT = {
    "label": "independently_verified_event",
    "subject": "evidence package pkg_01 verification",
    "payload": {"result": "valid", "checked_records": 18},
    "provenance": {
        "verifier": "aletheia_verify.py (standalone Python verifier)",
        "verification_artefact": "verification run recorded 2026-12-26, package hash on file",
    },
}

ALL_RECORDS = [OBSERVATION, PREDICTION, HYPOTHESIS, VERIFIED_EVENT]


@pytest.mark.parametrize("record", ALL_RECORDS, ids=[r["label"] for r in ALL_RECORDS])
def test_round_trip_preserves_each_label(record):
    validated = validate_record(record)
    assert from_json(to_json(validated)) == validated


def test_canonical_serialisation_ignores_key_order():
    reordered = {
        "provenance": dict(reversed(list(OBSERVATION["provenance"].items()))),
        "payload": dict(reversed(list(OBSERVATION["payload"].items()))),
        "subject": OBSERVATION["subject"],
        "label": OBSERVATION["label"],
    }
    assert to_json(validate_record(reordered)) == to_json(validate_record(OBSERVATION))


def test_observation_mislabeled_as_verified_event_is_refused():
    mislabeled = {**OBSERVATION, "label": "independently_verified_event"}
    with pytest.raises(LabellingError):
        validate_record(mislabeled)
    # The mislabel cannot ride through a round trip either: parsing
    # re-validates, so a tampered serialisation is refused on read.
    tampered = json.loads(to_json(validate_record(OBSERVATION)))
    tampered["label"] = "independently_verified_event"
    with pytest.raises(LabellingError):
        from_json(json.dumps(tampered))


def test_verified_label_without_verifier_or_artefact_is_refused():
    for provenance in ({"verifier": "someone"}, {"verification_artefact": "somewhere"}, {}):
        record = {**VERIFIED_EVENT, "provenance": provenance}
        with pytest.raises(LabellingError):
            validate_record(record)


def test_prediction_mislabeled_as_observed_fact_is_refused():
    mislabeled = {**PREDICTION, "label": "observed_fact"}
    with pytest.raises(LabellingError):
        validate_record(mislabeled)


def test_hypothesis_without_a_statement_is_refused():
    record = {**HYPOTHESIS, "payload": {"note": "coverage probably matters"}}
    with pytest.raises(LabellingError):
        validate_record(record)


def test_unknown_label_and_non_json_payload_are_refused():
    with pytest.raises(LabellingError):
        validate_record({**OBSERVATION, "label": "fact"})
    with pytest.raises(LabellingError):
        validate_record({**OBSERVATION, "payload": {"outcome": object()}})


def test_constructs_schema_documents_each_running_model():
    constructs_path = (
        Path(__file__).resolve().parents[3] / "evidence" / "cop-constructs" / "constructs.json"
    )
    if not constructs_path.exists():
        pytest.skip("constructs schema not present (standalone service packaging)")
    package = json.loads(constructs_path.read_text(encoding="utf-8"))
    assert [entry["id"] for entry in package["labels"]] == list(LABELS)
    required = {
        "operational_definition",
        "unit_of_analysis",
        "outcome",
        "inputs",
        "missingness",
        "confounders",
        "falsifiable_hypotheses",
        "validation_status",
    }
    constructs = package["constructs"]
    assert {c["id"] for c in constructs} == {
        "intervention_effect",
        "recurrence_prediction",
        "remediation_outcome_prediction",
        "forecast_error_prediction",
    }
    for construct in constructs:
        assert required <= set(construct), construct["id"]
        assert construct["falsifiable_hypotheses"], construct["id"]
        for hypothesis in construct["falsifiable_hypotheses"]:
            assert hypothesis["statement"].strip()
            assert hypothesis["falsified_by"].strip()
