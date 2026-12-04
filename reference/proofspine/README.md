# ProofSpine: the "How it works" process, as code

This is a runnable implementation of the process in the ProofOS "How it works" diagram, built from the diagram and its description:

- an advisor that can only recommend — here a template advisor, standing in for the Aletheia AI advisor under the same boundary;
- something prepared to send out (a protected action) that moves through 11 authorization states;
- a fail-closed release check (the release gate) that can be replayed;
- execution that is consumed on use;
- a signed evidence package bound to a signed revocation list;
- two independent checkers (the JavaScript and Python verifiers) that check that evidence offline and must agree exactly.

It has no runtime dependencies:

- **The server code** is TypeScript that Node.js 22.18 or later runs directly, with no build step.
- **The JavaScript verifier** is one file that needs only Node.js 20 or later.
- **The Python verifier** is one file that needs only the Python 3.8+ standard library (tested on 3.13). It includes its own Ed25519 implementation.

```sh
npm install         # only the type checker; nothing is needed at run time
npm run demo        # the whole process on synthetic data; writes the evidence to out/
npm run verify:js   # check out/evidence-package.json offline (or: npm run verify:py)
npm run lab         # tampered copies of the evidence, both verifiers side by side
npm test            # 70 tests, including the two verifiers' agreement
npm run typecheck
```

Every person, matter and document in the demo is fictional. The demo keys are derived from fixed, public seeds so that runs are reproducible. Never trust them for anything real.

## From the diagram to the code

| In the diagram | In the code |
|---|---|
| The Aletheia AI advisor suggests — it can suggest; it can never approve (here, a template advisor plays this role) | `src/server/advisory/`: `TemplateAdvisor` returns `Recommendation`s with `advisoryOnly: true`. `test/advisory-boundary.test.ts` walks the import graph and fails if anything in the advisory layer can reach the gate, the executor, the keys, the state machine or the records. |
| → Something is prepared to send out → Draft | `ProofSpine.adoptRecommendation` (a person adopts a recommendation and becomes its proposer) or `proposeAction` |
| Draft → Waiting for its evidence → Waiting for review (draft → evidence_pending → evaluation_pending) | `submitForEvidence` binds the action's hash. Then `recordConsent`, `recordRedactionReview`, `requestEvaluation`, and `approve` (each approval names the exact version it approves). |
| The release check (the Proof Spine's release gate: approvals, consent, redaction, policy) | `src/server/proofspine/gate.ts`: `evaluateGate`, a pure function |
| Approved to send (PERMIT → authorized); refused, with the reason named (DENY → denied) | `ProofSpine.evaluate` signs a `ReleaseGateEvaluation`. `authorization.ts` lets only a PERMIT authorize and only a DENY deny. |
| Waiting for review, or approved to send (evaluation_pending, authorized) ⇢ Withdrawn (revoked) | `revoke` (withdrawing a record a decision relied on revokes that authorization) and `revokeAuthorization` |
| Approved to send → Sending → Sent, or Sending failed (authorized → executing → executed, or failed) | `ProofSpine.execute` with an `Executor`. The single-use `ExecutionGrant` is consumed, and the action's hash is checked again just before it runs. |
| Sent → Delivered, with a signed receipt → the evidence package (executed → released → signed evidence package) | `release` replays the gate and refuses if the decision does not reproduce or a relied-on record was revoked since. Then `evidence.ts` builds the package. |
| … the package carries the signed revocation list | `revocation.ts`: the signed `RevocationList`, bound into the manifest and the receipt |
| Delivered → Checked and confirmed (released → verified) | `recordVerification` accepts only a passing offline report about a package released for this action. |
| Two independent checkers: JavaScript (offline); Python (offline, independent) | `verifiers/js/proofspine-verify.mjs` and `verifiers/python/proofspine_verify.py` share no code with each other or with the server. |

`src/scenario.ts` wires it all together on synthetic data. The demo, the lab and the tests all use it.

## The 11 states

| From | To | Only when |
|---|---|---|
| (new) | draft | a person proposes an action or adopts a recommendation |
| draft | evidence_pending | the proposer submits it; from here on, the action is identified by its hash |
| evidence_pending | evaluation_pending | evaluation is requested |
| evaluation_pending | authorized | the release gate returns PERMIT |
| evaluation_pending | denied | the release gate returns DENY |
| evaluation_pending | revoked | the request is withdrawn |
| authorized | revoked | the authorization, or a record it relied on, is withdrawn |
| authorized | executing | the single-use execution grant is taken |
| executing | executed, or failed | the executor completes, or throws or refuses |
| executed | released | the gate replays to the same decision, and nothing it relied on has been revoked |
| released | verified | an offline verification of the released package passes |

`denied`, `failed`, `revoked` and `verified` are terminal. No edge leads from an unauthorized state to `executing` or beyond, and the gate is the only way into the authorized states; the tests check both properties on the transition table. Every transition is appended to a hash-chained matter ledger.

## The release gate

`release-gate/1` is deterministic and fail-closed:

- It reads no clock (the time is an input), uses no randomness, and gives the same result whatever order its inputs are in.
- Malformed inputs are a DENY.
- An exception inside a check is a DENY that names that check.
- A DENY always says which check failed and why.

| Check | Fails with |
|---|---|
| `inputs_well_formed` | `malformed_inputs` |
| `policy_active_and_intact` | `policy_hash_mismatch`, `policy_not_active` |
| `rule_permits_action_kind` | `no_rule_for_action_kind` |
| `matter_open` | `matter_mismatch`, `matter_not_open` |
| `action_unchanged_since_approval` | `approved_version_differs` |
| `action_not_already_run` | `already_executed` |
| `distinct_approvals_sufficient` | `insufficient_distinct_approvals` (approvals that were revoked, are of another version, or are the proposer's own do not count) |
| `proposer_not_approver` | `proposer_approved_own_action` |
| `consent_in_order` | `consent_missing`, `consent_revoked`, `consent_not_current` |
| `redaction_review_in_order` | `redaction_review_missing`, `redaction_review_stale`, `redaction_review_not_approved` |

The gate does not trust the store. It recomputes every hash it relies on. The tests edit the in-memory store directly, as someone with database access could, and the gate denies the edited action. An edit made after authorization is refused by the executor.

## The evidence

- **Signed records.** There are five, each signed with Ed25519 over canonical JSON: `ReleaseGateEvaluation`, `ReplayVerification`, `MatterLedgerRecord`, `VerificationManifest` and `ExportReceipt`.
- **Supporting records.** The policy, action, approvals, consents, redaction reviews and revocations are canonical JSON, bound by SHA-256 hash in the signed manifest.
- **Merkle tree.** The manifest and the receipt both carry the root (RFC 6962 hashing). An inclusion proof shows that one record is in a package without disclosing the rest.
- **Documents.** The action carries salted commitments to the documents. A `hashes-only` export withholds their content.
- **Revocation.** Every package is bound to the signed revocation list current at export. A verifier given a newer list with `--revocations` also checks for later revocations. A revoked signing key invalidates everything it signed, and a list older than the package's is rejected.
- **Keys.** Signing goes through a `KeyService` interface, with separate keys for records and for revocations. `createDevKeyService` refuses to start when `NODE_ENV=production`.

```
proofspine-evidence/1
├── manifest         signed VerificationManifest: every entry's hash, the Merkle root, the revocation-list binding
├── receipt          signed ExportReceipt: binds the manifest, root, entry count and revocation list
├── revocationList   signed RevocationList, current at export
└── entries
    ├── records/release-gate-evaluation.json   signed
    ├── records/replay-verification.json       signed
    ├── records/matter-ledger-record.json      signed: the ledger head
    ├── ledger/0001.json …                     hash-chained matter events
    ├── supporting/…                           policy, action, approvals, consents, reviews, revocations
    └── documents/…                            disclosed documents (absent when hashes-only)
```

## The verifiers

```sh
node verifiers/js/proofspine-verify.mjs FILE... --trust TRUST.json [--revocations LIST.json] [--fail-closed] [--json]
python3 verifiers/python/proofspine_verify.py FILE... --trust TRUST.json [--revocations LIST.json] [--fail-closed] [--json]
```

You choose which public keys to trust; nothing else is needed: no server, no database and no private key.

The verifiers make 21 checks on a package:

- **Signatures and bindings:** the bound revocation list, the current list, the manifest, the receipt and the three signed records.
- **Entries:** every entry's hash and the Merkle root.
- **The gate:** its inputs resolved by hash, then replayed with the verifier's own copy of the gate.
- **The ledger:** the hash chain from genesis to the signed head, and every transition against the state machine.
- **Documents:** each disclosed document against its commitment.
- **Revocations:** nothing in the package revoked since the decision.

An inclusion proof gets 5 checks.

Each check is `pass`, `gap` or `fail`. A gap is something that could not be checked, such as a withheld document or a missing current revocation list. `--fail-closed` turns every gap into a failure. The exit status is 0 when verified, 1 when a check failed, and 2 for a usage error.

The tests hold the two verifiers to exact agreement: the same overall result and the same status for every check, in order. They are compared on:

- genuine evidence, hashes-only evidence and inclusion proofs;
- every tamper in the lab;
- revoked keys, stale lists and wrongly signed lists;
- 230 seeded random corruptions;
- malformed and unusual JSON;
- a package for every decision path of the gate.

The Python Ed25519 is also cross-checked against Node's on the RFC 8032 vectors and on altered and malleated signatures.

Building those tests turned up two hardening fixes, now in both verifiers:

- **Duplicate keys.** A JSON object with the same key twice is refused, because readers disagree on which one wins.
- **Weak keys.** A trust file with a small-order or non-canonically encoded Ed25519 key is refused. Node's OpenSSL accepts a non-canonical encoding of the identity point, under which a forged signature verifies for any message.

## The tamper lab

`npm run lab` writes copies of a genuine package to `out/lab/`. Each copy has one of these changes:

- one changed character in the released letter;
- a swapped signature;
- a removed event;
- an added revocation entry;
- the genuine package checked after its signing key is revoked.

The lab runs both verifiers on every file and shows side by side which checks caught each change. It exits 1 if anything goes unnoticed or the verifiers disagree.

## Not included

This covers the process in the diagram. These parts of a deployment are out of scope:

- **Storage.** PostgreSQL as the system of record, and row-level security. An in-memory store stands in.
- **Key custody.** The `KeyService` here is a development one. In production, signing sits behind an HSM or KMS (for example through PKCS#11) implementing the same interface.
- **External anchors.** RFC 3161 timestamps and a transparency log.
- **Identity.** OIDC, TOTP or WebAuthn. Actors here are plain identifiers.
- **An AI advisor and a user interface.** An AI advisor would sit in `src/server/advisory/` under the same boundary test.

## Layout

```
src/server/advisory/      advisor.ts (the boundary), template-advisor.ts
src/server/proofspine/    authorization.ts  ledger.ts  gate.ts  executor.ts  records.ts  canonical.ts
                          keys.ts  revocation.ts  merkle.ts  evidence.ts  schema.ts  schemas.json  proofspine.ts
src/scenario.ts           the synthetic scenario shared by the demo, the lab and the tests
src/demo.ts  src/lab.ts  src/tampers.ts
verifiers/js/             proofspine-verify.mjs (+ .d.mts types)
verifiers/python/         proofspine_verify.py
test/                     authorization, gate, advisory boundary, process, verifier agreement, formats
```

The record formats are defined once, in `src/server/proofspine/schemas.json`. Both verifiers embed that file verbatim so that each stays a single file, and `test/formats.test.ts` checks that the copies match.
