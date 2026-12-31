"""Computation receipts for the Advisor Science Service.

Every response of the two computations the product calls — intervention-
effect measurement and Resolution Book optimization — carries a receipt
(format ``aletheia.computation-receipt/v1``) that makes the computation a
self-describing, hash-stamped record, per the Section 09 mathematical
engineering standard. The full specification is
``docs/COMPUTATION_RECEIPTS.md``.

Four distinctions the receipt keeps explicit, because they are easy to
blur and the blurring is always in the direction of overclaiming:

- **Evidence integrity** — the hashes bind this record: the receipt hash
  covers the receipt envelope, and the input/output hashes bind the exact
  input record and the exact result the receipt was issued for. A changed
  field anywhere makes a hash not recompute.
- **Computational provenance** — the envelope states which algorithm, at
  which version, in which implementation, with which dependency
  versions, executed when. Provenance is a statement about the run, not
  about the numbers' correctness.
- **Numerical reproducibility** — re-sending the identical input record
  to an environment whose dependency versions match the receipt's must
  reproduce the same input and output hashes. The receipt records the
  seed and the dependency versions precisely so a mismatch is
  diagnosable rather than silent.
- **Scientific validity** — NOT established by the receipt. A receipt
  proves what was computed, from what inputs, by what code. Whether the
  method is the right method for the question is a scientific judgement
  recorded elsewhere; no hash can make it.

Canonical form: JSON with sorted keys, no insignificant whitespace,
UTF-8, floats in Python's shortest-round-trip form (what ``json.dumps``
emits). The envelope (everything except the result and the input record)
is deliberately float-free — strings, integers, booleans, null, arrays
and objects only — so its canonical bytes, and therefore the receipt
hash, are identical under this module and under the TypeScript client's
canonical JSON (``canonicalJson`` in ``src/server/domain/decision-
receipt.ts``). The input and output hashes cover float-bearing records;
recomputing them is a Python-side reproduction step (this module),
because float serialisation is only defined identically here.

Standard library only, so the receipt discipline is testable anywhere
the service's scientific stack is not installed (the same reason
``labelling.py`` is stdlib-only).
"""

from __future__ import annotations

import hashlib
import json
import platform
import re
import uuid
from datetime import datetime, timezone
from importlib import metadata

RECEIPT_FORMAT = "aletheia.computation-receipt/v1"

_HEX64 = re.compile(r"^[0-9a-f]{64}$")


class ReceiptError(ValueError):
    """A receipt cannot be built or does not verify."""


def canonical_json(value: object) -> str:
    """Canonical serialisation: sorted keys, no insignificant whitespace.

    ``allow_nan=False`` is fail-closed: a non-finite float anywhere in a
    hashed record refuses the receipt rather than emitting a hash over a
    non-standard token (``NaN``/``Infinity`` are not JSON).
    """
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def hash_record(value: object) -> str:
    """SHA-256 of a record's canonical form."""
    return sha256_hex(canonical_json(value))


def dependency_versions(*distributions: str) -> dict[str, str]:
    """Runtime + library versions, read from the live environment.

    Versions are reported per computation, never copied from the
    requirements file: the receipt states what actually ran.
    """
    versions = {"python": platform.python_version()}
    for dist in distributions:
        try:
            versions[dist] = metadata.version(dist)
        except metadata.PackageNotFoundError:
            versions[dist] = "unknown"
    return versions


def _assert_float_free(value: object, where: str) -> None:
    if isinstance(value, float):
        raise ReceiptError(f"{where}: the receipt envelope must be float-free (got {value!r})")
    if isinstance(value, list):
        for item in value:
            _assert_float_free(item, where)
    elif isinstance(value, dict):
        for item in value.values():
            _assert_float_free(item, where)


def _executed_at_now() -> str:
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def build_receipt(
    *,
    algorithm_id: str,
    algorithm_version: str,
    implementation_version: str,
    input_record: object,
    input_references: dict,
    result: object,
    dependencies: dict[str, str],
    parameters: dict,
    random_seed: int | None,
    numerical_tolerance: dict | None,
    uncertainty: dict[str, str] | None,
    reproduction_instructions: str,
) -> dict:
    """Build the receipt for one completed computation.

    ``input_record`` is the canonical record of what was computed over
    (the request, in the shape the endpoint defines); ``result`` is the
    exact result dict the response carries beside the receipt. Both are
    hashed, neither is embedded. The envelope fields are float-free by
    construction and the builder refuses otherwise.
    """
    receipt: dict = {
        "format": RECEIPT_FORMAT,
        "computationId": str(uuid.uuid4()),
        "algorithmId": algorithm_id,
        "algorithmVersion": algorithm_version,
        "implementationVersion": implementation_version,
        "executedAt": _executed_at_now(),
        "environment": {"runtime": "python", "runtimeVersion": platform.python_version()},
        "status": "completed",
        "inputReferences": input_references,
        "inputHash": hash_record(input_record),
        "outputHash": hash_record(result),
        "dependencies": dependencies,
        "model": None,
        "parameters": parameters,
        "randomSeed": random_seed,
        "numericalTolerance": numerical_tolerance,
        "uncertainty": uncertainty,
        "reproductionInstructions": reproduction_instructions,
    }
    _assert_float_free(receipt, "receipt envelope")
    receipt["receiptHash"] = hash_record(receipt)
    return receipt


def recompute_input_hash(input_record: object) -> str:
    """The reproduction step for inputs: rebuild the endpoint's input
    record from the original request and compare with ``inputHash``."""
    return hash_record(input_record)


def recompute_output_hash(result: object) -> str:
    """The reproduction step for outputs: hash the result dict the
    response carried (without its ``receipt`` field) and compare with
    ``outputHash``."""
    return hash_record(result)


_ENVELOPE_STRING_FIELDS = (
    "computationId",
    "algorithmId",
    "algorithmVersion",
    "implementationVersion",
    "executedAt",
    "status",
    "inputHash",
    "outputHash",
    "reproductionInstructions",
)


def verify_receipt(receipt: object) -> dict:
    """Verify a receipt's envelope: format, field shape, and the receipt
    hash recomputing over the envelope.

    This establishes evidence integrity of the receipt itself and
    nothing more: it does not recompute the input or output hashes
    (that needs the original records — the reproduction step), and it
    says nothing about scientific validity. The check list states each
    check's scope in its id, in the house style of the decision
    receipt's verifier.
    """
    checks: list[dict] = []

    def check(check_id: str, ok: bool, message: str) -> None:
        checks.append({"id": check_id, "ok": ok, "message": message})

    if not isinstance(receipt, dict):
        check("receipt.format", False, "receipt is not a JSON object")
        return {"valid": False, "checks": checks}

    format_ok = receipt.get("format") == RECEIPT_FORMAT
    check(
        "receipt.format",
        format_ok,
        f"format is {RECEIPT_FORMAT}" if format_ok else "unrecognized receipt format",
    )

    shape_ok = format_ok
    for field in _ENVELOPE_STRING_FIELDS:
        if not isinstance(receipt.get(field), str) or receipt[field] == "":
            shape_ok = False
    environment = receipt.get("environment")
    if not (
        isinstance(environment, dict)
        and isinstance(environment.get("runtime"), str)
        and isinstance(environment.get("runtimeVersion"), str)
    ):
        shape_ok = False
    for field in ("inputReferences", "dependencies", "parameters"):
        if not isinstance(receipt.get(field), dict):
            shape_ok = False
    if "model" not in receipt or receipt["model"] is not None:
        # v1 receipts are issued only for computations with no fitted
        # model artifact; a non-null model here is a format violation,
        # not a detail to wave through.
        shape_ok = False
    seed_value = receipt.get("randomSeed")
    if not (seed_value is None or (isinstance(seed_value, int) and not isinstance(seed_value, bool))):
        shape_ok = False
    for field in ("numericalTolerance", "uncertainty"):
        if not (receipt.get(field) is None or isinstance(receipt.get(field), dict)):
            shape_ok = False
    check("receipt.fields", shape_ok, "envelope fields are present and well-formed" if shape_ok else "envelope fields are missing or malformed")

    hashes_ok = all(isinstance(receipt.get(f), str) and _HEX64.match(receipt[f]) for f in ("inputHash", "outputHash", "receiptHash"))
    check("receipt.hash-format", hashes_ok, "hashes are SHA-256 hex digests" if hashes_ok else "a hash is not a SHA-256 hex digest")

    hash_ok = False
    if format_ok and hashes_ok:
        envelope = {k: v for k, v in receipt.items() if k != "receiptHash"}
        try:
            hash_ok = hash_record(envelope) == receipt["receiptHash"]
        except (ValueError, TypeError):
            hash_ok = False
    check(
        "receipt.receipt-hash",
        hash_ok,
        "receipt hash recomputes from the envelope" if hash_ok else "receipt hash does not recompute from the envelope",
    )

    return {"valid": all(c["ok"] for c in checks), "checks": checks}
