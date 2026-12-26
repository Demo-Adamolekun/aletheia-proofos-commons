# Formal verification: the Governed Execution authorization protocol in TLA+

Design source: `ADVISOR_DESIGN.md` §7.4, which scopes TLA+ to "the
authorization boundary's state machines (authorization lifecycle,
execution scope, replay protection)". This document describes the
first such spec, what TLC checked, and its limitations. Every result
statement below carries its finite-model qualifier, its constants,
and its state count; no statement here claims the system is
"formally verified" without that qualifier.

## What was modelled

`spec/tla/GovernedExecution.tla` — **raw TLA+** (not PlusCal), a
single spec. The protocol's shape is independent interleaving actors,
which raw TLA+ expresses directly; a PlusCal algorithm would impose
an artificial single-threaded order. Actors:

- **Proposer** (the advisor/proposer in the design; in the code, the
  execution order's requester) — requests an order and may amend or
  withdraw it.
- **Human authorizer** — a distinct person who authorizes or denies.
  Authorization is a recorded human act, never the proposer's own.
- **Executor** — dispatches an authorized order, refuses an
  unauthorized dispatch, or records a connector failure; re-dispatch
  of an executed order returns the recorded receipt without acting
  again.

State and action names are the code's, from
`src/server/domain/governed-execution.ts` and
`src/server/proofspine/authorization.ts`:

| Spec | Code |
|---|---|
| `requested` | `EXECUTION_STATES` in governed-execution.ts (an order is "proposed" by being requested) |
| `authorized`, `executed`, `refused`, `failed`, `withdrawn` | same names in `EXECUTION_STATES`; terminal: `executed`, `refused`, `failed`, `withdrawn` |
| `denied` | terminal `denied` in authorization.ts (`AUTHORIZATION_TRANSITIONS`; no edge from any unauthorized state to executing/executed) |
| `Propose` | `requestExecutionOrder` (lands at `requested`) |
| `Authorize` | `authorizeOrder`: only from `requested`; authorizer ≠ requester (`EXECUTION_SELF_AUTHORIZATION`); seals the exact (version, `intentHash`) |
| `Amend` | `amendOrderIntent`: from `requested`/`authorized`, lands at `requested`, bumps the intent version, carries **no** authorization |
| `Execute` | `dispatchExecutionOrder` success path, gates 1, 2, 6 as preconditions (state is `authorized`; the authorization binds this version and this `intentHash`; authorizer is not the requester) |
| `RefuseDispatch` | dispatch gate 1 failure: writes the `refused` version (`EXECUTION_NOT_AUTHORIZED`), changes no institutional state |
| `Fail` | `failDispatch`: gate passed, connector could not complete; no receipt |
| `IdempotentRedispatch` | re-dispatch of an `executed` order returns the receipt with `idempotentReplay: true` and does not act again |
| `chain` | the append-only proof record: one entry per lifecycle step, abstracting the order's version lineage (one row per version, `recordHash` seal, append-only database triggers) and the Merkle transparency log (`core/merkle-log.js`) |

Dispatch gates 3–5 in the code (bound resolution still closed and
hash-verified, bound evaluation hash-verified, matter scope match)
are data and hash checks on a single order; they are not modelled
(see Limitations).

## The invariants, in plain language

The governing principle is "Intelligence may recommend. Human
authority must authorize. Proof must survive."

- **I1 — No execution without a prior recorded human authorization
  for that exact action.** An executed action has an `authorized`
  entry in the proof chain, recorded by a human authorizer earlier
  than its `executed` entry, and the authorization still seals the
  intent version that executed. ("Human authority must authorize.")
- **I2 — The proof chain is append-only.** In every step, the old
  chain is a prefix of the new chain: entries are never modified or
  removed; the sequence only grows by append (checked as the temporal
  property `AppendOnly`, with the state invariant
  `I2_ChainWellFormed`). ("Proof must survive.")
- **I3 — An authorization is consumed by at most one execution.**
  At most one execution and at most one `executed` chain entry per
  action, however many times dispatch is retried; re-dispatch is
  idempotent replay of the receipt, not a second execution.
  (Replay protection, §7.4.)
- **I4 — A denied or unproposed action never executes.** Actions in
  `denied`, `unproposed`, `requested`, `refused`, `withdrawn`,
  `failed`, or (not yet dispatched) `authorized` states have zero
  executions and no `executed` chain entry.

Supporting invariants: `NoSelfAuthorization` (the authorizer is never
the proposer) and `AuthorizationBindsExactIntent` (a standing
authorization binds the exact current intent version — an amended
intent has no authorization, the code's no-substitution rule).

## Model bounds and what TLC checked

Finite model (identical for both runs): `Requesters = {r1, r2}`,
`Authorizers = {h1}` (1 **distinct** human authorizer; sets disjoint,
**no symmetry reduction** on humans, so I1 cannot hold vacuously by
symmetry), `Actions = {a1, a2}`, `MaxIntentVersion = 1`, and a
documented `CONSTRAINT ChainBound` bounding the proof chain to
≤ 4 entries. The constraint prunes behaviours needing a longer chain
(interleavings of two full lifecycles); it excludes no single
action's propose → authorize → execute path, no denial/refusal/
withdrawal path, and not the broken variant's fault path (chain
length 2). `CHECK_DEADLOCK FALSE`, because fully terminal states are
intended ends in the code. Full record: `spec/tla/TLC_RESULTS.md`
(tool version, jar SHA-256, exact commands, verbatim output).

Results, with the qualifier, constants, and state count:

- **Protocol spec:** model-checked with TLC over 2 requesters, 1
  distinct authorizer, 2 actions, chain ≤ 4, at most 1 amendment per
  action — **4,777 states generated, 1,109 distinct states, no error
  found**; I1–I4, the supporting invariants, and `AppendOnly` held in
  every reachable state of that finite model.
- **Deliberately broken variant** (`GovernedExecutionBroken.tla`,
  adds an execute-without-authorization step): TLC **failed it on
  I1** with a 3-state counterexample (propose → execute, authorizer
  `"none"`), 13 states generated. This run must fail; it proves the
  invariants are load-bearing, not vacuous.

## Limitations

- **Finite model, stated bounds.** TLC proved the invariants for
  the configuration above only — not for the unbounded protocol,
  more actors/actions, longer chains, or more amendments.
- **The spec models the protocol, not the code line-by-line.** It
  abstracts the code's data: payloads and hashes become an intent
  version number; the tenant, matter, and resolution/evaluation
  bindings and dispatch gates 3–5 are not modelled; the two action
  kinds (`apply_node_version`, `record_execution_outcome`) are
  abstracted as the action identifier. A spec/code divergence would
  not be caught by TLC.
- **Append-only is modelled, not the cryptography.** The chain is a
  sequence the spec only appends to; the hash seals, Merkle proofs,
  and database triggers that enforce append-only behaviour in the
  implementation are outside the model.
- **No liveness is claimed.** The spec has no fairness assumptions;
  it does not show that an authorized action eventually executes.
- **Key rotation is deferred, deliberately.** The second §7.4
  candidate, the key-service lifecycle in
  `src/server/crypto/key-service.ts` (`rotate` / `revoke`, a signed
  revocation list, an active-key swap, and token operations in an
  HTTP service), does not reduce cleanly to this spec's interleaving
  lifecycle shape: its correctness turns on signed-list contents and
  which key signed them, not only on state order. Modelling it
  credibly needs its own spec with the signing relation represented;
  folding a shallow version into this spec would have produced a
  claim sized larger than its model. It remains open §7.4 work.

## Deviations from the research note

The build follows `research/tlaplus.md`: raw TLA+, single spec,
bounded model with a documented constraint, a broken variant that
must fail, the pinned/checksum-verified CI pattern, and qualified
claim language. One execution deviation, recorded in
`TLC_RESULTS.md`: the local run used a Temurin 17 JRE tarball instead
of a Docker `eclipse-temurin` container, because the Docker image
pull failed on this host (overlayfs mount error); vendor and major
version match the CI pattern. If the research is later revised on
any of these points, the spec header and this document are the
places that would change first.
