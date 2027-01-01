# Keys, purposes and the institution root (v23 Phase 1, F4/F5)

## Key purposes

Every working key is certified for exactly one purpose. Each purpose has its
own signature-domain string, and both verifiers reject a key used outside
its certified purpose (`KEY_PURPOSE_VIOLATION`).

| Purpose | Domain | Signs |
|---|---|---|
| `release` | `aletheia-proofos/v1/release\n` | release records: gate evaluations, receipts, manifests, ledger records |
| `checkpoint` | `aletheia-proofos/v1/checkpoint\n` | transparency-log checkpoints / signed tree heads |
| `keyset` | `aletheia-proofos/v1/keyset\n` | keyset statements and revocation statements (root only) |

v1/v2 packages were signed under the single legacy domain
`aletheia-proofos/v1/signature\n` with no purpose field. That domain is
grandfathered for v1/v2 packages: they keep verifying, with warnings that
name what they lack. New purpose-bound signatures carry `signature.purpose`.

**Current deployment state (2026-12-02, WP2).** The table above is the
certification model. Today the key service's working key is
multi-purpose: it signs release records and tree heads, both with
purpose `release`. Dedicated checkpoint- and keyset-purpose working
keys do not exist yet, and purpose separation for tree heads and
revocation lists is not claimed (ADR 039). Purposes are therefore not
stamped on `keys export-trusted` entries — both verifiers enforce one
purpose per keyId. Production revocation lists embedded in exports
come from the key service's own signed list, never the file keystore.

## Where working keys live (F4)

All signatures route through the signer seam
(`src/server/crypto/signer.ts`). Backends: the PKCS#11 key service
(SoftHSM in the demo, labelled **demo-only** — SoftHSM is software, not a
hardware token), a PKCS#11 token, and the AWS KMS Ed25519 adapter
(`AwsKmsEd25519Signer`, KMS Sign API, `ED25519_SHA_512`; live use requires
the OWNER's AWS account). The KMS adapter is stub-tested only, not
live-tested, and does not count as a production backend until it is
live-tested. The file keystore is **verify-only in production**: with
`NODE_ENV=production` it opens with signing disabled (`sign()` throws)
and serves public-key, list and verify duties only; startup asserts on
the `releaseSigner` actually built and refuses if it is file-backed.
Environment-variable presence no longer satisfies the guard.

## Startup signer-trust rules (Phase 1 durable fix, 2026-12-31)

Chain authentication trusts the key-service keys merged with
`<keyDir>/event-key-history.json` (see `src/server/db/pg-gate.ts`). An
event signed by a key that never reaches either source is unverifiable
forever — this happened twice in December 2026 when instances signed
production events with local file keys minted in key directories that
were not the production one. Startup now enforces three rules
(`src/server/crypto/startup-trust.ts`, wired in `src/server/app.ts`):

1. **Production requires the key service.** With `NODE_ENV=production`
   and no `KEY_SERVICE_URL`, startup refuses — at config load, at app
   startup, and at `aletheia init`, before any key material is created
   or loaded. The error names the missing configuration:
   `KEY_SERVICE_URL`. There is no file-keystore fallback in production
   posture.
2. **A locally minted event key is never silent.** When a
   non-production instance binds the file matter-event keystore, the
   keystore's public metadata is written into
   `<keyDir>/event-key-history.json` at startup (previously this
   happened only when the Postgres gate attached). If the startup
   minted the key, a warning is logged beginning `NEW SIGNING KEY
   CREATED at startup:` naming the key ID and stating that its events
   verify only against that key directory's history. If the metadata
   cannot be recorded, production startup refuses; other postures log
   the failure as a warning.
3. **The signer is validated against the trust set before serving.**
   The effective signer's key ID must appear in the key-service list
   merged with the keyDir history — for a file signer, in the recorded
   history itself. A mismatch refuses startup in production and warns
   loudly otherwise.

Operator consequence: never run any Aletheia process (serve, worker,
seed, init) against a production database with a key directory other
than the deployment's own, and never with `KEY_SERVICE_URL` unset.
A process that does will either refuse to start (production posture)
or leave `NEW SIGNING KEY CREATED` / `startup trust check` warnings in
its log — treat either as an incident: events signed by that key
cannot be made verifiable after the fact.

## The institution root (F5)

The root is offline. It signs only keyset statements (which keys, for what
purpose, from when) and revocation statements. Verifiers accept
`--root-fingerprint <hex>` together with `--keyset <signed-keyset.json>`
and validate the keyset chain: a package signed by a key the root never
certified fails, and so does a key used outside its purpose.
`--trusted-keys` remains for v2 packages.

**No real root key exists yet.** The root is generated by the OWNER on his
hardware token in the ceremony described in
`docs/runbooks/root-ceremony.md`. Test roots are generated at test time and
labelled test-only; no private keys are committed to this repository.

## Publishing: `aletheia keys publish`

```
aletheia keys publish --keyset <signed-keyset.json> [--out <file>]
aletheia keys publish --root-pkcs11-library <lib> --root-key-label <label> [--purpose release|checkpoint|keyset]
```

It emits the signed keyset and the root fingerprint. Publish the root
fingerprint in at least two independent places:

1. This file / the repository (commit the fingerprint and the signed
   keyset under `docs/`), and
2. The project site (the landing page's verification section).

The exact steps for each are in `docs/runbooks/root-ceremony.md` §5.

## Root ceremony (summary)

Full runbook: `docs/runbooks/root-ceremony.md`. In short: verify the token
actually supports PKCS#11 Ed25519 (run the check — do not assume a model
works), generate the root on the token, clone a second backup token at the
same ceremony, store the two tokens separately, extract the fingerprint,
and publish it in the two places above.
