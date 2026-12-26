"""HTTP surface of the PKCS#11 Key Service (Python / PyKCS11).

This is an independent second implementation of the key-service boundary
whose reference implementation is src/server/crypto/key-service.ts in
this repository. The operation surface mirrors that service:

    GET  /health           (no auth)  service status + active keyId
    GET  /keys                        list public key metadata
    GET  /keys/{keyId}                describe one key (public metadata)
    POST /sign                        {keyId, messageB64u} -> {keyId, signatureB64u}
    POST /rotate                      rotate the active key on the token
    POST /revoke                      {keyId, reason} -> signed revocation list
    GET  /revocation-list             the current signed revocation list
    ANY  /export                      403 KEY_EXPORT_REFUSED, always

Two operations the TypeScript service performs inside its client or its
operator tooling are exposed here as endpoints, with the same semantics:

    POST /keys                        generate a fresh key pair on the token
                                      (the TS service does this at token
                                      provisioning and inside /rotate)
    POST /verify                      {keyId, messageB64u, signatureB64u}
                                      -> {keyId, valid}  (the TS client
                                      verifies locally; here the token
                                      verifies, which also proves the
                                      verify path of the PKCS#11 boundary)

Everything except /health requires the per-instance bearer token
(KEY_SERVICE_TOKEN), compared in constant time over SHA-256 digests,
exactly as the TypeScript service does. No endpoint returns private key
material: on the PKCS#11 backend the private key is generated on the
token, marked non-extractable, and never leaves it.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import __version__
from .backends import BackendKey, Pkcs11Backend, SigningBackend, SoftwareBackend, fingerprint_for
from .canonical import signing_input

KEY_SERVICE_FORMAT = "aletheia.key-service/v1"
REVOCATION_LIST_FORMAT = "aletheia.key-revocation-list/v1"


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64u_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + \
        f"{datetime.now(timezone.utc).microsecond // 1000:03d}Z"


def metadata_for(key: BackendKey, valid_from: str, status: str = "active",
                 valid_until: str | None = None, revoked_at: str | None = None,
                 reason: str | None = None) -> dict:
    """KeyMetadata exactly as src/server/crypto/keystore.ts defines it."""
    return {
        "keyId": key.key_id,
        "alg": "Ed25519",
        "publicKey": b64u(key.raw_public_key),
        "fingerprint": fingerprint_for(key.raw_public_key),
        "status": status,
        "validFrom": valid_from,
        "validUntil": valid_until,
        "revokedAt": revoked_at,
        "revocationReason": reason,
    }


class KeyService:
    """State and operations, mirroring startKeyService() in key-service.ts."""

    def __init__(self, backend: SigningBackend, key_label: str, issuer: str = "aletheia-key-service"):
        self.backend = backend
        self.issuer = issuer
        self.entries: dict[str, dict] = {}  # keyId -> {metadata, key}
        first = backend.find_key(key_label) or backend.generate_key(key_label)
        self.entries[first.key_id] = {
            "metadata": metadata_for(first, now_iso()), "key": first}
        self.active_key_id = first.key_id
        self.base_label = key_label
        self.rotation_count = 0
        self.revoked_entries: list[dict] = []
        self.revocation_list: dict | None = None
        self._sign_revocation_list()

    # -- revocation list ---------------------------------------------------

    def _sign_revocation_list(self) -> dict:
        active = self.entries[self.active_key_id]
        issued_at = now_iso()
        payload = {
            "schema": REVOCATION_LIST_FORMAT,
            "format": REVOCATION_LIST_FORMAT,
            "issuer": self.issuer,
            "issuedAt": issued_at,
            "entries": self.revoked_entries,
        }
        signature = self.backend.sign(
            active["key"], signing_input(payload, "Ed25519", self.active_key_id, issued_at))
        self.revocation_list = {
            "format": REVOCATION_LIST_FORMAT,
            "issuer": self.issuer,
            "issuedAt": issued_at,
            "entries": self.revoked_entries,
            "signature": {
                "alg": "Ed25519",
                "keyId": self.active_key_id,
                "signedAt": issued_at,
                "value": b64u(signature),
            },
        }
        return self.revocation_list

    # -- operations ----------------------------------------------------------

    def generate(self, label: str) -> dict:
        key = self.backend.generate_key(label)
        entry = {"metadata": metadata_for(key, now_iso(), status="retired"), "key": key}
        # A key generated through POST /keys is registered but not active:
        # only the configured key and rotation products sign, exactly as
        # in the TS service, where only the active key signs.
        entry["metadata"]["validUntil"] = entry["metadata"]["validFrom"]
        self.entries[key.key_id] = entry
        return entry["metadata"]

    def rotate(self) -> dict:
        self.rotation_count += 1
        new_label = f"{self.base_label}-rot-{self.rotation_count}"
        new_key = self.backend.generate_key(new_label)
        retired = self.entries[self.active_key_id]
        retired_at = now_iso()
        retired["metadata"] = {**retired["metadata"], "status": "retired",
                               "validUntil": retired_at}
        self.entries[new_key.key_id] = {
            "metadata": metadata_for(new_key, retired_at), "key": new_key}
        self.active_key_id = new_key.key_id
        self._sign_revocation_list()
        return {"newKeyId": new_key.key_id, "retiredKeyId": retired["metadata"]["keyId"]}

    def revoke(self, key_id: str, reason: str) -> dict:
        entry = self.entries[key_id]
        if key_id == self.active_key_id:
            # The revocation list must be signed by a live key: rotate
            # first, then revoke the old active key (same order as TS).
            self.rotate()
        now = now_iso()
        entry["metadata"] = {**entry["metadata"], "status": "revoked",
                             "revokedAt": now, "revocationReason": reason,
                             "validUntil": now}
        self.revoked_entries = [*self.revoked_entries,
                                {"keyId": key_id, "revokedAt": now, "reason": reason}]
        listing = self._sign_revocation_list()
        return {"revokedKeyId": key_id, "activeKeyId": self.active_key_id,
                "revocationList": listing}


FALLBACK_NOTICE: str | None = None


def build_service() -> KeyService:
    """Backend selection is explicit, never silent.

    KEY_SERVICE_BACKEND=pkcs11|software chooses the backend. If the
    PKCS#11 backend cannot start (no token, wrong PIN, or the token
    fails the Ed25519 capability probe), the service FAILS CLOSED —
    unless KEY_SERVICE_FALLBACK=software is also set, in which case it
    starts on the software backend and says so in /health, so no
    deployment can claim token-backed signing it did not perform.
    """
    global FALLBACK_NOTICE
    backend_name = os.environ.get("KEY_SERVICE_BACKEND", "software")
    key_label = os.environ.get("KEY_SERVICE_KEY_LABEL", "demo-key")
    backend: SigningBackend
    if backend_name == "pkcs11":
        slot_env = os.environ.get("KEY_SERVICE_SLOT")
        try:
            backend = Pkcs11Backend(
                library_path=os.environ.get(
                    "KEY_SERVICE_LIBRARY", "/usr/lib/softhsm/libsofthsm2.so"),
                pin=os.environ["KEY_SERVICE_PIN"],
                token_label=os.environ.get("KEY_SERVICE_TOKEN_LABEL", "demo-key-token"),
                slot=int(slot_env) if slot_env else None,
            )
        except Exception as exc:
            if os.environ.get("KEY_SERVICE_FALLBACK") != "software":
                raise
            FALLBACK_NOTICE = (
                f"KEY_SERVICE_FALLBACK=software: PKCS#11 backend failed to "
                f"start ({exc}); running on the SOFTWARE backend. Signatures "
                f"from this instance are NOT token-backed.")
            backend = SoftwareBackend()
    elif backend_name == "software":
        backend = SoftwareBackend()
    else:
        raise RuntimeError(f"unknown KEY_SERVICE_BACKEND: {backend_name!r} (want pkcs11|software)")
    return KeyService(backend, key_label, os.environ.get("KEY_SERVICE_ISSUER", "aletheia-key-service"))


SERVICE = build_service()
AUTH_TOKEN = os.environ.get("KEY_SERVICE_TOKEN") or secrets.token_urlsafe(32)
_TOKEN_HASH = hashlib.sha256(AUTH_TOKEN.encode("utf-8")).digest()

app = FastAPI(
    title="Aletheia PKCS#11 Key Service",
    version=__version__,
    description=(
        "Python/PyKCS11 implementation of the Aletheia key-service boundary "
        "(reference: src/server/crypto/key-service.ts). Signs with Ed25519 "
        "keys held on a PKCS#11 token (SoftHSMv2 in the demonstration "
        "environment) or, with KEY_SERVICE_BACKEND=software, in process "
        "memory. Never exports private key material."
    ),
)


def error(status: int, code: str, detail: str | None = None) -> JSONResponse:
    body: dict = {"error": code}
    if detail is not None:
        body["detail"] = detail
    return JSONResponse(status_code=status, content=body)


def authorized(request: Request) -> bool:
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        return False
    presented = hashlib.sha256(header[len("Bearer "):].encode("utf-8")).digest()
    return hmac.compare_digest(presented, _TOKEN_HASH)


class SignIn(BaseModel):
    keyId: str
    messageB64u: str


class VerifyIn(BaseModel):
    keyId: str
    messageB64u: str
    signatureB64u: str


class GenerateIn(BaseModel):
    label: str = Field(min_length=1, max_length=200)


class RevokeIn(BaseModel):
    keyId: str
    reason: str


@app.get("/health")
def health() -> dict:
    body = {"ok": True, "format": KEY_SERVICE_FORMAT, "backend": SERVICE.backend.name,
            "keyId": SERVICE.active_key_id, "service": "key-service-pkcs11",
            "version": __version__}
    probe = getattr(SERVICE.backend, "probe_result", None)
    if probe is not None:
        body["capabilityProbe"] = probe
    if FALLBACK_NOTICE is not None:
        body["fallback"] = FALLBACK_NOTICE
    return body


@app.middleware("http")
async def auth_and_export_guard(request: Request, call_next):
    if request.url.path == "/health":
        return await call_next(request)
    if not authorized(request):
        return error(401, "UNAUTHORIZED", "missing or wrong Bearer token")
    if request.url.path == "/export" or request.url.path.startswith("/export/"):
        # There is no export operation, by design (same refusal as TS).
        return error(403, "KEY_EXPORT_REFUSED",
                     "the key service never exports private key material")
    return await call_next(request)


@app.get("/keys")
def list_keys() -> dict:
    return {"keys": [e["metadata"] for e in SERVICE.entries.values()]}


@app.post("/keys")
def generate_key(body: GenerateIn):
    try:
        return SERVICE.generate(body.label)
    except ValueError as exc:
        return error(409, "LABEL_EXISTS", str(exc))


@app.get("/keys/{key_id}")
def describe_key(key_id: str):
    entry = SERVICE.entries.get(key_id)
    if entry is None:
        return error(404, "UNKNOWN_KEY")
    return entry["metadata"]


@app.post("/sign")
def sign(body: SignIn):
    entry = SERVICE.entries.get(body.keyId)
    if entry is None:
        return error(404, "UNKNOWN_KEY")
    status = entry["metadata"]["status"]
    if status == "revoked":
        return error(403, "KEY_REVOKED", f"key {body.keyId} is revoked")
    if status != "active" or body.keyId != SERVICE.active_key_id:
        return error(403, "KEY_NOT_ACTIVE", "only the active key signs")
    signature = SERVICE.backend.sign(entry["key"], b64u_decode(body.messageB64u))
    return {"keyId": body.keyId, "signatureB64u": b64u(signature)}


@app.post("/verify")
def verify(body: VerifyIn):
    entry = SERVICE.entries.get(body.keyId)
    if entry is None:
        return error(404, "UNKNOWN_KEY")
    valid = SERVICE.backend.verify(
        entry["key"], b64u_decode(body.messageB64u), b64u_decode(body.signatureB64u))
    return {"keyId": body.keyId, "valid": valid}


@app.post("/rotate")
def rotate():
    return SERVICE.rotate()


@app.post("/revoke")
def revoke(body: RevokeIn):
    entry = SERVICE.entries.get(body.keyId)
    if entry is None:
        return error(404, "UNKNOWN_KEY")
    if entry["metadata"]["status"] == "revoked":
        return error(409, "ALREADY_REVOKED")
    return SERVICE.revoke(body.keyId, body.reason)


@app.get("/revocation-list")
def revocation_list():
    if SERVICE.revocation_list is None:
        return error(503, "NO_REVOCATION_LIST")
    return SERVICE.revocation_list
