**v18 development compatibility notice:** This document still specifies the v1 package. Both v18 reference verifiers accept actual v17 v1 packages. Detached matter-event signatures added in v18 are **not** included in this format; v2 with Merkle proofs and RFC 3161 timestamps is NOT IMPLEMENTED.

> **v19 update (Workstream 3):** evidence format **v2 is now implemented** — see §11 below, the machine-readable schema at `evidence/v19/evidence-package-v2.schema.json`, and the 100-vector conformance corpus at `evidence/v19/conformance/` (50 positive, 50 negative, verified by BOTH verifiers; results in `evidence/v19/crypto-conformance-js.json` and `crypto-conformance-py.json`). v1 packages remain valid and are still verified exactly as specified in §1–§10. The notice above is retained verbatim for the v1 specification; v2 is an additive superset, not a replacement.

# Evidence package format and verification specification (v1)

This document is sufficient to write an independent verifier. Two exist already, written from it:

- `verifier/aletheia-verify.mjs` (JavaScript, uses `core/verify-core.js`; runs in Node.js, tested on 22.23.5
  and 24.22.3, or in a browser with WebCrypto Ed25519)
- `verifier/python/aletheia_verify.py` (Python 3 standard library only; its own Ed25519, canonical JSON,
  gate decision function and redaction scan; shares no code with the JavaScript verifier)

`tests/integration/cross-implementation.test.ts` checks that the two agree byte-for-byte on 900
randomized inputs, and `tests/integration/evidence-tamper.test.ts` checks that both accept authentic
packages and reject 18 kinds of modification.

## 1. What you need

| Input | Source | Trusted? |
|---|---|---|
| The evidence package (one JSON file) | Anyone: the institution, a party, a court filing | No. Verification establishes what can be trusted about it. |
| The institution's trusted-keys file, or a key fingerprint | A channel you already trust: the institution's website, a signed letter, a phone call | Yes. This is your trust anchor. |

You do **not** need access to the Aletheia server, its database, its private key, its configuration, or
any network service.

The package embeds a copy of the institution's keyset (`embeddedKeyset`) for convenience. **Do not trust
it.** Anyone who forges a package can embed their own key. Verifying against the embedded keyset only
shows internal consistency; both verifiers mark that mode `embedded-keys-UNTRUSTED` and warn.

A key fingerprint, used instead of the trusted-keys file, authenticates which key signed but not that key's
status: with only a fingerprint, the status and validity period come from the package's embedded keyset,
which the package's author controls. A key the institution has since revoked would therefore still verify.
Both verifiers warn about this in fingerprint mode, and refuse a fingerprint and a trusted-keys file
together. Use the institution's current trusted-keys file whenever revocation matters.

## 2. Canonical JSON

Every hash and signature is computed over canonical JSON, a restriction of RFC 8785 (JCS):

1. Permitted values: `null`, `true`, `false`, strings, integers with absolute value ≤ 2^53 − 1, arrays,
   objects. Anything else, including any non-integer number, negative zero, or a string containing a lone
   UTF-16 surrogate, is an error.
2. Objects: members sorted by their names compared as sequences of **UTF-16 code units** (JCS §3.2.3); no
   duplicate names.
3. Strings: `"` and `\` escaped; U+0008, U+0009, U+000A, U+000C, U+000D written `\b \t \n \f \r`; other
   characters below U+0020 written `\u00xx` with lowercase hex; everything else written as-is in UTF-8.
4. No whitespace anywhere. Integers in plain decimal.

**Parsing a package.** Before anything else, a verifier must decode the file as UTF-8, rejecting invalid
byte sequences (a lenient decoder replaces them, so two programs could read different text) and a
byte-order mark, and parse it strictly: it must reject duplicate member names in any object (parsers disagree on which value wins, so a duplicate lets one
file say two things), any number written with a fraction or an exponent (even `1.0`), integers beyond
2^53 − 1, negative zero, `NaN` and `Infinity`, and nesting deeper than 200 levels. Such a file is invalid.
Both reference verifiers do this (`parseEvidenceJson` in `core/verify-core.js`, `parse_evidence_json` in
the Python verifier), so they give the same verdict on the same bytes.

`H(x)` below means the lowercase hex SHA-256 of the UTF-8 bytes of canonical JSON of `x`.

## 3. Package structure

```json
{
  "format": "aletheia.evidence-package/v1",
  "notice": "...",
  "manifest": { "payload": { ...VerificationManifest... }, "signature": { ...Signature... } },
  "records": {
    "matterCreation": [ ... ], "recommendations": [ ... ], "actionRevisions": [ ... ],
    "approvals": [ ... ], "approvalRevocations": [ ... ], "consents": [ ... ], "consentRevocations": [ ... ],
    "redactionReviews": [ ... ], "policyVersions": [ ... ],
    "evaluations": [ envelope, ... ], "exportReceipts": [ envelope, ... ],
    "replayVerifications": [ envelope, ... ], "ledgerRecords": [ envelope, ... ],
    "events": [ ... ]
  },
  "contents": { "<sha256 of document>": "<document text>", ... },
  "embeddedKeyset": { ...trusted-keys file... }
}
```

The package has exactly these six top-level members, and exactly these 14 collections. `contents` is empty in
a `hashes-only` export. `notice` is not signed, so it must be exactly one of two fixed texts, the synthetic
one if and only if the manifest's `isSyntheticData` is true:

- `Verify with a trusted copy of the institution's public keys, not the embedded keyset.`
- `SYNTHETIC DEMONSTRATION DATA. Verify with a trusted copy of the institution's public keys, not the embedded keyset.`

## 4. Signatures

A signed record is an envelope:

```json
{ "payload": { "schema": "aletheia.<type>/v1", ... },
  "signature": { "alg": "Ed25519", "keyId": "ed25519:<32 hex>", "signedAt": "<ISO-8601 UTC ms>", "value": "<base64url>" } }
```

The signed message is the UTF-8 bytes of

```
"aletheia-proofos/v1/signature\n" + canonical({ "alg": alg, "keyId": keyId, "payload": payload, "signedAt": signedAt })
```

The signature is Ed25519 (RFC 8032, pure Ed25519, no pre-hash) over those bytes. The prefix gives domain
separation. Binding `alg`, `keyId` and `signedAt` means none of them can be altered. Every payload names
its own `schema`, so a signature over one record type cannot be presented as another.

A signature is **accepted** only if all of the following hold:

1. `alg` is `Ed25519`.
2. `keyId` is present in your trusted keys.
3. That key's `status` is not `revoked`. Revocation means "assume compromised", so it applies to every
   signature, including ones dated before revocation, because a compromised key can backdate `signedAt`.
4. `validFrom ≤ signedAt ≤ validUntil` (no upper bound while `validUntil` is null).
5. The Ed25519 verification equation holds, with `s < L` (signatures with non-canonical `s` are rejected).

## 5. Trusted keys file

```json
{ "format": "aletheia.trusted-keys/v1", "issuer": "...", "generatedAt": "...",
  "keys": [ { "keyId": "ed25519:…", "alg": "Ed25519", "publicKey": "<base64url raw 32 bytes>",
              "fingerprint": "<hex SHA-256 of raw public key>", "status": "active|retired|revoked",
              "validFrom": "…", "validUntil": null, "revokedAt": null, "revocationReason": null } ] }
```

Check every key before using it: `fingerprint == hex(SHA-256(publicKey))` and
`keyId == "ed25519:" + fingerprint[0:32]`. To pin by fingerprint instead of using a file, take the
embedded keyset and keep only keys whose fingerprint you were given independently.

## 6. Verification algorithm

A package is **valid** only if every step passes. Both reference verifiers report each step.

1. **Format**: the file parses strictly (§2); `format` is correct; there are no other top-level members;
   all 14 collections are arrays and there are no others; `notice` is the fixed text (§3).
2. **Manifest signature**: verify `manifest` as in §4. Its payload has `schema`
   `aletheia.verification-manifest/v1`.
3. **Manifest coverage**: for every item in every collection, compute `H(item)`. The item's ID is:
   `eventId` for events; the payload's `evaluationId` for evaluations, `receiptId` for receipts, `replayId`
   for replay verifications and `ledgerRecordId` for ledger records; `policyId@version` for policy
   versions; `actionId#revision` for action revisions; otherwise `id`. No `(collection, id)` may occur
   twice in the package, and each must appear exactly once in `manifest.entries` with an equal `sha256`;
   every manifest entry must correspond to an item. Every record must name the manifest's `matterId`.
4. **Contents**: each hash in `manifest.contentHashes` must be a key of `contents` whose value hashes
   (plain SHA-256 of the UTF-8 text) to that key. There must be no extra keys. In `full` mode, every
   action revision's `payloadHash` must be included. In `hashes-only` mode, `contents` is empty.
5. **Record signatures**: every envelope in `evaluations`, `exportReceipts`, `replayVerifications` and
   `ledgerRecords` verifies (§4).
6. **Hash chain**: events have `seq` 1…n in order, `prevHash` of event 1 is `null`, and each later
   `prevHash` equals the previous `eventHash`. `payloadHash == H(payload)`, and
   `eventHash == H({scope, seq, eventId, type, occurredAt, actor, payloadHash, subjectHash, prevHash})`.
   `manifest.chainHead` equals the last event's `{seq, eventHash}`.
7. **Attestation**: every record except policy versions has an event in the chain whose `subjectHash` is
   the record's hash (for envelopes, `H(envelope)`), of the matching type: `matter.created`,
   `recommendation.recorded`, `action.created|action.revised|action.withdrawn`, `approval.recorded`,
   `approval.revoked`, `consent.recorded`, `consent.revoked`, `redaction_review.recorded`,
   `gate.evaluated`, `receipt.issued`, `replay.recorded`, `matter.finalized`.
8. **Policies**: each policy version satisfies `definitionHash == H(definition)`.
9. **Evaluations**: for each `aletheia.release-gate-evaluation/v1` payload:
   - `inputSnapshotHash == H(inputSnapshot)`, and the snapshot names this matter and action.
   - The referenced policy version is present and its `definitionHash` equals both `policyRef.definitionHash`
     and `inputSnapshot.policy.definitionHash`.
   - Every approval, consent and redaction-review reference resolves to a record in the package with that
     exact record hash, attested in the chain **before** the evaluation's own `gate.evaluated` event.
   - Facts recorded in the snapshot agree with the records: each approval's reviewer, decision, revision,
     payload hash, policy version, `createdAt` and `expiresAt`. The snapshot's `revoked` flag for each
     approval and consent equals "a revocation event for it precedes this evaluation in the chain".
   - In `full` mode, re-scanning the document (§8) gives exactly `inputSnapshot.redaction.findings`.
   - **Replay**: `decide(inputSnapshot, policyDefinition)` (§7) gives the recorded `decision`, `reasons`
     and `checks`, compared as canonical JSON.
10. **Receipts**: each `aletheia.export-receipt/v1` names an authorizing evaluation in the package that is
    a `PERMIT` in phase `execute` for the same action, with matching envelope hash, payload hash, revision
    and recipient. It also names a dispatch evaluation (phase `dispatch`) whose decision matches
    `dispatchAuthorization.decision`. `DELIVERED` requires that decision to be `PERMIT`; `HALTED` requires
    `DENY`, and its `outcomeDetail.code` must be `DISPATCH_GATE_DENIED` when `outcomeDetail.attempts` is 1
    (nothing was ever sent) and `DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS` when it is greater (an
    earlier attempt was not confirmed, so the recipient may have the document). `FAILED` means delivery was
    not confirmed after the maximum number of attempts; `outcomeDetail.code` gives the last error.
11. **Replay records and ledger**: each replay verification names an evaluation present with that envelope
    hash. The ledger record's `chainHead` equals the event at that sequence number, and every evaluation
    and receipt it lists is present with the listed envelope hash.

Warnings, which do not make a package invalid: synthetic demonstration data; embedded (untrusted) keys;
fingerprint mode (revocation status unchecked). The v2 checks add more: an unbound or missing revocation
list (§11.3), an unpinned or self-asserted timestamp authority (§11.2), a missing transparency log entry
(§11.1) or system chain (§11.4).

**Fail-closed mode** (`--fail-closed`, added in v23): every warning above except the synthetic-data
notice is reported as an error instead — the package is invalid and the warned claim is unverified.
The verification itself is unchanged: no step is added, removed or loosened; only the severity of
warnings changes. The synthetic-data notice stays a warning in both modes because it classifies the
package's contents rather than reporting a verification gap (the report's summary still carries
`isSyntheticData`). Both reference verifiers implement the identical rule and agree on the resulting
claim lists; the report records the mode in its `failClosed` field.

## 7. The decision function

`decide(snapshot, policyDefinition)` is specified by `core/gate-decision.js` and independently by
`decide()` in `verifier/python/aletheia_verify.py`. It evaluates 11 checks in a fixed order (`snapshot`,
`policy.active`, `policy.integrity`, `policy.rule`, `matter.state`, `action.state`,
`requester.authority`, `approvals`, `consent`, `redaction`, `recipient`). It returns `PERMIT` only if all
11 are present and passed. Any internal error returns `DENY` with a single `POLICY_EVALUATION_ERROR`
check whose `detail` is `{}`. The rules are written out in `docs/AUTHORIZATION.md` §3.

## 8. Redaction scan

Before matching, a fixed table maps look-alike characters to ASCII one for one (Unicode dashes and minus
signs to `-`, Unicode spaces such as no-break space to a space, fullwidth, Arabic-Indic, Devanagari and
Bengali digits to `0`–`9`, and a few fullwidth punctuation marks); the table is `LOOKALIKES` in
`core/redaction-scan.js` and `_build_lookalikes` in the Python verifier. Seven detectors then run in this
fixed order: `ssn`, `payment_card` (13–19 digits passing the Luhn check), `bank_account`, `alien_number`,
`date_of_birth`, `phone`, `email`. The patterns are in `core/redaction-scan.js`, use only ASCII character
classes, and run in time linear in the length of the text (`tests/unit/redaction-performance.test.ts`).
Each finding's fingerprint is `<category>#<n>`, where n counts that category's matches in document order
from 1. Findings are listed category by category in detector order. Offsets are never part of the evidence.

## 9. Record schemas

| Collection | `schema` | Identifies |
|---|---|---|
| matterCreation | `aletheia.matter/v1` | Matter as created |
| recommendations | `aletheia.recommendation/v1` | Advisory output (always `advisoryOnly: true`; `source.isAiModel` says what produced it) |
| actionRevisions | `aletheia.action-revision/v1` | One immutable version of what would be released (type, recipient, payload hash) |
| approvals / approvalRevocations | `aletheia.approval/v1` / `aletheia.approval-revocation/v1` | A human decision bound to revision, payload hash and policy version |
| consents / consentRevocations | `aletheia.consent/v1` / `aletheia.consent-revocation/v1` | Client consent, its scope and optional recipient |
| redactionReviews | `aletheia.redaction-review/v1` | Reviewer's clearance of one payload hash, with acknowledged findings |
| policyVersions | `aletheia.policy-version/v1` | An immutable policy version and its definition hash |
| evaluations | `aletheia.release-gate-evaluation/v1` | Signed gate decision with its full input snapshot |
| exportReceipts | `aletheia.export-receipt/v1` | Signed outcome of a release: DELIVERED, HALTED or FAILED |
| replayVerifications | `aletheia.replay-verification/v1` | Signed result of re-running a recorded decision |
| ledgerRecords | `aletheia.matter-ledger-record/v1` | Signed seal over the matter's chain at closing |
| (manifest) | `aletheia.verification-manifest/v1` | Signed list of every item's hash |

## 10. What a valid result means

See `docs/CRYPTOGRAPHY.md` §6. In short, a valid result means:

- these records were signed by keys you trust;
- they have not changed since;
- they are mutually consistent;
- each recorded decision follows deterministically from its recorded inputs.

It does not mean the recorded facts are true, that the people involved acted properly, or that nothing went unrecorded.

## 11. Evidence format v2 (added in v19, Workstream 3)

v2 is v1 plus seven optional top-level members. Every v1 rule (§2–§10) still
applies unchanged: same canonical JSON, same signature domain, same record
schemas, same hash chain, same replay. A v2 package is valid only if it is a
valid v1 package **and** every present v2 section verifies as below. A v2
section that is absent is reported as a warning (except `timestamp`, whose
absence must be explained by a non-empty `timestampUnavailableReason`, and
`revocationList`, whose absence means "no list supplied" — the trusted-keys
file's own revocation status still applies).

- `format` is `aletheia.evidence-package/v2`; the manifest payload schema is
  `aletheia.verification-manifest/v2` and carries one extra member,
  `formatVersion: 2`. The manifest is re-signed; its `entries` and
  `chainHead` cover exactly the same items as v1.
- Machine-readable schema: `evidence/v19/evidence-package-v2.schema.json`
  (structure only; it does not verify signatures, hashes or proofs).
- Migration from v1: re-sign the manifest with schema v2 (entries unchanged
  unless envelopes were re-signed — see `scripts/generate-v2-conformance.mjs`
  for the exact repair order: cross-references, then event subjectHashes and
  the chain, then manifest entries and chainHead, then the manifest
  signature). Server-side: `buildEvidencePackageV2()` in
  `src/server/proofspine/export-v2.ts` upgrades a v1 package built by
  `buildEvidencePackage()`.

### 11.1 Transparency log (`transparencyLog`)

RFC 9162-style signed Merkle log (`core/merkle-log.js`, Python mirror
`verifier/python/merkle_log.py`):

- Leaf hash `SHA-256(0x00 || leaf)`, node hash `SHA-256(0x01 || left || right)`,
  odd leaf promoted unchanged. The empty-tree root is SHA-256 of the empty
  string (documented convention; RFC 9162 leaves it undefined).
- The leaf for a package is the UTF-8 bytes of the manifest envelope hash
  (hex). `transparencyLog` carries `leafIndex`, `leafHash` (SHA-256 of the
  leaf bytes), a signed tree head `sth` (`{schema:
  "aletheia.transparency-sth/v1", treeSize, rootHash, timestamp, signature}`,
  signed with the v1 signature domain over the canonical STH payload) and
  `inclusionProof` (sibling hashes, leaf-first, RFC 9162 §2.1.1 audit path).
- The verifier checks the STH signature against the trusted keys and the
  inclusion proof against the STH root with the RFC 9162 §2.1.4.1 walk.
- Consistency proofs (`consistencyProof` / `verifyConsistency`) carry the
  RFC 9162 §2.1.2 node set serialized explicitly as left-to-right
  `(start, size, hash)` blocks of the decomposition of `[0, second)` split
  at `first`; the verifier folds the prefix blocks to the first root and all
  blocks to the second root. The node set is the same as RFC 9162; only the
  serialization is explicit, so a byte-level RFC 9162 consumer must reorder.

### 11.2 RFC 3161 timestamp (`timestamp`)

- The manifest envelope hash is sent to a TSA as a DER `TimeStampReq`
  (SHA-256 imprint, nonce, `certReq=false`); the DER `TimeStampResp` status
  and token are parsed with a hand-rolled DER TLV parser
  (`src/server/crypto/tsa.ts`). The client checks the nonce it sent.
- **JSON test token** (`tokenFormat: "aletheia-json-token/v1"`): the local
  test TSA's format. The verifier checks the token's
  `messageImprint.hashedMessage` equals the manifest envelope hash, its
  `genTime` parses, and its Ed25519 signature verifies over canonical JSON
  of the `tstInfo`. The TSA public key in a package comes from the token
  itself, so the timestamp check proves the token was signed by that key,
  not that the key belongs to a trusted TSA — pin the TSA key out-of-band
  when timestamp trust matters. Both verifiers warn about this.
- **Production CMS token** (`tokenFormat: "aletheia-cms-token/v1"`,
  implemented in v20): a real RFC 3161 TimeStampToken (CMS SignedData with
  an X.509 chain). The package record is:
  `{format: "aletheia.rfc3161-timestamp/v1", tstInfo, tokenFormat:
  "aletheia-cms-token/v1", cmsVerification: "verified-native",
  tsaCertFingerprint, tokenDerB64u}`, where `tokenDerB64u` is the base64url
  DER ContentInfo and `tsaCertFingerprint` is the lowercase hex SHA-256 of
  the pinned TSA root certificate. Both offline verifiers verify the token
  **natively, from the DER in the package** (`core/cms.js` for JavaScript,
  `verify_cms_timestamp_token` in `verifier/python/aletheia_verify.py` for
  Python — no openssl at runtime in either): SignedData structure and
  id-ct-TSTInfo content type, exactly one SignerInfo, signed-attributes
  messageDigest/contentType, CMS signature over the signed attributes (RSA
  PKCS#1 v1.5, ECDSA, Ed25519; RSA-PSS rejected), signer certificate
  identified by issuer+serial or subject key identifier, chain signatures
  to a self-signed root, validity of every chain certificate at genTime,
  leaf extended key usage id-kp-timeStamping and digitalSignature key
  usage, CA basicConstraints/keyCertSign, TSTInfo imprint (SHA-256),
  genTime (not in the future), and the recorded `tstInfo` and root
  fingerprint against the token itself. The `cmsVerification` value is
  informational only and is never trusted; a CMS record without
  `tokenDerB64u` is rejected.
- **Pinning.** The chain's trust anchor is the TSA root fingerprint
  supplied out of band: server config (`cmsPinnedCertPath` +
  `cmsPinnedCertFingerprint`) or the offline verifiers'
  `--tsa-root-fingerprint <hex>` flag. When the verifier is given a pin,
  the chain root must equal it and the recorded `tsaCertFingerprint` must
  agree with it. When no pin is supplied, the chain is still fully
  verified, but the result is reported as unpinned and both verifiers warn
  that the root was not pinned out of band — the fingerprint recorded in
  the package was written by the package's own author and is not a trust
  anchor on its own.
- **Limitation, stated plainly:** no revocation checking (no OCSP/CRL) is
  performed on the TSA chain; a revoked TSA certificate that is still
  within its validity period is not detected. The imprint hash must be
  SHA-256, exactly one signer is supported, and multi-signer tokens are
  rejected. The server's `TsaClient` checks the nonce it sent; an offline
  verifier can only check that the recorded `tstInfo` matches the token,
  not that the requester asked for that nonce.

### 11.3 Signed key revocation list (`revocationList`)

- Format `aletheia.key-revocation-list/v1`: `{format, issuer, issuedAt,
  entries: [{keyId, revokedAt, reason}], signature}`. The signature covers
  canonical `{schema, format, issuer, issuedAt, entries}` with the v1 domain.
- A verifier first verifies the list's own signature against a trusted key;
  a malformed or badly signed list is an **error**, never a silent downgrade
  to "no revocations". A key named in a verified list is rejected for **every**
  signature it ever made (same rule as a `revoked` status in the trusted-keys
  file, because `signedAt` can be backdated). An empty list is valid.

### 11.4 System chain (`systemChain`)

- `{events: [...], attestations: {"<seq>": <envelope>}}`: the `system` scope
  hash chain with the same rules as the matter chain (contiguous `seq`,
  `prevHash` links, `payloadHash`/`eventHash` recomputation) and a detached
  attestation per event with schema
  `aletheia.system-event-attestation/v1`, `signedAt` equal to the event's
  `occurredAt`, verified against the trusted keys (and the revocation list).

### 11.5 Migration checkpoint (`migrationCheckpoint`)

- An admin-signed envelope over `{schema:
  "aletheia.migration-checkpoint/v1", scope, legacyEventCount, legacyHead:
  {seq, eventHash}, checkpointHash, note, createdAt, createdBy}`, where
  `checkpointHash = SHA-256(canonical({scope, legacyHead,
  legacyEventCount}))`. The `note` states, in the signed payload, that the
  checkpoint records an observed head and **does not re-sign history and does
  not attest individual legacy events**; a changed note invalidates the
  checkpoint. The verifier checks the signature, the hash, the exact note,
  and (when the prefix is in the package) that the event at
  `legacyEventCount` matches `legacyHead`. A checkpoint never makes a legacy
  matter releasable on its own: the gate accepts a chain only when the
  checkpoint covers the prefix **and** every later event is attested.

### 11.6 Salted commitments (`saltedCommitments`)

- Per-item commitments `{alg: "sha256-salted-v1", salt, hash, length}` where
  `salt` is 32 random bytes (base64url), `hash =
  SHA-256(salt || 0x00 || UTF-8(canonical(value)))` and `length` is the UTF-8
  byte length of the canonical value. The salt is published with the
  commitment; it is not secret. The verifier checks structure only (the value
  is not in the package by design); `verifyCommitment()` in
  `src/server/crypto/commitments.ts` checks a revealed value against a
  commitment. Unsalted hashes of short or predictable values must not be used
  for redacted items (V18-EVID-005).

> **v2 note on keys (§11.4):** system (and matter) event attestations are
> signed by the separate matter-event key, not the release key. A verifier
> checking `systemChain` must have that key in its trusted-keys file; the
> v2 export merges it into the package's `embeddedKeyset` for convenience
> only (the embedded keyset is never a trust anchor, §1).


## v23 Phase 1 addendum — keysets and purposes (F5)

A keyset statement (`aletheia.keyset-statement/v1`) is signed by the
offline institution root under the keyset domain
(`aletheia-proofos/v1/keyset\n`) over the canonical
`{alg, keyId, payload, purpose, signedAt}` envelope, where the payload is
`{schema, format, issuer, issuedAt, rootPublicKey, entries}` and each entry
is `{keyId, publicKey, fingerprint, alg, purpose, status, validFrom,
validUntil}`. Purpose domains: release
`aletheia-proofos/v1/release\n`, checkpoint
`aletheia-proofos/v1/checkpoint\n`, keyset as above. Purpose-bound
signatures carry `signature.purpose`; verifiers derive the expected
purpose from the record schema and reject mismatches with
`KEY_PURPOSE_VIOLATION`. v1/v2 packages (legacy domain, no purpose) are
grandfathered. See `docs/KEYS.md`.

## v23 Phase 2 addendum — anchoring block (F6)

A v2 package MAY carry an `anchoring` member (both verifiers allow it
only on v2 packages):

- `checkpointNote`: a C2SP signed note (signed-note / tlog-checkpoint
  v1.1.0) whose text is `<origin>\n<treeSize>\n<base64 root>\n
  aletheia-timestamp <ISO>\n`, signed by the checkpoint-purpose key as
  an Ed25519 log signature (type 0x01), optionally carrying witness
  cosignatures (type 0x04, tlog-cosignature v1.1.0).
- `recordInclusions`: one entry per signed record in the package —
  `{recordKind, recordId, recordHash, leafIndex, inclusionProof}`.
  The leaf bytes are UTF-8 of the canonical
  `{recordHash, recordId, recordKind}` object; the proof is the RFC
  9162 audit path to the checkpoint root at the checkpoint's tree size.
- `checkpointTimestamps`: RFC 3161 tokens over the checkpoint root
  hash (hex). In production there are two (DigiCert + Sectigo), roots
  pinned in configuration and in the verifiers; neither free endpoint
  is eIDAS-qualified.
- `publishedCheckpoint`: optionally, a later published checkpoint note
  plus a consistency proof `{first, second, firstRootHash, nodes}`
  from this package's checkpoint to it. Verifiers fold the prefix to
  this checkpoint's root and all nodes to the later root; a mismatch
  (including a same-size root change) is an error naming the rewrite.

Packages without `anchoring` (all pre-v23 packages) verify exactly as
before, with the existing warnings. Conformance vector:
`docs/spec/vectors/f6-anchored-package.json` (+ trusted keys and
witness vkey beside it), exercised by both verifiers' test suites.
> **Deployment note (2026-12-02, WP2):** the purpose model above is
> the format's certification design, and the verifiers enforce it.
> The key service's working key currently signs across purposes —
> release records and tree heads both carry purpose `release` — and
> dedicated checkpoint- and keyset-purpose working keys do not exist
> yet; purpose separation for tree heads is not claimed (ADR 039).

## v23 Phase 3 addendum — revocation statements, outcomes, renewal (F7/F8)

A root-signed revocation statement (`aletheia.revocation-statement/v1`)
is signed by the offline institution root under the keyset domain over
the canonical `{alg, keyId, payload, purpose, signedAt}` envelope,
where the payload is `{schema, format, issuer, issuedAt, rootPublicKey,
entries}` and each entry is `{keyId, compromisedAfter, revokedAt,
reason}` (`compromisedAfter` is an ISO-8601 time or null). It is
supplied to the verifiers out of band (`--revocation-statement`, with
`--root-fingerprint` as the pin). v1 revocation-list entries may also
carry `compromisedAfter`; an entry without it has no time dimension.

For a signature from a revoked key, both verifiers report one of
three outcomes (also listed per signature in
`summary.revocationOutcomes`): **valid** (key not revoked);
**valid-before-compromise** — only with independent proof the record
existed before `compromisedAfter`, naming the proof: a pinned RFC 3161
TSA token over the envelope hash (`--pinned-tsa-key` supplies the pin;
the token's own key is not trusted), or inclusion in a C2SP checkpoint
whose signed timestamp precedes `compromisedAfter`; **invalid**
(revoked, no such proof — a self-asserted `signedAt` is not proof).

Renewal records (`aletheia.evidence-renewal-record/v1`, RFC 4998
model) are sidecars, not package members: each layer
(`aletheia.evidence-renewal/v1`) carries `{kind, renewedAt,
originalPackageHash {alg, value}, originalCanonicalHash {alg, value},
previousRenewalHash, newCanonicalHash}` plus an RFC 3161 timestamp
over the layer core's canonical hash. `timestamp-renewal` layers never
re-hash the package; `hash-tree-renewal` layers carry the canonical
hash under a new algorithm (SHA-384/SHA-512) in `newCanonicalHash`.
Verifiers accept a renewal (`--renewal`) only when every layer binds
this package, the chain links, and each timestamp verifies against a
pinned TSA. Renewal never alters or re-signs the original package.

Algorithm identifiers in the v3 format are specified as a **DRAFT** in
`docs/spec/v3-draft-schema.json` (every hash field `{alg, value}`,
every signature field carrying `alg`); Phase 4 freezes the v3 spec.
v1/v2 packages verify exactly as before, with the existing warnings.

## v23 Phase 4 addendum (2026-12-01, F9)

The normative, frozen specification is now `docs/spec/EVIDENCE_FORMAT_V3.md`
with frozen JSON Schemas in `docs/spec/schemas/` and 313 conformance
vectors in `docs/spec/vectors/v3-conformance-vectors.json`. This
document remains the v1/v2 reference; where it and the v3 spec differ,
the v3 spec governs v3 and the profiles/verdict fields it defines
(strict/standard/legacy, `oneLineVerdict`, `plainReport`) apply to all
versions. See ADR 044.

## v23 Phase 5 addendum (2026-12-01, F12) — decision assertions

This addendum extends the v1/v2 format described above and is noted
here, per the Phase 4 freeze discipline, instead of editing the frozen
`docs/spec/EVIDENCE_FORMAT_V3.md`; a future spec revision should fold
it in. Approval and redaction-review records may carry an optional
`assertion` field — the reviewer's own WebAuthn assertion over the
decision:

```json
"assertion": {
  "credentialId": "<base64url>",
  "authenticatorData": "<base64url>",
  "clientDataJson": "<base64url>",
  "signature": "<base64url>",
  "rpId": "<rp id the assertion was made for>"
}
```

The assertion's WebAuthn challenge MUST be the decision digest:
base64url(SHA-256(canonical({schema: "aletheia.decision-assertion/v1",
kind, actionId, actionRevision, payloadHash, decision, reviewerId}))),
where `kind` is "approval" or "redaction-review" and the remaining
fields are the record's own. The clientData type MUST be
"webauthn.get"; the authenticator data MUST carry the user-presence
flag and an rpIdHash matching SHA-256 of the stated `rpId`; the
signature is ES256 over authenticatorData || SHA-256(clientDataJSON).

Verifier rule (both verifiers, check id `approval.assertions`):
credential public keys are taken ONLY from the package's signed
system-chain `webauthn.credential_registered` events (payload:
`userId`, `credentialId`, `publicKeyJwk`). Assertions are REQUIRED
when the package carries any such registration event; a present
assertion is always verified. (An earlier draft also required them
under the strict profile; that broke the Phase 4 strict contract for
pre-assertion v1/v2 packages, so the requirement keys on registration
events only.) Failures:
`APPROVAL_ASSERTION_MISSING`, `APPROVAL_ASSERTION_MALFORMED`,
`APPROVAL_ASSERTION_UNKNOWN_CREDENTIAL`,
`APPROVAL_ASSERTION_WRONG_REVIEWER`, `APPROVAL_ASSERTION_INVALID`.
Approval and redaction-review records also carry `authMethods` (the
authentication methods the decision was made with), which the gate's
`approverMfaRequired` policy floor reads (ADR 043).

## v23 Phase 6 addendum (2026-12-01, F13): purged content in v2 packages

A retention purge (crypto-shredding, ADR 048) destroys a matter's
content bodies while keeping their hashes. An evidence package
exported AFTER such a purge represents each shredded hash as follows:

- The hash STAYS in the signed manifest's `contentHashes` (the
  commitment is retained and verified exactly as before).
- The signed manifest additionally lists it in `purgedContentHashes`
  (the field is absent when nothing was purged).
- The package carries NO body for the hash in `contents`; instead the
  v2 member `purgedContents` carries a marker:
  `{ "status": "purged", "purgeId", "purgedAt", "purgeEventId",
  "purgeEventHash", "logLeafIndex" }` — the purge id, the signed
  system-chain purge event, and its Phase 2 transparency-log leaf.

Verifier rule (both verifiers, same change-set, check id
`contents.purged`): a hash named in the manifest's
`purgedContentHashes` must have a well-formed marker, must NOT have a
body in `contents`, and every `purgedContents` marker must be bound
by the manifest list; a package satisfying this verifies, with the
content reported as purged. A hash that is merely missing (no marker,
not named purged) still fails the `contents` check exactly as before.
Packages with no purged content are byte-identical in shape to
pre-F13 packages.
