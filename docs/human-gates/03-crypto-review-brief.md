# Cryptographic review brief — Aletheia ProofOS Commons v22 (Tier B, human gate B3)

**Status: PENDING — HUMAN GATE NOT RUN. No separate human auth/crypto review has been performed on v22 (or on any version).**
**Date prepared:** 2026-11-27. **Prepared by:** agent (not a human reviewer).
**Code under review:** `aletheia-proofos-commons` v22.0.0, public repo `github.com/Demo-Adamolekun/aletheia-proofos-commons`, main branch.
**Overall verdict on the build:** NOT production-ready, NO-GO — see `docs/VERIFICATION.md` and `docs/LIMITATIONS.md` §1. A clean crypto review closes only this one Tier B gate; the three open Tier A items (A4, A6, A11) remain open regardless. (A18, ZAP baseline, closed 2026-11-27.)
**Predecessor:** `docs/SECURITY_REVIEW_PACK.md` §B3 (v21, also NOT RUN, no reviewer assigned). This brief supersedes it for v22.
**Scope of this brief:** cryptography only — algorithms, libraries, key lifecycle, verification paths, trust model. Authorization logic that is not cryptographic (gate checks, roles, ACLs, tenant binding) belongs to the pen-test brief (`docs/human-gates/01-pen-test-brief.md`); where the two overlap (e.g. revocation, attestation), this brief states the cryptographic question and the pen-test brief states the live-attack question.

## 1. What the reviewer does

- The reviewer is a person who was **not an author of this code**, with cryptographic competence (Ed25519, SHA-256, CMS/X.509, RFC 3161, Merkle trees, PKCS#11).
- Read the code listed in §2 against the claims in `docs/CRYPTOGRAPHY.md` and `docs/EVIDENCE_FORMAT.md`. Do not take any claim in those documents on trust — each claim names its code and its test; verify both.
- Run the independent verification demo yourself (`docs/VERIFICATION_DEMO.md` — exact commands and expected results in §5) and the verifier self-tests. Record the exact commands, versions, and outputs.
- Answer every question in §7 with a **verdict per item** (Accept / Reject / Accept with condition — state the condition). A question left unanswered leaves this gate open.
- **Synthetic data and test fixtures only.** The test PKI under `tests/fixtures/tsa/` is TEST ONLY and regenerable (see `tests/fixtures/tsa/README.md` and `docs/CRYPTOGRAPHY.md` §8). Never use a production key, and never treat a test token as production evidence.

## 2. Code and documents under review

| Area | Files |
|---|---|
| Canonical JSON + hashing | `core/canonical.js`, `src/server/crypto/hash.ts` |
| Signing (Ed25519) | `src/server/crypto/signing.ts` (Node `crypto.sign`, OpenSSL-backed), `src/server/crypto/signer.ts` (`Signer` abstraction, `signerFromConfig` / `signerFromEnv`), `src/server/crypto/key-service.ts` |
| Keystore (release signatures, file-based) | `src/server/crypto/` keystore (`KeyStore`, `keyset.json`, `<key dir>/private/<key-id>.pem`); `aletheia keys` CLI (`src/server/cli.ts`) |
| PKCS#11 / HSM | `src/server/crypto/signer.ts` (`Pkcs11Signer`, dynamic provider import), `src/server/crypto/pkcs11-cli-provider.ts` (SoftHSM work, `pkcs11-tool` CLI provider) |
| Cloud KMS adapter | `src/server/crypto/` KMS adapter + `mock-kms-server.ts` (test-only) |
| TSA / CMS | `src/server/crypto/tsa.ts` (`TsaClient`, `verifyCmsTimestampToken`, `buildTimeStampRequest`), `core/cms.js` (DER/CMS/X.509 parsing + WebCrypto verification, shared by server and JS verifier) |
| Merkle transparency log | `core/merkle-log.js`, `src/server/proofspine/transparency-log.ts`, `verifier/python/merkle_log.py` |
| Revocation | `src/server/crypto/revocation.ts`, `src/server/crypto/envelope.ts` (TOTP envelope AAD) |
| Commitments | `src/server/crypto/commitments.ts` |
| Events / attestations | `src/server/events.ts`, `src/server/events-pg.ts`, `src/server/proofspine/migration-checkpoint.ts`, `src/server/proofspine/export-v2.ts` |
| Verifiers | `verifier/aletheia-verify.mjs`, `core/verify-core.js`, `verifier/python/aletheia_verify.py` |
| Passwords / tokens | `src/server/crypto/passwords.ts` (scrypt), session/CSRF tokens (`crypto.randomBytes`) |
| Webhook auth | `src/server/transports/transports.ts` (HMAC-SHA256) |
| Gate decision (replay) | `core/gate-decision.js`, `decide()` in `verifier/python/aletheia_verify.py` |
| Specs (claims to check) | `docs/CRYPTOGRAPHY.md` §§1–9, `docs/EVIDENCE_FORMAT.md` §§1–11, `docs/THREAT_MODEL.md` (T8–T10), `docs/EVENT_ATTESTATIONS_V18.md` |

## 3. Algorithms and libraries actually used

From `docs/CRYPTOGRAPHY.md` §1 (v17 inventory) plus §§7–9 (v19–v21 additions). **Nothing else is used.** In particular: no zero-knowledge proofs, no differential privacy, no formal verification, no "trustless" operation — correctly absent, enforced by an architecture test (`docs/LIMITATIONS.md` §10). If you find any other cryptographic mechanism in the tree, list it as a finding.

| Mechanism | Property it establishes | Implementation | Library / primitive |
|---|---|---|---|
| SHA-256 over canonical JSON (RFC 8785 subset, `core/canonical.js`) | Any change to a record changes its identifier | `core/canonical.js`, `src/server/crypto/hash.ts` | SHA-256; canonical JSON rules in `docs/EVIDENCE_FORMAT.md` §2 (UTF-16 code-unit key sort, no whitespace, integers ≤ 2^53−1, lone surrogates rejected, nesting ≤ 200) |
| Ed25519 signatures (RFC 8032, pure Ed25519, no pre-hash) | A record was signed by the holder of a specific private key and has not changed since | `src/server/crypto/signing.ts` (Node `crypto.sign`, OpenSSL-backed) | Node `node:crypto` / OpenSSL; Python verifier has its own Ed25519 implementation, checked against RFC test vectors and OpenSSL |
| Hash-chained event log | Removing, reordering or editing an event breaks every later link | `src/server/events.ts`; DB triggers enforce contiguous, linked sequences | SHA-256 (same as above) |
| Signed chain heads | A verifier can tell whether the history it holds is the history the server signed | Manifest `chainHead`; MatterLedgerRecord seal | Ed25519 over the chain head |
| scrypt password hashing | Stolen password hashes are expensive to brute-force | `src/server/crypto/passwords.ts` (N=2^17, r=8, p=1 by default) | Node `node:crypto` scrypt, off the main thread with bounded concurrency |
| HMAC-SHA256 (webhook only) | The webhook receiver can authenticate messages from this server | `src/server/transports/transports.ts` | HMAC-SHA256; shared secret known only to sender and receiver; **not used for evidence** |
| Random tokens (CSPRNG) | Session tokens and CSRF tokens are unguessable | `crypto.randomBytes` | OS CSPRNG |
| Signed Merkle transparency log (RFC 9162-style) | A manifest hash is committed to an append-only log with inclusion/consistency proofs and signed tree heads | `core/merkle-log.js`, `src/server/proofspine/transparency-log.ts`, `verifier/python/merkle_log.py` | SHA-256 + Ed25519; leaf `SHA-256(0x00 \|\| leaf)`, node `SHA-256(0x01 \|\| left \|\| right)`, odd leaf promoted unchanged; empty-tree root is SHA-256 of the empty string (documented convention; RFC 9162 leaves it undefined); consistency-proof serialization is explicit `(start, size, hash)` blocks, not byte-level RFC 9162 |
| Signed key revocation list | A fresher, signed revocation statement than the trusted-keys file | `src/server/crypto/revocation.ts`; both verifiers enforce it | Ed25519 over canonical `{schema, format, issuer, issuedAt, entries}` with the v1 signature domain |
| Salted commitments | A redacted/short value is bound without leaking it to dictionary attack | `src/server/crypto/commitments.ts` | `SHA-256(salt \|\| 0x00 \|\| UTF-8(canonical(value)))`, 32-byte random salt per item, salt published with the commitment |
| RFC 3161 TSA, native CMS/X.509 verification (v20) | A timestamp token was signed by the TSA whose root the operator pinned, over exactly the manifest hash requested, at the genTime it carries, with a chain of valid certificates | `core/cms.js` (DER/CMS/X.509 parsing + WebCrypto signature checks; shared by server and offline JS verifier), Python mirror `verify_cms_timestamp_token` in `verifier/python/aletheia_verify.py`; server entry `verifyCmsTimestampToken` in `src/server/crypto/tsa.ts` | WebCrypto (JS) / stdlib (Python); **openssl is NOT a runtime dependency of any verifier** (used only as a test-oracle to mint fixtures) |
| CRL revocation checking, opt-in (v21) | A chain certificate revoked after the token was minted is detected | `core/cms.js` `certRevocationInfo` + `parseCrlDer`; `src/server/crypto/tsa.ts` `checkChainRevocation`; `TsaClient` `revocationCheck: "crl"`; Python mirror `_cert_revocation_info` / `_parse_crl_der` / `check_crl_revocation` | CRL fetched from the chain's distribution point, signature verified against its issuer; **default is off** (v20 behaviour preserved) |
| Envelope encryption (v19, partial) | Stored content sealed under a per-item DEK wrapped by a KEK | `src/server/crypto/envelope.ts` (AES-256-GCM, AAD bound to the content SHA-256; KEK from `ALETHEIA_CONTENT_KEK_BASE64` / `_FILE`; TOTP KEK separate, `ALETHEIA_TOTP_KEK_BASE64` / `_FILE`) | AES-256-GCM; **partial by design: the plaintext `contents` row is still written** alongside the envelope |
| Signed system event chain (v19) | Administrative history attested like matter history; the gate checks both chains | `src/server/events.ts` (system attestations), migration `005_v19_evidence.sql` | Ed25519 (same as matter attestations) |
| Migration checkpoint (v19) | A legacy unsigned prefix is observed, not re-signed | `src/server/proofspine/migration-checkpoint.ts` | Admin-signed envelope; `checkpointHash = SHA-256(canonical({scope, legacyHead, legacyEventCount}))` |

### 3.1 Signature format (exact)

From `docs/EVIDENCE_FORMAT.md` §4. A signed record is an envelope `{payload, signature: {alg: "Ed25519", keyId: "ed25519:<32 hex>", signedAt: "<ISO-8601 UTC ms>", value: "<base64url>"}}`. The signed message is the UTF-8 bytes of `"aletheia-proofos/v1/signature\n" + canonical({"alg", "keyId", "payload", "signedAt"})`. A signature is accepted only if: `alg` is `Ed25519`; `keyId` is in the trusted keys; that key's status is not `revoked` (revocation applies to **every** signature the key ever made, because `signedAt` can be backdated); `validFrom ≤ signedAt ≤ validUntil`; and the Ed25519 equation holds with `s < L` (non-canonical `s` rejected).

### 3.2 What CMS verification checks, in order — and what it does NOT check

From `docs/CRYPTOGRAPHY.md` §8 (`verifyCmsTimestampToken`, `core/cms.js`):
1. ContentInfo is SignedData; encapsulated content type is id-ct-TSTInfo; exactly one SignerInfo; digest algorithm SHA-256/384/512.
2. TSTInfo messageImprint equals the requested hash, hash algorithm SHA-256; genTime parses and is not in the future (5-minute skew); nonce and policy match when the caller supplies an expected value.
3. Signed-attributes messageDigest equals the hash of the encapsulated TSTInfo; contentType attribute equals id-ct-TSTInfo; a present signingTime must agree with genTime (10 minutes). CMS signature verifies over the DER SET OF the signed attributes (or over the content when there are none) with the signer certificate's key — RSA PKCS#1 v1.5, ECDSA P-256/P-384/P-521, Ed25519.
4. Signer certificate identified by issuer+serial or subject key identifier from the token's embedded certificates, chains to a self-signed root with every link's signature verified. Root SHA-256 fingerprint must equal the pinned fingerprint when a pin is supplied; without a pin the chain is still fully verified but the result is marked `pinned:false` and verifiers warn.
5. Every chain certificate valid at genTime (not at verification time); leaf has EKU id-kp-timeStamping and key usage digitalSignature; every CA certificate has basicConstraints cA:true and, when key usage is present, keyCertSign.

**NOT verified (stated plainly in the docs — confirm each in code):** revocation status of any chain certificate when CRL checking is off (the default); the truth of the TSA's clock beyond the genTime/future-skew checks; tokens whose signer certificate is not embedded in the token; RSA-PSS (rejected as unsupported); multi-signer tokens (rejected); **OCSP is NOT implemented** (responder URLs are reported with the exact `openssl ocsp` command only — no OCSP client exists); the imprint hash must be SHA-256 (SHA-1/MD5 rejected); a CMS token without its DER in `tokenDerB64u` is rejected; the `cmsVerification` label (`verified-native`) is informational only and is never trusted.

## 4. Key generation, custody, rotation, revocation — as implemented

From `docs/CRYPTOGRAPHY.md` §4 and §9, `docs/DEPLOYMENT.md` §§4/7, `docs/ARCHITECTURE.md`:

### 4.1 Two key systems — do not conflate them

| System | Keys | Custody | Production guard |
|---|---|---|---|
| **Matter-event signing keys** (event attestations, system chain) | Distinct file-based Ed25519 key in v18; **since v21 (ADR 020) the runtime signer is the separate key service** (`src/server/crypto/key-service.ts`: `Pkcs11Signer` over a PKCS#11 token, 127.0.0.1 only, per-instance bearer token). `openAppAsync` initialises the `KeyServiceSigner` when `KEY_SERVICE_URL` is set; the Postgres gate attaches on it; `initializeDeploymentAsync` (CLI init) skips the file matter-event keystore when the key service is configured. | Private key on the PKCS#11 token (SoftHSM2 or HSM), never extractable, never in app memory. The app holds only the service URL, bearer token, and public metadata. | **Production refuses a file matter-event keystore**: `signerFromConfig()` throws when backend is `"file"` and `NODE_ENV=production`. Residual: gate attestations are signed **inside** the SERIALIZABLE gate transaction (ADR 020); the key-service signer cache survives rotation until restart. |
| **Release-signature keystore** (evidence envelopes, manifest, ledger) | Ed25519 keypair, file-based **by design** | `<key dir>/private/<key-id>.pem`, PKCS#8, file mode 0600, directory mode 0700; encrypted (PBES2, AES-256-CBC) when `ALETHEIA_KEY_PASSPHRASE` is set. `keyset.json` holds public metadata only. | **NOT covered by the production guard.** The guard bites at the matter-event signer seam only. A production deployment still holds release-signing key material on the host unless the operator moves it (KMS/HSM seam: `KeyStore.sign` is the single seam where a KMS client would go — not implemented for this keystore). |

### 4.2 Lifecycle (release keystore; key service follows the same rotation/revocation semantics via the signed revocation list)

- **Generation:** `generateKeyPairSync("ed25519")` at `aletheia init` or `aletheia keys rotate`.
- **Identifiers:** `ed25519:` + first 32 hex chars of SHA-256 of the raw public key. Verifiers recompute this, so a keyset cannot pair an ID with a different key.
- **Rotation:** the old key becomes `retired` with `validUntil = now`, and its private key file is **deleted**. Records it signed remain verifiable. Deleting the private key is what stops a retired key from being used to backdate new records.
- **Revocation (suspected compromise):** status becomes `revoked`. Verifiers reject **every** signature the key ever made, because `signedAt` is asserted by the signer and a thief can backdate. If no active key remains, every protected action fails closed until an operator rotates.
- **Distribution:** `aletheia keys export-trusted --out trusted-keys.json`. Publish the file, or at least the fingerprints, through a channel verifiers trust. The server's `/api/keys/trusted` endpoint is a **convenience, not a trust anchor**. A fingerprint alone identifies a key but carries no revocation status; only the current trusted-keys file tells a verifier a key was revoked (`docs/EVIDENCE_FORMAT.md` §1).
- **Key-service authentication:** one per-instance bearer token, generated randomly when omitted, returned once at startup, never logged; the service binds `127.0.0.1` only and must never be exposed on a public interface. Every export endpoint must refuse 403.

### 4.3 Backends that were actually run — and those that were not

From `docs/CRYPTOGRAPHY.md` §§7–9 ("What was actually run"):

- **Run:** file keystore (DEV FALLBACK); SoftHSM2-style test backend (in-memory Ed25519 — **not SoftHSM2, not an HSM**; keys in process memory; never report it as either); mock cloud KMS over HTTP on 127.0.0.1 (key in memory, binds 127.0.0.1 only); local test TSA (DER request/response, JSON token); **v21: real SoftHSM2 2.6.1 token** via the real `Pkcs11Signer` + `pkcs11-cli-provider`, both for the 9/9 re-verification and as the key service's backend (5/5: tamper rejected, export refused 403, rotation + revocation-list end to end, production guard); **v21: live local RFC 3161 TSA** (openssl `ts -reply` over HTTP, fresh PKI per run, TEST ONLY) — 16/16 checks, JS + Python + `openssl ts -verify` agree, CRL OK, revoked-leaf control rejected.
- **NOT run / NOT built:** no real HSM, no real cloud KMS (adapter exists with a test-only mock server; no real KMS ever used), no public production TSA token ever fetched (freetsa.org is the documented example; its certificate must be pinned out of band from `https://freetsa.org/files/tsa.crt`; no live freetsa token was verified), no OCSP responder exists in the test PKI, no external anchoring of the Merkle log beyond the log itself.

## 5. Verification paths

### 5.1 The two independent verifiers

- **JavaScript:** `verifier/aletheia-verify.mjs` (Node, uses `core/verify-core.js`; runs in Node ≥ 22 or in a browser with WebCrypto Ed25519).
- **Python:** `verifier/python/aletheia_verify.py` (Python 3 stdlib only; its own Ed25519, canonical JSON, gate decision function and redaction scan; shares no code with the JS verifier).
- Agreement checks: `tests/integration/cross-implementation.test.ts` (900 randomized inputs, byte-for-byte agreement); `tests/integration/evidence-tamper.test.ts` (both accept authentic packages, reject 18 kinds of modification); crypto-adversarial suite `tests/adversarial/crypto-adversarial-v21.test.ts` 42/42 (content/hash/signature/timestamp flips, chain truncate/reorder/duplicate/gap, forged head with valid re-signature — all rejected).
- Verification needs **no server, no database, no network**: only the package JSON and a trusted public-keys file (`docs/EVIDENCE_FORMAT.md` §1; `docs/VERIFICATION_DEMO.md`).

### 5.2 Independent verification demo — run this yourself

From `docs/VERIFICATION_DEMO.md` (executed by the v22 validator on 2026-11-27, node 22.21.0, python3 3.12.3; all commands from the tree root). Re-run on the v22 tree and confirm you get the same results:

```sh
# 1. Valid package — JavaScript verifier (expect exit 0, valid=true, trust=trusted-keys-file,
#    14 verifiedClaims, 0 unverified, warnings [revocation, synthetic, timestamp])
node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# 2. Valid package — Python verifier (expect identical claims to (1))
python3 -I verifier/python/aletheia_verify.py tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# 3. Tamper: flip the first evaluation's recorded decision PERMIT -> DENY (writes a new file)
python3 examples/licensing-decision/tamper-evidence.py \
  tests/fixtures/tsa/v2-package-cms.json /tmp/v2-package-cms-tampered.json
# 4. Tampered package — JavaScript verifier (expect exit 1, valid=false,
#    unverified [manifest.coverage, signatures, attestation, evaluations, receipts])
node verifier/aletheia-verify.mjs /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# 5. Tampered package — Python verifier (expect identical to (4))
python3 -I verifier/python/aletheia_verify.py /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
```

Also run: `python3 -I verifier/python/test_aletheia_verify.py` (v22 validator: 15 tests OK, skipped=1). Note the `revocation` warning on the valid fixture package is **expected**: it is a v21-era export whose embedded revocation list is unbound (no `revocationListHash`); a v22 export binds the list.

### 5.3 v2 package sections (all verified offline)

From `docs/EVIDENCE_FORMAT.md` §11: a v2 package is valid only if it is a valid v1 package **and** every present v2 section verifies. Sections: `transparencyLog` (§11.1, Merkle inclusion + STH signature + consistency proofs), `timestamp` (§11.2, JSON test token or CMS token; absence must be explained by a non-empty `timestampUnavailableReason`), `revocationList` (§11.3; absence means "no list supplied" — the trusted-keys file's own revocation status still applies), `systemChain` (§11.4, same chain rules + per-event attestation envelopes, schema `aletheia.system-event-attestation/v1`), `migrationCheckpoint` (§11.5, admin-signed observation — **does not re-sign history and does not attest individual legacy events**; a checkpoint never makes a legacy matter releasable on its own), `saltedCommitments` (§11.6, structure only — the value is not in the package by design).

## 6. Trust model and its explicit assumptions / limitations

From `docs/CRYPTOGRAPHY.md` §6 and `docs/THREAT_MODEL.md` ("Not defended"). A valid evidence package proves that specific records were signed by a specific key and have not changed since. It does **not** prove:

1. The underlying facts are true (a caseworker can type a false description; a consent record can reference a form that does not exist).
2. The human decisions were right (an approval proves an authenticated account holding a reviewer role clicked Approve on exact content — not that it was wise, lawful, or in good faith).
3. The institution complied with the law (the policy encodes what the institution chose to require, not what any statute or professional rule requires).
4. The server was never compromised (someone controlling the server and its key while it runs can sign whatever they like; signatures prove which key signed, not that the signer behaved).
5. The person controlling the key acted honestly (operators with key access are trusted).
6. The record is complete (evidence of what happened is not evidence that nothing else happened; an action outside the system leaves no record; a compromised server could omit records it never signed).
7. Anything about a document's real-world delivery beyond the transport's response (file transport DELIVERED = file written; webhook DELIVERED = receiver returned 2xx).

Further assumptions/limits to confirm:
- The trusted-keys file is distributed out-of-band through a channel verifiers trust; `/api/keys/trusted` is not a trust anchor; the embedded keyset is never a trust anchor (`embedded-keys-UNTRUSTED`).
- A hash chain alone is **not** a security boundary against the database operator: an attacker who can write the database can recompute an entire chain. What makes history tamper-evident to an outsider is that the chain head is signed (manifest, ledger record). Events appended after the last signed head are only as trustworthy as the server that appended them.
- Timestamp trust depends on out-of-band TSA key pinning; the TSA public key in a JSON test token comes from the token itself, so it proves the token was signed by that key, not that the key belongs to a trusted TSA.
- The Merkle log is a development-scale file store, not a production log service with independent witnesses; no external anchoring beyond the log itself.
- Envelope encryption is defence-in-depth only: the plaintext `contents` row is still written, so it adds no at-rest protection for a database copy; off by default.
- Post-purge full export does **not** verify by design (verifiers have no "purged" state, ADR 014); pre-purge packages verify.
- The key-service signer cache survives rotation until restart; gate attestations are signed inside the SERIALIZABLE gate transaction (ADR 020 residual).
- Recommended production hardening **not implemented**: KMS/HSM for the release keystore, external append-only anchoring of chain heads (RFC 3161), two independent copies of the trusted-keys file under different control (`docs/CRYPTOGRAPHY.md` §5).

## 7. Questions the reviewer must answer (verdict per item)

Give one verdict per item: **Accept** / **Reject** / **Accept with condition** (state the condition). Cite the file and line/test that supports the verdict.

| # | Question | Verdict | Evidence / notes |
|---|---|---|---|
| Q1 | Is the canonical-JSON implementation (`core/canonical.js`) a correct RFC 8785 subset for the values the system signs — key sort by UTF-16 code units, duplicate-name rejection, integer bounds, lone-surrogate rejection, nesting limit — and do the JS and Python implementations agree on adversarial inputs (duplicate keys, `1.0`, `-0`, `NaN`, invalid UTF-8, BOM, >200 nesting)? | | |
| Q2 | Is the Ed25519 signature domain (`"aletheia-proofos/v1/signature\n"` + canonical `{alg, keyId, payload, signedAt}`) sufficient to prevent cross-type and cross-key signature reuse, and is non-canonical `s` rejected in both verifiers? | | |
| Q3 | Does the v22 revocation-list binding (D1, HIGH — FIXED in code) hold: does the v2 manifest commit to its embedded list via `revocationListHash`, do both verifiers reject a swapped list, and do they union (never replace) an external list? What is the exact behaviour for a v21-era export with an unbound list — is the warning sufficient, or can a swapped list pass silently? | | |
| Q4 | Does `aletheia verify-chains` (D2, HIGH — FIXED in code) now require a valid attestation for every non-legacy event and anchor each chain head to the latest signed ledger record — and have you **executed the CLI path end to end** (it had never run at pack-writing time)? If not executed, verdict must be "not verified", not Accept. | | |
| Q5 | Is the TOTP envelope owner binding (D4, MED — FIXED in code) correct: does the AAD `aletheia-secret/v1:totp:<ownerId>` prevent a copied envelope from decrypting under another user, and is the residual (pre-v22 envelopes unbound until re-enrollment, `ownerBound: false`) handled safely — i.e. is a legacy envelope flagged, not silently trusted? | | |
| Q6 | Is the key lifecycle sound: does rotation delete the old private key (not just mark it retired); does revocation reject every signature the key ever made in **both** verifiers (including via the signed revocation list, not only via the trusted-keys file); and does the system fail closed with no active key? | | |
| Q7 | Is the two-key-system split (key-service matter-event keys vs file-based release keystore) correctly enforced — does production refuse a file matter-event keystore, and is the release keystore's exclusion from that guard documented and justified, or is it an unguarded hole? Assess the residual: gate attestations signed inside the SERIALIZABLE transaction, signer cache surviving rotation until restart. | | |
| Q8 | Is the PKCS#11 surface sound: does `Pkcs11Signer` fail closed when no provider is available (never falling back to a file key); is the SoftHSM2-style test backend clearly test-only and incapable of being mistaken for a real HSM in any report or log; and does the key service refuse key export on every endpoint (403)? | | |
| Q9 | Is the CMS/X.509 TSA verification (`core/cms.js`, §3.2) complete and correct as specified — all five check groups, in order — and are the stated non-checks (no revocation when CRL is off, no OCSP, RSA-PSS rejected, single signer only, SHA-256 imprint only) actually enforced in code rather than merely documented? Confirm openssl is not a runtime dependency of either verifier. | | |
| Q10 | Is CRL revocation checking (opt-in, default off) correctly implemented — CRL fetched from the distribution point, signature verified against its issuer, token rejected with `CMS_CERT_REVOKED` — and is the `checked:false / NO_CRL_DP` outcome (no CRL distribution point) correctly treated as "revocation NOT proven absent" by callers that require revocation evidence? | | |
| Q11 | Is the timestamp trust story honest: does any path treat the JSON test token, an unpinned CMS token (`pinned:false`), or the `cmsVerification` label as trust, and does the freetsa.org documentation (certificate pinned out of band, no live token ever verified) overstate production TSA support? | | |
| Q12 | Is the Merkle transparency log correctly implemented (leaf/node hashing, STH signature, inclusion-proof walk per RFC 9162 §2.1.4.1, consistency-proof folding) — and is the explicit `(start, size, hash)` consistency serialization, plus the empty-tree-root convention, documented well enough that an independent implementer would not silently diverge? | | |
| Q13 | Is the migration checkpoint sound: does the verifier check the signature, the hash, the exact note text, and (when the prefix is in the package) that the event at `legacyEventCount` matches `legacyHead` — and can a checkpoint be misused to make a legacy matter releasable? | | |
| Q14 | Are salted commitments correctly specified and implemented (`SHA-256(salt \|\| 0x00 \|\| UTF-8(canonical(value)))`, 32-byte salt, length field) — and is it true that unsalted hashes of short/predictable values are never used for redacted items? | | |
| Q15 | Do the two verifiers genuinely agree — have you run the demo in §5.2 yourself (valid package passes both, tampered package fails both with identical claim sets) and the Python self-test — and is there any input on which they disagree (canonicalization edge, CMS edge, revocation edge)? | | |
| Q16 | Is the scrypt configuration (N=2^17, r=8, p=1) and its off-main-thread bounded-concurrency enforcement adequate for the stated threat (stolen hashes expensive to brute-force), and is there any path where a password hash or plaintext password reaches a log, an error response, or an evidence package? | | |
| Q17 | Is the HMAC-SHA256 webhook authentication correctly scoped (shared secret, sender-to-one-receiver, not evidence) — and can a webhook signature be confused with an evidence signature anywhere in the code or docs? | | |
| Q18 | Does any code or document claim a property this system does not have — zero-knowledge proofs, differential privacy, formal verification, "trustless" operation, blockchain anchoring, production TSA support, real HSM/KMS use, or external Merkle anchoring — and if so, list each claim with its location? | | |

## 8. Claims that must NOT be accepted without evidence (list)

Do not accept any of the following on the basis of a document alone — each needs the executed evidence named:

1. "v22 fixes D1/D2/D4/D5–D8" — pure-path tests pass under bun; the **PG/CLI execution paths have not run**. Accept only after a live Postgres/CLI run (Q3–Q5).
2. "Production TSA supported" — only a local openssl TSA with TEST ONLY PKI has ever been verified (16/16); **no production TSA token was ever fetched**. Freetsa.org is a documentation example only.
3. "OCSP revocation checking" — **not implemented**. Only CRL, opt-in, default off; no OCSP responder exists in the test PKI.
4. "Cloud KMS" — **adapter not built**; only a test-only mock KMS server over HTTP on 127.0.0.1.
5. "Real HSM" — the SoftHSM2-style test backend is in-memory software, **not SoftHSM2, not an HSM**. Real SoftHSM2 2.6.1 was used only for the key service (v21, 5/5 + 9/9) — confirm which backend a given claim refers to.
6. "External anchoring of the Merkle log" — **not done**; the live TSA timestamps a tree head locally only.
7. "Envelope encryption protects stored content at rest" — **partial by design**: the plaintext `contents` row is still written.
8. "Post-purge export verifies" — it does **not** verify by design (ADR 014).
9. "The release keystore is HSM/KMS-backed in production" — it is **file-based by design** and outside the production guard.
10. "The verifiers prove the facts are true / the decisions were right / the institution complied with the law" — they prove none of those (§6).
11. "Docker image / compose deployment verified for v22" — **a v22 image exists** (Podman-built `aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, 246 MB, 2026-11-27); `docker compose up` has still never run anywhere; `docker build` is blocked by kernel permissions in the validation environment (`BUILD_VALIDATION.json`). ZAP baseline ran against the running image (0 fail, 1 informational warn, 61 pass).
12. "Client coverage / mutation / 20-repeat re-run for v22" — **all three have now run in v22** (updated 2026-11-28): client coverage re-measured at 75.0% branch (973/1297, target 80% NOT met); mutation re-run 55/55 killed; 20-repeat closed with 20 clean data points (573 pass / 0 fail each). v21 numbers (client 73.0%/65.8%, mutation 55/55, suite 536/536) are v21 evidence only. The v22 validator's full suite was 574 tests, 573 pass / 0 fail / 1 skipped (plus the skipped roles test 3/3 on re-run) — cite `BUILD_VALIDATION.json`, not the v21 numbers, and note the validator's run is not a release gate.

## 9. How to report results

- **Vulnerability (security issue): do NOT open a public issue.** Email the maintainers through the project's published contact (see the repository "Security" tab when published; until publication, report through the Mozilla Fellowship contact for this project) — `docs/SECURITY.md`. Include: what you did step by step, against which version/commit (or image digest); what you expected vs what happened, with logs or output; whether you believe real data is at risk, and how.
- **Full crypto-review report:** file a dated report under `evidence/v22/` (directory to be created in the repo when the first report lands) (suggested name `evidence/v22/crypto-review-<reviewer>-<date>.md`), containing: reviewer name + affiliation, dates, code under review (commit/archive SHA256; files per §2), test suites run by the reviewer (key-service, tsa-revocation, tsa-live-verify, adversarial crypto, Python self-test, §5.2 demo — with exact outputs), the §7 verdict table (one verdict per question, or an explicit "not verified"), a finding list (severity, repro, evidence — or an explicit "no findings"), retest results, and a go / no-go for real client data.
- **Sign-off form (B3):** copy the form below into the report and fill every field. A form is only valid with a named human reviewer, dates, the exact code under review, and a finding list (or an explicit "no findings").

### B3 sign-off form

- Reviewer (name + affiliation):
- Dates of review:
- Code under review (commit or archive SHA256; files: src/server/auth/*, src/server/crypto/*, core/cms.js, core/verify-core.js, core/merkle-log.js, verifier/):
- Test suites run by the reviewer (key-service, tsa-revocation, tsa-live-verify, adversarial crypto):
- Findings (severity, repro, evidence — one row per finding, or "none"):
- Retest result for each finding:
- Go / no-go for real client data:
- Reviewer signature + date:

## 10. Gaps in this brief (information the tree did not contain)

1. **No reviewer is assigned.** No named cryptographer, no review environment, and no SoftHSM/HSM token are provisioned in the tree for this gate.
2. **The v22 crypto fixes have no live execution.** *(Update 2026-11-28: partly superseded — the CLI `verify-chains` path HAS now run (CLI test ok 51), and the PG-guarded paths HAVE run as part of the full suite on Postgres, 573 pass / 0 fail / 1 skipped — see `BUILD_VALIDATION.json`.)* D1/D2/D4 pure-path tests pass under bun. Q3–Q5 can now be assessed against executed tests, not the tree alone.
3. **No v22 image exists and no v22 TSA live run exists.** *(Update 2026-11-28: partly superseded — a v22 image WAS built via Podman on 2026-11-27 (`9eda739d80b8`, 246 MB, pre-Trivy-fix), and the key-service 5/5 re-ran in the CI-fix verification (unit suite 206/206 under Node 22.16.0 with softhsm2 installed). The 16/16 live-TSA re-run status was not established here.)* The reviewer must re-run the live-TSA checks (or record them as not re-run) against the v22 tree.
4. **`docs/API.md` "Known gaps" box is stale** *(Update 2026-11-28: resolved — `docs/API.md` now carries a "Fixed in v22 (audit D5–D7)" section; no stale "Known gaps" box exists in the current file.)* The reviewer should note any drift if it affects any crypto-adjacent claim (OIDC `email_verified`, step-up, session revocation).
5. **The exact v22 export to test revocation binding against does not exist yet.** No v22 evidence package with a bound revocation list (`revocationListHash`) is present in the tree as a fixture; the §5.2 demo fixture is a v21-era export that only warns. The reviewer may need to generate a v22 export from a running server (see the pen-test brief for provisioning) or record this as a gap.
6. **Key-service bearer-token handling in a real deployment is operator-defined.** The tree specifies per-instance generation, single return, and no logging, but no production secret-store procedure is documented. The reviewer should assess the documented mechanism only, and flag the missing operational procedure as a gap rather than assuming one.

## 11. Sources (traceability)

- `docs/CRYPTOGRAPHY.md` §§1–9, `docs/EVIDENCE_FORMAT.md` §§1–11, `docs/THREAT_MODEL.md` (T8–T10, "Not defended"), `docs/VERIFICATION_DEMO.md`, `docs/VERIFICATION.md`, `docs/LIMITATIONS.md` §§2–3/6, `docs/DEPLOYMENT.md` §§4/7, `docs/ARCHITECTURE.md`, `docs/CHANGELOG.md` (D1/D2/D4, tenant binding, authorization state machine), `docs/SECURITY.md`, `docs/SECURITY_REVIEW_PACK.md` §B3, `BUILD_VALIDATION.json`, `src/server/crypto/*`, `core/cms.js`, `core/canonical.js`, `core/merkle-log.js`, `core/verify-core.js`, `verifier/`.
