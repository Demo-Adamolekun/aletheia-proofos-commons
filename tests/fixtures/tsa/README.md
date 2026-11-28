# CMS TSA test fixtures — TEST ONLY

These fixtures are synthetic test material for Aletheia ProofOS v20
Workstream E. They were minted with `openssl ts` (test-oracle only) from
the test PKI in `~/workspace/tools/tsa-test/` — see
`evidence/v20/tsa-cms.log` for the exact commands and
`~/workspace/tools/tsa-test/generate-fixtures.mjs` to regenerate them.

- `ca-cert.pem` is the TEST root CA. Its fingerprint (see
  `manifest.json` `fingerprints.rootCa`) is the pin used by the tests.
  It must NEVER be pinned as a production TSA trust anchor.
- No private key is stored here. The TSA private keys live only under
  `~/workspace/tools/tsa-test/` and must never timestamp real evidence.
- `v2-package-cms.json` is the v19 conformance package v2-001 with its
  JSON timestamp replaced by a real CMS token over its manifest envelope
  hash; verify it with `v2-package-cms-trusted-keys.json` (and
  `--tsa-root-fingerprint <fingerprints.rootCa>` for a pinned check).
- `tampered-*.tsr` are byte-flipped copies of `valid.tsr` (one byte
  each, lengths unchanged); they must be REJECTED by every verifier.
- `evidence/v20/tsa-cms.log` is held back from the public repo; the
  pushed v20 set contains `tsa-cms-finish.log` instead.

## Why the binaries are not committed

The `.der` / `.tsr` files are binary and the project's GitHub push path
is text-only, so they are NOT committed. The committed source of truth
is the base64 text next to them (`*.b64`, one file per binary, standard
base64 at 76 columns). `scripts/build.mjs` calls
`scripts/decode-tsa-fixtures.mjs` first on every build — which is also
how every `npm run test:*` starts — to regenerate the binaries and
verify each one against its recorded SHA-256; a missing or corrupt
`.b64` fails the build loudly instead of failing tests with ENOENT.
The decoded binaries are git-ignored; never commit them.

To re-mint or change a fixture, run
`~/workspace/tools/tsa-test/generate-fixtures.mjs`, then re-encode the
changed binary (`base64 -w 76 <file> > <file>.b64`) and update its
SHA-256 in `scripts/decode-tsa-fixtures.mjs` from the freshly minted
file. Never edit a recorded hash to match a hand-edited binary.
Regeneration is NOT deterministic and NOT possible in CI: the tokens
embed the mint-time genTime, per-token serials and random nonces, and
the test TSA private keys live only under `~/workspace/tools/tsa-test/`
and are never in the repo — which is why the fixtures are shipped as
base64 instead of regenerated at build time.
