# ML-DSA beside Ed25519 — design note (F8, v23 Phase 3)

**Status: design only. Nothing in this note is implemented.** No ML-DSA
key is generated, no ML-DSA signature is produced or verified anywhere
in this tree, and no claim below should be read as a capability.

## Why

Evidence packages may need to verify a decade or more from now. Ed25519
is secure against classical adversaries but not against a large-scale
quantum computer (Shor's algorithm). FIPS 204 (Module-Lattice-Based
Digital Signature Standard, NIST, published 13 August 2024 — read
2026-12-01 before writing this note) standardises ML-DSA, which NIST
states "is believed to be secure, even against adversaries in
possession of a large-scale quantum computer" (FIPS 204 abstract).
The design goal is therefore a **hybrid transition**: add ML-DSA
signatures *beside* Ed25519 in the v3 format, so a package carries both
during the transition and keeps verifying if either algorithm is later
deprecated — the same longevity logic as RFC 4998 renewal (ADR 043).

## What FIPS 204 specifies (cited from the standard)

- Three parameter sets (FIPS 204 §4, Table 1): **ML-DSA-44** (security
  category 2), **ML-DSA-65** (category 3), **ML-DSA-87** (category 5).
  Public-key sizes 1312 / 1952 / 2592 bytes; signature sizes 2420 /
  3309 / 4627 bytes (Table 2). Keys are generated from a 32-byte seed.
- Two variants (§5): pure **ML-DSA**, which signs the message directly
  with a **context string** (up to 255 bytes) that domain-separates
  uses of one key; and **HashML-DSA** (pre-hash, §5.4), which signs a
  digest computed with an approved hash function whose collision
  strength must match the parameter set (≥128-bit for ML-DSA-44,
  ≥192-bit for ML-DSA-65, ≥256-bit for ML-DSA-87).
- Signing is **hedged** by default (§3.4): fresh randomness is mixed
  into each signature, protecting against fault/side-channel attacks;
  a deterministic variant exists.

## Proposed design (for Phase 4's v3 freeze to accept or revise)

1. **Parameter set: ML-DSA-65** as the default (category 3, the
   general-purpose recommendation), ML-DSA-87 reserved for the offline
   root, whose signatures are few and long-lived. ML-DSA-44 is not
   proposed: evidence is long-lived, so the middle set's margin is
   worth its size.
2. **Hybrid envelopes, not replacement.** In v3, an envelope's
   signature field becomes a list of signature objects, each with its
   own `alg` (the v3 draft schema already requires an algorithm
   identifier on every signature field). Transition rule: a v3
   signature is accepted when *every* signature present verifies, and
   Phase 4 profiles decide the minimum set (e.g. strict requires both
   Ed25519 and ML-DSA-65; legacy accepts Ed25519-only v1/v2 packages,
   with warnings, as today). Ed25519 is removed only by a later,
   separately decided format change — never silently.
3. **Purpose separation carries over.** Pure ML-DSA's context string
   takes the existing purpose domain strings (`aletheia-proofos/v1/
   release\n` etc.), so the Phase 1 purpose rules and
   `KEY_PURPOSE_VIOLATION` semantics apply unchanged; keyset entries
   gain `alg: "ML-DSA-65"` beside `alg: "Ed25519"`, and the root signs
   keyset/revocation statements with both keys during the transition.
4. **Pre-hash choice.** Sign the same domain-prefixed canonical bytes
   as Ed25519 (pure ML-DSA with context), rather than HashML-DSA: the
   signed message is already a fixed canonical byte string, and pure
   ML-DSA keeps the two algorithms over byte-identical input, which
   the differential verifier tests can then compare directly.
5. **Custody.** The Phase 1 signer seam is algorithm-agnostic at the
   interface level (`sign(message) → {keyId, signature}`), but no
   assumption is made that current backends support ML-DSA: AWS KMS
   and PKCS#11 token support must be checked per provider *before* any
   implementation phase, exactly as Ed25519 support was checked in
   Phase 1 (several tokens do not offer it). Until a backend is
   verified, ML-DSA keys would be file-backed and therefore
   test/demo-only under the existing production guard.
6. **Verifier impact — the hard part.** The JavaScript verifier can
   use WebCrypto only if/when it exposes ML-DSA; the Python verifier
   is standard-library only and Python's standard library has no
   ML-DSA. Options, in order of preference: (a) a pure-Python ML-DSA
   verifier written against FIPS 204 and differentially tested against
   the JS implementation and NIST test vectors (large, review-heavy);
   (b) drop the standard-library-only rule for the Python verifier
   (a product decision for the OWNER, not assumed here). This is the
   main reason this phase is design-only: implementing ML-DSA signing
   on the server without both verifiers able to check it would break
   the verifiers-move-together rule.
7. **Size budget.** ML-DSA-65 adds a 1952-byte public key per keyset
   entry and a 3309-byte signature per envelope (vs 32/64 bytes for
   Ed25519). Packages grow accordingly; the checkpoint/log hashes are
   unaffected (SHA-256 hashes stay as they are — hash longevity is the
   renewal mechanism's job, ADR 043, not this note's).

## Rejected alternatives

- **Replace Ed25519 with ML-DSA outright:** breaks verification of
  every existing package and removes the fallback if an ML-DSA
  implementation flaw appears during early adoption.
- **SLH-DSA (FIPS 205) instead:** hash-only assumptions are attractive,
  but signatures are 7,856–49,856 bytes — an order of magnitude larger
  per envelope — for evidence packages that carry many signatures.
- **Stateful hash-based schemes (LMS/XMSS, SP 800-208):** state reuse
  is catastrophic, and this system's signers are distributed (key
  service, CLI, exporters); stateless ML-DSA avoids the coordination
  hazard.

## Open questions for the implementation phase

- Provider support inventory (AWS KMS, PKCS#11 tokens, SoftHSM) for
  ML-DSA, verified per provider as in Phase 1.
- The Python verifier route (option 6a vs 6b) — OWNER decision.
- Whether the offline root goes ML-DSA-87-only or hybrid, decided at
  the root ceremony design update, not before.
