"""Round trip against a real SoftHSMv2 token through PyKCS11.

Runs only when PKCS11_ROUNDTRIP=1 and the token environment is present
(KEY_SERVICE_PIN; KEY_SERVICE_LIBRARY / KEY_SERVICE_TOKEN_LABEL with the
compose defaults). In the demonstration container the entrypoint has
already initialised the token, so:

    docker run --rm -e PKCS11_ROUNDTRIP=1 aletheia-key-service-pkcs11 \
        python -m pytest -q tests/test_pkcs11_roundtrip.py

The test generates a fresh key ON THE TOKEN, signs through CKM_EDDSA,
verifies on the token, cross-verifies the signature with an independent
Ed25519 implementation (the ``cryptography`` library, off-token), and
requires verification to fail for a tampered payload.
"""

import os

import pytest

pytestmark = pytest.mark.skipif(
    os.environ.get("PKCS11_ROUNDTRIP") != "1",
    reason="set PKCS11_ROUNDTRIP=1 with a live SoftHSM token (see README) to run",
)


@pytest.fixture(scope="module")
def backend():
    from app.backends import Pkcs11Backend

    return Pkcs11Backend(
        library_path=os.environ.get(
            "KEY_SERVICE_LIBRARY", "/usr/lib/softhsm/libsofthsm2.so"),
        pin=os.environ["KEY_SERVICE_PIN"],
        token_label=os.environ.get("KEY_SERVICE_TOKEN_LABEL", "demo-key-token"),
    )


def test_generate_sign_verify_round_trip_on_token(backend):
    import uuid

    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    label = f"roundtrip-{uuid.uuid4().hex[:8]}"
    key = backend.generate_key(label)
    assert key.key_id.startswith("ed25519:")
    assert len(key.raw_public_key) == 32

    message = b"aletheia pkcs11 round trip: matter-event payload"
    signature = backend.sign(key, message)
    assert len(signature) == 64

    # Verified on the token, through the PKCS#11 boundary.
    assert backend.verify(key, message, signature) is True
    # Verified off the token by an independent Ed25519 implementation:
    # the signature the token produced is a real RFC 8032 signature over
    # the message under the public key the token reports.
    Ed25519PublicKey.from_public_bytes(key.raw_public_key).verify(signature, message)
    # Tampered payload must not verify.
    assert backend.verify(key, message + b"!", signature) is False


def test_http_round_trip_on_token():
    """The full HTTP surface against the token-backed service process."""
    os.environ.setdefault("KEY_SERVICE_BACKEND", "pkcs11")
    if os.environ.get("KEY_SERVICE_BACKEND") != "pkcs11":
        pytest.skip("HTTP round trip needs KEY_SERVICE_BACKEND=pkcs11")
    import base64

    from fastapi.testclient import TestClient

    from app import main as main_module

    auth = {"Authorization": f"Bearer {main_module.AUTH_TOKEN}"}
    client = TestClient(main_module.app)
    health = client.get("/health").json()
    assert health["backend"] == "pkcs11-softhsm"
    key_id = health["keyId"]
    message = base64.urlsafe_b64encode(b"http round trip").rstrip(b"=").decode()
    signed = client.post("/sign", headers=auth,
                         json={"keyId": key_id, "messageB64u": message})
    assert signed.status_code == 200, signed.text
    verified = client.post("/verify", headers=auth, json={
        "keyId": key_id, "messageB64u": message,
        "signatureB64u": signed.json()["signatureB64u"]})
    assert verified.json()["valid"] is True
