# Runbook — key compromise (F7, v23 Phase 3)

Use this when a working signing key (release, checkpoint or keyset
purpose) may have been exposed. Goal: void what an attacker could have
signed after the earliest possible exposure, **keep** the honest
history that can be proven to predate it, and re-anchor.

Concepts: `docs/KEYS.md` (custody), ADR 042 (three-outcome
revocation). The root key is offline (hardware token, OWNER custody);
no step here needs the root online except step 2's signing, which is
done on the token at the ceremony workstation.

## 1. Rotate under the root

1. Stop the affected service paths if the key is actively signing
   (production guard already refuses file-backed signers; a key-service
   key is revoked at the key service first).
2. Generate the replacement working key in the key service / KMS
   (never on the app host), for the same purpose as the compromised
   key. Purposes are not interchangeable: a checkpoint key does not
   replace a release key.
3. `aletheia keys rotate` for file-keystore (test/demo) deployments,
   or the key service's rotation for production.
4. Publish a new root-signed keyset statement certifying the
   replacement key (`aletheia keys publish`), and publish the new root
   fingerprint through the two independent places in `docs/KEYS.md` if
   the root itself changed (it should not — see step 5 if it did).

## 2. Publish the revocation

1. Establish **compromisedAfter**: the earliest moment the key *may*
   have been exposed (first suspicious log line, lost-device time,
   earliest unauthorised access window). When in doubt, choose the
   earlier defensible time — a later time admits attacker signatures
   as "valid before compromise".
2. Record the revocation locally: `aletheia keys revoke <keyId>
   --reason "<reason>"` (the keystore records `compromisedAfter` when
   supplied by the operator flow).
3. Build the revocation statement entries: `{keyId, compromisedAfter,
   revokedAt, reason}` — one per compromised key.
4. Sign the statement **with the root** (format
   `aletheia.revocation-statement/v1`, keyset purpose domain) using the
   root-ceremony tooling on the token. A statement signed by any
   working key — including the compromised key's replacement — is not
   accepted by the verifiers.
5. Publish the signed statement where verifiers get keysets
   (alongside the trusted-keys file / keyset), so verifiers run with
   `--revocation-statement <file> --root-fingerprint <pin>`.

## 3. Re-anchor

1. Take a fresh checkpoint of the transparency log with the new
   checkpoint key (the checkpoint scheduler does this within one
   interval; force a tick if the deployment supports it) and let CI
   publish it to the checkpoint repo. Records included in checkpoints
   from *before* compromisedAfter are exactly the records whose
   signatures can earn "valid before compromise" via checkpoint
   inclusion — do not rewrite or re-sign them.
2. For high-value packages whose signing key was compromised, renew
   the evidence (`aletheia renew-package`) so a fresh dual-TSA
   timestamp layer covers the unchanged package.
3. Run `aletheia audit-log` and confirm no database record is missing
   from the log; a gap plus a compromise is treated as a fork until
   explained.

## 4. Verify the outcome

For each affected package, run both verifiers with the new statement:

```
node verifier/aletheia-verify.mjs <package> --trusted-keys <keys> \
  --revocation-statement <statement.json> --root-fingerprint <pin> \
  --pinned-tsa-key <tsa-public-key-b64u>
python3 verifier/python/aletheia_verify.py <package> --trusted-keys <keys> \
  --revocation-statement <statement.json> --root-fingerprint <pin> \
  --pinned-tsa-key <tsa-public-key-b64u>
```

Expected: signatures proven to predate compromisedAfter report
"valid before compromise" **naming the proof** (pinned TSA token or
checkpoint inclusion); everything else from the compromised key is
invalid. If an honest record reports invalid, the remedy is more
proof (an earlier checkpoint or TSA token), never a later
compromisedAfter.

## 5. If the ROOT may be compromised

This runbook does not cover root compromise. Stop: a new root means a
new ceremony (docs/runbooks/root-ceremony.md), new fingerprints in
both publishing places, and every keyset/revocation statement
re-issued. Treat all statements from the old root as untrusted and
escalate to the OWNER before publishing anything.
