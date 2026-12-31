# Aletheia Runtime SDK

The runtime layer beyond the API-1 / API-2 slices of the API/SDK
specification (`API-SDK-SPEC.md`, §7). API-1 (generated OpenAPI,
contract tests, idempotency / pagination / error-envelope
mechanism) and API-2 (scoped credentials, webhooks, developer
sandbox, generated clients) are built in a parallel lane; this SDK
is written against that specification's surface and **depends on
it** — the dependency is recorded here and in the SDK sources, not
discovered later.

## What the SDK is

- **TypeScript runtime client** (`sdk/typescript/`): wraps the
  generated-client surface with runtime ergonomics — scoped-
  credential bearer auth, `Idempotency-Key` on every mutating call,
  `Retry-After`-honouring bounded retries that replay the same key
  and never replay an unkeyed call, cursor pagination as an async
  iterator over the one envelope, and the FI-4 structured error
  envelope decoded into a typed error.
- **The blocked outcome is a value.** `evaluateAuthorization`
  returns a `BlockedOutcome` for a DENY evaluation — a successful
  call with named checks and named missing requirements
  (API-SDK-SPEC §5, step 5) — never an exception, and there is no
  SDK path around the gate: clearing a block means satisfying the
  named requirements and evaluating again.
- **Python verification client** (`sdk/python/`): verification
  only, per the specification's justification test. A general-
  purpose Python CRUD client is not justified today and is not
  built. The module transports a verification package to a
  caller-supplied verifier; it does not re-implement verification
  rules.

## What the SDK is not

- **Not a credential system.** The SDK holds a scoped credential
  issued in the console; it cannot mint, issue, or revoke one. No
  credential-administration method exists in either language
  surface, and a unit test asserts their absence (the
  specification's Prohibition 2).
- **Not a Proof Spine bypass.** Every mutating call routes through
  the same gate/evaluation machinery as the console; there is no
  API-only action class (Prohibition 1).
- **Not the generated client.** Where API-2's generated TypeScript
  client lands, this layer re-binds to its types; the runtime
  ergonomics here are the part generation does not produce.

## State

Staged, not landed (see the build's LANDING.md). Tests: 7
TypeScript tests against a synthetic in-memory transport pass
locally (Bun 1.4.4 runner, 2026-12-27); the Python module passes a
synthetic-transport check the same day. Repository CI (including
the Mutation check) has not run on this code — no CI claim is made.
Synthetic data only throughout; no per-person scores; nothing in
the SDK computes, shows, or exports any M0-quarantined quantity.
