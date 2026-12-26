"""HTTP-surface tests against the software backend (no token needed).

These pin the operation surface — auth, sign/verify round trip, tamper
rejection, export refusal, rotate/revoke — that the PKCS#11 backend is
then exercised against a real token by test_pkcs11_roundtrip.py.
"""

import base64
import os

os.environ.setdefault("KEY_SERVICE_BACKEND", "software")
os.environ.setdefault("KEY_SERVICE_TOKEN", "test-token")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)
AUTH = {"Authorization": "Bearer test-token"}


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def test_health_is_open_and_names_the_backend():
    body = client.get("/health").json()
    assert body["ok"] is True
    assert body["format"] == "aletheia.key-service/v1"
    assert body["backend"] == "software"
    assert body["keyId"].startswith("ed25519:")


def test_auth_is_required():
    assert client.get("/keys").status_code == 401
    assert client.get("/keys", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_sign_verify_round_trip_and_tamper_rejection():
    key_id = client.get("/health").json()["keyId"]
    message = b"matter-event payload"
    signed = client.post("/sign", headers=AUTH,
                         json={"keyId": key_id, "messageB64u": b64u(message)})
    assert signed.status_code == 200
    signature = signed.json()["signatureB64u"]
    ok = client.post("/verify", headers=AUTH, json={
        "keyId": key_id, "messageB64u": b64u(message), "signatureB64u": signature})
    assert ok.json()["valid"] is True
    tampered = client.post("/verify", headers=AUTH, json={
        "keyId": key_id, "messageB64u": b64u(message + b"!"), "signatureB64u": signature})
    assert tampered.json()["valid"] is False


def test_export_is_refused():
    response = client.get("/export", headers=AUTH)
    assert response.status_code == 403
    assert response.json()["error"] == "KEY_EXPORT_REFUSED"


def test_list_and_describe_keys():
    keys = client.get("/keys", headers=AUTH).json()["keys"]
    assert len(keys) == 1
    described = client.get(f"/keys/{keys[0]['keyId']}", headers=AUTH)
    assert described.status_code == 200
    assert described.json()["alg"] == "Ed25519"
    assert client.get("/keys/ed25519:nope", headers=AUTH).status_code == 404


def test_rotate_then_revoke_retired_key():
    rotated = client.post("/rotate", headers=AUTH)
    assert rotated.status_code == 200
    retired_id = rotated.json()["retiredKeyId"]
    revoked = client.post("/revoke", headers=AUTH,
                          json={"keyId": retired_id, "reason": "test rotation drill"})
    assert revoked.status_code == 200
    listing = client.get("/revocation-list", headers=AUTH).json()
    assert listing["format"] == "aletheia.key-revocation-list/v1"
    assert [e["keyId"] for e in listing["entries"]] == [retired_id]
    # A revoked key must not sign.
    refused = client.post("/sign", headers=AUTH,
                          json={"keyId": retired_id, "messageB64u": b64u(b"x")})
    assert refused.status_code == 403
    assert refused.json()["error"] in ("KEY_REVOKED", "KEY_NOT_ACTIVE")
