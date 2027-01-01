# External Validation Kit — Specification

**Document:** External Validation Kit Specification, version 1.0
**Date:** 2026-12-31
**Status:** Packaged from components on `main` at commit `494be0d7`
(PR #459 merge). Kit contents are pinned by SHA-256 in
`PROVENANCE.md`.
**Evidence-package format covered:** `aletheia.evidence-package/v2`
(see `docs/EVIDENCE_FORMAT.md` §11 in the repository).

---

## 1. Purpose

The External Validation Kit exists so that a person outside the
project — in particular, a person who has just used the Aletheia
ProofOS live demo — can independently check the claims the system
makes about its own records, **offline, without an account, and
without any Aletheia server, database, cloud service, LLM, private
key, or science environment**. (This is the offline basic
verification property specified for the programme in Directive 2.0
Phase 12.)

The kit packages existing, working components. It introduces no
new verification capability, no new evidence category, and no new
claim. Where the kit's documents describe expected results, those
results were produced by running the packaged components, and the
runs are recorded in §9.

## 2. Contents and canonical sources

The kit is a directory, `audit-kit/`, at the repository root. The
repository root was chosen because the kit is a distributable
artefact in its own right, in the same position as the repository's
other root-level artefacts (`verifier/`, `benchmarks/`,
`eval-gates/`), and because a reviewer must be able to copy the
directory out of the tree and run it standalone — which is the
kit's acceptance test (§9).

| Kit path | Canonical source | Form |
| --- | --- | --- |
| `verifier/aletheia-verify.mjs` | `verifier/aletheia-verify.mjs` | Vendored copy, byte-identical |
| `verifier/product-version.mjs` | `verifier/product-version.mjs` | Vendored copy, byte-identical |
| `core/*.js` (12 files) | `core/*.js` (same names) | Vendored copies, byte-identical; the complete import closure of the Node verifier |
| `verifier/python/aletheia_verify.py` | `verifier/python/aletheia_verify.py` | Vendored copy, byte-identical; single self-contained file, Python standard library only |
| `sample/flagship-package.json` | `tests/fixtures/flagship/flagship-package.json` | Copy, byte-identical |
| `sample/flagship-trusted-keys.json` | `tests/fixtures/flagship/flagship-trusted-keys.json` | Copy, byte-identical |
| `verify-qr.svg` | `site/verify-qr.svg` | Vendored copy, byte-identical; the verification-doorway QR code offered by the README quickstart as the phone route to the same verification surface |
| `README.md`, `VALIDATION_SCRIPT.md`, `DISCREPANCY_REPORT.md`, `SPECIFICATION.md`, `PROVENANCE.md`, `sample/README.md` | Written for the kit | Kit-native documents |

Vendoring (rather than referencing the canonical paths) is
deliberate: the repository's existing distribution pattern for the
verifiers is "clone the repository and run from the tree root"
(the landing pages' verify-it-yourself instructions all use tree
paths). A kit that only referenced tree paths could not be lifted
out of the tree and run alone, which is the use the kit exists
for. The cost of vendoring is a drift risk; §8 makes keeping the
copies identical a maintenance obligation, and `PROVENANCE.md`
pins every copy's SHA-256 so drift is detectable by anyone.

The kit also draws on, but does not duplicate, two further
components:

- **The conformance corpus** — the 100 signed conformance vectors
  at `evidence/v19/conformance/` (`v2-001`…`v2-100`, with
  `index.json` recording each vector's expected result), which
  both verifiers pass 100/100 with zero disagreements, most
  recently re-executed on 2026-12-31 against `main` at `bb04e81e`
  by the Phase 8 assurance reconciliation (that re-execution
  supersedes the corpus's original 2026-11-21 recording as the
  current result). The corpus is the evidence
  that the two implementations agree across valid, tampered,
  revoked, and malformed inputs — a stronger agreement test than
  any single package. It is not copied into the kit because it is
  a test corpus for the verifiers themselves, not an input a demo
  user runs; the validation script (§4, step 6) points reviewers
  who want it to the canonical location.
- **The Verdict Tests workbook** — `docs/pilot/VERDICT_TESTS.md`,
  the six scripted evaluator tests (T1–T6) for the live system.
  The workbook tests governed behaviour in the running system;
  this kit tests exported evidence offline. They are complements,
  not substitutes, and the kit does not restate the workbook.

## 3. The validation protocol

The full numbered procedure is `VALIDATION_SCRIPT.md`. In summary:

1. **Verify the bundled sample first.** Run both verifiers over
   `sample/flagship-package.json` with its trusted-keys file and
   the pinned test-TSA root fingerprint. This teaches the reviewer
   the output shape and the expected warnings on a package whose
   correct result is known in advance.
2. **Run the tamper negative.** Copy the sample, change one
   recorded decision, and re-verify. Both verifiers must reject
   the copy. A kit whose negative control passes is not evidence
   of anything.
3. **Export a package from the live demo.** Sign in to the public
   demo with a demo account, open a matter, and use the Evidence
   tab's export (full package). The export is a single JSON file.
4. **Obtain trust out of band.** Verification needs a trusted-keys
   source that did not travel inside the package: the deployment's
   published trusted set (`GET /api/keys/trusted`), checked
   against the key fingerprints the project publishes. Running a
   verifier with `--allow-embedded-keys` instead is permitted for
   a first look and is labelled, in the output itself,
   `embedded-keys-UNTRUSTED`: it establishes internal consistency
   only.
5. **Verify with both verifiers** and compare: verdict, verified
   claims, unverified claims, and warnings must agree exactly.
6. **Report any disagreement** using `DISCREPANCY_REPORT.md`.

## 4. Trust modes — what each establishes

| Mode | How invoked | What a valid result establishes |
| --- | --- | --- |
| Trusted-keys file | `--trusted-keys <file>` with a file obtained out of band | The records were signed by keys the reviewer independently trusts, are unaltered, internally consistent, and each recorded decision replays deterministically from its recorded inputs. This is the authenticity mode. |
| Fingerprint pin | `--fingerprint <sha256-hex>` (one or more) | The same, restricted to the pinned key(s). |
| Embedded keys | `--allow-embedded-keys` | Internal consistency only. Anyone who forged a package could embed their own keyset, so this mode cannot establish authenticity. The verifiers label it `UNTRUSTED` in their output, and this kit never presents an embedded-mode result as validation. |

`--fail-closed` treats every warning as a failure. It is the
right mode for a reviewer who wants the strict reading; the
validation script shows where it bites (an unpinned timestamp
authority is the usual case, §5).

## 5. Expected warnings on honest packages

A warning is not a failure, and three warnings are expected on
genuine packages today. A reviewer who treats them as failures
will misread every result; a reviewer who ignores them entirely
will miss what they say. The script explains each at the step
where it appears.

- **`synthetic`** — the package contains synthetic demonstration
  data. The public demo holds no real records, so every package
  exported from it carries this warning. It is a content
  classification, not a verification gap, and it appears in both
  modes and under `--fail-closed`.
- **Timestamp: `NO_TSA_CONFIGURED`** — packages exported from the
  public demo carry no RFC 3161 timestamp, because the demo
  deployment has no timestamp authority configured; the package
  states this itself (`timestampUnavailableReason`). The bundled
  sample package, by contrast, carries a CMS timestamp from the
  project's *test* TSA, which is why verifying the sample requires
  the test root's fingerprint as a pin: it proves the timestamp
  machinery end to end without pretending a test authority is a
  production one.
- **Revocation / trust-source warnings on legacy packages** —
  packages exported before the revocation list was bound into the
  signed manifest warn that a swapped list cannot be detected for
  them. Current exports (and the bundled sample, which was
  re-exported through the current path for exactly this reason)
  bind the list by hash and do not carry this warning.

## 6. Independence of the two verifiers — stated plainly

The two verifiers are not equally independent of the server, and
this specification does not pretend otherwise (the asymmetry is
documented in the code and was confirmed by the Phase 8 assurance
reconciliation, 2026-12-31):

- **The Python verifier is a fully independent implementation.**
  It is a single standard-library-only file with its own canonical
  JSON implementation, its own pure-Python Ed25519, its own
  gate-decision logic, and its own redaction scan. It shares no
  code with the server.
- **The Node verifier shares code with the server.** Its checking
  core (`core/verify-core.js`) imports the same canonicalization
  (`core/canonical.js`), gate-decision (`core/gate-decision.js`),
  and redaction-scan (`core/redaction-scan.js`) modules the server
  itself uses. A defect in one of those shared modules could be
  self-consistent between the server and the Node verifier: both
  would be wrong the same way, and agreement between them would
  not reveal it.

The control for that asymmetry is exactly the Python
implementation plus the differential evidence: the 100-vector
conformance corpus passes identically under both implementations,
and a seeded 10,000-case differential check (4,000 decision, 4,000
canonicalization, 2,000 scan cases) recorded zero divergences on
2026-12-31. A reviewer who can run only one verifier should run
the Python one. A reviewer who runs both and finds a disagreement
has found the most valuable output this kit can produce, and
should report it (§7).

## 7. Discrepancy reporting

`DISCREPANCY_REPORT.md` is a fillable template: verifier and
version, package identifier, the check that disagreed, expected
versus observed, environment, and reporter contact. Submission
routes stated in the form are the repository's own documented
routes — GitHub private vulnerability reporting or the
maintainer's email for security-relevant discrepancies (per
`SECURITY.md`), and a GitHub issue for non-security discrepancies.
The form invents no endpoint; if the project's channels change,
the form is updated in the same change (§8).

## 8. Versioning and maintenance obligations

- **Kit version** is the version of this specification (1.0),
  packaged against a stated `main` commit and the evidence-package
  format version it covers (`aletheia.evidence-package/v2`).
- **Format changes bind the kit.** Any change to the
  evidence-package format, to either verifier, or to any file in
  the Node verifier's import closure obliges the maintainer, in
  the same change or a follow-on before the next release, to:
  (a) refresh the vendored copies from the canonical sources;
  (b) re-run the §9 acceptance runs and update the recorded
  outputs if they changed; (c) update `PROVENANCE.md` hashes;
  (d) state the change in this section's record. A kit whose
  vendored copies differ from the canonical files at the same
  commit is defective, and the difference is detectable by anyone
  using `PROVENANCE.md`.
- **Sample freshness.** If the flagship fixture is re-exported
  (its generator is `scripts/reexport-flagship-sample.mjs`), the
  kit's sample copies and hashes are refreshed in the same way,
  and the expected-results text in `VALIDATION_SCRIPT.md` is
  re-measured, not assumed.
- **Scope note.** The kit directory is documentation-and-artefact
  material: like `docs/` and `examples/`, it sits outside the
  RFC-063 source-manifest scope declared in
  `scripts/source-manifest.mjs`. The vendored copies' integrity
  therefore rests on the `PROVENANCE.md` hashes, not on the source
  manifest. Widening the manifest scope to cover the kit is a
  separate, visible decision for the RFC-063 owner, not something
  this kit does silently.

## 9. Acceptance record (packaging runs, 2026-12-31)

All runs executed from the kit directory alone
(`audit-kit/` copied semantics: commands run with the kit
directory as working directory, using only kit files), Node
v22.22.1, Python 3, against the vendored copies at the hashes in
`PROVENANCE.md`.

1. **Sample, Node verifier, trusted-keys + TSA pin** — exit 0;
   `valid: true`; 16 verified claims (`format`, `trust.keys`,
   `revocation`, `manifest.signature`, `manifest.coverage`,
   `source-manifest`, `contents`, `signatures`, `chain`,
   `attestation`, `evaluations`, `receipts`, `transparency`,
   `timestamp`, `system-chain`, `commitments`); 0 unverified
   claims; warnings: [`synthetic`].
2. **Sample, Python verifier, same inputs** — exit 0;
   `valid: true`; identical verified, unverified, and warning
   claim sets. **The two implementations agree exactly.**
3. **Tamper negative** — a copy of the sample with one recorded
   evaluation decision changed: Node verifier exit 1,
   `valid: false`; Python verifier exit 1.
4. **Embedded-keys mode (sample)** — exit 0, `valid: true`, trust
   reported as `embedded-keys-UNTRUSTED`, as specified in §4.

The same flow against a live export was exercised on 2026-12-31
against the reseeded public demo: the evidence package exported
from matter M-2027-282942 (created, approved, executed, and sealed
in the walkthrough of that date) verified VALID with 0 errors
under both standalone verifiers, with the warnings recorded in
§5 (`synthetic`; `NO_TSA_CONFIGURED`).

## 10. Claims discipline

Statements in kit documents are limited to what is true of the
packaged components today: the verifiers exist and are the
project's own; the corpus result is as recorded; the sample
verifies as recorded; a live-demo export verified as recorded.
The kit does **not** claim that any external party has reviewed
Aletheia ProofOS, that any external party has used this kit, or
that verification of a package establishes the truth of the facts
recorded in it. Any future statement that the kit has been
externally used, or that an external evaluation has been
completed, would need its own evidence and — where the project's
claims register governs the surface it appears on — a register
entry approved through the register's own process. No register
entry is created by this kit.
