# Aletheia PKCS#11 Key Service (Python / PyKCS11)

**Status — independent reference implementation (designation of record in
`docs/KEYS.md`, "Key-service implementations"):** a complete, tested second
implementation of the key-service boundary, retained deliberately as
independent-implementation evidence for the interface (register claim
CR-069). The TypeScript key service is the implementation of record and
the only one wired to a deployment path; this service is not deployed,
is not a fallback, and is not experimental.

A key service that holds Ed25519 signing keys behind the **PKCS#11
interface (SoftHSM in the demonstration environment; hardware HSM in
production)** and exposes the key-service operation surface over HTTP:
generate, sign, verify, list, describe, rotate, revoke. Private keys are
generated on the token, marked non-extractable, and never leave it; no
endpoint returns private key material, and `/export` refuses, always.

## Relationship to the existing key service — read this first

This platform already has a PKCS#11 key service. The production key path
in `src/server/crypto/key-service.ts` runs a key service backed by a
PKCS#11 token (SoftHSM2) through a CLI provider
(`src/server/crypto/pkcs11-cli-provider.ts`, shelling out to
`pkcs11-tool` plus a ctypes sign helper), and production deployments
refuse a file keystore without it (see the header of
`docker-compose.yml` and `deploy/demo-key-service.mjs`).

**This service is an independent second implementation of that same
boundary**, in Python, reaching the token at library level through
PyKCS11 instead of through the CLI. It mirrors the TypeScript service's
operations and key model as closely as the code shows them:

| Operation | TypeScript service | This service |
|---|---|---|
| Health | `GET /health` → `{ok, format, backend, keyId}` | same, plus `capabilityProbe` / `fallback` when applicable |
| List keys | `GET /keys` → `{keys: [KeyMetadata]}` | same |
| Describe key | `GET /keys/{keyId}` | same |
| Sign | `POST /sign {keyId, messageB64u}` → `{keyId, signatureB64u}` | same, same error codes (`UNKNOWN_KEY`, `KEY_REVOKED`, `KEY_NOT_ACTIVE`) |
| Rotate | `POST /rotate` → `{newKeyId, retiredKeyId}` | same |
| Revoke | `POST /revoke {keyId, reason}` → signed revocation list | same; the list is signed with the same envelope scheme (`signing.ts`: domain prefix + canonical `{alg, keyId, payload, signedAt}`) |
| Revocation list | `GET /revocation-list` | same |
| Export | `403 KEY_EXPORT_REFUSED`, always | same |
| Generate key | at token provisioning and inside rotation | also exposed as `POST /keys {label}` (registers a non-active key) |
| Verify | client-side, locally, in `KeyServiceSigner.verify()` | also exposed as `POST /verify {keyId, messageB64u, signatureB64u}`, verified on the token |

Key model, identical to `keystore.ts` / `revocation.ts`: Ed25519 keys;
`keyId = "ed25519:" + first 32 hex of SHA-256(raw public key)`;
`fingerprint = SHA-256(raw public key)`; metadata fields `alg`,
`publicKey` (base64url raw), `status` (`active`/`retired`/`revoked`),
`validFrom`, `validUntil`, `revokedAt`, `revocationReason`. Keys are
addressed on the token by stable `CKA_LABEL` / `CKA_ID`. Authentication
is the same per-instance bearer token, compared in constant time over
SHA-256 digests; every endpoint except `/health` requires it.

The claim this service supports is **interface correctness only**: the
PKCS#11 boundary now has two independent implementations (TypeScript/CLI
in the deployment path; Python/PyKCS11 here), and the round-trip
evidence below is this implementation's. SoftHSM is a software token —
nothing here is, or claims to be, a hardware HSM (the same demo-only
wording as `docs/KEYS.md`).

## Key type: Ed25519, no substitution

The Proof Spine uses Ed25519, and this adapter uses Ed25519.
SoftHSMv2 supports it — `CKM_EC_EDWARDS_KEY_PAIR_GEN` +
`CKM_EDDSA`, key type `CKK_EC_EDWARDS`, curve OID 1.3.101.112,
standardized in PKCS#11 v3.0 — when built `--enable-eddsa` against
Botan/OpenSSL. The strongest in-repository evidence agrees: the
TypeScript CLI provider generates `EC:edwards25519` key pairs on
SoftHSM2 and signs single-shot with `CKM_EDDSA`
(`src/server/crypto/pkcs11-cli-provider.ts`; exercised end-to-end in
v20, `evidence/v20/`). Signing is **pure Ed25519**: `CKM_EDDSA` with no
mechanism parameters and no pre-hash.

Because EdDSA support is a build property of the specific token, the
adapter **probes at startup and fails closed**: `C_GetMechanismList`
must advertise `CKM_EDDSA` and `CKM_EC_EDWARDS_KEY_PAIR_GEN`, and a
probe key must generate, sign, and verify (and reject a tampered
message) before the service serves anything. Failure raises the typed
`TokenCapabilityError` (`TOKEN_ED25519_UNSUPPORTED`). There is no
fallback algorithm.

## Backends and fallback (explicit only)

`KEY_SERVICE_BACKEND=pkcs11|software` selects the backend:

- `pkcs11` — PyKCS11 against the token named by `KEY_SERVICE_LIBRARY`,
  `KEY_SERVICE_TOKEN_LABEL`, `KEY_SERVICE_PIN` (and optionally
  `KEY_SERVICE_SLOT`). One read-write session, guarded by a lock.
- `software` — Ed25519 keys in process memory (the `cryptography`
  library). The demonstration fallback, in the same role the file
  keystore plays for the TypeScript service. **This remains the default
  when the variable is unset**; the compose file below selects
  `pkcs11` explicitly.

If the PKCS#11 backend cannot start, the service fails closed —
**unless** `KEY_SERVICE_FALLBACK=software` is also set, in which case it
starts on the software backend and `/health` carries a `fallback`
notice stating that signatures are not token-backed. The active backend
is always visible in `/health` (`backend: "pkcs11-softhsm"` or
`"software"`). There is no silent fallback.

## Token provisioning

The token is initialised at provisioning time by `softhsm2-util`
(the compose entrypoint, `entrypoint.sh`) — **never by the application
at start-up**. The application only opens a session, logs in with the
user PIN, probes capabilities, and uses keys that provisioning (or its
own generate/rotate operations) placed on the token.

## Run it (demonstration, SoftHSMv2 in the container)

```bash
docker compose -f services/key-service-pkcs11/docker-compose.pkcs11.yml up -d --build
curl -fsS http://127.0.0.1:8081/health
```

Demonstration defaults, **demo only**: user PIN `1234`, SO PIN
`12345678`, bearer token `demo-key-service-token`, token label
`demo-key-token`, key label `demo-key`. A deployment holding real data
supplies its own values from a secret store and provisions its token by
its own runbook.

Without Docker, with SoftHSMv2 and the Python dependencies installed:

```bash
softhsm2-util --init-token --slot 0 --label demo-key-token --pin 1234 --so-pin 12345678
KEY_SERVICE_BACKEND=pkcs11 KEY_SERVICE_PIN=1234 KEY_SERVICE_TOKEN=<token> \
  uvicorn app.main:app --app-dir services/key-service-pkcs11 --port 8080
```

## Verification (run record, 2026-12-26)

Both suites were run against a real SoftHSMv2 token (host SoftHSM
2.6.1, `/usr/lib/softhsm/libsofthsm2.so`, token label `demo-key-token`):

```
$ python -m pytest -q tests/test_software_backend.py
6 passed, 1 warning in 0.54s
$ PKCS11_ROUNDTRIP=1 KEY_SERVICE_BACKEND=pkcs11 python -m pytest -q tests/test_pkcs11_roundtrip.py
2 passed, 1 warning in 0.66s
```

The round-trip test generates a fresh key **on the token**, signs
through `CKM_EDDSA`, verifies on the token, cross-verifies the token's
signature off-token with the independent `cryptography` Ed25519
implementation (parity with the platform's software verification), and
requires verification of a tampered payload to fail. The HTTP test then
runs the same round trip through the service's HTTP surface.

A live instance against the token answered:

```
GET /health
{"ok":true,"format":"aletheia.key-service/v1","backend":"pkcs11-softhsm",
 "keyId":"ed25519:b8bd18be8b09c25ae9f5d5e68109665c","service":"key-service-pkcs11",
 "version":"1.0.0","capabilityProbe":{"mechanisms":["CKM_EDDSA","CKM_EC_EDWARDS_KEY_PAIR_GEN"],
 "selfTest":"generate/sign/verify passed"}}
POST /sign   -> {"keyId":"ed25519:b8bd18be8b09c25ae9f5d5e68109665c","signatureB64u":"3Ttr48pStMOVdOc059h3W4fEwgtEnnVw-HQaWEq0jLTqG9S7ZdAafecS1UFAftUM4fVfShb1yX5lXKMdvKtdDA"}
POST /verify -> {"keyId":"ed25519:b8bd18be8b09c25ae9f5d5e68109665c","valid":true}
GET /export  -> {"error":"KEY_EXPORT_REFUSED","detail":"the key service never exports private key material"}
```

**Docker leg — blocked in the build environment, evidence:** the
Docker build of this service's image could not run where this work was
done: the Docker daemon's overlay snapshotter fails every `RUN` step
(`failed to mount ... overlay ... userxattr ... invalid argument`,
reproduced with a two-line test Dockerfile), and Podman fails at
container creation (`crun: cannot open sd-bus`). The round trip above
was therefore run against the host's SoftHSMv2 — the same library,
token, and mechanisms the container would use. On a normal Docker host,
the container round trip is:

```bash
docker compose -f services/key-service-pkcs11/docker-compose.pkcs11.yml build
docker run --rm -e PKCS11_ROUNDTRIP=1 -e KEY_SERVICE_PIN=1234 \
  aletheia-key-service-pkcs11 python -m pytest -q tests/test_pkcs11_roundtrip.py
```

(the entrypoint initialises the token before the test command runs).

## Limitations

- Interface correctness only. This service does not change what the
  demonstration deployment runs: the TypeScript key service remains the
  deployment path's implementation, and wiring any caller to this
  Python service is a deployment decision (see below).
- SoftHSMv2 is a software token. It demonstrates the PKCS#11 interface;
  it is not a hardware HSM and provides no hardware key custody.
- Key metadata (status, validity, revocation entries) is held in
  process memory, as in the TypeScript service; the token holds the
  keys. A restart rediscovers the configured key label from the token
  and starts with fresh metadata.
- The revocation list is signed with the envelope scheme of
  `signing.ts`/`revocation.ts` (legacy signature domain, as
  `signRevocationList` uses); purpose-separated domains are not used
  for it, matching the reference implementation.

## Integration remainder

Wiring the demo's event-signing path through this adapter is
deployment-side and not done here: the application already reaches a
key service through `KEY_SERVICE_URL` / `KEY_SERVICE_TOKEN` /
`KEY_SERVICE_KEY_ID` (`KeyServiceSigner` in `key-service.ts`), and this
service speaks that surface, so pointing those variables at a running
instance of this service is the remaining step — together with the
async-sign refactor of the event path recorded in `docs/DECISIONS.md`
(ADR 009), which is outside this workstream.
