"""Canonical JSON for the revocation-list signature.

Mirrors core/canonical.js as used by src/server/crypto/signing.ts: the
signing input is UTF-8("aletheia-proofos/v1/signature\\n") followed by the
canonical form of {alg, keyId, payload, signedAt}. The Aletheia data model
restricts values to null, booleans, strings, safe integers, arrays and
plain objects, so sorted-key JSON with no insignificant whitespace is
byte-identical to the JCS form for every value this service signs.
"""

from __future__ import annotations

import json


def canonicalize(value: object) -> str:
    if isinstance(value, float):
        raise ValueError("canonical form rejects non-integer numbers")
    if isinstance(value, dict):
        items = sorted(value.items(), key=lambda kv: kv[0])
        return "{" + ",".join(
            json.dumps(k, ensure_ascii=False) + ":" + canonicalize(v) for k, v in items
        ) + "}"
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonicalize(v) for v in value) + "]"
    return json.dumps(value, ensure_ascii=False)


SIGNATURE_DOMAIN = "aletheia-proofos/v1/signature\n"


def signing_input(payload: object, alg: str, key_id: str, signed_at: str) -> bytes:
    body = {"alg": alg, "keyId": key_id, "payload": payload, "signedAt": signed_at}
    return (SIGNATURE_DOMAIN + canonicalize(body)).encode("utf-8")
