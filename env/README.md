# Environments as code

This directory makes the workspace environment a checked-in, verifiable
artifact instead of tribal knowledge. It exists because the Brightfield
publish failure was root-caused to the Replit workspace Nix environment:
the workspace was not on the channel the deployment had been verified
against. The verified fix — a `.replit` `[nix]` section pinning
`channel = "stable-25_05"` — landed in PR #497. This directory keeps that
fix from silently regressing, in either workspace (the main demo and the
Brightfield evaluation workspace).

## Files

- `manifest.json` — the single source of truth: the pinned Nix channel
  (`stable-25_05`), the runtime versions that channel resolves to
  (Node 22.20.0 via `pkgs.nodejs_22`, satisfying the repo's
  `node >= 22.13.0` engine requirement; PostgreSQL 16.10 via
  `pkgs.postgresql_16`), the packages `replit.nix` must request, the
  database migration tail a workspace must carry
  (`048_app_role_grants_post034.sql`), the required deployment settings,
  and the required secret **names**. Secret values are never recorded
  here or anywhere else in the repository; they live only in the
  workspace secret store (Replit Secrets).
- `bootstrap.sh` — one-command setup for a fresh workspace: pins the
  `.replit` `[nix]` channel from the manifest (refusing to overwrite a
  conflicting pin), reports by name which required secrets/settings are
  missing, then runs the drift check.
- `drift-check.sh` — compares a workspace's `.replit`, `replit.nix`,
  `package.json` engine floor, migration tail, and (when present on
  PATH) `node`/`psql` versions against the manifest. It exits non-zero
  and names every difference on its own `DRIFT:` line. With
  `--check-secrets` it also verifies, by name only, that the required
  secrets are set in the current environment.

## Usage

```sh
bash env/bootstrap.sh            # set up / check this workspace
bash env/drift-check.sh          # check this workspace
bash env/drift-check.sh /path/to/other/workspace --check-secrets
```

When the environment legitimately changes — a new Nix channel, a new
runtime line, a new latest migration — change `manifest.json` in the
same pull request as the change it describes, so the manifest never
describes an environment no workspace actually runs.
