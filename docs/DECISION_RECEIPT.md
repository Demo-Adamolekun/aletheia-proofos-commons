# Decision Receipts

A Decision Receipt is the signed record of one authorized
decision. When a decision is authorized by a human decision-maker
and recorded, the platform issues exactly one receipt for it. The
receipt binds the decision to the evaluation that authorized it,
the person who decided it, the policy version in force, and the
matter's event-chain head at the moment of issuance.

A receipt answers a narrow question, and answers it in a form
anyone can check: *was this decision recorded, by this authority,
on the basis of this evaluation, under this policy version — and
has that record changed since?*

## Issuance

Receipts are issued by the gate-decision recording path itself —
the two points where a gate evaluation is persisted and attested
on the matter's signed event chain (`src/server/proofspine/`) —
inside the same transaction as the evaluation. The receipt's
decision identifier is the evaluation's identifier, its outcome
is the recorded gate decision, its evaluation hash is the signed
evaluation envelope's hash, and its chain-head hash is the matter
chain head produced by the evaluation's own chain event. The
deciding actor recorded is the human approver whose approval the
evaluation consumed, or, where no approval was consumed, the
actor recorded as requesting the evaluation. Receipts are read
through `GET /api/matters/:matterId/decision-receipts` and
`GET /api/decision-receipts/:receiptId`; there is no route that
creates one.

## Format

Receipts use the format identifier `aletheia.decision-receipt/v1`.
The payload records the matter and its reference, the decision
identifier and its recorded outcome, the SHA-256 hash of the
authorizing evaluation, the deciding actor and their role, the
policy version, the event-chain head hash, and the issuance time.
The payload's canonical JSON is hashed with SHA-256 to form the
record hash, and the record hash is signed with the issuing
tenant's Ed25519 event-signing key. The signature, the signing
key's identifier, and the record hash travel with the receipt.

## Verification

A receipt is verified offline, with the signer's public key only —
no shared secret and no access to the issuing server:

```sh
node verifier/aletheia-verify.mjs receipt <receipt.json> \
  --trusted-keys <trusted-keys.json>
```

Verification checks, reported separately: the format identifier;
that the record hash recomputes from the payload; and that the
signature verifies against a trusted public key. When an evidence
package for the matter is supplied (`--package`), verification
additionally checks that the receipt's evaluation hash matches
the authorizing evaluation in the package and that its chain-head
hash matches the package's event-chain head.

## Properties

- **One receipt per decision.** Issuance is idempotent; a decision
  never accumulates duplicates.
- **Append-only.** Receipts are never updated or deleted. A
  corrected decision is a new decision with its own receipt; the
  original stands as issued.
- **Fail-closed.** A receipt is issued only when every binding —
  evaluation, decider, policy version, chain head — is
  established. Otherwise no receipt exists.
- **No scores.** A receipt carries the recorded outcome and its
  bindings. It contains no computed score of any person.

## Limitations

Verification establishes that a receipt was signed by the named
key, that its payload is unchanged, and that its bindings match
the records presented with it. It does not establish that the
underlying decision was correct, that the evaluation's inputs
were complete, or that every event in a matter was captured. The
platform's full limitations record is `docs/LIMITATIONS.md`.
