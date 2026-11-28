# Independent verification demonstration — v22

Reproducible demonstration that a valid evidence package verifies and a
tampered package fails, using the project's own independent verifiers
(JavaScript `core/verify-core.js` via `verifier/aletheia-verify.mjs` and
Python `verifier/python/aletheia_verify.py`). No private signing key is
involved anywhere: verification uses only the package JSON and a trusted
public-keys file. No server, database, or network is needed.

Executed by the v22 validator on 2026-11-27 (node 22.21.0, python3 3.12.3).
All commands run from the tree root
`aletheia-proofos-commons/` (the directory a fresh `git clone` creates).

## Inputs (all synthetic fixtures already in the tree)

- Valid package: `tests/fixtures/tsa/v2-package-cms.json` — a v2 evidence
  package with a CMS timestamp token (used by the Python verifier tests).
- Trusted public keys: `tests/fixtures/tsa/v2-package-cms-trusted-keys.json`.
- Tamper tool: `examples/licensing-decision/tamper-evidence.py` (flips the
  first evaluation's recorded decision; writes a new file, never touches
  the original).

## Commands and observed results

```sh
# 1. Valid package — JavaScript verifier
node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 0; valid=true; trust=trusted-keys-file
# verifiedClaims: format, trust.keys, revocation, manifest.signature,
#   manifest.coverage, contents, signatures, chain, attestation,
#   evaluations, receipts, transparency, system-chain, commitments (14)
# unverifiedClaims: [] ; warningClaims: revocation, synthetic, timestamp

# 2. Valid package — Python verifier
python3 -I verifier/python/aletheia_verify.py tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 0; valid=true; trust=trusted-keys-file
# verifiedClaims, unverifiedClaims and warningClaims identical to (1):
# the two independent verifiers agree exactly.

# 3. Tamper: flip the recorded decision PERMIT -> DENY
python3 examples/licensing-decision/tamper-evidence.py \
  tests/fixtures/tsa/v2-package-cms.json /tmp/v2-package-cms-tampered.json
# exit 0
# "tampered: evaluation gev_f632093d18234c60b6d972bc2d1a85ca: decision 'PERMIT' -> 'DENY'"
# (original file untouched; output is still valid JSON)

# 4. Tampered package — JavaScript verifier
node verifier/aletheia-verify.mjs /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 1; valid=false
# unverifiedClaims: manifest.coverage, signatures, attestation,
#   evaluations, receipts
# warningClaims: revocation, synthetic, timestamp

# 5. Tampered package — Python verifier
python3 -I verifier/python/aletheia_verify.py /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 1; valid=false
# unverifiedClaims and warningClaims identical to (4).
```

## What this establishes — and what it does not

- Established (executed): a one-field change to signed content is caught
  by both independent verifiers, which agree exactly on which claims
  fail; a valid package passes both. The v22 claim-reporting fields
  (`verifiedClaims` / `unverifiedClaims` / `warningClaims`) are present
  and consistent in both verifiers' JSON output.
- The `revocation` warning on the valid package is expected for this
  fixture: it is a v21-era export whose embedded revocation list is
  unbound (no `revocationListHash`), so the verifiers warn that a swapped
  list cannot be detected for it. A v22 export binds the list; see
  `V21_TO_V22_ENGINEERING_AUDIT.md` §D1.
- Not established here: the full licensing vertical slice (the demo page
  and e2e are written but NOT RUN — no browser/Playwright in the build
  environment), live TSA anchoring (the fixture's CMS token is a test
  token), or factual truth of the recorded statements (no verifier can
  establish that).
