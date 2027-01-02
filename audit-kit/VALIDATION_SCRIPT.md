# Validation Script — Community Audit Kit

A numbered, step-by-step procedure for independently validating an
Aletheia ProofOS evidence package, offline. Work through it in
order: the first three steps use the kit's bundled sample package,
whose correct results are known in advance, so that by the time
you verify a package of your own (steps 4–7) you know what the
output means and what a failure looks like.

**You need:** this kit directory; Node.js 22 or later **or**
Python 3 (both, if you want the two-implementation comparison,
which is the strongest use of the kit); a terminal. No account, no
network, no Aletheia server.

**Conventions.** Commands are run from the kit directory
(`audit-kit/`). `node` below is any Node.js 22+ executable;
`python3 -I` runs the Python verifier isolated from your
environment's Python path, matching how the project runs it.

---

## Step 1 — Verify the bundled sample (Node verifier)

```sh
PIN=2b0bf85e193ec0e8e949c3e4dfe43cdf86dc61b232e719e0bb3a683895cff0ca

node verifier/aletheia-verify.mjs sample/flagship-package.json \
  --trusted-keys sample/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN
```

**What you are doing.** The sample is a complete evidence package
exported from a synthetic matter, plus the trusted-keys file that
names the public keys allowed to have signed it. `--trusted-keys`
is the authenticity mode: the verifier checks the package's
signatures against keys supplied *by you, from a file you hold*,
not against keys the package asserts about itself. The `PIN`
pins the root certificate of the timestamp authority that signed
the sample's timestamp token. The sample's timestamp was minted
by the project's **test** TSA (the sample is synthetic; its
provenance is in `sample/README.md`), and the pin is that test
root's fingerprint — pinning it proves the timestamp machinery end
to end, and pinning is what makes the timestamp claim verifiable
rather than merely internally consistent.

**Expected result.** Exit code 0. The report ends in a verdict of
valid, with these claims verified (16):

`format` · `trust.keys` · `revocation` · `manifest.signature` ·
`manifest.coverage` · `source-manifest` · `contents` ·
`signatures` · `chain` · `attestation` · `evaluations` ·
`receipts` · `transparency` · `timestamp` · `system-chain` ·
`commitments`

and exactly one warning: **`synthetic`** — the sample is synthetic
data. That warning is a classification of the content, not a
verification failure; it appears on every honest demo package.

**What the claim lines mean** (the short version; the verifiers
print the long version with every result):

- `format` — the file is a well-formed package of the stated
  format version.
- `trust.keys` — the keys used are the keys in your trusted-keys
  file, and none was revoked at signing time per `revocation`.
- `manifest.signature`, `manifest.coverage` — the package's
  manifest is signed, and every item in the package matches the
  hash the manifest records for it. Nothing was added, removed, or
  altered after signing.
- `contents`, `signatures` — embedded documents match their
  hashes; the records' own signatures verify.
- `chain`, `attestation`, `system-chain` — the event chains (the
  matter's and the system-wide one) are complete, hash-linked,
  and every record is attested by an event in the chain.
- `evaluations`, `receipts` — each recorded gate decision
  **replays deterministically**: feeding the recorded inputs
  through the decision logic reproduces the recorded decision,
  and each release receipt is consistent with the authorization it
  rests on.
- `transparency` — the manifest hash is included in the signed
  Merkle transparency log.
- `timestamp` — the package carries an RFC 3161 timestamp whose
  chain verifies to the root you pinned.
- `source-manifest` — the package's citation of the source code
  that produced it is well-formed (supplying the manifest itself
  with `--source-manifest` upgrades this to a full recomputation).
- `commitments` — salted commitments (values bound without being
  revealed) are well-formed.

## Step 2 — Verify the same sample (Python verifier)

```sh
python3 -I verifier/python/aletheia_verify.py sample/flagship-package.json \
  --trusted-keys sample/flagship-trusted-keys.json \
  --tsa-root-fingerprint $PIN
```

**Expected result.** Exit code 0, valid — and the verified,
unverified, and warning claim sets **identical** to step 1.

**Why this step matters more than step 1.** The Python verifier
is a fully independent implementation: its own canonical JSON, its
own Ed25519, its own gate-decision logic, no code shared with the
server or with the Node verifier. The Node verifier, by contrast,
shares its canonicalization and gate-decision code with the
server (see `SPECIFICATION.md` §6). Two implementations that
agree are strong evidence; the Python one agreeing is the part
that cannot be explained by a shared bug. If you can only run one
verifier, run this one. If the two ever disagree, stop and go to
step 7 — a disagreement is the most valuable finding this kit can
produce.

Machine-readable output: add `--json` to either command.

## Step 3 — The tamper negative (know what failure looks like)

```sh
cp sample/flagship-package.json /tmp/my-copy.json
# Open /tmp/my-copy.json in any text editor and change one recorded
# evaluation decision (for example, a "decision": "PERMIT" to
# "decision": "DENIED"). Save. Then:

node verifier/aletheia-verify.mjs /tmp/my-copy.json \
  --trusted-keys sample/flagship-trusted-keys.json
python3 -I verifier/python/aletheia_verify.py /tmp/my-copy.json \
  --trusted-keys sample/flagship-trusted-keys.json
```

**Expected result.** Both verifiers exit 1 and report the package
invalid. You changed a signed record; the hashes and signatures no
longer agree, and both implementations catch it independently.
If either verifier accepts your tampered copy, that is a
discrepancy — go to step 7.

## Step 4 — Export your own package from the live demo

1. Open the public demo (its address is on the project's landing
   page) and sign in with one of the demo accounts shown on the
   sign-in page. The demo holds synthetic data only.
2. Work or open a matter: record a recommendation, create and
   submit an action, have a reviewer approve it, and execute it —
   or simply open one of the seeded matters.
3. Open the matter's **Evidence** tab and export the **full**
   evidence package. You get one JSON file. Keep it unchanged —
   any edit, including reformatting, is a change to a signed
   artefact and will (correctly) fail verification.

## Step 5 — Get the trusted keys out of band

Verification is only authenticity if the keys did not travel
inside the thing being verified.

1. Fetch the deployment's published trusted set:
   `GET /api/keys/trusted` on the demo deployment (your browser
   can open it; save the JSON as `my-trusted-keys.json`).
2. Sanity-check it: the set should contain a small number of
   `ed25519:` keys with stated validity windows and statuses, and
   the key that signed your package's manifest should be among
   them and active for the signing time.
3. If you cannot obtain the trusted set out of band, you may run
   step 6 with `--allow-embedded-keys` instead — but understand
   what you then have: the verifier will say
   `trust: embedded-keys-UNTRUSTED`, and the result establishes
   **internal consistency only**. Anyone who forged a package
   could embed their own keyset. This kit never calls an
   embedded-mode result a validation.

## Step 6 — Verify your package, both verifiers

```sh
node verifier/aletheia-verify.mjs /path/to/my-package.json \
  --trusted-keys my-trusted-keys.json

python3 -I verifier/python/aletheia_verify.py /path/to/my-package.json \
  --trusted-keys my-trusted-keys.json
```

**Expected result on a genuine demo export.** Both exit 0,
valid, agreeing claim sets — with two honest differences from the
sample run:

- **Warning `timestamp: NO_TSA_CONFIGURED`.** The demo deployment
  has no timestamp authority configured, so its exports carry no
  RFC 3161 timestamp and the package says so itself
  (`timestampUnavailableReason`). The `timestamp` claim is
  therefore not verified for demo exports. This is a disclosed
  limitation of the demo, not a defect in your package. (It is
  also why the sample in steps 1–2 uses a test TSA: so you can see
  the timestamp claim verified somewhere.)
- **The `synthetic` warning**, as before.

**Strict mode (optional).** Add `--fail-closed` to treat every
warning as a failure. On a demo export this fails on the missing
timestamp alone — which is the correct strict reading, and the
reason the default mode separates warnings from errors.

**Optional extras.** `--json` for machine-readable output;
`--no-replay` to skip the deterministic decision replay (faster,
weaker — the `evaluations` claim then rests on the recorded facts
alone); `--revocation-list <file>` to union a fresher revocation
list with the package's embedded one (a supplied list can only
add revocations, never remove them).

**Going further.** The 100-vector conformance corpus both
verifiers pass lives at `evidence/v19/conformance/` in the
repository, and the six Verdict Tests for the live system's
governed behaviour are at `docs/pilot/VERDICT_TESTS.md`. Neither
is needed to validate a package; both are there if you want to
test the verifiers, or the system, harder.

## Step 7 — If anything disagrees, report it

A disagreement is any of: the two verifiers returning different
verdicts or claim sets on the same package; a verifier accepting
the tampered copy in step 3; a genuine demo export failing in
trusted-keys mode; or an expected warning (step 6) being absent
in a way that suggests the package is not what it claims to be.

Fill in `DISCREPANCY_REPORT.md` and send it by the route the form
states. Keep the package file you verified — a discrepancy report
without the package cannot be reproduced.
