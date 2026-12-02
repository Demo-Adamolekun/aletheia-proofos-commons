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
  `V21_TO_V22_ENGINEERING_AUDIT.md` §D1. The bound re-export of this
  exact package is demonstrated in the next section.
- Not established here: the full licensing vertical slice (the demo page
  and e2e are written but NOT RUN — no browser/Playwright in the build
  environment), live TSA anchoring (the fixture's CMS token is a test
  token), or factual truth of the recorded statements (no verifier can
  establish that).

## The bound re-export, and fail-closed mode (v23, Plan-to-10 task 17)

The flagship package above was re-exported through the current export
path (`scripts/reexport-flagship-sample.mjs`) so its revocation list is
bound into its signed manifest. The re-export —
`tests/fixtures/flagship/flagship-package.json`, with
`tests/fixtures/flagship/flagship-trusted-keys.json` — carries the same
records, contents and embedded list as the original; what changed is the
manifest (re-signed, now committing to the list via
`revocationListHash`), a fresh transparency log entry, and a fresh CMS
timestamp over the new manifest envelope hash (same synthetic test TSA;
see `tests/fixtures/flagship/README.md` for exactly what changed and
what did not).

```sh
PIN=$(node -e "console.log(JSON.parse(require('fs').readFileSync('tests/fixtures/tsa/manifest.json','utf8')).fingerprints.rootCa)")

# 6. Bound re-export — JavaScript verifier, TSA root pinned
node verifier/aletheia-verify.mjs tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN --json
# exit 0; valid=true; 15 verifiedClaims (revocation among them);
# warningClaims: ["synthetic"] — the revocation warning is gone.

# 7. Bound re-export — Python verifier
python3 -I verifier/python/aletheia_verify.py tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN --json
# exit 0; valid=true; identical claims to (6).

# 8. Alter the embedded revocation list (add one entry) and re-verify:
# both verifiers exit 1 with the single error "revocation.binding" —
# the embedded list no longer matches the manifest's revocationListHash.
# Swapping in a different, validly signed list is rejected the same way.
# Both cases are pinned by tests/unit/flagship-reexport.test.ts and
# verifier/python/test_aletheia_verify.py.
```

**Fail-closed mode** (`--fail-closed`, both verifiers): every warning is
treated as a failure — an unbound or missing revocation list, an
unpinned or self-asserted timestamp authority, a missing transparency
log entry or system chain, trust taken from the package itself. The one
exception is the synthetic-data notice, which classifies the package's
contents rather than reporting a verification gap. Default-mode
behaviour is unchanged. Observed on the fixtures above:

```sh
# 9. The original flagship in fail-closed mode: its two trust gaps fail it.
node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --fail-closed --json
# exit 1; valid=false; unverifiedClaims: ["revocation", "timestamp"];
# warningClaims: ["synthetic"]

# 10. The bound re-export in fail-closed mode, TSA root pinned: passes.
node verifier/aletheia-verify.mjs tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN --fail-closed --json
# exit 0; valid=true

# 11. The same re-export without the pin: the unpinned timestamp
# authority alone fails it.
node verifier/aletheia-verify.mjs tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json --fail-closed --json
# exit 1; valid=false; unverifiedClaims: ["timestamp"]
```

The Python verifier returns identical results for (9)–(11); the mode is
specified in `docs/EVIDENCE_FORMAT.md` §6 and pinned by
`tests/unit/verify-fail-closed.test.ts` and
`verifier/python/test_aletheia_verify.py`.
