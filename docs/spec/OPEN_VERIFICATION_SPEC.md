# Open Verification Specification — Aletheia ProofOS Commons v22

**Status:** Specification pathway, version 0.1 (2026-11-29). This document describes
what the software in this repository actually does, and marks clearly what is
normative (required for conformance), what is informative (background), and what
is unresolved or planned. It is not a standard published by any standards body,
and Aletheia ProofOS Commons is not an internationally recognized standard. It is
an emerging specification pathway: a working implementation with a written
specification, published openly so that independent implementations can be built
and checked against it.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. **Not approved for production.** Nothing in this specification
changes that. The weighted verification score for v22 is 8.39. The specification
describes the system as built and verified; it does not certify the system as
ready for real client records.

**Governing principle:** "Brain may improve; Proof Spine must authorize." The
advisory layer (human or AI suggestions) can never authorize a release. Only the
release gate, deciding deterministically from stored records, can authorize one.

**How to read this document.** Each section is labelled:

- **Normative** — a requirement. An implementation that does not meet it does not
  conform. Every normative claim is grounded in code in this repository; the
  grounding citation follows the claim.
- **Informative** — background, rationale, or explanation. Helpful, not required.
- **Planned / Unresolved** — something the code does not yet do, or a question
  with no settled answer. Never read as a requirement.

Where this document and `docs/EVIDENCE_FORMAT.md` overlap, `EVIDENCE_FORMAT.md`
is the authoritative statement of the package format (it is the document the two
reference verifiers were written from). This specification references and extends
it; it does not restate it wholesale. The same applies to `docs/AUTHORIZATION.md`
(the gate), `docs/CRYPTOGRAPHY.md` (mechanisms and limits), `docs/DATA_MODEL.md`
(storage), and `docs/ARCHITECTURE.md` (module boundaries).

## 1. Scope

### 1.1 What the specification covers (normative scope)

The specification covers the verification of a **release decision**: a human
organization's decision to send a document to someone outside the organization,
and the evidence that the decision was authorized, executed, and (where
applicable) delivered. It covers:

1. The canonical proof records listed in §2.
2. The authorization semantics of the release gate (§3).
3. The organizational scope of a matter and its records (§4).
4. Evidence integrity: hashing, signatures, hash chains, and timestamps (§5).
5. Verification requirements for an offline verifier (§6).
6. Revocation (§7) and replay (§8).
7. Version compatibility and extension (§9).
8. Conformance requirements for an independent implementation (§10).

### 1.2 What the specification does not cover

- **Informative.** The specification does not cover the user interface, the
  scheduling of jobs, mail delivery beyond the receipt semantics in §2, or
  deployment and operations. Those are implementation matters, documented in
  `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`, and `docs/DEMO_DEPLOYMENT.md`.
- **Informative.** The specification does not say whether a recorded decision was
  wise, lawful, or true. A valid evidence package proves that specific records
  were signed by a specific key and have not changed since; it does not prove the
  underlying facts are true, the people involved acted properly, or nothing went
  unrecorded. See `docs/CRYPTOGRAPHY.md` §6 for the full list of what signatures
  and hashes do not establish.

## 2. Canonical proof records (normative)

The system produces five signed proof records. Each is a JSON envelope
(`{payload, signature}`) whose payload names its own schema. The schemas are:

| Record | Schema | Purpose | Created when |
|---|---|---|---|
| ReleaseGateEvaluation | `aletheia.release-gate-evaluation/v1` | The gate decision (PERMIT or DENY), its reasons, and the exact input snapshot it was made on | Every release attempt and every dispatch re-check |
| ExportReceipt | `aletheia.export-receipt/v1` | The outcome of a release: DELIVERED, HALTED, or FAILED, bound to the authorizing and dispatch-time evaluations | When a release is delivered, halted, or fails |
| ReplayVerification | `aletheia.replay-verification/v1` | The result of re-running a recorded decision from its recorded inputs | When an auditor or reviewer replays an evaluation |
| MatterLedgerRecord | `aletheia.matter-ledger-record/v1` | Seals the matter's hash chain at closing and lists every evaluation and receipt | When a matter is closed |
| VerificationManifest | `aletheia.verification-manifest/v1` (v2: `/v2`) | Lists the hash of every item in an evidence package and the chain head | Every evidence export |

Grounding: `docs/ARCHITECTURE.md` ("The five Proof Spine records");
`docs/EVIDENCE_FORMAT.md` §9 (record schemas); the schemas are implemented in
`src/server/proofspine/` (records, replay, ledger, export) and verified in
`core/verify-core.js` and `verifier/python/aletheia_verify.py`.

Supporting records — approvals, consents, revocations, redaction reviews, action
revisions, recommendations, policy versions — are canonical JSON identified by
hash. They are bound into the signed records by hash and attested by events in
the matter's hash chain. A recommendation is always advisory (`advisoryOnly:
true`) and can never authorize a release. Grounding: `docs/ARCHITECTURE.md`;
`docs/EVIDENCE_FORMAT.md` §9.

## 3. Authorization semantics (normative)

### 3.1 The gate decision function

**Normative.** A protected action may run only if the release gate returns
PERMIT. The gate is a pure, deterministic function, `decide(snapshot, policy)`,
specified by `core/gate-decision.js` and independently by `decide()` in
`verifier/python/aletheia_verify.py`. It evaluates 11 checks in a fixed order —
`snapshot`, `policy.active`, `policy.integrity`, `policy.rule`, `matter.state`,
`action.state`, `requester.authority`, `approvals`, `consent`, `redaction`,
`recipient` — and returns PERMIT only if all 11 are present and passed. Any
internal error returns DENY with a single `POLICY_EVALUATION_ERROR` check.
Grounding: `docs/EVIDENCE_FORMAT.md` §7; `docs/AUTHORIZATION.md` §3.

**Normative.** Every evaluation, PERMIT or DENY, is signed and stored with its
full input snapshot and reasons. A DENY is a valid, signed record of a refusal;
it is not a verification failure. What must never exist is an execution without
a matching PERMIT evaluation (phase `execute`, same action). Grounding:
`docs/AUTHORIZATION.md` §§2–3; database triggers described there.

### 3.2 What counts as authorization

**Normative.** Authorization is established only from stored records read by the
snapshot builder (`src/server/proofspine/snapshot.ts`), never from anything a
caller asserts. Request bodies that assert authorization state are refused with
`AUTHORIZATION_ASSERTION_REJECTED`. The execute endpoints accept only `{}` plus
an `Idempotency-Key` header. Grounding: `docs/AUTHORIZATION.md` §8.

**Normative.** An approval counts only when it is bound to the same action,
revision, and payload hash; the same policy ID and version, given no earlier
than that version's latest activation; not revoked; within its validity window
(`createdAt ≤ now < expiresAt`); given by a reviewer who is active and holds an
approver role now; and given by someone other than the proposer. A rejection
stands until withdrawn by its author or the action is revised. Grounding:
`docs/AUTHORIZATION.md` §3, check 8.

**Normative.** Consent, where the policy requires it, must have integrity, name
the same matter, not be revoked, be within its validity window, cover the action
type, and (if required) name the exact recipient. Redaction clearance, where
required, must be a valid "cleared" review of the exact revision and payload, by
an active reviewer with a permitted role who is not the proposer, acknowledging
every finding, with no blocking-category finding and no current "changes
required" review. Grounding: `docs/AUTHORIZATION.md` §3, checks 9–10.

### 3.3 Hard floors (normative)

**Normative.** The following are not configurable. `core/policy.js` rejects any
policy, at creation and again at evaluation, that would: require fewer than 1
approval; allow an approval to stay valid more than 30 days or less than 60
seconds; leave approver or executor roles empty, or name unknown roles,
recipient kinds, or redaction categories; name the `admin` role as an approver
or redaction-reviewer role; or contain any field it does not recognize.
Separation of duties (the proposer never approves or reviews for redaction) and
default deny for unnamed action types are coded into the decision function, not
configured. Grounding: `docs/AUTHORIZATION.md` §4; `core/policy.js`.

### 3.4 Dispatch re-check (normative)

**Normative.** Authorization is checked twice: once at execution (phase
`execute`) and again immediately before sending (phase `dispatch`), in the
dispatcher's own transaction. A DENY at dispatch produces a signed HALTED
receipt and nothing is sent on that attempt. If an earlier attempt was made and
not confirmed, the receipt carries
`DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS` with the attempt count, never
the plain `DISPATCH_GATE_DENIED` that means nothing was ever sent. Grounding:
`docs/AUTHORIZATION.md` §§2, 6; `docs/EVIDENCE_FORMAT.md` §6 step 10.

**Informative.** A revocation that commits during the send itself cannot recall
a message already in flight. The receipt records the dispatch-time evaluation,
so the order of events is always provable. Delivery is at-least-once; every
delivery carries a stable idempotency key (`aletheia-<executionId>`).

## 4. Organizational scope (normative)

**Normative.** Every record belongs to a matter, and every record in an evidence
package must name the manifest's `matterId`. Events are scoped per matter
(`matter:<id>`); administrative events go to the `system` chain. Grounding:
`docs/EVIDENCE_FORMAT.md` §6 step 3; `docs/CRYPTOGRAPHY.md` §3.

**Normative.** The administrator role holds no approval, redaction-review, or
drafting permission, cannot be combined with any other role, and no policy may
name it as an approver or redaction reviewer. A policy may name it as an
executor, for the administrative execution route, which goes through the same
gate. Grounding: `docs/AUTHORIZATION.md` §5; `docs/DATA_MODEL.md` (roles).

**Informative.** What the specification does not prevent: an administrator can
create an account for a person who does not exist, or reset a real person's
password, and then act through that account. The system makes this harder and
visible (a password set by anyone other than its holder must be replaced at the
next sign-in; every account change is recorded in the system hash chain) rather
than impossible. Preventing it outright needs identities the administrator does
not control. See `docs/AUTHORIZATION.md` §5 and `docs/THREAT_MODEL.md` ("Not
defended").

## 5. Evidence integrity (normative)

### 5.1 Canonical JSON

**Normative.** Every hash and signature is computed over canonical JSON, a
restriction of RFC 8785 (JCS): permitted values are `null`, `true`, `false`,
strings, integers with absolute value ≤ 2^53 − 1, arrays, and objects; object
members are sorted by name compared as UTF-16 code units; strings are escaped
as specified in `docs/EVIDENCE_FORMAT.md` §2; there is no whitespace; integers
are plain decimal. A verifier must decode the file as UTF-8, rejecting invalid
byte sequences and byte-order marks, and parse strictly: duplicate member names,
fractional or exponent numbers, integers beyond 2^53 − 1, negative zero, `NaN`,
`Infinity`, and nesting deeper than 200 levels are all errors. Grounding:
`docs/EVIDENCE_FORMAT.md` §2; `core/canonical.js`;
`verifier/python/aletheia_verify.py` (`canonicalize`, `parse_evidence_json`).
Conformance vector: `docs/spec/vectors/spec-canonicalization.json`.

### 5.2 Signatures

**Normative.** Signatures are Ed25519 (RFC 8032, pure Ed25519, no pre-hash) over
the UTF-8 bytes of `"aletheia-proofos/v1/signature\n"` followed by the canonical
JSON of `{alg, keyId, payload, signedAt}`. A signature is accepted only if:
`alg` is `Ed25519`; `keyId` is present in the verifier's trusted keys; that
key's status is not `revoked`; `validFrom ≤ signedAt ≤ validUntil`; and the
Ed25519 equation holds with canonical `s` (`s < L`). Revocation applies to every
signature the key ever made, including ones dated before revocation, because a
compromised key can backdate `signedAt`. Grounding: `docs/EVIDENCE_FORMAT.md`
§4; `src/server/crypto/signing.ts`; `core/verify-core.js`.

**Normative.** The package embeds a copy of the institution's keyset
(`embeddedKeyset`) for convenience. It must not be trusted: anyone who forges a
package can embed their own key. Verifying against the embedded keyset shows
only internal consistency; both reference verifiers mark that mode
`embedded-keys-UNTRUSTED` and warn. A key fingerprint authenticates which key
signed but not that key's status; only the current trusted-keys file carries
revocation status. Grounding: `docs/EVIDENCE_FORMAT.md` §1.

### 5.3 Hash chains

**Normative.** Events have `seq` 1…n in order; event 1 has `prevHash` null; each
later `prevHash` equals the previous `eventHash`. `payloadHash == H(payload)`,
and `eventHash == H({scope, seq, eventId, type, occurredAt, actor, payloadHash,
subjectHash, prevHash})`. The manifest's `chainHead` equals the last event's
`{seq, eventHash}`. Every record except policy versions has an attesting event
in the chain whose `subjectHash` is the record's hash, of the matching type.
Grounding: `docs/EVIDENCE_FORMAT.md` §6 steps 6–7; `src/server/events.ts`.

**Informative.** A hash chain alone is not a security boundary against the
database operator: someone with database write access can rebuild a chain from
scratch. What makes history tamper-evident to an outsider is that the chain head
is signed (in the manifest and the MatterLedgerRecord). See
`docs/CRYPTOGRAPHY.md` §3.

### 5.4 Evidence package format v1 and v2 (normative)

**Normative.** A v1 package has exactly six top-level members and exactly 14
collections, as specified in `docs/EVIDENCE_FORMAT.md` §3, and is valid only if
every step of the verification algorithm in §6 of that document passes. A v2
package is a valid v1 package plus the seven optional sections of §11
(transparency log, RFC 3161 timestamp, signed key revocation list, system chain,
migration checkpoint, salted commitments, format-version manifest change). A v2
section that is absent is reported as a warning, except `timestamp` (whose
absence must be explained by a non-empty `timestampUnavailableReason`) and
`revocationList` (whose absence means "no list supplied"). Grounding:
`docs/EVIDENCE_FORMAT.md` §§3, 6, 11.

**Normative (v22).** In v2, the manifest commits to its embedded revocation list
via `revocationListHash` (SHA-256 of the canonical list JSON). Both verifiers
reject a swapped list and union an external list with the embedded one instead
of letting it replace it. Grounding: `src/server/proofspine/export-v2.ts`;
`docs/DATA_MODEL.md` ("Fixed in v22").

### 5.5 Redaction scan (normative)

**Normative.** Before matching, a fixed table maps look-alike characters to
ASCII one for one (Unicode dashes, spaces, and digits); seven detectors then run
in a fixed order — `ssn`, `payment_card` (13–19 digits passing the Luhn check),
`bank_account`, `alien_number`, `date_of_birth`, `phone`, `email` — using only
ASCII character classes, in time linear in the length of the text. Each finding's
fingerprint is `<category>#<n>`, counting that category's matches in document
order from 1. Findings are listed category by category in detector order.
Offsets are never part of the evidence. Grounding: `docs/EVIDENCE_FORMAT.md`
§8; `core/redaction-scan.js`.

## 6. Verification requirements (normative)

**Normative.** An offline verifier must be able to verify a package with only
the package file and a trusted-keys file (or key fingerprints) obtained through
a channel the verifier already trusts. It must not need access to the server,
its database, its private key, its configuration, or any network service.
Grounding: `docs/EVIDENCE_FORMAT.md` §1.

**Normative.** A package is valid only if every step of the verification
algorithm passes: format, manifest signature, manifest coverage, contents,
record signatures, hash chain, attestation, policies, evaluations (including
deterministic replay of `decide()`), receipts, and replay records and ledger.
Warnings do not make a package invalid: synthetic demonstration data, embedded
(untrusted) keys, fingerprint mode, and unpinned timestamp roots. Grounding:
`docs/EVIDENCE_FORMAT.md` §6.

**Normative.** The two reference verifiers — `verifier/aletheia-verify.mjs`
(JavaScript, Node.js 22+, no dependencies, WebCrypto Ed25519) and
`verifier/python/aletheia_verify.py` (Python 3 standard library only, its own
Ed25519 implementation) — share no code and must agree. They are checked
against each other on randomized inputs and on the conformance corpus. See
`docs/spec/CONFORMANCE.md`.

## 7. Revocation (normative)

**Normative.** Revocation means "assume compromised". A revoked key's signatures
are rejected for every signature it ever made (see §5.2). Revocation is conveyed
by the `revoked` status in the trusted-keys file and by the signed key
revocation list (`aletheia.key-revocation-list/v1`): the list's own signature is
verified against a trusted key first, and a malformed or badly signed list is an
error, never a silent downgrade to "no revocations". A key named in a verified
list is rejected for every signature it ever made. An empty list is valid.
Grounding: `docs/EVIDENCE_FORMAT.md` §11.3; `docs/CRYPTOGRAPHY.md` §4;
`src/server/crypto/revocation.ts`.

**Normative.** Approvals and consents are revoked by revocation records
(`aletheia.approval-revocation/v1`, `aletheia.consent-revocation/v1`), checked
at evaluation and again at dispatch. A revocation record is itself attested in
the hash chain. Grounding: `docs/EVIDENCE_FORMAT.md` §9;
`docs/AUTHORIZATION.md` §3.

**Planned / Unresolved.** No revocation checking (OCSP/CRL) is performed on TSA
certificate chains by default in the offline verifiers; CRL checking exists as
an opt-in path (`core/cms.js`, `src/server/crypto/tsa.ts`) and OCSP is not
implemented. A revoked TSA certificate still within its validity period is not
detected by default. This is a known limitation, stated in
`docs/CRYPTOGRAPHY.md` §§7–9 and `docs/EVIDENCE_FORMAT.md` §11.2.

## 8. Replay (normative)

**Normative.** A recorded decision must follow deterministically from its
recorded inputs. A verifier re-runs `decide(inputSnapshot, policyDefinition)`
and compares the recorded decision, reasons, and checks as canonical JSON. A
mismatch makes the package invalid. A replay verification record
(`aletheia.replay-verification/v1`) names an evaluation present in the package
with that envelope hash. Grounding: `docs/EVIDENCE_FORMAT.md` §6 steps 9, 11.

## 9. Version compatibility and extension (normative + planned)

**Normative.** Format versions are explicit: `aletheia.evidence-package/v1` and
`/v2`; record schemas carry their own version (`aletheia.<type>/v1`). A v2
package is a valid v1 package plus optional sections (§5.4). V1 packages remain
valid and are still verified exactly as specified. Grounding:
`docs/EVIDENCE_FORMAT.md` §§3, 11.

**Normative.** Policy versions are immutable. Activating a version is an
append-only record. Activating any version, including re-activating an older
one, invalidates every outstanding approval, because approvals bind to
`(policyId, version)` and count only if given no earlier than that version's
most recent activation. Rejections are not affected. Grounding:
`docs/AUTHORIZATION.md` §5.

**Planned.** There is no published extension registry and no mechanism in v22
for third-party extensions to the package format. New top-level members, new
record types, or new signature algorithms would require a new format version
and a specification update. Any proposal should be raised as described in
`docs/research/RESEARCH_PROGRAM.md`. Do not treat an undocumented field as
meaningful: unknown fields in policy definitions are rejected, and strict body
schemas refuse unknown fields on API routes.

**Unresolved.** How a future v3 format would migrate v2-only sections
(transparency log, timestamps, revocation lists) without breaking v1/v2
verification is an open question. The working assumption is additive-only
change, as v2 was additive over v1, but no v3 design exists.

## 10. Conformance requirements (normative)

An independent implementation conforms to this specification when it can
demonstrate, by observable behaviour, that it:

1. Produces and consumes canonical JSON exactly as §5.1 specifies (see the
   canonicalization vectors in `docs/spec/vectors/spec-canonicalization.json`).
2. Verifies Ed25519 signatures under the domain separation of §5.2, including
   rejection of revoked keys, keys outside their validity window, and
   non-canonical `s`.
3. Verifies the full package algorithm of `docs/EVIDENCE_FORMAT.md` §6,
   including manifest coverage, hash-chain integrity, attestation, evaluation
   replay, and receipt binding — accepting the positive vectors and rejecting
   the negative vectors in `docs/spec/vectors/` (see
   `docs/spec/CONFORMANCE.md`).
4. Implements `decide()` so that it agrees with the reference implementations
   on the authorization vectors, including the denied-release case
   (`docs/spec/vectors/spec-authorization-denied.json`).
5. Treats revocation as specified in §7, including rejecting a malformed or
   badly signed revocation list rather than silently ignoring it.

Conformance is demonstrated by behaviour, not by self-assertion. The roadmap
for how conformance is demonstrated now and later is in
`docs/spec/CONFORMANCE_ROADMAP.md`.

## 11. Survey of established mechanisms (informative)

This specification invents as little as possible. It adopts or aligns with
established mechanisms, each used for exactly the property it is known to
provide:

| Mechanism | What it is used for here | Where in the repo |
|---|---|---|
| Ed25519 (RFC 8032) | Record signatures; pure Ed25519, no pre-hash | `src/server/crypto/signing.ts`, `core/verify-core.js`, `verifier/python/aletheia_verify.py` |
| SHA-256 | Content hashes, chain links, key fingerprints | `core/canonical.js`, `src/server/crypto/hash.ts` |
| Canonical JSON, RFC 8785 (JCS) subset | The byte-exact form that is hashed and signed | `core/canonical.js`, `docs/EVIDENCE_FORMAT.md` §2 |
| RFC 3161 timestamps, CMS SignedData / X.509 (v20+) | External time attestation over the manifest hash; verified natively from the DER in the package, no openssl at runtime | `core/cms.js`, `src/server/crypto/tsa.ts`, `docs/EVIDENCE_FORMAT.md` §11.2 |
| Merkle transparency log, RFC 9162-style | Append-only commitment to manifest hashes, with inclusion and consistency proofs and signed tree heads | `core/merkle-log.js`, `src/server/proofspine/transparency-log.ts`, `docs/EVIDENCE_FORMAT.md` §11.1 |
| scrypt | Password hashing (N=2^17, r=8, p=1 by default) | `src/server/crypto/passwords.ts` |
| HMAC-SHA256 | Webhook receiver authentication only (shared-secret model); never evidence | `src/server/transports/transports.ts` |
| AES-256-GCM envelope encryption | Stored-content sealing (partial: plaintext row still written) | `src/server/crypto/envelope.ts` |
| PostgreSQL 16, SERIALIZABLE transactions | System of record; gate atomicity with retry on 40001/40P01/23505 | `src/server/db/`, `migrations/pg/` |

**Aspirational alignments (not yet established).** The following are directions
of travel, not claims: external anchoring of chain heads or Merkle tree heads
beyond the local log and local test TSA (no production TSA token has been
verified; the documented public-TSA example is freetsa.org, used for
documentation only); independent external log witnesses for the transparency
log (the current log is a development-scale file store, not a production log
service); and any future alignment with external verification or evidence
standards, which would require a specification update and independent review.
Nothing here claims alignment with, endorsement by, or recognition from any
standards body.

## 12. Unresolved questions

1. **External anchoring.** What external anchor (public TSA, public log, or
   other) should bound what a compromised server could rewrite, and who operates
   it? Unresolved; see `docs/CRYPTOGRAPHY.md` §5.
2. **Key custody at scale.** The production guard refuses a file keystore and
   the key service keeps signing keys out of the application process, but the
   release-signature keystore remains file-based by design. Whether that split
   is acceptable for a production deployment is unresolved and is a human-gate
   question, not a specification question.
3. **Timestamp trust.** Default verifiers do not check TSA certificate
   revocation; CRL checking is opt-in and OCSP is unimplemented. Whether
   revocation evidence should be required for a timestamp to count is
   unresolved.
4. **Conformance process.** Who runs conformance checks on a third-party
   implementation, and what counts as passing, is defined only at the level of
   observable behaviour in §10 and `docs/spec/CONFORMANCE_ROADMAP.md`. There is
   no conformance authority today.
5. **Matter scope across institutions.** The specification assumes one
   institution per matter and one trusted-keys file per institution.
   Cross-institution verification (shared matters, federated keys) is not
   specified.

## Appendix: document map

- Package format and verification algorithm: `docs/EVIDENCE_FORMAT.md`
- Gate semantics: `docs/AUTHORIZATION.md`
- Cryptography, mechanisms, and limits: `docs/CRYPTOGRAPHY.md`
- Storage and roles: `docs/DATA_MODEL.md`
- Architecture and module boundaries: `docs/ARCHITECTURE.md`
- Threat model and what is not defended: `docs/THREAT_MODEL.md`
- Conformance vectors and how to run them: `docs/spec/CONFORMANCE.md`
- Conformance roadmap: `docs/spec/CONFORMANCE_ROADMAP.md`
- Research questions and collaboration: `docs/research/RESEARCH_PROGRAM.md`
- Governance: `docs/GOVERNANCE.md`
- Stewardship roadmap: `docs/STEWARDSHIP_ROADMAP.md`
