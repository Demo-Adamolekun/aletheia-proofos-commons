# Verification Challenge — Aletheia ProofOS Commons v22

**Status: 29 November 2026**
**This challenge is an invitation to test the verifiers, not a contest with a prize and not a security audit. There is no hosted service to attack and no real data to find.**

## What this is

The Verification Challenge asks you to do what the project's own evidence claims: verify real records with the project's two independent verifiers, and try to make a bad record pass or a good record fail.

The records are published in `site/explorer-records/` and described in full in `docs/EXPLORER.md` (commands, verbatim outputs, and the exact claim lists). The site page is `site/explorer.html`. This document is the challenge built on top of those records: what to try, what should happen, what counts as a finding, and how to report it.

## The published records

| Record | File | Trusted keys | Expected verdict |
|---|---|---|---|
| Valid | `site/explorer-records/valid-package.json` | `site/explorer-records/valid-trusted-keys.json` | **Valid** — both verifiers, exit 0 |
| Tampered | `site/explorer-records/tampered-package.json` | `site/explorer-records/valid-trusted-keys.json` | **Invalid** — both verifiers, exit 1 |
| Revoked | `site/explorer-records/valid-package.json` | `site/explorer-records/revoked-trusted-keys.json` | **Invalid** — both verifiers, exit 1 |

All three are synthetic test data: institution "Test Legal Aid (synthetic)", matter reference M-2026-096889. The valid package is copied unchanged from the repository test fixture `tests/fixtures/tsa/v2-package-cms.json`. The tampered package differs in exactly one signed field (evaluation `gev_f632093d18234c60b6d972bc2d1a85ca`, decision `PERMIT` → `DENY`). The revoked case uses the same package bytes with a trusted-keys file in which the signing key `ed25519:ff1cea153766999791d8b3dff681eb76` is marked `revoked`.

## Instructions

Prerequisites: Node.js 22.13 or later, Python 3.11 or later, a clone of `Demo-Adamolekun/aletheia-proofos-commons`. No server, database, or network is needed. Run from the repository root.

### Step 1 — Confirm the baseline (valid)

```sh
node verifier/aletheia-verify.mjs site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# expected: exit 0; valid=true; 14 verified claims; 0 unverified;
# warnings: revocation, synthetic, timestamp

python3 -I verifier/python/aletheia_verify.py site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# expected: exit 0; identical verdict and claim lists
```

### Step 2 — Confirm the tampered record fails (tampered)

```sh
node verifier/aletheia-verify.mjs site/explorer-records/tampered-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# expected: exit 1; valid=false; 6 errors
# unverified: manifest.coverage, signatures, attestation, evaluations, receipts

python3 -I verifier/python/aletheia_verify.py site/explorer-records/tampered-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# expected: exit 1; identical verdict and claim lists
```

### Step 3 — Confirm the revoked record fails (revoked)

```sh
node verifier/aletheia-verify.mjs site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/revoked-trusted-keys.json --json
# expected: exit 1; valid=false; 9 errors
# unverified: revocation, manifest.signature, signatures, transparency, system-chain

python3 -I verifier/python/aletheia_verify.py site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/revoked-trusted-keys.json --json
# expected: exit 1; identical verdict and claim lists
```

### Step 4 — Try to break it (your own variants)

Make your own variants and record what happens. Suggestions, in increasing order of difficulty:

1. **Change a different field.** Copy the valid package, change one other signed value (a different evaluation field, a matter reference, an event payload), and verify. Expected: invalid, with the changed item named in the failing checks.
2. **Change an unsigned field.** Change the package `notice` text, or a field outside the signed manifest. Expected: invalid with a format error — the notice must be the standard text for the export kind. (This is a check on the envelope, not on a signature.)
3. **Swap the revocation list.** Replace the embedded revocation list with a different validly-signed list. Expected for this fixture: a warning, not an error — the v21-era export's manifest does not commit to its embedded list by hash (`revocationListHash` missing), so a swapped list cannot be detected for it. This is a known limitation, recorded in `docs/EXPLORER.md` and in the verifier's own warning message. Confirming it is a valid finding of a known limit, not a new vulnerability.
4. **Forge a signature.** Re-sign a tampered record with your own freshly generated Ed25519 key, and verify it against the original trusted-keys file. Expected: invalid — your key is not trusted. Then verify it with `--allow-embedded-keys` (or a trusted-keys file containing your key) and note carefully what that proves: internal consistency only, not authenticity. Anyone can forge a package that verifies against their own key; that is why trust comes from the trusted-keys file, not from the package.
5. **Disagree the verifiers.** Find any input on which the JavaScript and Python verifiers give different verdicts or different claim lists. Expected: none — they agree exactly on the 100-vector conformance corpus and on all three published records. A disagreement is the highest-value finding in this challenge.
6. **Replay mismatch.** Construct a record whose decision field and whose replayed decision differ (as the tampered record does), but where the signatures still verify. Expected: this should be impossible without the signing key — the signature covers the recorded decision, so changing the decision breaks the signature, and re-signing requires the key.

Keep a log: the exact command, the input file (or how you made it), the exit code, and the full output. A finding without a reproduction is a rumor.

## Expected outcomes — summary

| Attempt | Expected outcome |
|---|---|
| Valid package, trusted keys | Both verifiers: exit 0, `valid=true`, 14 verified / 0 unverified |
| Any signed field changed | Both verifiers: exit 1, `valid=false`, the changed item named |
| Package notice changed | Both verifiers: exit 1, format error |
| Signing key revoked (trusted-keys status) | Both verifiers: exit 1, `KEY_REVOKED` on every signature the key made |
| Embedded revocation list swapped (this fixture) | Warning only — known limitation of the unbound v21-era list |
| Re-signed with an untrusted key | Both verifiers: exit 1 against the original trusted keys |
| Same package, two verifiers | Identical verdict and claim lists, every time |

## Cryptographic assumptions

The challenge rests on these assumptions, which are the system's — not yours to prove, but yours to know:

- **Ed25519 signatures** are unforgeable without the private key. All record, manifest, transparency-log, and revocation-list signatures are Ed25519.
- **SHA-256** is collision-resistant. Manifest coverage, content hashes, and the Merkle transparency log depend on it.
- **Canonical JSON** is deterministic: the same record always hashes the same way, so a hash mismatch means the record changed. (The verifier reports a record that is not canonical JSON as a coverage error.)
- **Trust comes from the trusted-keys file, not from the package.** A package that verifies against keys embedded in itself (`--allow-embedded-keys`) proves internal consistency only. Authenticity requires a trusted-keys file obtained independently of the package.
- **The timestamp token is not an anchor in these runs.** The fixture's CMS timestamp token is a test token whose root is unpinned in the explorer runs (hence the `timestamp` warning). The challenge does not ask you to trust the timestamp; it asks you to check the signatures, hashes, and replay.
- **No real HSM, cloud KMS, or external TSA was used.** The signing keys in the fixtures are test keys. Production TSA tokens are reported as unsupported in v22 (see `docs/LIMITATIONS.md`).

## What counts as a finding

A finding is a reproducible result that contradicts a published claim. In order of significance:

1. **A tampered, forged, or revoked package that verifies as valid** against the published trusted keys. This is the most serious possible finding: it would mean the verification does not do what it claims.
2. **A disagreement between the two verifiers** on the same input — different verdicts, or different verified/unverified claim lists. The verifiers are independent implementations; they must agree.
3. **A valid package that fails to verify** against the published trusted keys, with no change to the package or the keys. This would mean the published evidence does not reproduce.
4. **A new way to bypass an authorization check** — for example, an execution receipt that verifies without an authorizing `PERMIT`, or a revoked key whose signatures still verify. (Testing this against the local demo's authorization gate is in scope for the demo; testing it against any deployment holding real data is not — there is no such deployment, and if you find one, it is not ours to test.)
5. **A confirmed known limitation.** The unbound revocation list in the v21-era fixture, the unpinned timestamp root, and the limits in `docs/LIMITATIONS.md` are already published. Confirming one is useful and should be reported as a confirmation, not as a new vulnerability. Finding that a published limit is worse than stated (for example, that a swapped list is silently applied rather than warned about) is a new finding.

What does **not** count as a finding:

- That a verifier cannot establish the factual truth of recorded statements. That is a stated limit, not a bug.
- That a package verifies against an attacker's own trusted-keys file. That is how the trust model works: trust comes from the file, and a file you control trusts keys you control.
- That `--allow-embedded-keys` accepts a self-signed package. That mode is documented as consistency-only, not authenticity.
- That the demo or the verifiers are not production-ready. That is the published verdict (an early development version, not approved for real use).

## Responsible reporting

**Do not open a public issue for a vulnerability.** Report through the channel in `docs/SECURITY.md` — the project's published security contact: GitHub private vulnerability reporting (repository **Security** tab → **Report a vulnerability**), or email demo.adamolekun@gmail.com. No other address is published for this purpose, and none is invented here.

Include:

1. What you did, step by step, against which version/commit (or image digest).
2. The exact commands and the full outputs (or the input files you created).
3. What you expected vs what happened.
4. Whether you believe real data is at risk, and how. (There is no deployment holding real data; if you believe you have found one, say so explicitly — it is not ours to test, and it should not be probed.)

What happens next is stated in `docs/SECURITY.md`: the report is acknowledged, reproduced against the current tree, triaged against `docs/THREAT_MODEL.md`, fixed with a regression test that fails before the fix and passes after, and disclosed with credit once the fix is available.

## Rules

- Work only against your own clone, the published records, and the local demo with synthetic data. Do not test against any deployment you do not own.
- Do not exfiltrate, retain, or publish data from any deployment you probe. Report the vulnerability, not the data.
- Do not use a reported vulnerability to access, modify, or disrupt any system.
- The challenge has no deadline, no prize, and no leaderboard. The reward is a published credit for a confirmed finding, as described in `docs/SECURITY.md`.
