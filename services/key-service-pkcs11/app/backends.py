"""Signing backends behind the key-service HTTP surface.

Two backends implement the same operations, selected by the
KEY_SERVICE_BACKEND environment variable:

- ``pkcs11`` — PyKCS11 against a real PKCS#11 token (SoftHSMv2 in the
  demonstration environment; a hardware HSM in a production deployment).
  Keys are generated on the token, marked non-extractable, and never
  leave it: this process only ever holds public keys and handles.
- ``software`` — Ed25519 keys held in process memory by the
  ``cryptography`` library. This is the demonstration fallback, the same
  role the file keystore plays for the TypeScript service: convenient,
  and NOT a token. The service reports which backend it is running in
  /health, so the two are never confused.

Key-type decision (see README.md "Key type"): the Proof Spine uses
Ed25519, and Ed25519 is what both backends use. SoftHSMv2 supports
Ed25519 through CKM_EC_EDWARDS_KEY_PAIR_GEN / CKM_EDDSA — the same
mechanisms the TypeScript CLI provider already exercises against
SoftHSM2 in this repository (src/server/crypto/pkcs11-cli-provider.ts,
``EC:edwards25519`` key pairs, single-shot C_Sign with CKM_EDDSA).
No algorithm is silently substituted: a token without CKM_EDDSA makes
this service fail to generate keys, loudly.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass


def key_id_for(raw_public_key: bytes) -> str:
    """keyId exactly as src/server/crypto/keystore.ts keyIdFor()."""
    return "ed25519:" + hashlib.sha256(raw_public_key).hexdigest()[:32]


def fingerprint_for(raw_public_key: bytes) -> str:
    return hashlib.sha256(raw_public_key).hexdigest()


@dataclass
class BackendKey:
    label: str
    token_id: str  # hex CKA_ID on a token; internal id for the software backend
    raw_public_key: bytes

    @property
    def key_id(self) -> str:
        return key_id_for(self.raw_public_key)


class SigningBackend:
    """The operation surface both backends provide."""

    name: str = "abstract"

    def generate_key(self, label: str) -> BackendKey:
        raise NotImplementedError

    def find_key(self, label: str) -> BackendKey | None:
        raise NotImplementedError

    def sign(self, key: BackendKey, message: bytes) -> bytes:
        raise NotImplementedError

    def verify(self, key: BackendKey, message: bytes, signature: bytes) -> bool:
        raise NotImplementedError


# --------------------------------------------------------------------------
# Software backend (demonstration fallback; keys in process memory)
# --------------------------------------------------------------------------


class SoftwareBackend(SigningBackend):
    name = "software"

    def __init__(self) -> None:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

        self._generate = Ed25519PrivateKey.generate
        self._keys: dict[str, object] = {}  # label -> Ed25519PrivateKey
        self._ids: dict[str, str] = {}

    def generate_key(self, label: str) -> BackendKey:
        if label in self._keys:
            raise ValueError(f"key label already exists: {label}")
        private = self._generate()
        self._keys[label] = private
        self._ids[label] = secrets.token_hex(4)
        return self._describe(label)

    def find_key(self, label: str) -> BackendKey | None:
        if label not in self._keys:
            return None
        return self._describe(label)

    def _describe(self, label: str) -> BackendKey:
        from cryptography.hazmat.primitives import serialization

        raw = self._keys[label].public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw
        )
        return BackendKey(label=label, token_id=self._ids[label], raw_public_key=raw)

    def sign(self, key: BackendKey, message: bytes) -> bytes:
        return self._keys[key.label].sign(message)

    def verify(self, key: BackendKey, message: bytes, signature: bytes) -> bool:
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

        try:
            Ed25519PublicKey.from_public_bytes(key.raw_public_key).verify(signature, message)
            return True
        except InvalidSignature:
            return False


# --------------------------------------------------------------------------
# PKCS#11 backend (PyKCS11, library level)
# --------------------------------------------------------------------------

# PKCS#11 v3.0 constants. PyKCS11 >= 1.5 names them; the numeric fallbacks
# keep older PyKCS11 builds usable without changing the wire behaviour.
_ED25519_OID_DER = bytes.fromhex("06032b6570")  # OID 1.3.101.112, DER-encoded


def _const(module, name: str, fallback: int) -> int:
    return int(getattr(module, name, fallback))


class TokenCapabilityError(RuntimeError):
    """Typed failure: the token cannot do Ed25519. Fail closed.

    EdDSA support is a build property of the specific SoftHSM build
    (--enable-eddsa against Botan/OpenSSL), not a property of PKCS#11
    tokens in general, so the backend probes for it at startup instead
    of assuming it (research note: CKM_EDDSA / CKM_EC_EDWARDS_KEY_PAIR_GEN
    / CKK_EC_EDWARDS, curve OID 1.3.101.112, PKCS#11 v3.0).
    """

    code = "TOKEN_ED25519_UNSUPPORTED"


class Pkcs11Backend(SigningBackend):
    name = "pkcs11-softhsm"

    def __init__(self, library_path: str, pin: str, token_label: str | None = None,
                 slot: int | None = None) -> None:
        import threading

        import PyKCS11

        # One RW session, guarded by a lock: PyKCS11 sessions are not
        # safe to interleave operations on from multiple threads.
        self._lock = threading.RLock()
        self._p = PyKCS11
        self.CKM_EDDSA = _const(PyKCS11, "CKM_EDDSA", 0x00001057)
        self.CKM_EC_EDWARDS_KEY_PAIR_GEN = _const(
            PyKCS11, "CKM_EC_EDWARDS_KEY_PAIR_GEN", 0x00001055)
        self.CKK_EC_EDWARDS = _const(PyKCS11, "CKK_EC_EDWARDS", 0x00000040)

        lib = PyKCS11.PyKCS11Lib()
        lib.load(library_path)  # load() also performs C_Initialize
        self._lib = lib
        chosen = None
        for candidate in lib.getSlotList(tokenPresent=True):
            if slot is not None and int(candidate) != slot:
                continue
            if token_label is not None:
                info = lib.getTokenInfo(candidate)
                if (info.label or "").strip() != token_label:
                    continue
            chosen = candidate
            break
        if chosen is None:
            raise RuntimeError(
                f"no PKCS#11 token found (label={token_label!r}, slot={slot!r}) "
                f"in library {library_path}")
        self.slot = chosen
        session = lib.openSession(
            chosen, PyKCS11.CKF_SERIAL_SESSION | PyKCS11.CKF_RW_SESSION)
        try:
            session.login(pin)
        except Exception as exc:
            # Login state is token-wide in PKCS#11: if another session of
            # this process already logged in, C_Login correctly answers
            # CKR_USER_ALREADY_LOGGED_IN and this session shares the
            # logged-in state. Anything else is a real failure.
            if "CKR_USER_ALREADY_LOGGED_IN" not in str(exc):
                raise
        self._session = session
        self.probe_result = self._capability_probe()

    def _capability_probe(self) -> dict:
        """Startup probe: mechanism list + a live generate/sign/verify.

        Fails closed with TokenCapabilityError when the token cannot do
        Ed25519 — a deployment must never discover that at first sign.
        The probe key is generated under a reserved label and destroyed
        before the probe returns.
        """
        p = self._p
        try:
            listed = self._lib.getMechanismList(self.slot)
        except Exception as exc:
            raise TokenCapabilityError(f"C_GetMechanismList failed: {exc}") from exc
        # PyKCS11 builds differ: some return mechanism names, some the
        # numeric constants. Accept either representation.
        names = {str(m) for m in listed}
        values = set()
        for m in listed:
            try:
                values.add(int(m))  # type: ignore[arg-type]
            except (TypeError, ValueError):
                pass
        missing = [name for name, value in (
            ("CKM_EDDSA", self.CKM_EDDSA),
            ("CKM_EC_EDWARDS_KEY_PAIR_GEN", self.CKM_EC_EDWARDS_KEY_PAIR_GEN),
        ) if name not in names and value not in values]
        if missing:
            raise TokenCapabilityError(
                "token does not advertise " + ", ".join(missing) +
                "; Ed25519 (EdDSA) support is a build property of the token "
                "(SoftHSMv2: built --enable-eddsa) and this service does not "
                "substitute another algorithm")
        probe_label = "__capability_probe__"
        self._destroy_label(probe_label)
        try:
            key = self.generate_key(probe_label)
            message = b"aletheia key-service capability probe"
            signature = self.sign(key, message)
            if not self.verify(key, message, signature):
                raise TokenCapabilityError("capability probe: token verify failed")
            if self.verify(key, message + b"!", signature):
                raise TokenCapabilityError(
                    "capability probe: token accepted a tampered message")
        except TokenCapabilityError:
            raise
        except Exception as exc:
            raise TokenCapabilityError(
                f"capability probe generate/sign/verify failed: {exc}") from exc
        finally:
            self._destroy_label(probe_label)
        return {"mechanisms": ["CKM_EDDSA", "CKM_EC_EDWARDS_KEY_PAIR_GEN"],
                "selfTest": "generate/sign/verify passed"}

    def _destroy_label(self, label: str) -> None:
        with self._lock:
            for object_class in (self._p.CKO_PUBLIC_KEY, self._p.CKO_PRIVATE_KEY):
                for obj in self._find_objects(label, object_class):
                    self._session.destroyObject(obj)

    # -- object helpers ----------------------------------------------------

    def _find_objects(self, label: str, object_class: int) -> list:
        p = self._p
        template = [
            (p.CKA_CLASS, object_class),
            (p.CKA_LABEL, label),
        ]
        return self._session.findObjects(template)

    def _public_key_raw(self, label: str) -> bytes | None:
        p = self._p
        objects = self._find_objects(label, p.CKO_PUBLIC_KEY)
        if not objects:
            return None
        values = self._session.getAttributeValue(objects[0], [p.CKA_EC_POINT, p.CKA_ID])
        point = bytes(values[0])
        # EC_POINT for an Edwards key is a DER OCTET STRING 04 20 <32 raw
        # bytes> — the same encoding pkcs11-cli-provider.ts unwraps.
        if len(point) == 34 and point[0] == 0x04 and point[1] == 0x20:
            point = point[2:]
        if len(point) != 32:
            raise RuntimeError(
                f"unexpected CKA_EC_POINT length {len(point)} for label {label}")
        token_id = bytes(values[1]).hex()
        self._last_token_id = token_id
        return point

    # -- operations --------------------------------------------------------

    def generate_key(self, label: str) -> BackendKey:
        with self._lock:
            return self._generate_key(label)

    def _generate_key(self, label: str) -> BackendKey:
        p = self._p
        if self.find_key(label) is not None:
            raise ValueError(f"key label already exists on token: {label}")
        token_id = secrets.token_hex(4)
        id_bytes = list(bytes.fromhex(token_id))
        # SoftHSMv2 accepts the RFC 8410 OID form of CKA_EC_PARAMS for
        # Edwards keys; some tokens want the curve name as a string. Try
        # the standard form first, then the name form — and fail loudly
        # if the token accepts neither (no silent algorithm fallback).
        last_error: Exception | None = None
        for ec_params in (_ED25519_OID_DER, b"edwards25519"):
            public_template = [
                (p.CKA_CLASS, p.CKO_PUBLIC_KEY),
                (p.CKA_KEY_TYPE, self.CKK_EC_EDWARDS),
                (p.CKA_TOKEN, True),
                (p.CKA_PRIVATE, False),
                (p.CKA_VERIFY, True),
                (p.CKA_EC_PARAMS, list(ec_params)),
                (p.CKA_LABEL, label),
                (p.CKA_ID, id_bytes),
            ]
            private_template = [
                (p.CKA_CLASS, p.CKO_PRIVATE_KEY),
                (p.CKA_KEY_TYPE, self.CKK_EC_EDWARDS),
                (p.CKA_TOKEN, True),
                (p.CKA_PRIVATE, True),
                (p.CKA_SIGN, True),
                (p.CKA_SENSITIVE, True),
                (p.CKA_EXTRACTABLE, False),
                (p.CKA_LABEL, label),
                (p.CKA_ID, id_bytes),
            ]
            try:
                self._session.generateKeyPair(
                    public_template, private_template,
                    p.Mechanism(self.CKM_EC_EDWARDS_KEY_PAIR_GEN, None))
                break
            except Exception as exc:  # PyKCS11Error and friends
                last_error = exc
                if self.find_key(label) is not None:
                    break  # a partial attempt still produced the key
        else:
            raise RuntimeError(
                f"token refused Ed25519 key generation (CKM_EC_EDWARDS_KEY_PAIR_GEN) "
                f"for label {label}: {last_error}")
        found = self.find_key(label)
        if found is None:
            raise RuntimeError(f"generated key not found on token afterwards: {label}")
        return found

    def find_key(self, label: str) -> BackendKey | None:
        with self._lock:
            return self._find_key(label)

    def _find_key(self, label: str) -> BackendKey | None:
        raw = self._public_key_raw(label)
        if raw is None:
            return None
        return BackendKey(label=label, token_id=self._last_token_id, raw_public_key=raw)

    def sign(self, key: BackendKey, message: bytes) -> bytes:
        with self._lock:
            return self._sign(key, message)

    def _sign(self, key: BackendKey, message: bytes) -> bytes:
        p = self._p
        objects = self._find_objects(key.label, p.CKO_PRIVATE_KEY)
        if not objects:
            raise RuntimeError(f"private key object not found on token: {key.label}")
        # CKM_EDDSA with no parameters is pure Ed25519 (RFC 8032): a
        # single-shot mechanism over the whole message — the same call
        # the TypeScript provider's sign helper makes.
        signature = self._session.sign(objects[0], bytes(message), p.Mechanism(self.CKM_EDDSA, None))
        result = bytes(signature)
        if len(result) != 64:
            raise RuntimeError(f"CKM_EDDSA signature has unexpected length {len(result)}")
        return result

    def verify(self, key: BackendKey, message: bytes, signature: bytes) -> bool:
        with self._lock:
            return self._verify(key, message, signature)

    def _verify(self, key: BackendKey, message: bytes, signature: bytes) -> bool:
        p = self._p
        objects = self._find_objects(key.label, p.CKO_PUBLIC_KEY)
        if not objects:
            raise RuntimeError(f"public key object not found on token: {key.label}")
        try:
            return bool(self._session.verify(
                objects[0], bytes(message), bytes(signature), p.Mechanism(self.CKM_EDDSA, None)))
        except Exception:
            return False
