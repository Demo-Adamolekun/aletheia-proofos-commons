# Community Audit Kit — Aletheia ProofOS

A packaged, guided external-validation bundle. A person who has used
the Aletheia ProofOS live demo can take an evidence package out of
that demo and check it **independently, offline, with no account and
no connection to any Aletheia server** — and can check this kit's
own bundled sample package first, to learn what a passing and a
failing verification look like.

Everything in this kit already exists in this repository as a
working component. The kit is packaging: it vendors byte-identical
copies of the two standalone verifiers (with the shared library
files the Node verifier needs), bundles the project's flagship
sample evidence package, and adds the three documents that make the
components usable by someone who did not build them — a validation
script, a specification, and a discrepancy-report form. The kit
adds no new verification capability and makes no claim the
underlying components do not already make.

## Contents

| Path | What it is |
| --- | --- |
| `SPECIFICATION.md` | The External Validation Kit specification: purpose, contents, the validation protocol, what a successful validation establishes and what it does not, versioning, and maintenance obligations. |
| `VALIDATION_SCRIPT.md` | The step-by-step script: verify the bundled sample, export your own package from the live demo, verify it with both verifiers, read the results, and report a discrepancy if the two verifiers — or your expectation — disagree. |
| `DISCREPANCY_REPORT.md` | A fillable discrepancy-report form (template). |
| `verifier/aletheia-verify.mjs` | The standalone Node.js verifier (vendored copy of `verifier/aletheia-verify.mjs`). Needs Node.js 22 or later. No install, no network. |
| `verifier/product-version.mjs` | Version stamp the Node verifier loads (vendored copy). |
| `verifier/python/aletheia_verify.py` | The standalone Python verifier (vendored copy of `verifier/python/aletheia_verify.py`). Pure Python standard library; needs Python 3. |
| `core/*.js` | The shared library files the Node verifier imports (vendored copies of the same paths under `core/`). The Python verifier needs none of these — it is a single self-contained file. |
| `sample/flagship-package.json` | The flagship sample evidence package (synthetic data), copied from `tests/fixtures/flagship/flagship-package.json`. |
| `sample/flagship-trusted-keys.json` | The trusted-keys file for the sample package, copied from `tests/fixtures/flagship/flagship-trusted-keys.json`. |
| `sample/README.md` | What the sample package is, where it came from, and its known warnings. |
| `verify-qr.svg` | The verification-doorway QR code (a byte-identical copy of `site/verify-qr.svg`): scan it to open the doorway — **aletheiaproofos.com/verify** — and run the same check in a phone browser. |
| `PROVENANCE.md` | Every vendored file, its canonical source path in this repository, and its SHA-256 at packaging time — so a reviewer can confirm the kit's copies are the project's real files and detect any later drift. |

## Quickstart

From this directory:

```sh
PIN=2b0bf85e193ec0e8e949c3e4dfe43cdf86dc61b232e719e0bb3a683895cff0ca

node verifier/aletheia-verify.mjs sample/flagship-package.json \
  --trusted-keys sample/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN

python3 -I verifier/python/aletheia_verify.py sample/flagship-package.json \
  --trusted-keys sample/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN
```

Expected result (measured at packaging time, 2026-12-31, from this
directory alone): both commands exit 0 and report the package
**valid**, with the same 16 verified claims, no unverified claims,
and one warning — `synthetic` (the sample is synthetic data; that
warning is a content classification, not a verification failure).
The `PIN` is the fingerprint of the *test* timestamp-authority root
that signed the sample's timestamp token; the sample's provenance
file explains why a test authority is correct for a synthetic
sample. `VALIDATION_SCRIPT.md` walks through every step, including
how to verify a package you export from the live demo yourself and
what each line of the output means.

### The same check from a phone

![QR code linking to aletheiaproofos.com/verify](verify-qr.svg)

The verification doorway — **aletheiaproofos.com/verify** — opens
the same verification surface in a phone browser, with no account
and nothing to install: scan the code, or type the address, then
choose the package file (or paste its text). The check runs in the
browser on the phone itself. It is the convenient route to the same
verdict; the two verifiers above remain the offline route, and they
are the ones this kit exists to hand you.

## What this kit is not

- It is not an independent external review of Aletheia ProofOS. The
  kit was packaged by the project from the project's own components.
  Running it is *your* verification, performed on your machine; the
  kit itself has not been externally reviewed or externally used,
  and it does not claim otherwise.
- A valid result does not establish that the facts recorded in a
  package are true, that the human decisions in it were right, or
  that any institution complied with the law. `SPECIFICATION.md`
  §5 lists the limits in full; the verifiers print a short form of
  them with every result.
- One asymmetry matters and is stated plainly rather than smoothed
  over: the Python verifier is a fully independent implementation
  (its own canonical JSON, its own Ed25519, its own gate-decision
  logic). The Node verifier shares its canonicalization and
  gate-decision code with the server it verifies. Agreement between
  the two is therefore strong evidence; agreement of the Node
  verifier with the server, on its own, would be weaker. See
  `SPECIFICATION.md` §6.

## Licence

The kit's contents are part of the Aletheia ProofOS Commons
repository and are distributed under the repository's licence
(Mozilla Public License 2.0; see the repository root `LICENSE`).
