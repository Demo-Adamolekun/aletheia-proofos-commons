# TLC results — Key Rotation / Revocation Lifecycle

Date: 2026-12-27. Both runs executed locally in the staging tree for
this build (`~/workspace/work/sdk-mobile-tla-2026-12-27/tla/staging/`),
before any landing. Every claim carries the finite-model qualifier:
TLC checked the stated finite model only.

## Tooling

- TLC banner: `TLC - Version 2026.12.27.014309` (reported by the jar).
- Jar: `tla2tools.jar` downloaded 2026-12-27 from the TLA+ GitHub
  release `v1.8.0` URL; actual SHA-256 of the downloaded file:
  `660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8`
  (4,515,185 bytes, the asset's served Content-Length).
  **Discrepancy recorded:** this differs from the SHA-256 pinned in
  `.github/workflows/tla.yml` and recorded in `TLC_RESULTS.md`
  (`9b36e67c…a771ea1`). The downloaded jar is a valid archive whose
  TLC runs and reports the banner above, so the runs stand on the
  jar actually used; but the workflow pin and the served asset no
  longer agree, and the browser-route workflow update staged with
  this build does NOT silently change the pin — reconciling the pin
  is a recorded follow-up for the parent lane, because a checksum
  step that fails on the real asset would break the TLA CI gate.
- Java: Temurin 21.0.13.1+2 JRE already present on this host
  (`~/workspace/.v20-tools/`). The January run used Temurin 17; TLC
  requires Java 11+. Nothing was installed system-wide.

## Finite model (both runs, identical bounds)

From `KeyRotation.cfg` / `KeyRotationBroken.cfg`:

- `Keys = {k1, k2, k3}` (a finite pool of 3 keys; the implementation
  generates a fresh pair per rotation unbounded — rotation paths
  needing a 4th key are outside this model)
- `MaxSignings = 2` per key, via `CONSTRAINT SigningsBound`; signing
  is on no rotation/revocation path, so no lifecycle behaviour is
  excluded by the constraint
- `CHECK_DEADLOCK FALSE`: a fully revoked/retired pool is an intended
  end state of the finite model, not a deadlock error

Invariants/properties checked: `TypeOK`, `K1_ExactlyOneActiveKey`,
`K2_ListSignedByCurrentActiveKey`, `K3_RevokedKeyNeverSignsAgain`,
`K4_ListNamesExactlyTheRevokedKeys`, `K6_RetiredKeyNeverSignsAgain`,
and the temporal property `ListAppendOnly`. K5 (no key export) is
structural — the spec contains no export transition, mirroring the
service's unconditional `KEY_EXPORT_REFUSED` — and is not a TLC result.

## Run 1 — the lifecycle (`KeyRotation.tla`): PASS

```
Model checking completed. No error has been found.
525 states generated, 309 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 10.
```

Exit code 0. K1–K4 and K6 held, and `ListAppendOnly` held, in every
reachable state of this finite model (3 keys, ≤2 modelled signatures
per key).

## Run 2 — deliberately broken variant (`KeyRotationBroken.tla`): FAIL, as required

Adds `BadSignWithRevoked` (a revoked key signs again). This run must
fail; if it ever passes, K3 is vacuous and Run 1 may not be cited.

```
Error: Invariant K3_RevokedKeyNeverSignsAgain is violated.
23 states generated, 21 distinct states found, 15 states left on queue.
The depth of the complete state graph search is 3.
```

## What this does and does not establish

TLC established: in the finite model above, no reachable state
violates K1–K4/K6. TLC did not check the unbounded key pool, any
larger configuration, the cryptography (Ed25519 signature validity
is represented only by the `listSigner` relation, not verified), or
the TypeScript implementation. See
`docs/formal-verification/TLA_KEY_ROTATION.md`.
