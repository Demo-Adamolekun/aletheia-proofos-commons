# Flagship sample, re-exported with a bound revocation list — TEST ONLY

These fixtures are synthetic test material (Plan-to-10 task 17a, v23).

- `flagship-package.json` is the flagship sample evidence package — the
  package the reviewer documents present as the one to verify
  (`tests/fixtures/tsa/v2-package-cms.json`; see `docs/REVIEWER_FAST_PATH.md`
  §3 and `docs/VERIFICATION_DEMO.md`) — **re-exported through the current
  export path so its revocation list is bound into its signed manifest**.
  The original fixture is a v21-era export whose embedded revocation list
  is unbound: its manifest carries no `revocationListHash`, so both
  verifiers warn that a swapped list cannot be detected for it. Here the
  manifest commits to the list via `revocationListHash` (SHA-256 of the
  canonical JSON of the full embedded list, including its signature —
  audit item D1), and both verifiers reject the package with the
  `revocation.binding` error if the embedded list is altered or swapped.
- `flagship-trusted-keys.json` is the flagship's own trusted-keys file
  plus the public metadata of the re-export's release key.

What the re-export changed, and what it did not:

- **Unchanged, byte-for-byte:** the records, the contents, the system
  chain, the salted commitments and the embedded revocation list (the
  synthetic issuer's current list: empty — nothing is revoked). Same
  matter (M-2026-096889), same signed history.
- **Re-signed manifest:** a fresh synthetic Ed25519 release key, created
  by the generator script in a temporary keystore; its private half was
  discarded with that keystore and is not in this repo. The manifest
  payload is the original's, plus `revocationListHash`.
- **Fresh transparency log:** one leaf (the new manifest envelope hash),
  tree head signed by the release key. The old log's leaf was the old
  envelope hash, so it cannot carry over.
- **Fresh CMS timestamp:** a new RFC 3161 CMS token over the new manifest
  envelope hash, minted with `openssl ts` (test-oracle only) from the
  same synthetic test TSA PKI as the original fixture — see
  `tests/fixtures/tsa/README.md`. That PKI is TEST ONLY: never timestamp
  real evidence with it, and never pin its root as a production anchor.
  The pinned root fingerprint used below is the test root's, recorded in
  `tests/fixtures/tsa/manifest.json` (`fingerprints.rootCa`).

Regenerate with `scripts/reexport-flagship-sample.mjs` (needs
`npm run build` first, and the test TSA PKI — the script explains where
it looks). Output is not deterministic: a fresh release key, TSA serial
and nonce per run.

## Verify it

```sh
PIN=$(node -e "console.log(JSON.parse(require('fs').readFileSync('tests/fixtures/tsa/manifest.json','utf8')).fingerprints.rootCa)")

node verifier/aletheia-verify.mjs tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN --json
# exit 0; valid=true; 15 verifiedClaims; warningClaims: ["synthetic"] only —
# the revocation warning the original fixture carries is gone.

python3 -I verifier/python/aletheia_verify.py tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN --json
# exit 0; identical claims.

# Fail-closed mode (warnings are failures): passes under the pin …
node verifier/aletheia-verify.mjs tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN --fail-closed
# exit 0

# … and fails without it, on the unpinned timestamp authority alone:
node verifier/aletheia-verify.mjs tests/fixtures/flagship/flagship-package.json \
  --trusted-keys tests/fixtures/flagship/flagship-trusted-keys.json --fail-closed
# exit 1; unverifiedClaims: ["timestamp"]
```

## Tamper check

Change anything in the embedded `revocationList` (for example, add an
entry) and re-verify: both verifiers exit 1 with the `revocation.binding`
error — "embedded revocation list does not match the manifest's
revocationListHash — the list was swapped or tampered with". The same
holds if the whole list is swapped for a different, validly signed one.
Both cases are pinned by `tests/unit/flagship-reexport.test.ts` and
`verifier/python/test_aletheia_verify.py`.
