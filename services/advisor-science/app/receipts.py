"""Self-describing computation receipts for science-service responses.

Every computation response carries a ``receipt`` block so that a cited
number is a reproducible record rather than a bare value (the Section 09
mathematical-engineering fields, applied to this service):

- ``algorithmId`` / ``algorithmVersion`` — which computation ran, and
  which version of it;
- ``serviceVersion`` — the deployed service build (``app.__version__``);
- ``computationId`` — a deterministic identifier derived from the input
  and output hashes: the same computation over the same inputs always
  carries the same id, and any change to input or output changes it;
- ``computedAt`` — the execution timestamp (UTC, ISO-8601). This is the
  one deliberately non-deterministic field: a receipt records an
  execution, and executions happen at a time;
- ``inputHash`` / ``outputHash`` — SHA-256 of the canonical JSON of the
  request inputs and of the result (hashed before the receipt itself is
  attached, so the output hash never covers the receipt);
- ``libraries`` — the versions of the scientific libraries the
  computation actually used, read from the installed distributions.

Canonical JSON here means: object keys sorted, no insignificant
whitespace, ASCII output, NaN/Infinity refused (inputs are validated
finite before a receipt is built). Reproduction is therefore: resend
the hashed inputs to the named algorithm version and compare the
output hash.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from importlib import metadata

from . import __version__ as SERVICE_VERSION

# Algorithm versions are per-computation constants, bumped when a
# computation's method changes in a way that can change its outputs.
ALGORITHM_VERSIONS = {
    "measurement.intervention-effect": "1.0.0",
    "resolution.optimize": "1.0.0",
    "prediction.recurrence": "1.0.0",
    "prediction.remediation-outcome": "1.0.0",
    "prediction.forecast-error": "1.0.0",
}


def canonical_json(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False).encode("utf-8")


def _sha256(value: object) -> str:
    return hashlib.sha256(canonical_json(value)).hexdigest()


def library_versions(*distributions: str) -> dict[str, str]:
    """Installed versions of the named distributions (import-name fallback)."""
    versions: dict[str, str] = {}
    for name in distributions:
        try:
            versions[name] = metadata.version(name)
        except metadata.PackageNotFoundError:
            try:
                module = __import__(name)
                versions[name] = str(getattr(module, "__version__", "unknown"))
            except ImportError:
                versions[name] = "not-installed"
    return versions


def build_receipt(*, algorithm_id: str, input_obj: object, output_obj: object, libraries: dict[str, str]) -> dict:
    """Build the receipt for one computation.

    ``output_obj`` must be the result dict BEFORE the receipt is
    attached to it; the caller attaches the returned receipt under the
    ``receipt`` key afterwards.
    """
    input_hash = _sha256(input_obj)
    output_hash = _sha256(output_obj)
    return {
        "algorithmId": algorithm_id,
        "algorithmVersion": ALGORITHM_VERSIONS[algorithm_id],
        "serviceVersion": SERVICE_VERSION,
        "computationId": f"{algorithm_id}:{input_hash[:16]}:{output_hash[:16]}",
        "computedAt": datetime.now(timezone.utc).isoformat(),
        "inputHash": input_hash,
        "outputHash": output_hash,
        "libraries": libraries,
    }
