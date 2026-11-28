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
