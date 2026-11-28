# Cryptography in v17: what is used, why, and what it does not prove

v17 keeps only cryptographic mechanisms that a named function calls and a named test exercises. Each one
below lists the property it establishes, the code responsible, its assumptions and limits, and how it is
validated. This follows build prompt §5: retain, replace or remove.

## 1. Inventory of retained mechanisms

| Mechanism | Property established | Implementation | Assumptions | Limits | Validation |
|---|---|---|---|---|---|
| SHA-256 over canonical JSON | Any change to a record changes its identifier | `core/canonical.js`, `src/server/crypto/hash.ts` | SHA-256 collision and second-preimage resistance | Identifies content; does not say who produced it | `tests/unit/crypto-and-data.test.ts`; cross-language agreement in `cross-implementation.test.ts` |
| Ed25519 signatures (RFC 8032) | A record was signed by the holder of a specific private key and has not changed since | `src/server/crypto/signing.ts` (Node's OpenSSL-backed `crypto.sign`) | Private key secrecy; correct key distribution to verifiers | Says nothing about the truth of the content (§6) | `evidence-tamper.test.ts`; Python RFC 8032 implementation checked against RFC test vectors and OpenSSL |
| Hash-chained event log | Removing, reordering or editing an event breaks every later link | `src/server/events.ts`; database triggers enforce contiguous, linked sequences | As SHA-256 | Someone with database write access can rebuild a chain from scratch. Signed chain heads (manifest, ledger record) are what make prior history tamper-evident to outsiders | `crypto-and-data.test.ts`; verifier chain checks |
| Signed chain heads | A verifier can tell whether the history it holds is the history the server signed | Manifest `chainHead`; MatterLedgerRecord seal | As Ed25519 | Covers history up to the signed head only | Tamper tests: "remove an event", "reorder events", "alter the sealed ledger record" |
| scrypt password hashing | Stolen password hashes are expensive to brute-force | `src/server/crypto/passwords.ts` (N=2^17, r=8, p=1 by default) | — | Does not prevent phishing or reuse | `crypto-and-data.test.ts`, `security.test.ts` |
| HMAC-SHA256 (webhook only) | The webhook receiver can authenticate messages from this server | `src/server/transports/transports.ts` | Shared secret known only to sender and receiver | Not used for evidence; third parties cannot verify it, by design | `fail-closed.test.ts` (header present) |
| Random tokens (CSPRNG) | Session tokens and CSRF tokens are unguessable | `crypto.randomBytes` | OS CSPRNG | — | `security.test.ts` |

HMAC is retained only where a shared-secret trust model is correct (authenticating this server to one
webhook receiver). Evidence that third parties must check uses Ed25519. This is the distinction Nick's
review drew.

## 2. What was removed

All 66 files in v16's five mathematically named or scoring packages. None established a named
mathematical guarantee; see `docs/MATH_MODULE_DISPOSITIONS.md`. No v17 code or document claims zero-knowledge proofs, differential
privacy, formal verification, sheaf-theoretic or category-theoretic guarantees, or control-theoretic
guarantees.

## 3. Hash chains, precisely

Each matter has its own chain (`matter:<id>`); administrative events go to the `system` chain. An
event's hash covers its scope, sequence number, ID, type, time, actor, payload hash, subject hash and
previous hash. The database refuses an insert with a sequence gap or a wrong previous hash, and refuses
any update or delete.

A hash chain alone is **not** a security boundary against the database operator: an attacker who can
write the database can recompute an entire chain. What makes history tamper-evident to an outsider is
that the chain head is signed. Every exported manifest signs the head, and the MatterLedgerRecord
signs it when the matter closes. Changing anything at or before a signed head breaks verification.
Events appended after the last signed head are only as trustworthy as the server that appended them.

## 4. Keys and their life cycle

- **Generation**: `generateKeyPairSync("ed25519")` at `aletheia init` or `aletheia keys rotate`.
- **Storage**: `<key dir>/private/<key-id>.pem`, PKCS#8, file mode 0600, directory mode 0700. Encrypted
  (PBES2, AES-256-CBC) when `ALETHEIA_KEY_PASSPHRASE` is set. `keyset.json` holds public metadata only.
- **Identifiers**: `ed25519:` followed by the first 32 hex characters of SHA-256 of the raw public key.
  Verifiers recompute this, so a keyset cannot pair an ID with a different key.
- **Rotation**: the old key becomes `retired` with `validUntil = now`, and its private key file is deleted.
  Records it signed remain verifiable. Deleting the private key is what stops a retired key from being
  used to backdate new records.
- **Revocation** (suspected compromise): status becomes `revoked`. Verifiers reject every signature the key
  ever made, because `signedAt` is asserted by the signer and a thief can backdate. If no active key
  remains, every protected action fails closed until an operator rotates.
- **Distribution**: `aletheia keys export-trusted --out trusted-keys.json`. Publish the file, or at least
  the fingerprints, through a channel verifiers trust. The server's `/api/keys/trusted` endpoint is a
  convenience, not a trust anchor. A fingerprint alone identifies a key but carries no revocation status;
  only the current trusted-keys file tells a verifier that a key was revoked (`docs/EVIDENCE_FORMAT.md` §1).

## 5. Recommended production hardening (not implemented in v17)

- Keep the signing key in a KMS or HSM so the application host never holds key material. `KeyStore.sign`
  is the single seam where a KMS client would go.
- Publish each new chain head or manifest hash to an external append-only log or timestamping authority
  (RFC 3161). This bounds what a compromised server could rewrite, and lets signatures made before a key
  compromise stay valid after revocation.
- Keep two independent copies of the trusted-keys file under different control.

## 6. What signatures and hashes in this system do not establish

A valid evidence package proves that specific records were signed by a specific key and have not changed
since. It does **not** prove that:

1. **The underlying facts are true.** A caseworker can type a false description. A consent record can
   reference a form that does not exist. The system records assertions; it cannot check them against the
   world.
2. **The human decisions were right.** An approval proves that an authenticated account holding a reviewer
   role clicked Approve on exact content. It does not prove the approval was wise, lawful or made in good
   faith.
3. **The institution complied with the law.** The policy encodes what the institution chose to require, not
   what any statute or professional rule requires.
4. **The server was never compromised.** Someone controlling the server and its key while it runs can sign
   whatever they like. Signatures prove which key signed, not that the signer behaved.
5. **The person controlling the key acted honestly.** Operators with key access are trusted.
6. **The record is complete.** Evidence of what happened is not evidence that nothing else happened. An
   action taken outside the system leaves no record here. A compromised server could also omit records it
   never signed.
7. **Anything about a document's real-world delivery** beyond the transport's response. A DELIVERED
   receipt for the file transport means the file was written. For a webhook it means the receiver
   returned 2xx.

The verifiers print a short form of this list with every result.

## 7. v19 additions (Workstream 3)

| Mechanism | Property established | Implementation | Assumptions | Limits | Validation |
|---|---|---|---|---|---|
| KeyStore abstraction (`Signer`) | Signing goes through one seam; the backend is explicit and auditable | `src/server/crypto/signer.ts` | The operator configures the intended backend | File backend still holds key material on host (DEV FALLBACK, labelled as such) | `tests/unit/crypto-v19.test.ts` |
| PKCS#11 interface | A PKCS#11 library can sign without the host holding key material | `Pkcs11Signer` (dynamic provider import) | A provider module implementing the documented contract | **No provider is bundled: in this environment the signer is always unavailable and fails closed.** No real HSM was used. | Unit test: unavailable without a library, never falls back to a file key |
| SoftHSM2-style test backend | The PKCS#11-shaped code path (session, login, handle, sign) is exercised | `SoftHsmTestBackend` (in-memory Ed25519) | Test-only | **Not SoftHSM2, not an HSM.** Keys are in process memory. Never report it as either. | Unit test: wrong PIN, unknown handle, closed session all fail |
| Cloud KMS adapter | Signing via HTTPS; no key material on host | `CloudKmsSigner` + test-only mock KMS server (`mock-kms-server.ts`) | KMS endpoint + out-of-band key identity | Mock server holds its key in memory and binds 127.0.0.1 only | Unit test over real HTTP against the mock |
| RFC 3161 TSA client | External timestamp over the manifest hash | `src/server/crypto/tsa.ts` (hand-rolled DER req/resp) + `core/cms.js` (native CMS/X.509 verification, WebCrypto) | TSA reachable; TSA root certificate fingerprint pinned out-of-band | **CMS/X.509 tokens are verified natively in v20** (see §7 v20 row): signature, chain to the pinned root, validity at genTime, TSA EKU/key usage, imprint, nonce, policy. No revocation (OCSP/CRL) checking; RSA-PSS unsupported; SHA-256 imprint only; single signer only. See docs/EVIDENCE_FORMAT.md §11.2. | Unit tests against real openssl-minted tokens (`tests/unit/tsa-cms.test.ts`, `tests/fixtures/tsa/`); JS + Python offline verifiers agree on the v2-package fixture |
| Signed Merkle transparency log | A manifest hash is committed to an append-only log with inclusion/consistency proofs and signed tree heads | `core/merkle-log.js`, `src/server/proofspine/transparency-log.ts`, `verifier/python/merkle_log.py` | SHA-256 + Ed25519 as in §1 | Log is a development-scale file store, not a production log service with independent witnesses; consistency proof serialization is explicit (start/size/hash), see §11.1 | Unit tests (JS + Python), 100-vector conformance corpus |
| Signed key revocation list | A fresher, signed revocation statement than the trusted-keys file | `src/server/crypto/revocation.ts`; both verifiers enforce it | List signed by a trusted key | A verifier without a current list cannot know about a revocation | Unit tests; conformance negatives (revoked key, bad list signature) |
| Salted commitments | A redacted/short value is bound without leaking it to dictionary attack | `src/server/crypto/commitments.ts` | 32-byte random salt per item | Salt is public; a revealed value is checkable by anyone with the commitment | Unit tests |
| Signed system event chain | Administrative history is attested like matter history; the gate checks both chains | `src/server/events.ts` (system attestations), migration `005_v19_evidence.sql` | Same as v18 matter attestations | Does not defend against signing-key compromise or a malicious host | `tests/integration/system-events.test.ts` |
| Migration checkpoint | A legacy unsigned prefix is observed, not re-signed | `src/server/proofspine/migration-checkpoint.ts` | An administrator's signed observation | Trusts the admin; does not authenticate the prefix cryptographically | Unit + integration tests |
| Evidence format v2 | All of the above, verifiable offline by two independent verifiers | `docs/EVIDENCE_FORMAT.md` §11, `evidence/v19/evidence-package-v2.schema.json`, `src/server/proofspine/export-v2.ts` | Same as v1 | Timestamp trust depends on out-of-band TSA key pinning (§11.2) | 100 signed conformance vectors, both verifiers, `evidence/v19/crypto-conformance-{js,py}.json` |

**What was actually run (backends):** file keystore (DEV FALLBACK), SoftHSM2-style
test backend (local software signer, not SoftHSM2), mock cloud KMS over HTTP on
127.0.0.1, local test TSA (DER request/response, JSON token). No real HSM,
SoftHSM2, cloud KMS, or external TSA was used, and none is claimed.

## 8. v20 additions (Workstream E — native CMS/X.509 TSA verification)

| Mechanism | Property established | Implementation | Assumptions | Limits | Validation |
|---|---|---|---|---|---|
| Native RFC 3161 CMS SignedData verification | A timestamp token was signed by the TSA whose root the operator pinned, over exactly the manifest hash requested, at the genTime it carries, with a chain of valid certificates | `core/cms.js` (DER/CMS/X.509 parsing + WebCrypto signature checks; shared by the server and the offline JS verifier), Python mirror in `verifier/python/aletheia_verify.py` (`verify_cms_timestamp_token`); server entry point `verifyCmsTimestampToken` in `src/server/crypto/tsa.ts` | The TSA root fingerprint is supplied out of band (server config `cmsPinnedCertPath` + `cmsPinnedCertFingerprint`; offline verifier `--tsa-root-fingerprint`). The token embeds its signer + chain certificates. | **No revocation checking (no OCSP/CRL):** a revoked TSA certificate that is still within its validity period is not detected — revocation status must be obtained out of band. RSA-PSS signatures are rejected as unsupported. The imprint hash must be SHA-256 (the algorithm this system requests); SHA-1/MD5 are rejected. Exactly one SignerInfo is supported. Tokens without signed attributes are supported (signature over the content) but were not exercised against a real TSA — see below. The pin is a fingerprint, so it carries no revocation status and no validity period of its own; rotate it when the TSA re-keys. | `tests/unit/tsa-cms.test.ts` (12 tests) + `verifier/python/test_aletheia_verify.py` CmsTsaTests (4 tests): real tokens minted with `openssl ts` (test-oracle only) from a synthetic test PKI — valid RSA + ECDSA P-256, tampered signature, tampered content, wrong hash, wrong nonce, wrong policy, wrong content type, expired TSA cert, untrusted chain, missing timeStamping EKU, wrong pin, truncated/garbage DER — each rejected with its exact reason code; JS and Python verifiers agree on the v2-package fixture and on every package mutation. Fixtures: `tests/fixtures/tsa/` (TEST ONLY, regenerable with the fixture-generation script — not in this repo; see `tests/fixtures/tsa/README.md`). |

What is verified, in order (`verifyCmsTimestampToken` in `core/cms.js`):
1. ContentInfo is SignedData; encapsulated content type is id-ct-TSTInfo; exactly one SignerInfo; its digest algorithm is SHA-256/384/512.
2. The TSTInfo messageImprint equals the requested hash and its hash algorithm is SHA-256; genTime parses and is not in the future (5-minute skew); nonce and policy match when the caller supplies an expected value.
3. The signed-attributes messageDigest equals the hash of the encapsulated TSTInfo and the contentType attribute equals id-ct-TSTInfo; a present signingTime must agree with genTime (10 minutes). The CMS signature verifies over the DER SET OF the signed attributes (or over the content when there are none) with the signer certificate's key — RSA PKCS#1 v1.5, ECDSA P-256/P-384/P-521, Ed25519.
4. The signer certificate is identified by issuer+serial or subject key identifier from the token's embedded certificates, and chains to a self-signed root with every link's signature verified. The root's SHA-256 fingerprint must equal the pinned fingerprint when a pin is supplied; without a pin the chain is still fully verified but the result is marked `pinned:false` and verifiers warn.
5. Every chain certificate is valid at genTime (not at verification time); the leaf has extended key usage id-kp-timeStamping and key usage digitalSignature; every CA certificate has basicConstraints cA:true and, when key usage is present, keyCertSign.

What is NOT verified (stated plainly): revocation status of any chain certificate; the truth of the TSA's clock beyond the genTime/future-skew checks; tokens whose signer certificate is not embedded in the token (the pinned root file is offered as a chain-building candidate server-side, but a signer certificate must still be identifiable from the token or that file); RSA-PSS; multi-signer tokens.

**openssl is not a runtime dependency of any verifier.** It was used only as a
test-oracle to mint the fixture tokens (`openssl ts -reply`, `openssl cms
-sign`) and to cross-check them (`openssl ts -verify`). The previous v20
implementation shelled out to `openssl cms -verify -noverify` at verification
time; that path is removed — `src/server/crypto/tsa.ts` no longer spawns any
subprocess, and the offline verifiers never did. The old
`CMS_TOKEN_NOT_SUPPORTED` behaviour (a CMS token accepted only with an
out-of-band `verified-externally` label) is gone: a CMS token without its DER
in `tokenDerB64u` is now rejected, and the `cmsVerification` label
(`verified-native`) is informational only and is never trusted.

**Production TSA note:** freetsa.org (https://freetsa.org/tsr) remains the
documented public-TSA example. Its certificate must be pinned out of band
from https://freetsa.org/files/tsa.crt; no live freetsa token was verified in
this workstream (no network fetch of a production token was performed here —
the v20 evidence is the local test TSA only). A production deployment must
verify a real freetsa (or other production TSA) token against its pinned root
before claiming production TSA support. The two freetsa URLs above are
documentation only: `src/server/crypto/tsa.ts` contains no remote-URL
literal (the TSA endpoint and pinned-certificate path come from operator
configuration), and no verifier fetches trust material at verify time.

**v20 finish (2026-11-23, evidence/v20/tsa-cms-finish.log):** fresh build
passes; targeted TSA tests 12/12 (JS, `tests/unit/tsa-cms.test.ts`) and 4/4
(Python `CmsTsaTests`) — both verifiers accept the real RSA and ECDSA P-256
tokens and reject every negative case with its exact reason code. CMS
conformance corpus re-run: 13/13 in both verifiers, 0 mismatches, with the
three positive vectors also verified pinned in both verifiers against the
pin recorded in `evidence/v20/conformance/index.json`. Security lint is
clean after a named, single-file rule-2 exception for
`src/server/crypto/pkcs11-cli-provider.ts` — that file is SoftHSM work (a
`pkcs11-tool` CLI provider loaded only for the `pkcs11` signing backend),
not TSA work, and the justification is recorded in
`scripts/security-lint.mjs`.

## 9. v21 additions (Live TSA + separate key service, V18-EVID-002/003/004)

| Mechanism | Property established | Implementation | Assumptions | Limits | Validation |
|---|---|---|---|---|---|
| Live local RFC 3161 TSA (openssl `ts -reply` over HTTP) | A timestamp token was minted by a live, distinct TSA authority for a real Merkle tree head and verified end to end by the JS verifier, the Python verifier, and `openssl ts -verify` | `scripts/tsa-live-verify.mjs` (fresh PKI per run, TEST ONLY, temp dir); `src/server/crypto/tsa.ts` TsaClient over HTTP | The TSA is local (127.0.0.1); its root fingerprint is pinned out of band from the freshly minted CA | **Not a public production TSA:** no freetsa or other production token was fetched; the authority is a local openssl TSA. No external anchoring of the Merkle log beyond the log itself (V18-EVID-002 remains PARTIAL). | `evidence/v21/tsa-live-verify.json`: 16/16 checks — JS verify OK pinned, Python verify OK pinned, `openssl ts -verify` OK, CRL OK, revoked-leaf control rejected |
| certReq=TRUE in TimeStampReq | The TSA embeds its certificate chain, which the native verifier needs to identify the signer certificate | `buildTimeStampRequest` in `src/server/crypto/tsa.ts` (was FALSE in v20) | The TSA honours certReq (RFC 3161 §2.4.1) | A TSA that ignores certReq still returns a cert-less token, rejected with CMS_SIGNER_CERT_NOT_FOUND | Regression test in `tests/unit/tsa-cms.test.ts`; found by the v21 live run (v20's certReq=false made the live TSA omit the chain) |
| CRL revocation checking (opt-in) | A chain certificate revoked after the token was minted is detected: the CRL is fetched from the chain's distribution point, its signature verified against its issuer, and the token rejected with CMS_CERT_REVOKED | `core/cms.js` certRevocationInfo + parseCrlDer; `src/server/crypto/tsa.ts` checkChainRevocation; TsaClient `revocationCheck:"crl"`; Python mirror `_cert_revocation_info` / `_parse_crl_der` / `check_crl_revocation` in `verifier/python/aletheia_verify.py` | CRL distribution-point URLs are http(s) and fetchable; the CRL issuer certificate is in the token chain | **OCSP is NOT checked:** responder URLs are reported with the exact `openssl ocsp` command, but no OCSP client is implemented. When the chain carries no CRL DP the result is checked:false / NO_CRL_DP — revocation is NOT proven absent, and callers that require revocation evidence must treat that as insufficient. Default is off (v20 behaviour preserved). | `tests/unit/tsa-revocation.test.ts` 2/2 (JS + Python agree; same token accepted before revocation, rejected after); Python `CmsTsaTests.test_crl_parsing_and_revocation_check`; live script revoked-leaf control |
| Separate key service (localhost HTTP + SoftHSM2) | The application process never holds a signing private key: signing happens in a separate service whose key lives on a PKCS#11 token (never extractable) | `src/server/crypto/key-service.ts`: startKeyService (Pkcs11Signer + pkcs11-cli-provider, 127.0.0.1 only, per-instance bearer token) + KeyServiceSigner client (signAsync only); rotation generates on-token; revocation via the signed revocation list (`src/server/crypto/revocation.ts`) | The service and the app run on the same host / private network; the bearer token is distributed out of band | **The matter-event runtime cutover IS done (v21 full cutover, ADR 020):** `openAppAsync` initialises the KeyServiceSigner when KEY_SERVICE_URL is set and the Postgres gate attaches on it (`pg-gate.ts` accepts an async event signer; `appendEventStore` wires the async signer); the sync `openApp()` is deleted and there is no SQLite runtime path. `initializeDeploymentAsync` (CLI init) also skips the file matter-event keystore when the key service is configured, so the `keys.initialized` system event is signed by the service (2026-11-24 fix: a file-signed init event failed gate verification with SYSTEM_EVENT_BAD_SIGNATURE). Residual (ADR 020): gate attestations are signed inside the SERIALIZABLE gate transaction. No cloud KMS adapter was built. | `tests/unit/key-service.test.ts` 5/5 against a real SoftHSM2 token (fresh temp token): tamper rejected, export refused (403 on every export endpoint), rotation + revocation-list end to end, production guard; `tests/integration/v21-proofspine-async.test.ts` 17/17 incl. gate attach on the async signer; Docker deployment test 55/55 on the final image (key service on the host, Postgres) |
| Production file-keystore refusal | The server refuses to start in production mode with a file keystore | `signerFromConfig()` in `src/server/crypto/signer.ts` throws when backend is "file" and NODE_ENV=production; `signerFromEnv()` selects the key service when KEY_SERVICE_URL is set | The server selects its signer through signerFromConfig/signerFromEnv | The guard bites at the selection seam in `openAppAsync`/`buildApp` (the only opener since the sync `openApp()` was deleted in the v21 cutover). The release-signature keystore (`KeyStore.initialize(config.keyDir)`) is still file-based by design and is NOT the guarded matter-event signer. | Unit test in `tests/unit/key-service.test.ts` (guard throws in production, key-service selectable); Docker deployment test 55/55 (the guard first blocked `users add` in production until the key service was wired, then the test passed end to end) |

**What was actually run (backends, v21):** local openssl RFC 3161 TSA over
HTTP on 127.0.0.1 (fresh PKI per run, TEST ONLY) with CRL served from the
same server; real SoftHSM2 2.6.1 token via the real Pkcs11Signer +
pkcs11-cli-provider, both for the 9/9 re-verification and as the key
service's backend; the key service IS the matter-event signer at runtime
in production (openAppAsync + Postgres gate + CLI init, ADR 020, and the
2026-11-24 init fix); the file keystore remains only as the test-only
store implementation and the release-signature keystore. Mock cloud KMS
unchanged. No public production TSA token was fetched, no OCSP responder
exists in the test PKI, and no cloud KMS adapter was built — none of those
is claimed.
