# Provenance — Community Audit Kit vendored files

Every code and sample file in this kit is a **byte-identical copy**
of a canonical file in this repository. This file pins each copy's
SHA-256 at packaging time so any reviewer can confirm the kit
contains the project's real files, and any maintainer can detect
drift between a copy and its canonical source.

- **Packaged:** 2026-12-31
- **From:** `main` at commit `494be0d7` (merge of PR #459)
- **Updated:** 2027-01-01 — the Python verifier's pin above was
  refreshed for a naming fix applied identically to the canonical
  file and this copy in the same change (`load_trusted_keys` →
  `load_published_keyset`, `TRUSTED_KEYS_FORMAT` →
  `PUBLISHED_KEYSET_FORMAT`; the format value
  `aletheia.trusted-keys/v1` is unchanged). The two files remain
  byte-identical, as the refreshed pin records.
- **Updated:** 2027-01-01 — `verify-qr.svg` added: a byte-identical
  copy of `site/verify-qr.svg`, the verification-doorway QR code
  (its SHA-256 is pinned in the table below and in
  `tests/unit/verify-doorway.test.ts`), so the README quickstart
  can offer the doorway's phone route beside the offline
  verifiers. The canonical source lands with the doorway change
  (PR #485); this kit addition is sequenced after it.
- **Kit specification:** `SPECIFICATION.md` version 1.0
- **Check a copy:** `sha256sum audit-kit/<path>` and compare with
  the table; check the canonical file the same way at the same
  commit. All hashes below were measured at packaging time and the
  copies were verified equal to their sources.

| Kit path | Canonical source path | SHA-256 |
| --- | --- | --- |
| `verifier/aletheia-verify.mjs` | `verifier/aletheia-verify.mjs` | `743cec27d1a43cabc27f852d9f0a4695372837b0382ac87cc6a1f3c00d4ac6cd` |
| `verifier/product-version.mjs` | `verifier/product-version.mjs` | `e165448b5b81c3f98658d5fc7c9ee2651e81edacc38b313011e689fd0607f600` |
| `verifier/python/aletheia_verify.py` | `verifier/python/aletheia_verify.py` | `a2f2eb24220ef269641d9982cac184dc024851d0032eeb7d0df00b87ae55b964` |
| `core/canonical.js` | `core/canonical.js` | `7ee0a631399ac1bf85471df215b623a4b484e5664fc01aa7586fae00d6c323b3` |
| `core/cms.js` | `core/cms.js` | `83d98fe89ec9cf011a5eb02fe4fe5be976ca379ae6dc0c4ef94546d03e40eeed` |
| `core/gate-decision.js` | `core/gate-decision.js` | `9f4940f4436978a19e5e781341ef380da5cade13f2525a98d895356849c6f1fe` |
| `core/policy.js` | `core/policy.js` | `15801d95b84b358af956695438a5b89792d19671851a131e2d0d40e01f7085c3` |
| `core/redaction-scan.js` | `core/redaction-scan.js` | `1ae4c13143e45d6326dd300935fbb30513c6f1e0a11503082eb517542230b6e4` |
| `core/result-limits.js` | `core/result-limits.js` | `94f33ae871b8e4b500952c498b410a3dabad9a125cbefd4805e8f119b6ad2a76` |
| `core/reveal-fields.js` | `core/reveal-fields.js` | `904072c15a35629340e125fabbd6f2da209c3c8c1606734963512b930b9909dc` |
| `core/rule-templates.js` | `core/rule-templates.js` | `d177416991585685b7a6f3d6b3827764540d2bea301add920f653fe9d5739cfb` |
| `core/source-manifest.js` | `core/source-manifest.js` | `dfac85a52aad03aeb840ab64a34f0581bedb9b9ae87841f510eb4189d3474156` |
| `core/subtle.js` | `core/subtle.js` | `0a4ffa4840a8472ded7ac80a7c93ab74c04a639ae1fcb804a3ad08477d0782c9` |
| `core/verification-claims.js` | `core/verification-claims.js` | `a4b96d363c7f281b68483528edec2ed353b88654f065965c06ae3067b51b24e3` |
| `core/verify-core.js` | `core/verify-core.js` | `f13a7b7d7d8e6a793ba49799f93d360b0b96bdde73b05b4c49d5c956767761cb` |
| `sample/flagship-package.json` | `tests/fixtures/flagship/flagship-package.json` | `91208de92b91cf3e708c1f73195f753b8e66382a23c63f6c0c0fff4e27dc7d19` |
| `sample/flagship-trusted-keys.json` | `tests/fixtures/flagship/flagship-trusted-keys.json` | `99d7d1db5794dc4dd40137bc0e5e5b7e5e886fc54e23f9a57a4a35113ab510d9` |
| `verify-qr.svg` | `site/verify-qr.svg` | `a383c9fb916a9e26ff9455ec0a907c2a461cf22b099ccb687c8a295ad8fbea74` |

The `core/` set is the complete static import closure of
`verifier/aletheia-verify.mjs` (computed from the import graph at
packaging time): the Node verifier cannot run without these files
at these relative paths, which is why they are vendored alongside
it. The Python verifier imports nothing outside the Python
standard library and is vendored as a single file.

The kit-native documents (`README.md`, `SPECIFICATION.md`,
`VALIDATION_SCRIPT.md`, `DISCREPANCY_REPORT.md`, `sample/README.md`,
and this file) have no canonical source; they were written for the
kit.
