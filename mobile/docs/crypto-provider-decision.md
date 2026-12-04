# Crypto Provider Decision — Phase One Mobile (M2)

**Date:** 2026-12-03 · **Status:** decided for Phase One production code; Hermes/JSC runtime behaviour still unproven (no device or emulator exists in this environment — the M1 device half remains outstanding, and nothing in this document claims otherwise). **Scope:** the provider injected through the shared seam (`core/subtle.js`) when the verification core runs on a runtime without WebCrypto. Verification only — the provider never signs, never generates keys, and cannot authorize anything; it replays and checks, under rules that live entirely in `core/`.

## The provider (production)

`mobile/src/crypto/subtle-provider.mjs` implements exactly the SubtleCrypto surface the core calls — `digest`, `importKey` (raw + SPKI), `verify` — with WebCrypto semantics:

| Operation | Library |
|---|---|
| SHA-256 / SHA-384 / SHA-512 | `@noble/hashes` 2.4.0 |
| Ed25519 verify | `@noble/curves` 2.4.0 |
| ECDSA verify, P-256 / P-384 / P-521 | `@noble/curves` 2.4.0, `{ lowS: false }` |
| RSA RSASSA-PKCS1-v1_5 verify (SHA-256/384/512) | `jsrsasign` 11.1.5, verify-only |

Semantics are WebCrypto's, not the libraries' defaults — the recorded instance is ECDSA low-S: WebCrypto accepts high-S signatures, noble rejects them by default, and the TSA fixture's valid ECDSA token is high-S, so the provider passes `lowS: false` (found by the M1 spike, pinned by the conformance harness). The SPKI/DER reading in the provider extracts public-key material only; it implements no cryptographic primitive. All signature mathematics is library code — no hand-rolled primitive ships (the M1 spike's BigInt RSA probe was a feasibility test and remains spike-only, as labelled there).

## The RSA decision

TECH-SELECTION §2.3 left exactly one gap in the noble baseline — RSA verify — with two candidate closures: (a) `react-native-quick-crypto` for the CMS path, or (b) a reviewed pure-JS RSA-verify library. The spike showed speed does not decide it (pure-JS RSA verify measured at a 0.50 ms median for 2048-bit keys, Bun). **Decision: (b), with jsrsasign as the RSA-verify library.** Evidence and reasoning:

1. **Exercised end-to-end before adoption.** With jsrsasign behind the provider, the full pinned corpus (18 items) runs through the unmodified shared core and agrees claim-for-claim with platform WebCrypto on every case — including the flagship package's own CMS timestamp token (RSA chain), the fail-closed matrix (pinned verifies; unpinned fails on the `timestamp` claim alone), and every tampered variant failing. This is the conformance harness (`mobile/conformance/`), green under Node 22.16.0; in CI it runs inside the Production CI unit suite (`tests/unit/mobile-conformance.test.ts`), and a dedicated path-filtered workflow for `mobile/` + `core/` is prepared in `mobile/conformance/README.md`.
2. **(a) is untestable where conformance must live.** quick-crypto is a native JSI module: it cannot execute under Node, so the production RSA path could not be differentially tested in CI — the exact failure mode the §50 regime exists to prevent (an implementation column that cannot join the matrix). It would also add a native build surface and RN-version coupling for one algorithm. It remains the documented fallback if a future device measurement (M1 device half) shows the pure-JS path cannot meet performance or correctness requirements on hardware.
3. **The maintained alternative did not fit the contract.** `node-forge` (actively maintained) was evaluated in the same harness environment: its RSA `verify` did not accept the WebCrypto-shaped digest + signature contract in the standard recipes tried (both errored on the encoded-block comparison), so adopting it would have meant more adapter code wrapped around the security-critical comparison. jsrsasign's `KJUR.crypto.Signature` verify path accepted the contract directly and returned correct accept/reject results on known-answer tests before the corpus run.
4. **jsrsasign's maintenance status is recorded, not hidden.** The registry flags 11.1.5 as no longer maintained. Mitigations, in order: the use is one narrow, frozen, verify-only call path (`Signature` init / updateHex / verify over an RSA key built from modulus + exponent); the dependency is pinned by the mobile lockfile; any behavioural drift fails the CI conformance harness immediately, because the flagship's RSA chain is a permanent corpus case; and the seam isolates the library — replacing it touches one module, never the core. If jsrsasign breaks on a future runtime, the swap is a provider change with the harness as the acceptance test.

## What this decision does not settle

- **Hermes/JSC execution.** The provider is pure JS and BigInt-free on the RSA path (jsrsasign carries its own big-integer code), but no mobile engine has run it. Lookbehind parsing in `core/canonical.js`, provider behaviour, and performance on device are M1-device-half items, blocked on the Android toolchain (PHASE1-PLAN §5).
- **TextDecoder.** The core relies on strict `TextDecoder` semantics (`fatal: true`, `ignoreBOM: true`, and the `"ascii"` label resolving per WHATWG). The app must install a conformant implementation before importing the core on runtimes that lack one, pinned against the spike's TextDecoder suite on-device. Not provided by this module; recorded as an M3/M4 integration requirement.
- **Metro bundling** of the `core/` ESM layout is configured (`mobile/metro.config.js`) and a bundle has been produced (Expo export for Android, SDK 58: 623 modules, Hermes bytecode compilation succeeded, core + provider verified present in the bundle, 2026-12-03). Bytecode compilation is not execution: the bundle has not run on any device or emulator.
