# Proof Explorer — pre-computed evidence from real verifier runs

**Status: 29 November 2026. This page is a dated record of verifier runs that were actually executed. It is not a live demonstration and nothing on this page verifies anything in your browser.**

## What this is

The Aletheia ProofOS Commons repository ships two independent verifiers that check evidence packages offline, with no server, database, or network:

- JavaScript: `verifier/aletheia-verify.mjs` (via `core/verify-core.js`)
- Python: `verifier/python/aletheia_verify.py`

This document records three cases run against the same synthetic evidence package, with the exact commands and the verbatim results. The records and the full verifier outputs are published alongside the site page (`site/explorer.html`) in `site/explorer-records/`, so anyone can re-run the same commands and compare.

## The records

All three cases use the same synthetic evidence package. It is fictional test data: institution "Test Legal Aid (synthetic)", matter reference M-2026-096889, 10 events, 2 evaluations, 1 export receipt, 1 document. No real client information is involved.

| File | What it is |
|---|---|
| `site/explorer-records/valid-package.json` | A valid v2 evidence package, copied unchanged from the repository test fixture `tests/fixtures/tsa/v2-package-cms.json` (51,589 bytes). |
| `site/explorer-records/valid-trusted-keys.json` | The trusted public-keys file for that package, copied unchanged from `tests/fixtures/tsa/v2-package-cms-trusted-keys.json`. One key: `ed25519:ff1cea153766999791d8b3dff681eb76`, status `active`. |
| `site/explorer-records/tampered-package.json` | The valid package with one signed fact changed: the first evaluation's recorded decision flipped from `PERMIT` to `DENY`. Produced by the repository's own tool, `examples/licensing-decision/tamper-evidence.py`. The original file was not touched. |
| `site/explorer-records/revoked-trusted-keys.json` | A copy of the trusted-keys file in which the signing key's status is `revoked` (with `revokedAt` 2026-11-29 and a reason). The package bytes are unchanged; the key that signed them has been revoked, so every signature it ever made must now be rejected. This is how revocation works in this system: it is recorded in the trusted-keys file, and the verifiers refuse a revoked key. |
| `site/explorer-records/valid-js-output.json`, `valid-python-output.json` | Full JSON output of the two verifiers on the valid package. |
| `site/explorer-records/tampered-js-output.json`, `tampered-python-output.json` | Full JSON output of the two verifiers on the tampered package. |
| `site/explorer-records/revoked-js-output.json`, `revoked-python-output.json` | Full JSON output of the two verifiers on the valid package with the revoked trusted-keys file. |

## How the records were made

Run from the repository root on 29 November 2026, with Node.js v22.23.5 and Python 3.12.3:

```sh
# 1. Copy the fixtures (the valid case)
cp tests/fixtures/tsa/v2-package-cms.json site/explorer-records/valid-package.json
cp tests/fixtures/tsa/v2-package-cms-trusted-keys.json site/explorer-records/valid-trusted-keys.json

# 2. Make the tampered case with the repository's own tool
python3 examples/licensing-decision/tamper-evidence.py \
  site/explorer-records/valid-package.json \
  site/explorer-records/tampered-package.json
# output: tampered: evaluation gev_f632093d18234c60b6d972bc2d1a85ca: decision 'PERMIT' -> 'DENY'

# 3. Make the revoked case: copy the trusted-keys file and set the key's
#    status to "revoked" (revokedAt 2026-11-29, reason recorded in the file).
#    No private key is needed and none was used: revocation is a statement
#    in the trusted-keys file, not a new signature.
```

## The verifier runs (verbatim results)

All six runs were executed on 29 November 2026 from the repository root. Exit code 0 means the package verifies; exit code 1 means it does not.

### Case 1 — Valid record: verifies under both verifiers

```sh
node verifier/aletheia-verify.mjs site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# exit 0

python3 -I verifier/python/aletheia_verify.py site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# exit 0
```

Verbatim outcome (identical from both verifiers):

```json
{
  "valid": true,
  "trust": "trusted-keys-file",
  "errorCount": 0,
  "warningCount": 3,
  "verifiedClaims": ["format", "trust.keys", "revocation", "manifest.signature",
    "manifest.coverage", "contents", "signatures", "chain", "attestation",
    "evaluations", "receipts", "transparency", "system-chain", "commitments"],
  "unverifiedClaims": [],
  "warningClaims": ["revocation", "synthetic", "timestamp"]
}
```

14 verified claims, 0 unverified. The three warnings are part of the result, not hidden: `revocation` (this is a v21-era export whose embedded revocation list is unbound — the manifest does not commit to it by hash, so a swapped list cannot be detected for this fixture; re-export binds it), `synthetic` (the package contains synthetic demonstration data), and `timestamp` (the CMS timestamp token's root is unpinned in this run). Warnings do not make the package invalid, and the page does not present them as passing checks.

### Case 2 — Tampered record: rejected by both verifiers

One field changed: evaluation `gev_f632093d18234c60b6d972bc2d1a85ca`, decision `PERMIT` → `DENY`. The file is still valid JSON; only signed content changed.

```sh
node verifier/aletheia-verify.mjs site/explorer-records/tampered-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# exit 1

python3 -I verifier/python/aletheia_verify.py site/explorer-records/tampered-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# exit 1
```

Verbatim outcome (identical from both verifiers):

```json
{
  "valid": false,
  "trust": "trusted-keys-file",
  "errorCount": 6,
  "warningCount": 3,
  "verifiedClaims": ["format", "trust.keys", "revocation", "manifest.signature",
    "contents", "chain", "transparency", "system-chain", "commitments"],
  "unverifiedClaims": ["manifest.coverage", "signatures", "attestation",
    "evaluations", "receipts"],
  "warningClaims": ["revocation", "synthetic", "timestamp"]
}
```

Verbatim failing checks (JavaScript verifier; the Python verifier's messages match except for the word "independent" in the evaluations line):

- `manifest.coverage: evaluations/gev_f632093d18234c60b6d972bc2d1a85ca does not match its manifest hash (modified)`
- `signatures: evaluations/gev_f632093d18234c60b6d972bc2d1a85ca: BAD_SIGNATURE`
- `attestation: evaluations/gev_f632093d18234c60b6d972bc2d1a85ca has no attesting event in the matter's hash chain`
- `evaluations: gev_f632093d18234c60b6d972bc2d1a85ca: replay produced PERMIT [] but the record says DENY []`
- `receipts: rcp_9662c8e694b6462c953b630773967635: authorizing evaluation hash mismatch`
- `receipts: rcp_9662c8e694b6462c953b630773967635: execution was not authorized by an execute-phase PERMIT`

The tamper is caught five different ways, and the receipt check adds the consequence: because the recorded decision no longer matches the signed evaluation, the execution that relied on it is no longer authorized. That is the point of the design — changing the record does not just break a signature, it breaks the authorization the record was used for.

### Case 3 — Revoked authorization: rejected by both verifiers

Same valid package bytes; the only change is the trusted-keys file, where the signing key `ed25519:ff1cea153766999791d8b3dff681eb76` is now marked `revoked`.

```sh
node verifier/aletheia-verify.mjs site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/revoked-trusted-keys.json --json
# exit 1

python3 -I verifier/python/aletheia_verify.py site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/revoked-trusted-keys.json --json
# exit 1
```

Verbatim outcome (identical from both verifiers):

```json
{
  "valid": false,
  "trust": "trusted-keys-file",
  "errorCount": 9,
  "warningCount": 3,
  "verifiedClaims": ["format", "trust.keys", "manifest.coverage", "contents",
    "chain", "attestation", "evaluations", "receipts", "commitments"],
  "unverifiedClaims": ["revocation", "manifest.signature", "signatures",
    "transparency", "system-chain"],
  "warningClaims": ["revocation", "synthetic", "timestamp"]
}
```

Verbatim failing checks (identical from both verifiers):

- `revocation: embedded revocation list signature invalid: KEY_REVOKED`
- `manifest.signature: manifest signature invalid: KEY_REVOKED`
- `signatures: evaluations/gev_f632093d18234c60b6d972bc2d1a85ca: KEY_REVOKED`
- `signatures: evaluations/gev_1dd3223da29a4f8a8ef7b561b21dfb72: KEY_REVOKED`
- `signatures: exportReceipts/rcp_9662c8e694b6462c953b630773967635: KEY_REVOKED`
- `transparency: signed tree head signature invalid: KEY_REVOKED`
- `system-chain: system event 1: attestation signature invalid (KEY_REVOKED)`
- `system-chain: system event 2: attestation signature invalid (KEY_REVOKED)`
- `system-chain: system event 3: attestation signature invalid (KEY_REVOKED)`

Note what this shows and what it does not. The package itself was not altered — its hashes and content still check out (`manifest.coverage`, `contents`, `evaluations` all still verify). What fails is trust in the key: revocation applies to every signature the key ever made, including ones made before the revocation. One honest caveat: the embedded revocation list in this fixture was itself signed by the same key, so it also fails with `KEY_REVOKED` once the key is revoked. In a production-shaped deployment the revocation list would be signed by a separate revocation authority key, so the list itself would still verify while the revoked key's signatures fail. That separation is part of what a pilot would be expected to set up and test (see `docs/pilot/PILOT_FRAMEWORK.md`, phase 3).

## What the two verifiers agreeing means — and what it does not

- **Means:** the same package, checked by two independently written verifiers (JavaScript and Python), produces the same verdict and the same verified / unverified / warning claim lists in all three cases. A single implementation bug is less likely to hide a bad package when a second implementation must agree.
- **Does not mean:** that the recorded statements are factually true. A verifier establishes that recorded statements are internally consistent and properly signed. It cannot establish that a recorded decision was the right decision, or that every consequential event was captured in the first place. The 100-vector conformance result (both verifiers agreeing on 100 positive/negative vectors) is v19 evidence carried forward, recorded in `BUILD_VALIDATION.json`.

## Reproduce it yourself

Prerequisites: Node.js 22.13 or later, Python 3.11 or later, a clone of `Demo-Adamolekun/aletheia-proofos-commons`. No server, database, or network is needed. Run the six commands in "The verifier runs" above from the repository root, substituting `site/explorer-records/` paths as shown. Compare your output with the `*-output.json` files in `site/explorer-records/`. If any run disagrees with what is written here, the run wins — please report it through the channel in `docs/SECURITY.md`.

The fuller walkthrough, including the same tamper demonstration with the original fixture paths, is in `docs/VERIFICATION_DEMO.md`. The site page for this explorer is `site/explorer.html`.
