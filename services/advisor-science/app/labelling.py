"""Epistemic labelling for COP records (measurement package v1).

The COP measurement package (docs/research/COP_MEASUREMENT_PACKAGE.md)
keeps four kinds of statement distinct, and this module makes the
distinction executable. Every record the measurement layer describes
carries exactly one label:

- ``observed_fact`` — a value read from a recorded artefact. Requires
  provenance naming the artefact it was read from.
- ``computational_prediction`` — a value produced by a model
  computation. Requires provenance naming the model and what it
  computed over. A prediction is not an observation, however accurate.
- ``hypothesis`` — a stated, falsifiable proposition that has not been
  evaluated. Requires the statement itself in the payload.
- ``independently_verified_event`` — an event whose record was checked
  by a verifier independent of the system that produced it. Requires
  provenance naming the verifier and the verification artefact. An
  observation relabelled as verified, without that provenance, is
  refused: the label is earned by the verification, never asserted by
  the record itself.

A label is part of a record's identity: serialisation is canonical
(sorted keys, no insignificant whitespace), a round trip preserves the
record exactly, and parsing re-validates — a record that parses but
overstates its provenance does not survive the round trip.

Standard library only, so the discipline is testable anywhere the
service's heavier scientific stack is not installed.
"""

from __future__ import annotations

import json
from dataclasses import dataclass

LABELS = (
    "observed_fact",
    "computational_prediction",
    "hypothesis",
    "independently_verified_event",
)

# Provenance fields each label must carry. The verified-event label is
# the load-bearing one: it names who checked the record and what they
# checked, so the claim can be re-examined without trusting this module.
_REQUIRED_PROVENANCE: dict[str, tuple[str, ...]] = {
    "observed_fact": ("source_artefact",),
    "computational_prediction": ("model", "computed_from"),
    "hypothesis": (),
    "independently_verified_event": ("verifier", "verification_artefact"),
}


class LabellingError(ValueError):
    """A record's label overstates, or fails to establish, its provenance."""


@dataclass(frozen=True)
class LabelledRecord:
    label: str
    subject: str
    payload: dict
    provenance: dict


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise LabellingError(message)


def _json_shaped(value: object, where: str) -> None:
    if value is None or isinstance(value, (str, bool, int, float)):
        return
    if isinstance(value, list):
        for item in value:
            _json_shaped(item, where)
        return
    if isinstance(value, dict):
        for key, item in value.items():
            _require(isinstance(key, str), f"{where}: keys must be strings")
            _json_shaped(item, where)
        return
    raise LabellingError(f"{where}: value of type {type(value).__name__} is not JSON-shaped")


def validate_record(record: dict) -> LabelledRecord:
    """Validate a plain dict as a labelled record, or refuse it."""
    _require(isinstance(record, dict), "record must be a JSON object")
    label = record.get("label")
    _require(label in LABELS, f"unknown label {label!r}; expected one of {LABELS}")
    subject = record.get("subject")
    _require(isinstance(subject, str) and subject.strip() != "", "subject must be a non-empty string")
    payload = record.get("payload")
    _require(isinstance(payload, dict), "payload must be a JSON object")
    _json_shaped(payload, "payload")
    provenance = record.get("provenance")
    _require(isinstance(provenance, dict), "provenance must be a JSON object")
    _json_shaped(provenance, "provenance")
    for field in _REQUIRED_PROVENANCE[label]:
        value = provenance.get(field)
        _require(
            isinstance(value, str) and value.strip() != "",
            f"label {label!r} requires provenance field {field!r} naming a non-empty string",
        )
    if label == "hypothesis":
        statement = payload.get("statement")
        _require(
            isinstance(statement, str) and statement.strip() != "",
            "a hypothesis record's payload must carry its falsifiable 'statement'",
        )
    return LabelledRecord(label=label, subject=subject, payload=payload, provenance=provenance)


def to_json(record: LabelledRecord) -> str:
    """Canonical serialisation: sorted keys, no insignificant whitespace."""
    return json.dumps(
        {
            "label": record.label,
            "subject": record.subject,
            "payload": record.payload,
            "provenance": record.provenance,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )


def from_json(text: str) -> LabelledRecord:
    """Parse and re-validate. A mislabelled record does not survive parsing."""
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        raise LabellingError(f"record is not valid JSON: {exc}") from exc
    return validate_record(parsed)
