# Runbook — Institution Root-Key Ceremony (OWNER)

**Status: kit ready; ceremony NOT performed. No real root key exists yet.**
The ceremony is a physical act by the OWNER (Ademola Adamolekun, Santa
Barbara Legal Clinic). Everything before and after the token steps is
prepared in this repository; the token steps are his hands only.
Design reference: `docs/KEYS.md`. Tooling: `scripts/root-ceremony.mjs`
(build first: `npm run build`), `aletheia keys publish`.

## 0. What you need

- Two hardware tokens of the same model, both blank / initialised by you.
  **Requirement: PKCS#11 with an Ed25519 (EdDSA) signing mechanism.** Do
  not assume a specific model works — step 1 verifies it, on the day.
- A computer with OpenSC installed (`pkcs11-tool` on PATH), Node 22, and
  this repository built (`npm run build`).
- The token vendor's PKCS#11 library path (`.so` / `.dylib` / `.dll`) —
  record it on the ceremony record form (§7).
- A PIN you choose at the ceremony. Never write the PIN in this repo, in
  the record form, or in chat.

## 1. Verify the token supports PKCS#11 Ed25519 (do this first)

Insert the primary token, then run:

```
node scripts/root-ceremony.mjs --check --library <PKCS11_LIBRARY_PATH>
```

This runs `pkcs11-tool --list-slots` and `--list-mechanisms` against your
library and passes only if an `EDDSA` / `Ed25519` mechanism is listed.
Equivalent manual commands:

```
pkcs11-tool --module <PKCS11_LIBRARY_PATH> --list-slots
pkcs11-tool --module <PKCS11_LIBRARY_PATH> --list-mechanisms --slot <SLOT>
```

- [ ] Check printed `CHECK PASS` (or the mechanism list shows EdDSA).
- If it prints `CHECK FAIL` or `CHECK INCONCLUSIVE`: **stop.** That token
  (or that library) cannot hold the Ed25519 root. Do not substitute a file
  key or a software key and call it the root.

## 2. Generate the root key ON the primary token

Generate the key pair on the token, marked non-extractable, under the
label `aletheia-root`:

```
pkcs11-tool --module <PKCS11_LIBRARY_PATH> --slot <SLOT> --login \
  --keypairgen --key-type ED25519 --label aletheia-root --id 01
```

(If your token's tooling uses `--key-type EC` with an Ed25519 parameter
file instead, use the vendor's documented Ed25519 form — the step-1
mechanism check is what decides, not this example's spelling.)

- [ ] Key pair generated on the token; the private key was never exported.
- Record the token serial (from `--list-slots` output) on the form (§7).

## 3. Clone the backup token at the same ceremony

The design decision (2026-12-01) is one root, two tokens: a second token
cloned at the same ceremony, stored separately.

1. Insert the second token; initialise it with its own PIN.
2. Clone using the vendor/token tooling that duplicates the token's
   objects (for tokens that support token-to-token cloning, the vendor's
   cloning/backup procedure; the cloned object must carry the same label
   `aletheia-root` and the same public key).
3. Verify the clone: run step 4's fingerprint extraction against the
   second token and confirm the fingerprint is **identical** to the
   primary token's. If it differs, the clone failed — redo it now, at the
   ceremony, not later.
- [ ] Backup token cloned and fingerprint-verified identical.
- [ ] Backup token stored in a separate physical location from the
  primary token (record only "stored separately: yes/no" on the form —
  never the location).

## 4. Extract the root fingerprint

With the primary token inserted:

```
ALETHEIA_ROOT_PIN=<your PIN> npm run cli -- keys publish \
  --root-pkcs11-library <PKCS11_LIBRARY_PATH> --root-key-label aletheia-root \
  --purpose release --out keyset-release.json
```

This signs a keyset statement with the on-token root (the private key does
not leave the token) and prints `Root fingerprint: <64 hex chars>`. The
fingerprint is the SHA-256 of the root's raw Ed25519 public key. Repeat
with `--purpose checkpoint` and `--purpose keyset` if separate working
keys are being certified per purpose.

- [ ] Fingerprint printed and copied exactly onto the record form (§7).

## 5. Publish the fingerprint in two independent places

**Place 1 — this repository (`docs/KEYS.md`).**
1. Add a dated section "Root fingerprint (published YYYY-MM-DD)" to
   `docs/KEYS.md` containing the exact fingerprint and the signed keyset
   file name(s).
2. Commit the signed keyset JSON alongside it and push through the normal
   reviewed route. (An agent can prepare this commit; the fingerprint
   value must be copied from your ceremony output, not typed from memory.)

**Place 2 — the project site.**
1. Add the same fingerprint, character-for-character, to the landing
   site's verification section (`site/index.html`).
2. Deploy the site by its normal route and open the live page to confirm
   the fingerprint shown matches Place 1 exactly.

- [ ] Place 1 published; [ ] Place 2 published; [ ] the two match exactly.

## 6. After the ceremony

- Verifiers pin the root with
  `verify-package --root-fingerprint <hex> --keyset <signed-keyset.json>`.
- The root token returns to offline storage. It comes out only to sign a
  new keyset (rotation) or a revocation statement.
- If either token is lost: say so in `docs/KEYS.md` at once; if both are
  lost, the root is end-of-life and the stewardship statement's continuity
  paragraph (`docs/STEWARDSHIP.md`) governs.

## 7. Ceremony record form (leave blank until the ceremony; fill only with what the OWNER supplies)

| Field | Value |
|---|---|
| Date of ceremony | |
| Location (general, e.g. city) | |
| Participant 1 (name / role) | |
| Participant 2 / witness (name / role) | |
| Token make and model | |
| PKCS#11 library path and version | |
| Primary token serial | |
| Backup token serial | |
| Step 1 Ed25519 mechanism check passed (yes/no) | |
| Root key label | `aletheia-root` |
| Root fingerprint (SHA-256 hex) | |
| Backup clone fingerprint matched (yes/no) | |
| Backup token stored separately (yes/no) | |
| Fingerprint published — repository (date / commit) | |
| Fingerprint published — project site (date / URL) | |
| Signed keyset file(s) produced | |
| Notes (no PINs, no locations of stored tokens) | |
