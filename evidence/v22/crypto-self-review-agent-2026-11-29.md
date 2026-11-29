# Cryptography self-review — Aletheia ProofOS Commons v22

> **AGENT SELF-REVIEW — NOT A HUMAN REVIEW.**
> This document is an agent self-review prepared as evidence for human gate **B3**.
> It is **NOT** a human gate closure, it does **not** use the brief's human
> verdict language (Accept / Reject / Accept with condition) for the reviewer,
> and **gate B3 remains PENDING — HUMAN**.
> Every entry below is labelled "agent self-review finding" and uses only
> SUPPORTED / DISCREPANCY / NOT VERIFIED.

- **Date of this self-review:** 2026-11-29
- **Tree reviewed:** the `aletheia-proofos-commons` v22.0.0 source tree (repository `main`, head `b3be831b` at the time of the review)
- **Claims reviewed:** `docs/CRYPTOGRAPHY.md`, `docs/human-gates/03-crypto-review-brief.md` (§7 Q1–Q18, §8), `docs/VERIFICATION_DEMO.md` §5.2
- **Code reviewed:** `core/canonical.js`, `core/cms.js`, `core/merkle-log.js`, `core/verify-core.js`, `core/gate-decision.js`, `src/server/crypto/*.ts`, `src/server/events.ts`, `verifier/aletheia-verify.mjs`, `verifier/python/aletheia_verify.py`
- **Toolchain used for execution:** Node v24.22.1, Python 3.12.3. Note: the demo doc records the v22 validator's run on node 22.21.0 / python3 3.12.3; this self-review ran on node 24.22.1, with identical claim results.
- **Counts (Q1–Q18): SUPPORTED 12 / DISCREPANCY 5 / NOT VERIFIED 1**

---

## 1. Q1–Q18 — agent self-review findings

| # | Agent self-review finding | Evidence (file + function / line area) |
|---|---|---|
| Q1 | **DISCREPANCY** — Most canonical rules match, but the nesting limit is not in the canonicaliser. JS: UTF-16 code-unit sort (`Object.keys(record).sort()`, comment citing JCS §3.2.3), safe-integer only, `-0` rejected, lone surrogates rejected (`assertWellFormed` / `LONE_SURROGATE`). Python: keys sorted by `utf-16-be` (`_utf16_key`), `_escape` raises on surrogates `0xD800–0xDFFF`, floats rejected, `MAX_SAFE_INTEGER = 2**53-1`. **However:** `core/canonical.js` `canonicalize()`/`serialize()` has **no depth limit at all** — the 200 limit lives only in the package *parser* (`core/verify-core.js` `parseEvidenceJson`, `MAX_JSON_DEPTH = 200`; Python `parse_evidence_json` + `_check_depth`, `MAX_JSON_DEPTH = 200`), and duplicate-name rejection likewise lives only in those parsers (a JS object passed directly to `canonicalize()` cannot even represent duplicates). Brief §3 presents nesting ≤200 and duplicate rejection as properties of the canonical-JSON implementation; a direct `canonicalize()` caller gets neither. Adversarial cross-implementation agreement (duplicate keys, `1.0`, `-0`, NaN, invalid UTF-8, BOM, >200 nesting) was checked at code level and via the Python self-test (escaping, UTF-16 order, float/big-int rejection — all passed, §3 below), but the full 900-input cross-implementation suite was **not** re-run in this self-review. | `core/canonical.js` `serialize()`, `assertWellFormed()`; `core/verify-core.js` `parseEvidenceJson()`; `verifier/python/aletheia_verify.py` `canonicalize()`, `_escape()`, `_utf16_key()`, `parse_evidence_json()`, `_no_duplicate_members()`, `_check_depth()` |
| Q2 | **DISCREPANCY** — Domain separation itself matches: signed message is `"aletheia-proofos/v1/signature\n" + canonical({alg, keyId, payload, signedAt})`, and every payload carries a `schema`, binding cross-type and cross-key reuse. **But** the brief §3.1 claim "non-canonical `s` rejected" is explicit in only one verifier: Python `ed25519_verify()` returns `False` when `s >= _q` (and its `test_rejects_non_canonical_s` passed in §3). The JS verifier (`core/verify-core.js` `ed25519Verify()`) delegates to WebCrypto `subtle.verify({name:"Ed25519"})` with **no explicit `s < L` check in the tree**, and the server (`src/server/crypto/signing.ts` `verifyEnvelope()`) delegates to Node/OpenSSL `edVerify` likewise. Whether JS rejects `s >= L` therefore depends on the platform library, not on code in this tree that a reviewer can read. | `src/server/crypto/signing.ts` `SIGNATURE_DOMAIN`, `signingInput()`, `verifyEnvelope()`; `core/verify-core.js` `ed25519Verify()`, `verifyEnvelope()`; `verifier/python/aletheia_verify.py` `ed25519_verify()` (`if s >= _q: return False`) |
| Q3 | **SUPPORTED** — v22 binding holds in code: a v2 manifest's `revocationListHash` is compared to `hashOf(embeddedList)`; mismatch is error `revocation.binding` ("the list was swapped or tampered with"), the list is **not** applied. An external list is applied **in addition** (union — both `applyRevocationList(embedded)` and `applyRevocationList(external)` run; revoked IDs accumulate in one `Set`). Server side: `revocationListDigest()` = `recordHash(list)` in `src/server/crypto/revocation.ts`, built at export time by `currentRevocationList()`. **Residual, exactly as documented:** a v21-era v2 export with **no** `revocationListHash` only *warns* ("unbound … a swapped list cannot be detected; re-export to bind it") and still applies the list after signature verification — demonstrated live in §3 on the §5.2 fixture (warning `revocation`, package still valid). Whether that warning is *sufficient* is a human judgement left open below. | `core/verify-core.js` §2b revocation block in `run()`; `src/server/crypto/revocation.ts` `revocationListDigest()`, `currentRevocationList()`, `signRevocationList()`; Python mirror in `verifier/python/aletheia_verify.py` (revocation block in `verify_package()`); executed demo §3 |
| Q4 | **NOT VERIFIED** — Code matches the claim on reading: `src/server/cli.ts` case `"verify-chains"` (v22 D2 comment) calls `verifyAuthenticatedChain()` (in `src/server/events.ts`), which requires a valid attestation for every non-legacy event, and anchors each matter chain head to the latest signed ledger record (`verifyEnvelope(env, trusted)`, sealed-head-in-chain check, explicit "(head unanchored …)" notes otherwise; fails closed with exit 1 when no event keys are configured). **But this self-review did not execute the CLI path end-to-end** (it needs a provisioned app/Postgres deployment), and the brief itself instructs that unexecuted = "not verified", not a pass. The brief §10 update (2026-11-28) records that the CLI test has since run elsewhere (CLI test ok 51, full suite on Postgres) — that is the project's evidence, not evidence produced by this self-review. | `src/server/cli.ts` `"verify-chains"` case (~line 290); `src/server/events.ts` `verifyAuthenticatedChain()`, `verifyChain()` |
| Q5 | **SUPPORTED** — TOTP owner binding matches: new envelopes are sealed with AAD `aletheia-secret/v1:totp:<ownerId>` (`secretAadForOwner()`); `decryptSecretDetailed()` tries the owner-bound AAD first, so an envelope copied to another owner's row fails both AADs and throws; a legacy constant-AAD envelope is still accepted as a migration path but is **reported, not silently trusted**: it returns `ownerBound: false`. The DEK-wrap AAD (`aletheia-dek-wrap/v1`) is unchanged and owner-independent, as documented. Not executed against a live user store in this self-review — code-level finding. | `src/server/crypto/envelope.ts` `secretAadForOwner()`, `encryptSecret()`, `decryptSecret()`, `decryptSecretDetailed()`, header comment on D4 |
| Q6 | **SUPPORTED** — Rotation **deletes**: `KeyStore.rotate()` retires the old key (`status:"retired"`, `validUntil=now`) and `rmSync(privatePath(current.keyId), {force:true})`; `revoke()` also `rmSync`s the private file. Revocation rejects **every** signature in both verifiers: trusted-keys status `revoked` → `KEY_REVOKED`, and revocation-list membership → `KEY_REVOKED_BY_LIST` (JS `verifyEnvelope(envelope, keys, revokedKeyIds)`; Python `verify_envelope(env, keys, revoked)`), with no `signedAt` exception. Fail-closed with no active key: `KeyStore.requireActive()` throws `SIGNING_KEY_UNAVAILABLE`, and `sign()`/`activeKeyId` go through it. | `src/server/crypto/keystore.ts` `rotate()`, `revoke()`, `requireActive()`, `keyIdFor()`; `core/verify-core.js` `verifyEnvelope()`, `loadTrustedKeys()` (keyId recomputed as `ed25519:` + first 32 hex of SHA-256(raw key), fingerprint checked) |
| Q7 | **SUPPORTED** (with residuals noted for the human) — Production refusal is real and at the stated seam: `signerFromConfig()` throws when `backend==="file"` and `NODE_ENV==="production"`; `signerFromEnv()` lets `KEY_SERVICE_URL` win over file. The release keystore's exclusion from that guard is **documented, not hidden**: brief §4.1 states it plainly, `docs/CRYPTOGRAPHY.md` §9 states the release-signature keystore "is still file-based by design and is NOT the guarded matter-event signer", and `KeyStore.sign` is named as the KMS/HSM seam. **Residuals not independently verified in this self-review:** gate attestations signed inside the SERIALIZABLE gate transaction (ADR 020) and the key-service signer cache surviving rotation until restart — `KeyServiceSigner.listAsync()` / cache-refresh-on-rotate code exists in `key-service.ts` (~lines 437–463) but the live PG gate path was not run here. Whether the documented exclusion is *justified* is a human judgement. | `src/server/crypto/signer.ts` `signerFromConfig()`, `signerFromEnv()`; `src/server/crypto/key-service.ts` `KeyServiceSigner`; `docs/CRYPTOGRAPHY.md` §9 production-guard row |
| Q8 | **SUPPORTED** — `Pkcs11Signer.sign()` throws "Refusing to fall back to a file key" when no provider/session exists; `initialize()` returns false (never throws for a missing library) and `available` stays false. The test backend is labelled test-only at every surface: class name `SoftHsmTestBackend`, backend string `"softhsm-test"`, and repeated "NOT SoftHSM2, NOT an HSM … in process memory" comments in `signer.ts`. Key service: every `/export` / `/export/…` request returns **403 `KEY_EXPORT_REFUSED`** before any other handling. | `src/server/crypto/signer.ts` `Pkcs11Signer`, `SoftHsmTestBackend`; `src/server/crypto/key-service.ts` export handler (~lines 264–268) |
| Q9 | **DISCREPANCY** (minor, one leftover path) — The CMS verifier itself matches §3.2 in order: SignedData / id-ct-TSTInfo / exactly one SignerInfo (`CMS_MULTIPLE_SIGNERS`, `CMS_NO_SIGNER`), digest SHA-256/384/512, imprint SHA-256 only (`UNSUPPORTED_HASH_ALGORITHM`), genTime future skew 300 s, nonce/policy when supplied, signed-attrs messageDigest + contentType + signingTime-vs-genTime 10 min, signature over the DER SET OF signed attrs (or content), RSA-PSS explicitly thrown as `CMS_UNSUPPORTED_SIGNATURE_ALGORITHM`, signer cert by issuer+serial or SKID, chain to self-signed root with every link verified, pin comparison, validity **at genTime**, leaf EKU timeStamping + keyUsage digitalSignature, CA `cA:true` + keyCertSign. No `openssl` invocation exists in either verifier (grep found only comments). **Discrepancy:** `docs/CRYPTOGRAPHY.md` §8 says the old `CMS_TOKEN_NOT_SUPPORTED` behaviour "is gone", but the **server** client still returns exactly that reason — `TsaClient.parseResponse()` in `src/server/crypto/tsa.ts`: "if no pinned cert configured → `CMS_TOKEN_NOT_SUPPORTED`" — and the file header of `tsa.ts` still describes that behaviour. The offline verifiers do not have this path; the server path is fail-closed (token rejected), so this is a doc-vs-code wording discrepancy, not an acceptance hole. | `core/cms.js` `verifyCmsTimestampToken()`, `verifySignature()`, `parseCmsSignedData()`; `src/server/crypto/tsa.ts` `verifyCmsTimestampToken()` (server wrapper), `TsaClient.parseResponse()`; `docs/CRYPTOGRAPHY.md` §8 |
| Q10 | **DISCREPANCY** — Server-side CRL checking matches: `checkChainRevocation()` in `tsa.ts` fetches CRLs from the chain's distribution points, verifies the CRL signature against its issuer (`verifySignature(issuer.spkiRaw, …, crl.tbsRaw, crl.signatureValue)`), checks this/nextUpdate currency, and the CMS wrapper rejects with `CMS_CERT_REVOKED`; no DP → `checked:false / NO_CRL_DP` with explicit "revocation was not checked" detail, and `TsaClient` records `checked:false` results rather than treating them as proof. **But the Python mirror does not:** `check_crl_revocation()` in `verifier/python/aletheia_verify.py` returns `checked: True` based only on issuer-name equality, currency and serial membership — it **never verifies the CRL signature**, even though its own docstring says the signature "is verified … only when the caller supplies `issuer_spki_raw`", a parameter the function **does not accept**. A forged CRL (right issuer name, attacker's key) would be reported `checked:True` by the Python function. The Python *offline package verifier* does not call this function for package verification (CRL fetching is network access), which limits the blast radius, but the mirror claim in the docs ("Python mirror … check_crl_revocation") overstates it. | `src/server/crypto/tsa.ts` `checkChainRevocation()`, `verifyCmsTimestampToken()`; `core/cms.js` `certRevocationInfo()`, `parseCrlDer()`; `verifier/python/aletheia_verify.py` `check_crl_revocation()`, `_parse_crl_der()` |
| Q11 | **SUPPORTED** — No path found that treats weak timestamp evidence as trust: (a) JSON test token — JS verifier warns verbatim that "the TSA public key comes from the token itself" and additionally rejects a `tsaKeyId` that does not recompute from `tsaPublicKeyB64u`; server `verifyTimestampToken()` requires the key supplied **out of band** (`TSA_KEY_MISMATCH` / `BAD_TSA_KEY`). (b) Unpinned CMS token — chain fully verified but result is a **warning**, not a pass (`pinned:false` path in `core/cms.js`; verifier warning reproduced live in §3). (c) `cmsVerification` label — `verify-core.js` comment and code: "informational only and is never trusted; the token DER in `tokenDerB64u` is what is checked", and a CMS token with no `tokenDerB64u` is an error. (d) freetsa — docs present it as a documentation example only, cert pinned out of band, no live token ever verified; `tsa.ts` contains no freetsa URL literal (verified by reading the file). | `core/verify-core.js` timestamp block (§13b); `core/cms.js` header + pin logic; `src/server/crypto/tsa.ts` `verifyTimestampToken()`, `CmsTimestampToken` comment |
| Q12 | **SUPPORTED** — `core/merkle-log.js`: leaf `SHA-256(0x00‖leaf)`, node `SHA-256(0x01‖left‖right)`, odd leaf promoted unchanged, empty-tree root = `sha256("")` — all in code and in the file header. `verifyInclusion()` implements the RFC 9162 §2.1.4.1-style walk (`fn`/`sn`). Consistency: `consistencyProof()` / `verifyConsistency()` use the explicit `(start, size, hash)` block serialization, require the blocks to partition `[0, second)` contiguously, split exactly at `first`, be power-of-two sized, and fold (prefix → first root, all → second root) via `foldBlocks()`; the header states plainly that "a byte-level RFC 9162 consumer must reorder" — an independent implementer is warned, not silently diverged. STH signing uses the v1 signature domain over canonical `{schema:"aletheia.transparency-sth/v1", treeSize, rootHash, timestamp}` (header + `verify-core.js` §13a). Python mirror exists (`verifier/python/merkle_log.py`); the conformance corpus itself was not re-run in this self-review. | `core/merkle-log.js` `merkleRoot()`, `inclusionProof()`, `verifyInclusion()`, `consistencyProof()`, `verifyConsistency()`, `foldBlocks()`, `decomposeRange()` |
| Q13 | **SUPPORTED** — Both verifiers check all four: signature (`verifyEnvelope` on the checkpoint), hash (`checkpointHash === SHA-256(canonical({scope, legacyHead, legacyEventCount}))`), exact note text (`p.note !== CHECKPOINT_NOTE` is an error; the note states the history was NOT re-signed and does NOT attest individual legacy events), and, when the prefix is in the package, the event at the legacy boundary (`events[legacyEventCount-1]`, i.e. `seq === legacyEventCount`, must match `legacyHead.seq`/`eventHash`). On misuse: the checkpoint is an *observation* — in `verify-core.js` nothing in the checkpoint path marks a matter releasable, and the gate replay (`core/gate-decision.js` `decide()`) has no checkpoint input at all. The server-side legacy-skip in `verifyAuthenticatedChain()` (events.ts, `seq <= legacyCount` skipped) trusts the checkpoint's count — that interaction is the part a human should probe (see §5). | `core/verify-core.js` §13d checkpoint block, `CHECKPOINT_NOTE`, `CHECKPOINT_SCHEMA`; `verifier/python/aletheia_verify.py` checkpoint block in `verify_package()`; `src/server/proofspine/migration-checkpoint.ts` (named in brief §2) |
| Q14 | **SUPPORTED** — Commitment construction matches exactly: `commitValue()` computes `SHA-256(salt ‖ 0x00 ‖ UTF-8(canonical(value)))`, enforces a 32-byte salt (`randomBytes(32)` by default), and records `length` = UTF-8 byte length of the canonical value; `verifyCommitment()` re-checks hash **and** length; `commitmentWellFormed()` / verifier §13e check alg, 43-char base64url salt, 64-hex hash, safe-integer length. On the "never unsalted" half: redaction findings in packages carry only `category#ordinal` fingerprints (`core/redaction-scan.js` `scanForEvidence()` — category + ordinal, **not** a hash of the matched value), so no unsalted hash of a redacted value was found in the package path. A whole-tree proof of "never" is beyond a code read — flagged for the human in §5. | `src/server/crypto/commitments.ts` `commitValue()`, `verifyCommitment()`, `commitmentWellFormed()`; `core/verify-core.js` §13e; `core/redaction-scan.js` |
| Q15 | **SUPPORTED** — Executed by this self-review, §3 below: valid fixture package — JS exit 0, Python exit 0, **identical** `verifiedClaims` (14), `unverifiedClaims` ([]), `warningClaims` ([revocation, synthetic, timestamp]); tampered package — both exit 1, **identical** unverified claim sets ([manifest.coverage, signatures, attestation, evaluations, receipts]); Python self-test 15 tests, OK (skipped=1). Minor non-claim difference observed: the Python verifier's `summary` omits some JS summary fields (`institution`, `keyId`, `counts`) — checks and claim sets agree exactly; summaries do not. No disagreeing input was found in this run; the adversarial/canonical edge suites beyond the self-test were not re-run here. | Executed outputs in §3 of this report |
| Q16 | **SUPPORTED** (code-level) — Default params are exactly N=2^17, r=8, p=1 (`DEFAULT_PASSWORD_HASH = {N: 2**17, r: 8, p: 1}` in `src/server/config.ts`); params are stored per-hash (`scrypt$N$r$p$salt$hash`) so they can be raised. Async path: `verifyPasswordAsync()` runs Node `scrypt` (libuv thread pool) behind `slot()` with `MAX_CONCURRENT_CHECKS = 2`, `MAX_QUEUED_CHECKS = 16`, excess refused with `AppError(429, "TOO_MANY_SIGN_IN_ATTEMPTS")`; comparisons use `timingSafeEqual`; a `dummyHash()` spends equal time on unknown accounts. Leak check in this self-review: grep of `src/server/crypto/` and transports found no logging of passwords/hashes, and security-log calls found in auth code log reasons (`bad_password`, `disabled`), not secrets. An exhaustive log/error/evidence audit was not performed — see §5. | `src/server/crypto/passwords.ts` `hashPassword()`, `verifyPassword()`, `verifyPasswordAsync()`, `slot()`, `dummyHash()`; `src/server/config.ts` `DEFAULT_PASSWORD_HASH` |
| Q17 | **SUPPORTED** — Webhook HMAC is scoped exactly as documented: `createHmac("sha256", secret).update(body).digest("hex")` sent as `x-aletheia-signature`, with the file comment stating HMAC authenticates this server to **one** receiver under a shared secret. It uses a different header name, a different construction (hex HMAC, no domain prefix, no envelope) and a different secret from every evidence path (Ed25519 envelopes under `aletheia-proofos/v1/signature\n`); no code path was found that verifies a webhook HMAC as evidence or vice versa, and `docs/CRYPTOGRAPHY.md` §1 states the distinction explicitly. | `src/server/transports/transports.ts` (~lines 43–71); `src/server/crypto/signing.ts` `SIGNATURE_DOMAIN` |
| Q18 | **DISCREPANCY** — No Aletheia claim of zero-knowledge proofs, differential privacy, formal verification, "trustless" operation, blockchain anchoring, production TSA support, real HSM/KMS use, or external Merkle anchoring was found **as a claim about this system** — mentions in `docs/ROADMAP.md` ("Explicitly not on this roadmap") and `docs/CONTRIBUTING.md` ("What not to contribute") are explicit *non*-claims, and the differential-privacy / formal-verification mentions in `docs/PROSPECT_REGISTER.md` / `docs/COMPETITIVE_BENCHMARKING.md` describe third parties, not Aletheia. **Two doc-vs-code discrepancies were found, however:** (1) **Cloud KMS wording contradicts itself** — `docs/CRYPTOGRAPHY.md` §7 and the brief §3 list a Cloud KMS adapter as a mechanism and `src/server/crypto/signer.ts` implements `CloudKmsSigner` (HTTPS sign, `signAsync`), yet `docs/CRYPTOGRAPHY.md` §9 says "No cloud KMS adapter was built" and brief §8 item 4 says "adapter not built; only a test-only mock KMS server". The true statement, from code, is: *adapter implemented, exercised only against the test-only mock, never against a real KMS.* (2) The `CMS_TOKEN_NOT_SUPPORTED` leftover under Q9. Also noted: `docs/CRYPTOGRAPHY.md` is still titled "Cryptography in v17" while its §§7–9 cover v19–v21 and the brief cites it as the v22 spec — stale framing, not a false property claim. | `src/server/crypto/signer.ts` `CloudKmsSigner`; `src/server/crypto/mock-kms-server.ts`; `docs/CRYPTOGRAPHY.md` §§7–9, title; brief §8 item 4 |

---

## 2. Build

Command (from tree root, Node toolchain on PATH): `npm run build` — **exit 0**.

```
=== BUILD ===

> aletheia-proofos-commons@22.0.0 build
> node scripts/build.mjs

[decode-tsa-fixtures] all 14 TSA fixtures present with matching SHA-256
[build] tsc (strict type-check + compile: server, core, tests)
[build] tsc (strict type-check: React web client, no emit)
[build] esbuild web app (web/src/main.tsx)
[build] esbuild single-file verifier for download
[build] done
build_exit=0

```

---

## 3. Independent verification demo — executed by this self-review

Source: `docs/VERIFICATION_DEMO.md` §5.2, reproduced in the brief §5.2. All commands run from the tree root. **Actual outputs, unedited** (exit codes as echoed immediately after each command):

```
$ node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
{
  "valid": true,
  "trust": "trusted-keys-file",
  "summary": {
    "formatVersion": 2,
    "trust": "trusted-keys-file",
    "revokedKeyIds": [],
    "revocationLists": [
      {
        "source": "embedded",
        "issuedAt": "2026-11-21T12:00:00.000Z",
        "entries": 0
      }
    ],
    "matterId": "mat_d68ac34b16a34346ac6902c55469c941",
    "matterReference": "M-2026-096889",
    "institution": "Test Legal Aid (synthetic)",
    "exportMode": "full",
    "isSyntheticData": true,
    "generatedAt": "2026-11-20T15:00:00.000Z",
    "keyId": "ed25519:ff1cea153766999791d8b3dff681eb76",
    "counts": {
      "events": 10,
      "evaluations": 2,
      "exportReceipts": 1,
      "approvals": 1,
      "consents": 0,
      "replayVerifications": 0,
      "ledgerRecords": 0,
      "documents": 1
    }
  },
  "checks": [
    {
      "id": "format",
      "ok": true,
      "severity": "info",
      "message": "aletheia.evidence-package/v2"
    },
    {
      "id": "trust.keys",
      "ok": true,
      "severity": "info",
      "message": "1 trusted key(s) loaded"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "warning",
      "message": "v2 manifest does not commit to its embedded revocation list (revocationListHash missing) — the list is unbound: it was verified by signature, but a swapped list cannot be detected; re-export to bind it"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "info",
      "message": "embedded revocation list verified (0 entries, issued 2026-11-21T12:00:00.000Z)"
    },
    {
      "id": "manifest.signature",
      "ok": true,
      "severity": "info",
      "message": "manifest signed by ed25519:ff1cea153766999791d8b3dff681eb76"
    },
    {
      "id": "synthetic",
      "ok": true,
      "severity": "warning",
      "message": "This package contains synthetic demonstration data."
    },
    {
      "id": "manifest.coverage",
      "ok": true,
      "severity": "info",
      "message": "18 item(s) match their manifest hashes"
    },
    {
      "id": "contents",
      "ok": true,
      "severity": "info",
      "message": "1 document(s) match their hashes"
    },
    {
      "id": "signatures",
      "ok": true,
      "severity": "info",
      "message": "3 signed record(s) verified"
    },
    {
      "id": "chain",
      "ok": true,
      "severity": "info",
      "message": "10 event(s) linked; head matches the signed manifest"
    },
    {
      "id": "attestation",
      "ok": true,
      "severity": "info",
      "message": "every record is attested by an event in the hash chain"
    },
    {
      "id": "evaluations",
      "ok": true,
      "severity": "info",
      "message": "2 evaluation(s): references resolve, recorded facts agree with records, 2 replayed deterministically"
    },
    {
      "id": "receipts",
      "ok": true,
      "severity": "info",
      "message": "1 receipt(s) consistent with their authorizations"
    },
    {
      "id": "transparency",
      "ok": true,
      "severity": "info",
      "message": "manifest leaf 0 included in signed tree head (size 1)"
    },
    {
      "id": "timestamp",
      "ok": true,
      "severity": "warning",
      "message": "CMS timestamp token verified, but the TSA root was NOT pinned out of band: the chain was checked for internal consistency only. Supply --tsa-root-fingerprint to anchor it."
    },
    {
      "id": "system-chain",
      "ok": true,
      "severity": "info",
      "message": "3 system event(s) linked and attested"
    },
    {
      "id": "commitments",
      "ok": true,
      "severity": "info",
      "message": "1 salted commitment(s) well-formed"
    }
  ],
  "errorCount": 0,
  "warningCount": 3,
  "verifiedClaims": [
    "format",
    "trust.keys",
    "revocation",
    "manifest.signature",
    "manifest.coverage",
    "contents",
    "signatures",
    "chain",
    "attestation",
    "evaluations",
    "receipts",
    "transparency",
    "system-chain",
    "commitments"
  ],
  "unverifiedClaims": [],
  "warningClaims": [
    "revocation",
    "synthetic",
    "timestamp"
  ],
  "limits": "A valid result means: these records were signed by the trusted key(s), have not been altered since, are internally consistent, and each recorded decision follows deterministically from its recorded inputs. It does not mean the underlying facts are true or that every event was recorded (docs/CRYPTOGRAPHY.md section 6)."
}
EXIT=0
$ python3 -I verifier/python/aletheia_verify.py tests/fixtures/tsa/v2-package-cms.json --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
{
  "valid": true,
  "trust": "trusted-keys-file",
  "summary": {
    "formatVersion": 2,
    "trust": "trusted-keys-file",
    "revokedKeyIds": [],
    "revocationLists": [
      {
        "source": "embedded",
        "issuedAt": "2026-11-21T12:00:00.000Z",
        "entries": 0
      }
    ],
    "matterId": "mat_d68ac34b16a34346ac6902c55469c941",
    "matterReference": "M-2026-096889",
    "exportMode": "full",
    "isSyntheticData": true,
    "generatedAt": "2026-11-20T15:00:00.000Z"
  },
  "checks": [
    {
      "id": "format",
      "ok": true,
      "severity": "info",
      "message": "aletheia.evidence-package/v2"
    },
    {
      "id": "trust.keys",
      "ok": true,
      "severity": "info",
      "message": "1 trusted key(s) loaded"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "warning",
      "message": "v2 manifest does not commit to its embedded revocation list (revocationListHash missing) \u2014 the list is unbound: it was verified by signature, but a swapped list cannot be detected; re-export to bind it"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "info",
      "message": "embedded revocation list verified (0 entries, issued 2026-11-21T12:00:00.000Z)"
    },
    {
      "id": "manifest.signature",
      "ok": true,
      "severity": "info",
      "message": "manifest signed by ed25519:ff1cea153766999791d8b3dff681eb76"
    },
    {
      "id": "synthetic",
      "ok": true,
      "severity": "warning",
      "message": "This package contains synthetic demonstration data."
    },
    {
      "id": "manifest.coverage",
      "ok": true,
      "severity": "info",
      "message": "18 item(s) match their manifest hashes"
    },
    {
      "id": "contents",
      "ok": true,
      "severity": "info",
      "message": "documents match their hashes"
    },
    {
      "id": "signatures",
      "ok": true,
      "severity": "info",
      "message": "3 signed record(s) verified"
    },
    {
      "id": "chain",
      "ok": true,
      "severity": "info",
      "message": "10 event(s) linked; head matches the signed manifest"
    },
    {
      "id": "attestation",
      "ok": true,
      "severity": "info",
      "message": "every record is attested by an event in the hash chain"
    },
    {
      "id": "evaluations",
      "ok": true,
      "severity": "info",
      "message": "2 evaluation(s) consistent; 2 replayed independently"
    },
    {
      "id": "receipts",
      "ok": true,
      "severity": "info",
      "message": "1 receipt(s) consistent with their authorizations"
    },
    {
      "id": "transparency",
      "ok": true,
      "severity": "info",
      "message": "manifest leaf 0 included in signed tree head (size 1)"
    },
    {
      "id": "timestamp",
      "ok": true,
      "severity": "warning",
      "message": "CMS timestamp token verified, but the TSA root was NOT pinned out of band: the chain was checked for internal consistency only. Supply --tsa-root-fingerprint to anchor it."
    },
    {
      "id": "system-chain",
      "ok": true,
      "severity": "info",
      "message": "3 system event(s) linked and attested"
    },
    {
      "id": "commitments",
      "ok": true,
      "severity": "info",
      "message": "1 salted commitment(s) well-formed"
    }
  ],
  "errorCount": 0,
  "warningCount": 3,
  "verifiedClaims": [
    "format",
    "trust.keys",
    "revocation",
    "manifest.signature",
    "manifest.coverage",
    "contents",
    "signatures",
    "chain",
    "attestation",
    "evaluations",
    "receipts",
    "transparency",
    "system-chain",
    "commitments"
  ],
  "unverifiedClaims": [],
  "warningClaims": [
    "revocation",
    "synthetic",
    "timestamp"
  ],
  "limits": "A valid result means: these records were signed by the trusted key(s), have not been altered since, are internally consistent, and each recorded decision follows deterministically from its recorded inputs. It does not mean the underlying facts are true or that every event was recorded (docs/CRYPTOGRAPHY.md section 6)."
}
EXIT=0
$ python3 examples/licensing-decision/tamper-evidence.py tests/fixtures/tsa/v2-package-cms.json /tmp/v2-package-cms-tampered.json
tampered: evaluation gev_f632093d18234c60b6d972bc2d1a85ca: decision 'PERMIT' -> 'DENY'
wrote /tmp/v2-package-cms-tampered.json (original tests/fixtures/tsa/v2-package-cms.json untouched)
Verify the tampered copy on the Verify page: it must report Not valid.
EXIT=0
$ node verifier/aletheia-verify.mjs /tmp/v2-package-cms-tampered.json --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
{
  "valid": false,
  "trust": "trusted-keys-file",
  "summary": {
    "formatVersion": 2,
    "trust": "trusted-keys-file",
    "revokedKeyIds": [],
    "revocationLists": [
      {
        "source": "embedded",
        "issuedAt": "2026-11-21T12:00:00.000Z",
        "entries": 0
      }
    ],
    "matterId": "mat_d68ac34b16a34346ac6902c55469c941",
    "matterReference": "M-2026-096889",
    "institution": "Test Legal Aid (synthetic)",
    "exportMode": "full",
    "isSyntheticData": true,
    "generatedAt": "2026-11-20T15:00:00.000Z",
    "keyId": "ed25519:ff1cea153766999791d8b3dff681eb76",
    "counts": {
      "events": 10,
      "evaluations": 2,
      "exportReceipts": 1,
      "approvals": 1,
      "consents": 0,
      "replayVerifications": 0,
      "ledgerRecords": 0,
      "documents": 1
    }
  },
  "checks": [
    {
      "id": "format",
      "ok": true,
      "severity": "info",
      "message": "aletheia.evidence-package/v2"
    },
    {
      "id": "trust.keys",
      "ok": true,
      "severity": "info",
      "message": "1 trusted key(s) loaded"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "warning",
      "message": "v2 manifest does not commit to its embedded revocation list (revocationListHash missing) — the list is unbound: it was verified by signature, but a swapped list cannot be detected; re-export to bind it"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "info",
      "message": "embedded revocation list verified (0 entries, issued 2026-11-21T12:00:00.000Z)"
    },
    {
      "id": "manifest.signature",
      "ok": true,
      "severity": "info",
      "message": "manifest signed by ed25519:ff1cea153766999791d8b3dff681eb76"
    },
    {
      "id": "synthetic",
      "ok": true,
      "severity": "warning",
      "message": "This package contains synthetic demonstration data."
    },
    {
      "id": "manifest.coverage",
      "ok": false,
      "severity": "error",
      "message": "evaluations/gev_f632093d18234c60b6d972bc2d1a85ca does not match its manifest hash (modified)"
    },
    {
      "id": "contents",
      "ok": true,
      "severity": "info",
      "message": "1 document(s) match their hashes"
    },
    {
      "id": "signatures",
      "ok": false,
      "severity": "error",
      "message": "evaluations/gev_f632093d18234c60b6d972bc2d1a85ca: BAD_SIGNATURE"
    },
    {
      "id": "chain",
      "ok": true,
      "severity": "info",
      "message": "10 event(s) linked; head matches the signed manifest"
    },
    {
      "id": "attestation",
      "ok": false,
      "severity": "error",
      "message": "evaluations/gev_f632093d18234c60b6d972bc2d1a85ca has no attesting event in the matter's hash chain"
    },
    {
      "id": "evaluations",
      "ok": false,
      "severity": "error",
      "message": "gev_f632093d18234c60b6d972bc2d1a85ca: replay produced PERMIT [] but the record says DENY []"
    },
    {
      "id": "receipts",
      "ok": false,
      "severity": "error",
      "message": "rcp_9662c8e694b6462c953b630773967635: authorizing evaluation hash mismatch"
    },
    {
      "id": "receipts",
      "ok": false,
      "severity": "error",
      "message": "rcp_9662c8e694b6462c953b630773967635: execution was not authorized by an execute-phase PERMIT"
    },
    {
      "id": "transparency",
      "ok": true,
      "severity": "info",
      "message": "manifest leaf 0 included in signed tree head (size 1)"
    },
    {
      "id": "timestamp",
      "ok": true,
      "severity": "warning",
      "message": "CMS timestamp token verified, but the TSA root was NOT pinned out of band: the chain was checked for internal consistency only. Supply --tsa-root-fingerprint to anchor it."
    },
    {
      "id": "system-chain",
      "ok": true,
      "severity": "info",
      "message": "3 system event(s) linked and attested"
    },
    {
      "id": "commitments",
      "ok": true,
      "severity": "info",
      "message": "1 salted commitment(s) well-formed"
    }
  ],
  "errorCount": 6,
  "warningCount": 3,
  "verifiedClaims": [
    "format",
    "trust.keys",
    "revocation",
    "manifest.signature",
    "contents",
    "chain",
    "transparency",
    "system-chain",
    "commitments"
  ],
  "unverifiedClaims": [
    "manifest.coverage",
    "signatures",
    "attestation",
    "evaluations",
    "receipts"
  ],
  "warningClaims": [
    "revocation",
    "synthetic",
    "timestamp"
  ],
  "limits": "A valid result means: these records were signed by the trusted key(s), have not been altered since, are internally consistent, and each recorded decision follows deterministically from its recorded inputs. It does not mean the underlying facts are true or that every event was recorded (docs/CRYPTOGRAPHY.md section 6)."
}
EXIT=1
$ python3 -I verifier/python/aletheia_verify.py /tmp/v2-package-cms-tampered.json --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
{
  "valid": false,
  "trust": "trusted-keys-file",
  "summary": {
    "formatVersion": 2,
    "trust": "trusted-keys-file",
    "revokedKeyIds": [],
    "revocationLists": [
      {
        "source": "embedded",
        "issuedAt": "2026-11-21T12:00:00.000Z",
        "entries": 0
      }
    ],
    "matterId": "mat_d68ac34b16a34346ac6902c55469c941",
    "matterReference": "M-2026-096889",
    "exportMode": "full",
    "isSyntheticData": true,
    "generatedAt": "2026-11-20T15:00:00.000Z"
  },
  "checks": [
    {
      "id": "format",
      "ok": true,
      "severity": "info",
      "message": "aletheia.evidence-package/v2"
    },
    {
      "id": "trust.keys",
      "ok": true,
      "severity": "info",
      "message": "1 trusted key(s) loaded"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "warning",
      "message": "v2 manifest does not commit to its embedded revocation list (revocationListHash missing) \u2014 the list is unbound: it was verified by signature, but a swapped list cannot be detected; re-export to bind it"
    },
    {
      "id": "revocation",
      "ok": true,
      "severity": "info",
      "message": "embedded revocation list verified (0 entries, issued 2026-11-21T12:00:00.000Z)"
    },
    {
      "id": "manifest.signature",
      "ok": true,
      "severity": "info",
      "message": "manifest signed by ed25519:ff1cea153766999791d8b3dff681eb76"
    },
    {
      "id": "synthetic",
      "ok": true,
      "severity": "warning",
      "message": "This package contains synthetic demonstration data."
    },
    {
      "id": "manifest.coverage",
      "ok": false,
      "severity": "error",
      "message": "evaluations/gev_f632093d18234c60b6d972bc2d1a85ca does not match its manifest hash (modified)"
    },
    {
      "id": "contents",
      "ok": true,
      "severity": "info",
      "message": "documents match their hashes"
    },
    {
      "id": "signatures",
      "ok": false,
      "severity": "error",
      "message": "evaluations/gev_f632093d18234c60b6d972bc2d1a85ca: BAD_SIGNATURE"
    },
    {
      "id": "chain",
      "ok": true,
      "severity": "info",
      "message": "10 event(s) linked; head matches the signed manifest"
    },
    {
      "id": "attestation",
      "ok": false,
      "severity": "error",
      "message": "evaluations/gev_f632093d18234c60b6d972bc2d1a85ca has no attesting event in the hash chain"
    },
    {
      "id": "evaluations",
      "ok": false,
      "severity": "error",
      "message": "gev_f632093d18234c60b6d972bc2d1a85ca: independent replay produced PERMIT [] but the record says DENY []"
    },
    {
      "id": "receipts",
      "ok": false,
      "severity": "error",
      "message": "rcp_9662c8e694b6462c953b630773967635: authorizing evaluation hash mismatch"
    },
    {
      "id": "receipts",
      "ok": false,
      "severity": "error",
      "message": "rcp_9662c8e694b6462c953b630773967635: execution was not authorized by an execute-phase PERMIT"
    },
    {
      "id": "transparency",
      "ok": true,
      "severity": "info",
      "message": "manifest leaf 0 included in signed tree head (size 1)"
    },
    {
      "id": "timestamp",
      "ok": true,
      "severity": "warning",
      "message": "CMS timestamp token verified, but the TSA root was NOT pinned out of band: the chain was checked for internal consistency only. Supply --tsa-root-fingerprint to anchor it."
    },
    {
      "id": "system-chain",
      "ok": true,
      "severity": "info",
      "message": "3 system event(s) linked and attested"
    },
    {
      "id": "commitments",
      "ok": true,
      "severity": "info",
      "message": "1 salted commitment(s) well-formed"
    }
  ],
  "errorCount": 6,
  "warningCount": 3,
  "verifiedClaims": [
    "format",
    "trust.keys",
    "revocation",
    "manifest.signature",
    "contents",
    "chain",
    "transparency",
    "system-chain",
    "commitments"
  ],
  "unverifiedClaims": [
    "manifest.coverage",
    "signatures",
    "attestation",
    "evaluations",
    "receipts"
  ],
  "warningClaims": [
    "revocation",
    "synthetic",
    "timestamp"
  ],
  "limits": "A valid result means: these records were signed by the trusted key(s), have not been altered since, are internally consistent, and each recorded decision follows deterministically from its recorded inputs. It does not mean the underlying facts are true or that every event was recorded (docs/CRYPTOGRAPHY.md section 6)."
}
EXIT=1
$ python3 -I verifier/python/test_aletheia_verify.py
test_escaping (__main__.CanonicalTests.test_escaping) ... ok
test_key_order_is_utf16 (__main__.CanonicalTests.test_key_order_is_utf16) ... ok
test_rejects_floats_and_big_ints (__main__.CanonicalTests.test_rejects_floats_and_big_ints) ... ok
test_crl_parsing_and_revocation_check (__main__.CmsTsaTests.test_crl_parsing_and_revocation_check)
CRL parsing mirror (v21, V18-EVID-004). ... ok
test_negative_cases_with_exact_reasons (__main__.CmsTsaTests.test_negative_cases_with_exact_reasons) ... ok
test_v2_package_with_cms_timestamp (__main__.CmsTsaTests.test_v2_package_with_cms_timestamp) ... ok
test_valid_ecdsa_token (__main__.CmsTsaTests.test_valid_ecdsa_token) ... ok
test_valid_rsa_token_pinned_and_unpinned (__main__.CmsTsaTests.test_valid_rsa_token_pinned_and_unpinned) ... ok
test_agrees_with_openssl_on_random_inputs (__main__.Ed25519Tests.test_agrees_with_openssl_on_random_inputs) ... skipped 'cryptography package not available for this Python'
test_rejects_non_canonical_s (__main__.Ed25519Tests.test_rejects_non_canonical_s) ... ok
test_rfc8032_vectors (__main__.Ed25519Tests.test_rfc8032_vectors) ... ok
test_categories_and_ordinals (__main__.ScanTests.test_categories_and_ordinals) ... ok
test_linear_time_on_crafted_input (__main__.ScanTests.test_linear_time_on_crafted_input) ... ok
test_lookalike_characters_and_common_formats (__main__.ScanTests.test_lookalike_characters_and_common_formats) ... ok
test_luhn_filters_random_digits (__main__.ScanTests.test_luhn_filters_random_digits) ... ok

----------------------------------------------------------------------
Ran 15 tests in 1.517s

OK (skipped=1)
self-test passed
EXIT=0

```

### 3.1 Result summary (from the outputs above)

| Step | Command (short) | Exit | Result |
|---|---|---|---|
| 1 | JS verifier, valid package | 0 | `valid=true`, `trust=trusted-keys-file`, 14 verifiedClaims, 0 unverified, warnings [revocation, synthetic, timestamp] — matches documented expectation exactly |
| 2 | Python verifier, valid package | 0 | Identical verified / unverified / warning claim sets to step 1 |
| 3 | Tamper script | 0 | `tampered: evaluation gev_f632093d18234c60b6d972bc2d1a85ca: decision 'PERMIT' -> 'DENY'` |
| 4 | JS verifier, tampered package | 1 | `valid=false`, unverified [manifest.coverage, signatures, attestation, evaluations, receipts] — matches documented expectation exactly |
| 5 | Python verifier, tampered package | 1 | Identical unverified / warning claim sets to step 4 |
| 6 | Python self-test `python3 -I verifier/python/test_aletheia_verify.py` | 0 | `Ran 15 tests … OK (skipped=1)`, `self-test passed` — the 1 skip is `test_agrees_with_openssl_on_random_inputs` ("cryptography package not available for this Python"), same skip as the v22 validator's run |

---

## 4. Brief §8 — claims that must NOT be accepted without evidence: agent self-review assessment

For each item: does the tree's current docs/code present it **honestly**?

1. **"v22 fixes D1/D2/D4/D5–D8"** — Presented honestly *with caveats in the brief itself* (§8 item 1 warns the PG/CLI paths had not run; §10 updates dated 2026-11-28 partly supersede that). This self-review verified D1/D4 in code (Q3, Q5) and did **not** execute D2's CLI path (Q4 = NOT VERIFIED).
2. **"Production TSA supported"** — Honest. No doc found claims it; CRYPTOGRAPHY §§8–9 and brief §8 item 2 state only a local openssl TSA with TEST ONLY PKI was ever verified, freetsa is an example only.
3. **"OCSP revocation checking"** — Honest. Code and docs agree OCSP is **not implemented**: `core/cms.js` / `tsa.ts` only extract responder URLs and emit the exact `openssl ocsp` command; CRYPTOGRAPHY §8/§9 say so plainly.
4. **"Cloud KMS"** — **OVERSTATED IN THE NEGATIVE / INTERNALLY CONTRADICTORY — flagged.** Brief §8 item 4 ("adapter not built") and CRYPTOGRAPHY §9 ("No cloud KMS adapter was built") contradict CRYPTOGRAPHY §7, brief §3, and the code (`CloudKmsSigner` in `signer.ts`). Correct statement: adapter **is** implemented; only the test-only mock KMS (127.0.0.1, in-memory key) was ever used; no real KMS. See Q18.
5. **"Real HSM"** — Honest. The in-memory backend is labelled "SoftHSM2-style test backend … not SoftHSM2, not an HSM" in code and docs; real SoftHSM2 2.6.1 use is claimed only for the v21 key service.
6. **"External anchoring of the Merkle log"** — Honest. Docs state it is not done; the log is a development-scale file store, no independent witnesses.
7. **"Envelope encryption protects stored content at rest"** — Honest / partial, as required. `src/server/crypto/envelope.ts` header: "The plaintext contents row is still written … Treat this as at-rest defence in depth for the envelope copy, not as proof that no plaintext copy exists." CRYPTOGRAPHY and brief §6 say the same.
8. **"Post-purge export verifies"** — Docs state it does **not** verify by design (ADR 014, brief §6/§8 item 8). Not independently checked in this self-review (no purge fixture exercised).
9. **"Release keystore is HSM/KMS-backed in production"** — Honest. Docs state it is file-based by design and outside the production guard (Q7).
10. **"Verifiers prove facts / decisions / legal compliance"** — Honest. CRYPTOGRAPHY §6 lists all seven non-claims, and both verifiers print the short form (`RESULT_LIMITS` / `limits` field) with every result — visible in the executed outputs in §3.
11. **"Docker image / compose verified for v22"** — Not a crypto claim and **not checked** in this self-review; the brief's own statement (image exists, `docker compose up` never run) was left as-is.
12. **"Client coverage / mutation / 20-repeat for v22"** — Not a crypto claim and **not re-run** in this self-review; brief §8 item 12 (updated 2026-11-28) cites `BUILD_VALIDATION.json` numbers with the 80% branch-coverage target explicitly NOT met at that measurement.

---

## 5. Discrepancies found (consolidated)

| # | Severity (agent assessment) | Discrepancy | Location |
|---|---|---|---|
| D-A | Medium | Python `check_crl_revocation()` returns `checked: True` without ever verifying the CRL signature; its docstring promises signature verification via an `issuer_spki_raw` parameter that does not exist in the function signature. Docs describe it as the mirror of the JS/TS CRL path, which *does* verify. | `verifier/python/aletheia_verify.py` `check_crl_revocation()`; cf. `src/server/crypto/tsa.ts` `checkChainRevocation()` |
| D-B | Low | Non-canonical `s` (`s < L`) rejection is explicit only in the Python verifier; JS verifier and server rely on WebCrypto/OpenSSL behaviour with no in-tree check, while brief §3.1 states rejection as a system property. | `core/verify-core.js` `ed25519Verify()`; `src/server/crypto/signing.ts` `verifyEnvelope()`; cf. `verifier/python/aletheia_verify.py` `ed25519_verify()` |
| D-C | Low | Nesting ≤200 and duplicate-name rejection are parser properties (`parseEvidenceJson` / `parse_evidence_json`), not properties of `canonicalize()` as brief §3's table implies; a direct canonicaliser caller gets neither guard. | `core/canonical.js` `canonicalize()`; `core/verify-core.js` `parseEvidenceJson()` |
| D-D | Low | Cloud KMS: "adapter not built" (brief §8 item 4; CRYPTOGRAPHY §9) contradicts the implemented `CloudKmsSigner` (CRYPTOGRAPHY §7; brief §3). Wording should be "adapter implemented, mock-only, never a real KMS". | `docs/CRYPTOGRAPHY.md` §§7/9; brief §8 item 4; `src/server/crypto/signer.ts` `CloudKmsSigner` |
| D-E | Low | `CMS_TOKEN_NOT_SUPPORTED`: CRYPTOGRAPHY §8 says the old behaviour "is gone", but the server `TsaClient.parseResponse()` still returns that reason when no pin is configured (fail-closed rejection; offline verifiers unaffected). `tsa.ts` header still describes it. | `src/server/crypto/tsa.ts` `TsaClient.parseResponse()`; `docs/CRYPTOGRAPHY.md` §8 |
| D-F | Info | `docs/CRYPTOGRAPHY.md` title still reads "Cryptography in v17" although §§7–9 cover v19–v21 and the brief cites it as the v22 spec. Stale framing only. | `docs/CRYPTOGRAPHY.md` title / §5 |
| D-G | Info | Python verifier `summary` omits JS summary fields (`institution`, `keyId`, `counts`) on the §5.2 fixture. Checks and claim sets are identical; summaries are not byte-identical, despite "identical claims" phrasing being easy to over-read as "identical output". | Executed outputs, §3 steps 1–2 |

---

## 6. Items that remain for the human reviewer

1. **Q4 / D2 end-to-end:** run `aletheia verify-chains` yourself against a provisioned (Postgres) deployment, or explicitly record it as not run. This self-review read the code only.
2. **Q3 residual:** decide whether the *warning-only* treatment of unbound (v21-era) revocation lists is sufficient, given a swapped validly-signed list cannot be detected for those exports.
3. **Q7 residual:** judge the release keystore's exclusion from the production guard, the SERIALIZABLE-transaction gate signing (ADR 020), and the key-service signer cache surviving rotation until restart — none live-tested here.
4. **D-A (Python CRL):** decide severity and whether `check_crl_revocation()` must verify the CRL signature (or return `checked: False` with an explicit "signature not checked" reason) before any reliance on the Python mirror for CRL status.
5. **D-B:** decide whether the JS verifier/server must reject `s >= L` explicitly in-tree rather than relying on WebCrypto/OpenSSL.
6. **Live backends not re-run here:** key-service against a real SoftHSM2 token, live local TSA (`scripts/tsa-live-verify.mjs`), TSA revocation suite, and the adversarial crypto suite — the brief §9 report requires the reviewer to run (or record as not run) each of these.
7. **Q14 / Q16 scope limits:** a whole-tree proof that no unsalted hash of a short/predictable value is ever used for a redacted item, and an exhaustive password/hash leak audit across all logs, error responses and evidence packages, were beyond this code read.
8. **Q13 interaction:** probe whether the migration checkpoint's `legacyCount` skip in the server's `verifyAuthenticatedChain()` can be abused in combination with a compromised/erroneous checkpoint, beyond the verifier checks confirmed here.
9. **No v22-native fixture:** there is still no in-tree v22 evidence package with a *bound* revocation list (`revocationListHash`) to demo Q3's positive path against — the §5.2 fixture is the v21-era unbound one (brief §10 gap 5).
10. **Gate B3 itself:** a named, independent human reviewer must complete the brief §9 sign-off form. **This agent self-review does not close gate B3 — B3 remains PENDING — HUMAN.**

