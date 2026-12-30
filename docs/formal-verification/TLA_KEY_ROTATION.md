# TLA+ — Key Rotation / Revocation Lifecycle

Companion to `spec/tla/KeyRotation.tla`. Results:
`spec/tla/TLC_RESULTS_KEY_ROTATION.md`. This document follows the
pattern of `TLA_GOVERNED_EXECUTION.md` (PR #264): claims sized to
what TLC actually checked, finite bounds stated.

## Why this spec, and why now

The Governed Execution record deferred this work deliberately:
the key-service lifecycle in `src/server/crypto/key-service.ts`
"does not reduce cleanly to [the Governed Execution] spec's
interleaving lifecycle shape: its correctness turns on signed-list
contents and which key signed them, not only on state order.
Modelling it credibly needs its own spec with the signing relation
represented." `KeyRotation.tla` is that spec. The signing relation
is represented explicitly: `listSigner` records which key signed
the current revocation list, and per-key signing counts frozen at
retirement/revocation record the signing history.

## Code mapping

| Spec element | Implementation |
|---|---|
| `status[k] ∈ {unused, active, retired, revoked}` | `KeyMetadata.status` as driven by `key-service.ts` (fresh keys on the token; `rotateInternal` retires; `/revoke` revokes) |
| `Sign` (active key only) | `POST /sign` refusals: `KEY_REVOKED`, `KEY_NOT_ACTIVE`, "only the active key signs" |
| `Rotate` | `rotateInternal`: fresh pair on token, old key retired (`validUntil = now`), list re-signed by the new active key |
| `RevokeRetired` | `POST /revoke` on a retired key: entry appended, list re-signed by the standing active key |
| `RevokeActive` (rotate-first, atomic) | `POST /revoke` on the active key: "rotate first, then revoke the old active key", one request, no observable intermediate state |
| `listEntries` append-only | `revokedEntries = [...revokedEntries, entry]`; entries are never edited or removed in the service |
| `listSigner = activeKey` after every step | `signList()`: "signed by the CURRENT active key (never by a revoked one)", called at startup, on rotation, and on revocation |
| No export transition (K5, structural) | `/export*` answers `403 KEY_EXPORT_REFUSED` for every key, always |

## What TLC checked

In the finite model (3 keys, ≤2 modelled signatures per key,
constraint documented in `KeyRotation.cfg`): K1 exactly one active
key; K2 the published revocation list is signed by the current
active key; K3 a revoked key makes no further signatures; K4 the
list names exactly the revoked keys, each once, and only grows by
append; K6 a retired key makes no further signatures. The
deliberately broken variant fails K3 at depth 3, proving K3 is
load-bearing. Full numbers: 525 states generated, 309 distinct,
depth 10 — see `TLC_RESULTS_KEY_ROTATION.md`.

## Limitations

- **Finite pool.** The implementation generates a fresh key pair
  per rotation with no stated bound; the model bounds the pool to
  3 keys. Rotation paths needing a 4th key are unmodelled.
- **The signing relation is represented, not the cryptography.**
  TLC checks *which* key the model records as the list signer; it
  does not verify Ed25519 signatures, canonicalisation, or the
  envelope scheme in `revocation.ts` / `signing.ts`.
- **Verifier-side rules are out of scope.** That revocation applies
  to every signature a key ever made, and that a list signed by an
  unknown/revoked key must be rejected rather than ignored, are
  reading rules for verifiers (`revocation.ts` header). They are
  not lifecycle transitions and are not modelled here.
- **No liveness is claimed.** No fairness assumptions; the spec
  does not show a rotation eventually completes.
- **A spec/code divergence would not be caught by TLC.** The spec
  models the lifecycle the code implements, at the abstraction
  recorded in the mapping above.

## Further-spec assessment (recorded 2026-12-27)

Assessed for a further justified spec, per the stack record's
"where justified" test:

- **Proof-chain / Merkle append-only:** already covered by the
  Governed Execution spec's chain model and invariants (PR #264).
  A second spec would duplicate, not extend. **Not justified.**
- **Proof Spine authorization transitions**
  (`AUTHORIZATION_TRANSITIONS`, evaluation_pending → denied etc.):
  the safety content (no path from an unauthorized state to
  executing/executed) is already the Governed Execution spec's I4
  at the order level. A state-by-state duplicate adds no new
  invariant. **Not justified now**; revisit if the authorization
  layer gains transitions the order-level model cannot express.
- **Revocation-list verifier reading rules:** a reading rule, not
  an interleaving protocol; a TLA+ spec would restate one
  function's branches. The right instrument is the existing unit /
  adversarial test suites. **Not justified.**

The key-rotation lifecycle was the one recorded deferral; with it
built, no further TLA+ spec is currently justified. That is an
assessment, not a permanent ruling: a new protocol-shaped surface
(a new multi-actor lifecycle with safety invariants) reopens it.
