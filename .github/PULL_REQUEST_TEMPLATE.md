## What does this change do?

<!-- Plain language first, then the technical detail. Link the issue it
closes, if any. -->

## The one rule

<!-- Brain may improve; Proof Spine must authorize. -->

- [ ] This change does not let an advisor, a client, or a shortcut
      authorize a release.
- [ ] If it touches the authorization boundary (gate, approvals,
      evidence format, crypto, key service), that is stated here:

## Verification

<!-- What was run, and what did it show? Paste the commands and results.
Do not mark a verification row DONE on the basis of a plan, a
placeholder, or another version's evidence. -->

- [ ] `npm run validate` (lint + typecheck + build + full suite + Python
      verifier + security tests) — result:
- [ ] Other checks run (e.g. `npm run test:python`, verifier demo,
      `docker compose up` on a normal host) — results:
- [ ] `docs/VERIFICATION.md` updated in this PR (status + evidence +
      verdict), with the evidence file cited — or not applicable because:

## Gates

- [ ] No verification gate was weakened. If a gate had to change, the
      reason, the compensating control, and who accepted it are stated
      here:
- [ ] No applied migration was edited; new migrations are numbered
      files under `migrations/pg/`.
- [ ] No secret, private key, or `.env` file is committed.

## Documentation

- [ ] Any document this change makes stale is fixed in this PR.
- [ ] Architecture decision records in `docs/DECISIONS.md` were
      annotated, not rewritten, if superseded.

## Review

<!-- Pull requests need a reviewer who did not write the change.
Security-sensitive areas (auth, crypto, gate, evidence format, key
service) need a reviewer who has read `docs/THREAT_MODEL.md` and
`docs/CRYPTOGRAPHY.md` §9. -->
