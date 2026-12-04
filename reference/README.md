# Reference implementations

This directory holds standalone reference implementations published as supplements to the shipped system.

## proofspine/

`proofspine/` is the ProofOS "How it works" process as runnable code: an advisor that can only recommend, the 11-state authorization machine, a fail-closed release gate, signed evidence packages bound to a signed revocation list, and two independent offline verifiers — one in JavaScript, one in Python — that must agree exactly. It has no runtime dependencies, and its own test suite runs in place:

```sh
cd reference/proofspine
npm install
npm test
npm run typecheck
```

It is a conformance reference, not the production spine. The shipped system in this repository is the production implementation; the reference deliberately omits storage, key custody, timestamps, the transparency log and identity (see "Not included" in its README). Where the two differ, the shipped system's code and tests govern.

Everything in the reference package runs on synthetic data, and its demo keys are derived from fixed, public seeds — never trust them for anything real.
