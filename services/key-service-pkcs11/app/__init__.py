"""Aletheia PKCS#11 Key Service (Python / PyKCS11 implementation).

An independent second implementation of the key-service boundary defined
by the TypeScript service in src/server/crypto/key-service.ts: the same
HTTP operation surface, the same key model (Ed25519 keys identified by
``ed25519:<first 32 hex of SHA-256(raw public key)>``), and the same
refusals (no private-key export, ever). Where that service reaches the
token through the pkcs11-tool CLI provider, this one reaches it at
library level through PyKCS11.
"""

__version__ = "1.0.0"
