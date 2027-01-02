# Discrepancy Report — Community Audit Kit

Use this form when the Community Audit Kit's verifiers disagree
with each other, with the expected results in
`VALIDATION_SCRIPT.md`, or with a package's own claims. Copy the
form, fill in every field (write "not known" rather than leaving a
field blank), and send it by one of the routes at the bottom.
**Attach or retain the exact package file you verified** — a
report without the package cannot be reproduced.

---

## Reporter

- **Name** (optional for a public report; required if you want a reply): …
- **Contact** (email or GitHub username): …
- **Date of verification** (ISO 8601, with timezone): …
- **May the project quote this report publicly?** (yes / no / ask me first): …

## Kit and verifier identification

- **Kit version / source**: … (kit `SPECIFICATION.md` version and
  the repository commit you took the kit from, if known)
- **Verifier(s) used** (tick all that apply):
  - [ ] Node verifier — `verifier/aletheia-verify.mjs`
  - [ ] Python verifier — `verifier/python/aletheia_verify.py`
- **Runtime versions**: Node … / Python … / operating system …
- **Exact command line(s) run**: …
- **Trust mode used**:
  - [ ] `--trusted-keys` (file obtained out of band — state where from): …
  - [ ] `--fingerprint` pin: …
  - [ ] `--allow-embedded-keys` (consistency only)
- **Other flags**: (`--json`, `--fail-closed`, `--no-replay`,
  `--tsa-root-fingerprint`, `--revocation-list`) …

## Package identification

- **Package file name**: …
- **Package format** (the `format` field in the file, e.g.
  `aletheia.evidence-package/v2`): …
- **Package SHA-256** (`sha256sum <file>`): …
- **Matter reference in the package** (if any): …
- **Where the package came from**:
  - [ ] The kit's bundled sample (`sample/flagship-package.json`)
  - [ ] Exported from the live demo (state the deployment address
        and the export date): …
  - [ ] Other (describe): …

## The discrepancy

- **Check that disagreed** (the claim or check name, e.g.
  `evaluations`, `manifest.coverage`, or "the two verifiers'
  verdicts"): …
- **What you expected** (and where that expectation comes from —
  e.g. "`VALIDATION_SCRIPT.md` step 2: identical claim sets"): …
- **What you observed** (paste the verifier output verbatim,
  including exit codes, for each verifier you ran): …

```
(paste output here)
```

- **Is it reproducible?** (yes — every run / intermittent / once):
  …
- **Did the tamper negative (`VALIDATION_SCRIPT.md` step 3) pass
  in the same environment?** (both verifiers rejected the tampered
  copy: yes / no / not run): …

## Anything else

- **What were you doing when you found it?** …
- **Anything in your environment that differs from a stock
  Node 22 / Python 3 install?** …

---

## Where to send this report

These are the repository's own documented reporting routes (see
`SECURITY.md` at the repository root); this form creates no new
channel.

- **If the discrepancy suggests a security problem** — for
  example, a verifier accepting a package it should reject, or two
  implementations disagreeing about a signature — do **not** post
  it publicly. Report it through GitHub's private vulnerability
  reporting for the repository (the repository's **Security** tab
  → **Report a vulnerability**), or by email to the maintainer at
  **demo.adamolekun@gmail.com**, pasting this form's contents.
- **For any other discrepancy**, open a GitHub issue on the
  repository (Demo-Adamolekun/aletheia-proofos-commons) and paste
  this form's contents, or email it to the maintainer at the
  address above.
