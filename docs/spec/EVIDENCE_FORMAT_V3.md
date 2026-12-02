<!-- SPDX-License-Identifier: MPL-2.0 -->
# Aletheia Evidence Format v3 — Normative Specification

**Status: FROZEN 2026-12-01 (finding F9, v23 Phase 4).** This document is
the normative specification of the Aletheia evidence package formats.
A reader MUST be able to implement a conforming verifier from this
document alone, without reading any Aletheia source code. The key words
MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are to be interpreted as in
RFC 2119 / RFC 8174.

Frozen JSON Schemas live in `docs/spec/schemas/`:
`evidence-package-v3.schema.json`, `hash-field.schema.json`,
`signature-field.schema.json`, `keyset-statement.schema.json`,
`revocation-statement.schema.json`, `renewal-record.schema.json`.
The Phase 3 draft (`docs/spec/v3-draft-schema.json`) is superseded by
this document and those schemas and is retained for provenance only.

Conformance is tested by `docs/spec/vectors/v3-conformance-vectors.json`
(313 cases, SHA-256 in `v3-conformance-vectors.sha256`), the Phase 1–3
vectors (`f6-anchored-*.json`, `f7-revocation-outcomes.json`,
`spec-*.json`), and the strict-profile demo
(`docs/spec/vectors/f9-strict-demo.json`). All keys in all vectors are
TEST-ONLY, generated at generation time; no private keys are retained.

## 1. Formats and versions

| Format string | Version | Status |
|---|---|---|
| `aletheia.evidence-package/v1` | 1 | legacy; verifies under legacy/standard profiles |
| `aletheia.evidence-package/v2` | 2 | current exporter output; verifies under all profiles (strict only when §11's extra inputs are supplied) |
| `aletheia.evidence-package/v3` | 3 | frozen by this document; v2 plus §3 algorithm-identifier fields |

A verifier MUST accept v1 and v2 packages. A verifier MUST reject a
package whose `format` is none of the above. v3 differs from v2 ONLY
in that every hash field is a hash-field object (§3) and every
signature field is a signature-field object (§3); all other rules are
identical, applied to the `value` members.

## 2. Canonicalization and parsing

1. Package bytes MUST be strict JSON: duplicate member names, non-integer
   numbers, and trailing data MUST be rejected (`format.json` error).
2. Canonical form (used for every hash and signature input): objects are
   serialized with members sorted by UTF-16 code-unit order of the key;
   arrays in order; strings escaped minimally (`\"`, `\\`, and control
   characters as `\u00XX`, plus `\n`, `\r`, `\t`, `\b`, `\f` short forms
   as emitted by the reference canonicalizer in `OPEN_VERIFICATION_SPEC.md`
   §canonicalization, which this section incorporates unchanged);
   numbers MUST be safe integers; `undefined` is not permitted
   (`NOT_CANONICALIZABLE`).
3. `hashOf(value)` = lowercase hex SHA-256 of the UTF-8 canonical form,
   unless a hash-field object (§3) names another algorithm.

## 3. Algorithm identifiers (v3; Phase 3 draft, frozen here)

- Every hash field in v3 MUST be an object `{"alg", "value"}` where
  `alg` ∈ {`SHA-256`, `SHA-384`, `SHA-512`} and `value` is lowercase hex
  of the implied length (64/96/128). A bare hash string is NOT valid v3.
- Every signature field in v3 MUST carry `alg`. The only signature
  algorithm in v3 is `Ed25519`. `ML-DSA-65` is RESERVED (design note
  `docs/ML_DSA_DESIGN_NOTE.md`); a verifier MUST reject it as
  `UNSUPPORTED_ALGORITHM` until a future frozen revision says otherwise.
- In v1/v2, hash fields are bare SHA-256 hex and signature envelopes
  carry `alg: "Ed25519"`; verifiers MUST treat them exactly as the
  corresponding v3 objects with `alg` filled in as above.

## 4. Signature envelopes and domains

An envelope is `{"payload": <object>, "signature": {...}}`. The signed
message is the UTF-8 bytes of `DOMAIN + canonicalize({alg, keyId,
payload, signedAt})` for v1/v2 legacy envelopes, or
`DOMAIN + canonicalize({alg, keyId, payload, purpose, signedAt})` when
the signature carries a `purpose`. Domains (Phase 1, F5):

| Purpose | Domain string |
|---|---|
| legacy (v1/v2, no purpose) | `aletheia-proofos/v1/signature\n` |
| `release` | `aletheia-proofos/v1/release\n` |
| `checkpoint` | `aletheia-proofos/v1/checkpoint\n` |
| `keyset` | `aletheia-proofos/v1/keyset\n` |

Purpose is determined by the payload schema: schemas containing
`keyset` or `revocation` → `keyset`; containing `transparency-sth` or
`checkpoint` → `checkpoint`; everything else → `release`. A verifier
MUST fail with `KEY_PURPOSE_VIOLATION` when a signature's `purpose`, or
its key's certified `purpose`, differs from the required purpose. A key
with NO certified purpose MAY sign for any purpose (this is how
pre-Phase-1 fixture keys, which sign for several purposes, remain
verifiable). `keyId` MUST be `ed25519:` + the first 32 hex chars of
SHA-256(public key). Verification failures: `MALFORMED_ENVELOPE`,
`UNSUPPORTED_ALGORITHM`, `UNTRUSTED_OR_UNKNOWN_KEY`, `BAD_SIGNATURE`,
`SIGNED_OUTSIDE_KEY_VALIDITY` (signedAt outside the key's
validFrom/validUntil), `NOT_CANONICALIZABLE`.

## 5. Trust: trusted keys, keysets, and the root (Phase 1)

Trust MUST come from outside the package. Modes, in the order a
verifier MUST consider them:

1. **Root keyset mode**: a keyset statement
   (`aletheia.keyset-statement/v1`, schema in `schemas/`) signed by an
   offline root under the `keyset` domain, with `--root-fingerprint`
   pinning SHA-256(root public key). The verifier MUST check the
   statement signature, that `rootFingerprint` matches the root public
   key, that it matches the pin, and that every entry's fingerprint and
   keyId match its public key. Resulting trust value: `root-keyset`.
2. **Trusted-keys file** (`aletheia.trusted-keys/v1`): trust value
   `trusted-keys-file`.
3. **Pinned fingerprints**: trust value `pinned-fingerprints`; the
   verifier MUST warn that revocation status then comes from the
   package itself.
4. **Embedded keys** (only when explicitly allowed): trust value
   `embedded-keys-UNTRUSTED`; consistency only, MUST warn.

A package signed by a key the root never certified MUST be rejected
(`UNTRUSTED_OR_UNKNOWN_KEY`). There is no real root yet: the OWNER
hardware-token ceremony is pending (see `docs/KEYS.md`); every root in
the vectors is a test root.

## 6. Records, chains, and the manifest

A package contains `manifest` (envelope over
`aletheia.verification-manifest/v1|v2|v3`), `records` (the collections
`matterCreation, recommendations, actionRevisions, approvals,
approvalRevocations, consents, consentRevocations, redactionReviews,
evaluations, exportReceipts, replayVerifications, ledgerRecords,
events, policyVersions` — v2 set; v1 omits some), `contents`, and
optional blocks (§7–§10). Every collection named for the package's
version MUST be present. The verifier MUST:

1. Verify the manifest envelope (§4) — failure is `manifest.signature`.
2. Recompute every record's hash and check each record is attested by
   an event in the matter hash chain with a matching subject hash.
3. Verify the event chain: sequence from 1, `prevHash` linkage,
   `payloadHash` = hashOf(payload), `eventHash` recomputation, and the
   chain head equals the manifest's signed chain head (`chain.head`).
4. Verify the system chain the same way when present (v2).
5. Replay every gate evaluation deterministically from the recorded
   snapshot and policy and require the same decision (see §13 for gate
   codes); replay MAY be skipped only when the caller explicitly
   disables it.
6. Check contents: a full export MUST contain every referenced document
   body; a hashes-only export MUST NOT contain bodies.
7. Check the package `notice` is the standard text for its format.

## 7. Transparency log, checkpoints, witnesses (Phase 2, C2SP)

The `anchoring` block (optional in v2, REQUIRED for strict, §11)
contains `checkpointNote` (a C2SP signed note: origin line, tree size,
base64 root hash, `aletheia-timestamp <ISO>` extension for heartbeats,
signed under the `checkpoint` domain/purpose), `checkpointTimestamps`
(RFC 3161 tokens over the checkpoint), `recordInclusions` (per-record
leaf index + inclusion proof), and optionally `publishedCheckpoint`.
Leaves are the UTF-8 canonical form of `{recordHash, recordId,
recordKind}` hashed per RFC 9162. The verifier MUST: verify the log
signature; recompute each included record's leaf and fold the proof to
the checkpoint root; cross-check record hashes; verify checkpoint
timestamps; verify any witness cosignatures (C2SP tlog-cosignature,
signature type `0x04`) against vkeys supplied out of band; and, when a
published checkpoint is supplied, verify consistency — a same-size
different root against a published checkpoint MUST be reported as
history rewritten (`anchoring` error). Checkpointing is expected at
least every 5 minutes including heartbeats on an unchanged tree; gaps
longer than 2× the interval are detectable from the note timestamps.
Independent witness OPERATORS do not exist yet; publication is
operator-adjacent until Phase 7 recruits them, and verifiers MUST warn
when no witness vkeys are supplied.

## 8. Timestamps (RFC 3161)

A v2/v3 package carries `timestamp` (a token over the manifest envelope
hash) or a non-empty `timestampUnavailableReason` (error if neither).
Token formats: `aletheia-cms-token/v1` (CMS SignedData; chain verified
to a root pinned via `--tsa-root-fingerprint`; unpinned = warning
"internal consistency only") and the JSON token format
(`aletheia-json-token/v1`: `tstInfo` canonical form signed by the TSA's
Ed25519 key; the key MUST be taken as trusted only when pinned out of
band via `--pinned-tsa-key` — F9 behaviour, both verifiers; unpinned =
warning). `tsaKeyId` MUST equal `ed25519:` + first 32 hex of
SHA-256(`tsaPublicKeyB64u`) (`BAD_TSA_KEY` class errors are reported
under the `timestamp` check). Production exports require two
independent TSAs (DigiCert + Sectigo free endpoints, roots pinned; NOT
eIDAS-qualified, no SLA — a paid qualified TSA is required before any
production claim).

## 9. Revocation (Phase 3, three outcomes)

Revocation inputs: embedded/external v1 revocation lists (external
lists are UNIONED, never replacing embedded) and root-signed
revocation statements (`aletheia.revocation-statement/v1`, signed under
the `keyset` domain; entries carry `compromisedAfter` (ISO-8601 UTC or
null), `revokedAt`, `reason`). For each signature from a revoked key
the verifier MUST report exactly one outcome:

- `valid` — key not revoked.
- `valid-before-compromise` (`VALID_BEFORE_COMPROMISE`) — the entry has
  a `compromisedAfter` AND independent proof the record existed before
  it: a pinned RFC 3161 token over the envelope hash, or inclusion in a
  checkpoint timestamped before it. The outcome MUST name the proof.
  A self-asserted `signedAt` is NEVER proof.
- `invalid` — otherwise: `KEY_REVOKED_NO_PRE_COMPROMISE_PROOF` when the
  entry has a time dimension; legacy `KEY_REVOKED` / `KEY_REVOKED_BY_LIST`
  when it does not.

Outcomes are recorded per envelope in `summary.revocationOutcomes`.

## 10. Renewal (Phase 3, RFC 4998 model)

A renewal record (`aletheia.evidence-renewal-record/v1`) is a sidecar;
it MUST NOT modify the package. Each layer
(`aletheia.evidence-renewal/v1`) binds the original package's exact
byte SHA-256 and canonical hash, links to the previous layer's core
hash, and carries a fresh RFC 3161 timestamp over the layer core.
`timestamp-renewal` layers never re-hash the data; `hash-tree-renewal`
layers additionally carry the canonical hash under SHA-384/SHA-512.
A verifier MUST check layer binding, chain linkage, re-hash (for
hash-tree layers), and the timestamp — counting the timestamp as proof
only when the TSA is pinned out of band. An untimestamped
(`NO_TSA_CONFIGURED`) layer is explicitly not proof.

## 11. Verifier profiles and verdicts (F9)

Every verification result MUST include `profile`, `verdict`,
`oneLineVerdict` (exactly one line), and `plainReport` (plain language
an auditor or court clerk can read: what passed, what failed, what each
warning means, and the trust basis).

- **strict**: REQUIRES a root pin with a root-signed keyset (§5 mode 1),
  a root-signed revocation statement no older than a set age
  (`--max-revocation-age-days`, default 30, measured from the
  statement's `issuedAt` to verification time), and an anchor (§7
  block present). The verdict is `PASS` or `FAIL` ONLY: there is NO
  warning state — every warning is promoted to an error. The one
  exception is the synthetic-data disclosure (`synthetic` check), which
  is a statement about the data rather than a verification weakness and
  is reported as a pass-level notice. A plain v2 package without the
  three required inputs MUST FAIL under strict (check id
  `profile.strict`), never "pass with warnings".
- **standard**: current behaviour; `valid` is true iff there are no
  errors; warnings are reported and named.
- **legacy**: for v1/v2 packages; identical acceptance to standard, and
  the verdict is `PASS WITH WARNINGS` when warnings exist, with each
  warning naming what the older package lacks (e.g. an unbound embedded
  revocation list, an unpinned TSA key, no anchoring block).

Exit status for both reference CLIs: 0 = valid, 1 = invalid, 2 = usage
or I/O error.

## 12. Verification algorithm (step by step)

1. Parse strict JSON (§2.1); on failure report `format.json` and stop.
2. Check format/version and required members (§1, §6); check the notice.
3. Establish trust (§5); on failure report `trust*` and stop.
4. Load revocation inputs (§9); verify list/statement signatures.
5. Verify the manifest envelope (§4), including purpose (§4) and
   revocation outcome (§9).
6. Verify every record envelope the same way; collect revocation
   outcomes.
7. Verify matter chain, system chain, attestations, and chain heads (§6).
8. Replay gate evaluations (§6.5, §13).
9. Verify contents binding (§6.6).
10. Verify transparency STH and migration checkpoint when present.
11. Verify the timestamp (§8).
12. Verify anchoring (§7) when present, including consistency against
    any supplied published checkpoint.
13. Verify renewal records (§10) when supplied.
14. Apply the profile (§11): compute errors, warnings, verdict,
    one-line verdict, and plain-language report.

## 13. Error and outcome codes (complete registry)

Envelope/signature reasons (emitted by `verifyEnvelope` in both
verifiers): `MALFORMED_ENVELOPE`, `UNSUPPORTED_ALGORITHM`,
`UNTRUSTED_OR_UNKNOWN_KEY`, `BAD_SIGNATURE`, `KEY_PURPOSE_VIOLATION`,
`SIGNED_OUTSIDE_KEY_VALIDITY`, `NOT_CANONICALIZABLE`, `KEY_REVOKED`,
`KEY_REVOKED_BY_LIST`, `KEY_REVOKED_NO_PRE_COMPROMISE_PROOF`,
`VALID_BEFORE_COMPROMISE` (an outcome, not a failure).

Check ids (report-level; severity error/warning/info): `format`,
`format.json`, `format.collections`, `trust`, `trust.keys`,
`trust.keyset`, `revocation`, `revocation.binding`,
`revocation.statement`, `manifest.schema`, `manifest.signature`,
`manifest.coverage`, `manifest.entries`, `matter.binding`, `signatures`,
`attestation`, `chain`, `chain.head`, `system-chain`, `evaluations`,
`receipts`, `replays`, `ledger`, `policy`, `contents`, `transparency`,
`timestamp`, `checkpoint`, `anchoring`, `commitments`,
`envelope-encryption`, `renewal`, `synthetic`, `profile.strict`,
`verifier.exception`.

Gate-decision codes (replay, §6.5): `ACTION_NOT_SUBMITTED`,
`ACTION_PAYLOAD_INTEGRITY_FAILURE`, `ACTION_STATE_INVALID`,
`ACTION_TYPE_NOT_PERMITTED`, `ALREADY_EXECUTED`, `APPROVAL_EXPIRED`,
`APPROVAL_INTEGRITY_FAILURE`, `APPROVAL_MISSING`,
`APPROVAL_NOT_YET_VALID`, `APPROVAL_POLICY_VERSION_MISMATCH`,
`APPROVAL_PREDATES_POLICY_ACTIVATION`, `APPROVAL_REJECTED`,
`APPROVAL_REVOKED`, `APPROVAL_SELF_APPROVAL`, `APPROVAL_STALE`,
`APPROVAL_WRONG_ACTION`, `APPROVER_INACTIVE`,
`APPROVER_NOT_AUTHORIZED`, `CONSENT_EXPIRED`,
`CONSENT_INTEGRITY_FAILURE`, `CONSENT_MISSING`, `CONSENT_NOT_VALID`,
`CONSENT_NOT_YET_VALID`, `CONSENT_RECIPIENT_MISMATCH`,
`CONSENT_REVOKED`, `CONSENT_SCOPE_MISMATCH`, `CONSENT_WRONG_MATTER`,
`DISPATCH_GATE_DENIED`,
`DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS`,
`DISPATCH_STATE_INVALID`, `FINDINGS_UNACKNOWLEDGED`,
`INSUFFICIENT_VALID_APPROVALS`, `INTEGRITY_FAILURE`, `MATTER_NOT_OPEN`,
`POLICY_EVALUATION_ERROR`, `POLICY_INTEGRITY_FAILURE`,
`POLICY_MISMATCH`, `POLICY_NOT_ACTIVE`, `POLICY_RULE_INVALID`,
`POLICY_VERSION_MISMATCH`, `RECIPIENT_MISMATCH`,
`RECIPIENT_NOT_PERMITTED`, `REDACTION_BLOCKING_FINDINGS`,
`REDACTION_CHANGES_REQUIRED`, `REDACTION_FINDINGS_UNACKNOWLEDGED`,
`REDACTION_REVIEWER_INACTIVE`, `REDACTION_REVIEWER_NOT_AUTHORIZED`,
`REDACTION_REVIEW_INTEGRITY_FAILURE`, `REDACTION_REVIEW_MISSING`,
`REDACTION_REVIEW_NOT_VALID`, `REDACTION_REVIEW_STALE`,
`REDACTION_REVIEW_WRONG_ACTION`, `REDACTION_SELF_REVIEW`,
`REQUESTER_INACTIVE`, `REQUESTER_NOT_AUTHORIZED`,
`REQUESTER_TENANT_MISMATCH`, `REVIEWER_INACTIVE`,
`REVIEWER_NOT_AUTHORIZED`, `SELF_APPROVAL`, `SELF_REVIEW`,
`STALE`, `EXPIRED`, `REVOKED`, `WRONG_ACTION`, `WRONG_MATTER`,
`SCOPE_MISMATCH`, `PREDATES_POLICY_ACTIVATION`, `NOT_YET_VALID`,
`CHANGES_REQUIRED`, `INCOMPLETE_EVALUATION`, `SNAPSHOT_UNSUPPORTED`.

CMS timestamp / CRL codes: `CMS_BAD_CERTIFICATE`, `CMS_BAD_SIGNATURE`,
`CMS_BAD_TOKEN`, `CMS_BAD_TSTINFO`, `CMS_CA_CONSTRAINT`,
`CMS_CERT_NOT_VALID_AT_GENTIME`, `CMS_CHAIN_BROKEN`,
`CMS_CHAIN_TOO_LONG`, `CMS_CONTENT_TYPE_MISMATCH`,
`CMS_DIGEST_ALG_MISMATCH`, `CMS_MESSAGE_DIGEST_MISMATCH`,
`CMS_MULTIPLE_SIGNERS`, `CMS_NO_CONTENT`, `CMS_NO_SIGNER`,
`CMS_SIGNER_CERT_NOT_FOUND`, `CMS_SIGNING_TIME_MISMATCH`,
`CMS_TSA_EKU_MISSING`, `CMS_TSA_KEY_USAGE`, `CMS_UNSUPPORTED_DIGEST`,
`CMS_UNSUPPORTED_SIGNATURE_ALGORITHM`, `CMS_UNTRUSTED_CHAIN`,
`CMS_WRONG_CONTENT_TYPE`, `BAD_GENTIME`, `GENTIME_IN_FUTURE`,
`IMPRINT_MISMATCH`, `NONCE_MISMATCH`, `UNSUPPORTED_HASH_ALGORITHM`,
`CRL_BAD_DER`, `CRL_OK`, `CRL_REVOKED`, `CRL_STALE`, `CRL_WRONG_ISSUER`.

Any code either reference verifier can emit that is missing from this
registry is a spec bug: file it against this document, not the code.

## 14. Limits

Verification proves that a package is internally consistent, signed by
the trusted keys, chained, timestamped and anchored as described. It
does not prove the underlying records are true, that a TSA is
eIDAS-qualified (the configured free endpoints are not), that witnesses
are independent (none operate yet), or that a test root is an
institution root. "A stranger can implement it" is proven only by an
independent third verifier written from this document — a human gate
that has NOT happened as of this freeze.
