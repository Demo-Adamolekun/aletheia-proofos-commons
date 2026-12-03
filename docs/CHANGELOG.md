# Changelog — Aletheia ProofOS Commons v22

This changelog records **only** changes made in the v22 rebuild that the
changelog author verified first-hand. It does not invent entries.

**Scope note (2026-11-27).** Other v22 agents are working in this tree
concurrently (files under `src/` and `web/` show modification times
inside this session that are not this agent's edits). Their changes are
**not** recorded here — each agent records its own. This file records
the deployment / CI / packaging / governance-docs work (Agent D) and
the baseline audit (Agent A). If a source change is not listed below,
it is not because it did not happen; it is because it is not this
agent's to record.

## Unreleased — v23 pilot provisioning (2026-12-02)

- **Pilot provisioning + Aletheia AI advisor option (ADR 040).** New
  `aletheia pilot-provision <institution> [--advisor template|aletheia-ai]`:
  per-institution database/keys/key service named in the provisioning
  record, four named invite-only accounts, reviewer MFA recorded, the
  three synthetic demo matters, no shared passwords. The Aletheia AI
  (Anthropic-backed) option resolves its key source before anything is
  provisioned — the institution's `ANTHROPIC_API_KEY`, or the Replit AI
  Integrations variables on Replit-hosted instances — and fails closed
  with nothing created when no key source is present; key values never
  enter the record, the repo, or logs. Accounts are issued through
  single-use enrolment tokens (`enrolment_tokens`, migrations 010 /
  pg 013) redeemed at `POST /api/auth/enrol`. Ported from the Phase 7
  design (build-tree ADR 047) at the OWNER's direction; the
  legal-review-gated Phase 7 pilot documents are not part of this change.

## Unreleased — v23 Phase 8 (2026-12-01)

Engineering hygiene (F15; ADR 050):

- Runtime SQLite path removed: Postgres-mode startup creates NO SQLite
  file (`AppContext.db` is null outside the test-only SqliteStore);
  the ~30 direct `ctx.db` test reads were ported to the store surface,
  the harness `testDb()` accessor, or file-absence assertions.
  `translateSqlForPostgres` remains as the Postgres adapter's internal
  placeholder translation (recorded remainder in ADR 050).
- Authorization states: reachability analysis over the 11 states —
  4 persisted by production code, `draft` in-memory only, 6 model-only
  and kept with reasons (`AUTHORIZATION_STATE_REACHABILITY`, ADR 050).
- CI: new jobs `compose-unmodified` (shipped `docker-compose.yml`, no
  override), `playwright-full` (full suite as shipped incl. licensing
  slice and WebKit probes), `a11y` (axe-core from the lockfile; local
  run 2026-12-01: 0 violations on 6 scans). All GitHub Actions pinned
  to commit SHAs; Dependabot added; OpenSSF Scorecard workflow added;
  Best Practices badge answers prepared for the OWNER to submit
  (`docs/OPENSSF_BEST_PRACTICES.md`) — no badge claimed.
- Docs: claims audit section added to `docs/CLAIMS_AND_EVIDENCE.md`
  (stale "never run" claims corrected); dated `docs/STATUS.md` added;
  v16–v21 reports/audits moved to `docs/archive/`. Port note
  (2026-12-02): the build tree's README rewrite and its RFC-count
  correction (62 -> 31, `docs/rfcs/NOT_IMPLEMENTED.md`) were NOT
  ported — main's README is newer and its registry holds RFC-001–062
  plus newer package RFCs.
- Aletheia AI live run recorded (2026-12-01, Replit AI Integrations
  route; see `docs/CLAIMS_AND_EVIDENCE.md`): the stale "NOT been
  exercised against the live API" header in
  `src/server/advisor/anthropic-advisor.ts` is superseded in place. A
  direct api.anthropic.com call with an owner-held key has not been
  exercised; the public demo still runs the template advisor.

## Unreleased — v23 Phase 7 (2026-12-01)

Pilots that test the real thing (F14; ADR 049):

- New `aletheia pilot-provision <institution> [--advisor template|solomonai]`:
  per-institution tenant, separate database/keys/key service named in the
  provisioning record, four named accounts (1 caseworker, 2 reviewers,
  1 auditor) issued only through Phase 5 single-use enrolment invite links,
  reviewer MFA mandatory (TOTP minimum, passkey preferred), the same three
  synthetic seed matters as the public demo, charter-period lifetime then
  export-and-destroy with a signed purge event. No shared passwords.
- Advisor option (OWNER amendment, 2026-12-01): template (default) or
  "SolomonAI (Anthropic-backed)" — internal `ALETHEIA_ADVISOR=anthropic`
  unchanged, provenance still shows provider + model. Anthropic selected
  with no key source (institution `ANTHROPIC_API_KEY`, or Replit AI
  Integrations variables) fails closed at provision time; no
  half-provisioned instance; key values are never recorded or printed.
  An anthropic instance is designated the "SolomonAI Pilot" configuration
  (OWNER decision, 2026-12-01) in its provisioning record.
- Public sandbox: sign-in banner now states shared logins make separation
  of duties untestable there; scheduled reset mechanism added
  (`deploy/reset-public-demo.sh` + weekly systemd timer). The public demo
  itself stays on the template advisor.
- Pilot documents: `docs/pilot/RULES_OF_ENGAGEMENT.md` (DRAFT — pending
  the OWNER's legal review; safe-harbor draft wording as approved
  2026-12-01), `docs/pilot/RED_TEAM_CHECKLIST.md` (all 13 items with
  steps / expected result / evidence to keep), `docs/pilot/FINDINGS_TEMPLATE.md`,
  `docs/pilot/PILOT_SCORECARD.md` (the institution fills it in itself),
  `docs/pilot/SAFE_HARBOR_LEGAL_REVIEW_MEMO.md`, and the dry-run report
  `docs/pilot/DRY_RUN_REPORT_2026-12-01.md` (a dry run — not a pilot).
  SECURITY.md reconciled in the same change-set with a pilot carve-out
  that states it is not in effect until the legal review is complete.
  PILOT_PROGRAM.md gains the advisor-configuration passage (SolomonAI
  Pilot election; synthetic data only; third-party advisor disclosure;
  costs to the institution's key or the hosting account's credits).

## Unreleased — v23 Phase 6 (2026-12-01)

Isolation and data protection (F13; ADR 048):

- Tenant isolation is now enforced on every request and in the database.
  Request middleware resolves the signed-in user's tenant memberships
  (`user_tenants`; no rows = the seeded `default` tenant only) and
  `canAccessMatterAsync` refuses cross-tenant matter access for every role,
  administrators included. Migration `015` (PostgreSQL) / `011` (SQLite)
  adds `tenant_id` to every tenant-scoped table, backfills it from each
  row's matter, and enables + forces row-level security on all 24 scoped
  tables. For the application role the migration-012 fallback is gone: an
  unset or empty `aletheia.tenant_id` context matches zero rows. Tables
  left unscoped, with reasons, are listed in ADR 048 (identity/auth plane,
  institution-wide policy plane, global audit/transparency chains, work
  queues).
- Envelope content encryption is mandatory in production: the server
  refuses to start unless `ALETHEIA_CONTENT_ENCRYPTION=envelope` with a
  KEK configured. New content is additionally encrypted under a per-matter
  data key (wrapped by the KEK) into `matter_content_copies`. Legacy
  plaintext rows are REPORT-ONLY per the recorded owner decision: the new
  `aletheia content-report` command lists plaintext payload hashes per
  matter; nothing is deleted by it.
- Retention purge is now crypto-shredding: the matter's data key is
  destroyed first, then envelope copies and plaintext rows are removed;
  hashes, commitments and the audit trail are kept. The purge writes a
  signed `matter.content_purged` event anchored in the transparency log
  (new `purge_event` record kind) and per-hash purge markers; exported
  evidence for a purged matter carries `purgedContents` markers and both
  verifiers (JS and Python) verify it with the content shown as purged.
  Legal holds still block the purge.
- Tests: `tests/integration/phase6-f13.test.ts` (route sweep across every
  matter-scoped route as a cross-tenant administrator, tenant check,
  production encryption gate, plaintext report, purge done-test verified
  in both verifiers) and `tests/integration/phase6-f13-pg.test.ts`
  (PostgreSQL: RLS inventory, no-context/empty-context zero rows for the
  app role, cross-tenant write refusal, PostgreSQL purge; CI route).

## Unreleased — v23 Phase 5 (2026-12-01)

- **F10 — step-up is never weaker than sign-in.** Step-up now requires
  the strongest enrolled factor (TOTP enrolled → password AND code;
  passkey-only → assertion); failed step-ups hit the security log and
  the account lockout. The Postgres-backed rate limiter the prompt
  cited now exists (`src/server/http/pg-rate-limit.ts`,
  `rate_limit_counters` from migration 007): scopes `login:ip`,
  `login:account`, `stepup:user`, `totp:user`, `reset:ip`,
  `reset:email`, on by default, production refuses it disabled.
  Approvals record `authMethods`; a new optional policy floor
  `approverMfaRequired` makes the gate deny password-only approvals
  (both gate implementations). ADR 045.
- **F11 — no admin-chosen credentials.** Pending changes refuse any
  password/hash payload (`CREDENTIAL_IN_PENDING_CHANGE`); account
  creation and admin resets issue single-use enrolment links (token
  returned only to the deciding admin's response); the CLI creates
  accounts the same way and, after bootstrap, refuses account/key
  commands in production without `--break-glass` (signed, anchored
  `cli.break_glass` system event). TOTP secrets are envelope-encrypted
  only — legacy plaintext rows migrated, production refuses to start
  without a KEK; the README's stale "unencrypted at rest" claim is
  corrected. ADR 046.
- **F12 — approvals carry the approver's assertion.** WebAuthn
  attestation verification completed per Level 3 §8 for `none`,
  `packed` (self + x5c with §8.2.1 checks), `fido-u2f`, `apple`,
  `android-key` (`tpm`/`android-safetynet` refused as unsupported);
  credential registration is a signed system-chain event. Approvals,
  rejections and redaction reviews carry the reviewer's WebAuthn
  assertion over the decision digest (required when the reviewer has a
  credential); BOTH verifiers gained the `approval.assertions` check —
  an assertion-less approval in a package with a registration event
  fails both with `APPROVAL_ASSERTION_MISSING` (tested). Assertion
  field specified as an addendum in `docs/EVIDENCE_FORMAT.md` (frozen
  v3 spec untouched). All tests use software P-256 keys; no hardware
  authenticator has been tested. ADR 047.

## Unreleased — v23 Phase 4 (2026-12-01)

- **F9 — a spec strangers can implement.** New normative frozen spec
  `docs/spec/EVIDENCE_FORMAT_V3.md` (MUST/SHOULD; every error code
  either verifier can emit) + frozen JSON Schemas in
  `docs/spec/schemas/`; the Phase 3 v3 draft is marked superseded.
  313 conformance vectors (`docs/spec/vectors/v3-conformance-vectors.json`
  + SHA-256) covering every Phase 1–3 case family; the Phase 2 f6
  fixture's manifest key purpose was corrected (`checkpoint` →
  `release`, a fixture correction, not a behaviour change). Both
  verifiers gain strict/standard/legacy profiles (strict: root pin +
  fresh revocation statement + anchor, PASS/FAIL, no warning state),
  a one-line verdict and a plain-language report on every result; a
  JSON-token TSA key pinned via `--pinned-tsa-key` now counts as
  pinned in both verifiers. `scripts/differential-check.mjs` gains
  structure-aware whole-package fuzzing (300 seeded cases, both
  verifiers, CI-wired; first run found 32 divergences, all fixed in
  the verifiers, final run 0 disagreements). Verifier release
  packaging (`scripts/package-verifiers.mjs`) emits single-file
  verifiers with root-signed checksums — exercised with a TEST-ONLY
  root only; real-root-signed checksums are BLOCKED on the OWNER
  hardware-token ceremony. ADR 044. The third-verifier human gate has
  NOT happened; "a stranger can implement it" is not yet proven.

## Unreleased — v23 Phase 3 (2026-12-01)

- **F7 — revocation that keeps honest history.** Root-signed
  revocation statements (`aletheia.revocation-statement/v1`) carry
  `compromisedAfter` + reason; both verifiers report three outcomes
  (valid / valid-before-compromise naming the proof / invalid), where
  proof means a pinned TSA token or checkpoint inclusion from before
  `compromisedAfter` — a self-asserted `signedAt` is never proof.
  New verifier options `--revocation-statement` and
  `--pinned-tsa-key`; compromise runbook
  `docs/runbooks/key-compromise.md`; shared conformance vectors
  `docs/spec/vectors/f7-revocation-outcomes.json`. ADR 042. **No real
  root key exists yet** — test roots only, OWNER ceremony pending.
- **F8 — evidence longevity.** Algorithm identifiers on every hash
  and signature field in a v3 **DRAFT** schema
  (`docs/spec/v3-draft-schema.json`; Phase 4 freezes v3 — the
  exporter still emits formatVersion 2); RFC 4998-modelled renewal
  (`src/server/proofspine/renewal.ts`, `aletheia renew-package`,
  verifier `--renewal`) adding timestamp / hash-tree renewal layers
  over the unchanged package — never altering or re-signing the
  original; ML-DSA design note `docs/ML_DSA_DESIGN_NOTE.md`
  (FIPS 204, design only, no implementation). ADR 043.

## Unreleased — v23 Phase 2 (2026-12-01)

- **F6 — continuous outside anchoring.** Transparency log moved into
  Postgres (migration 020, append-only triggers); every signed record's
  hash appended in the same transaction that writes it; C2SP
  signed-note checkpoints (tlog-checkpoint / tlog-cosignature v1.1.0)
  signed by the checkpoint-purpose key every 5 minutes by default,
  heartbeat included; witness cosignature support (format, cosigner,
  both verifiers) for at least two witnesses — **no independent
  witness operators exist yet**; RFC 3161 timestamps mandatory in
  production from DigiCert + Sectigo with pinned roots, production
  fails closed instead of `NO_TSA_CONFIGURED` (free endpoints are
  **not eIDAS-qualified**); evidence packages carry per-record
  inclusion proofs to a timestamped checkpoint and verifiers check
  consistency to a later published checkpoint; CI publication of
  signed checkpoints to the configurable public checkpoint repo
  (default `Demo-Adamolekun/aletheia-proofos-checkpoints`, created by
  the OWNER 2026-12-01 — operator-adjacent until witnesses exist);
  new `aletheia audit-log` CLI listing database records missing from
  the log. ADR 039. Postgres parts are CI-tested
  (`tests/integration/phase2-f6-pg.test.ts`), not run locally.

## Unreleased — v23 Phase 1 (2026-12-01)

- **F4 — key custody (completed by WP2, PR #1, merged 2026-12-02).**
  One `releaseSigner` is built once at startup on the app context; in
  production it is the initialised key-service signer, and every
  release record — gate evaluations, receipts, v1/v2 manifests,
  ledger records, replay records — signs asynchronously through it
  with purpose `release`. Tree heads sign through the same signer.
  Production revocation lists come from the key service's own signed
  list, never the file keystore. The file keystore opens verify-only
  in production (its `sign()` throws), and startup asserts on the
  signer actually built rather than on environment variables. The
  PKCS#11 provider was fixed to sign inputs over 1024 bytes
  (single-shot `C_Sign`; ADR 039 addendum). The AWS KMS Ed25519
  adapter exists in code but is stub-tested only and does not count
  as a production backend until it is live-tested. ADR 037, as
  completed by ADR 039.
- **F5 — root of trust.** Purpose-separated keys/domains (release /
  checkpoint / keyset) as the certification model, root-signed keyset
  statements, both verifiers accept `--root-fingerprint` + `--keyset`
  and reject uncertified keys and purpose violations; since WP2,
  `--keyset` without `--root-fingerprint` is a hard error in both
  verifiers. `aletheia keys publish` now also certifies the
  key-service public keys; `docs/KEYS.md`; root ceremony kit
  `docs/runbooks/root-ceremony.md` + `scripts/root-ceremony.mjs`;
  stewardship statement prepared UNSIGNED at `docs/STEWARDSHIP.md`.
  Current limit, stated plainly: the key service's working key is
  multi-purpose today — no dedicated checkpoint- or keyset-purpose
  working key exists yet, and purpose separation for tree heads and
  revocation lists is not claimed (ADR 039). **No real root key
  exists yet** — OWNER hardware-token ceremony pending. ADR 038.

> **Corrected (2026-12-02).** The original version of this entry,
> written when Phase 1 first landed as commit cb28547, is preserved
> verbatim below. It overstated what that commit did: at cb28547 the
> release records were still signed with the file keystore in
> production (only matter-event signing used the key service); the
> production guard checked configuration — environment variables and
> construction sites — not the signer actually built, and as landed
> it refused production startup unconditionally; and the Phase 1 CI
> runs failed — #141 at the Docker "Wait for app health" step and
> #142 at the runtime smoke test's evidence export. Fixes 9054b314
> and dc4b089 brought main green (run #143), and the completion
> described above landed in PR #1 (merged 2026-12-02 as b9e6111,
> Production CI green on the PR and on main). Original text:
>
> - **F4 — key custody.** Signer seam extended: production guard at every
>   construction site (app startup, `signerFromConfig`, export-v2 log
>   default via `signerForKeyStore`); file keystore test-only; new real
>   `AwsKmsEd25519Signer` (KMS Sign API, `ED25519_SHA_512`, stub-tested —
>   live AWS test blocked on OWNER AWS account); `deploy/replit-run.sh`
>   config routes the demo through the key service with the production
>   guard active (no redeploy). ADR 037.
> - **F5 — root of trust.** Purpose-separated keys/domains (release /
>   checkpoint / keyset), root-signed keyset statements, both verifiers
>   accept `--root-fingerprint` + `--keyset` and reject uncertified keys
>   and purpose violations; `aletheia keys publish`; `docs/KEYS.md`;
>   root ceremony kit `docs/runbooks/root-ceremony.md` +
>   `scripts/root-ceremony.mjs`; stewardship statement prepared UNSIGNED at
>   `docs/STEWARDSHIP.md`. **No real root key exists yet** — OWNER
>   hardware-token ceremony pending. ADR 038.

## Unreleased — v23 Phase 0 (2026-12-01)

Phase 0 of the v23 directive (license and public surface). File changes
only; nothing here is a verified runtime result.

- **F1 — license headers.** The seven `core/` modules and three
  `verifier/python/` files that carried `SPDX-License-Identifier:
  UNLICENSED` now carry MPL-2.0 plus the MPL-2.0 Exhibit A notice.
  New `scripts/license-lint.mjs` (wired as `npm run lint:license` and
  into `npm run lint`, hence into `npm run validate`) fails on a
  stripped or non-MPL header in the tagged set. The other 220 source
  files in scope carry no header at all — recorded as a known state,
  not silently fixed.
- **F3 — claims and self-score.** `docs/AUTHORIZATION.md` and
  `docs/THREAT_MODEL.md` no longer describe the gate as a SQLite
  `BEGIN IMMEDIATE` transaction; they describe the SERIALIZABLE
  PostgreSQL gate transaction that the code runs (ADR 036). The
  self-score (8.39, and the 7.53 comparison) is removed from
  `README.md` and `site/index.html` and replaced with dated, checkable
  facts (CI run #71, 2026-11-29; suite record 583/0/2 of 585;
  outside reviews pending). The score remains in
  `docs/VERIFICATION.md` and `BUILD_VALIDATION.json` by design.
- **F2 — prepared, not executed.** A proposed removal list for
  business material (pitch deck, prospect register, `docs/outreach/`,
  fellowship briefs) was prepared for OWNER confirmation. Nothing was
  deleted.
- **Public demo sign-in box (OWNER-approved, 2026-12-01).** The login
  page now shows a "Public demo" box — the shared demo sign-in and a
  one-click fill button — but only on a deployment that has opted into
  demo seeding (`ALETHEIA_ALLOW_DEMO_SEED=1`) and carries the demo
  password in its environment (`ALETHEIA_DEMO_PASSWORD`), served by the
  new pre-auth `GET /api/auth/demo-hint`. Every other deployment gets
  `{ demo: false }` and an unchanged login page; the password is read
  from the environment at runtime and is never hard-coded. EN/ES
  strings added; covered by `tests/integration/demo-hint.test.ts` and
  `tests/e2e/demo-login-box.e2e.mjs`.

## v22.0.0 — released 2026-11-29 (GitHub release v22.0.0, tag v22.0.0 on commit 617aaa94; first published to GitHub 2026-11-28)

**Status: v22 delivered as a development build 2026-11-27 (Classification C,
NOT production-ready) and published to GitHub 2026-11-28; the changelog
below records what each phase agent claimed, with the validator's
execution evidence in `docs/VERIFICATION.md` and `BUILD_VALIDATION.json`.
**DO NOT take this changelog's claims as verified on its own authority.**** No v22 build, test
run, container build, or scan has executed (no node, Docker, or psql
in this environment — see `docs/VERIFICATION.md`). Every item below is
a file change, not a verified result.

**Update 2026-11-27 (validator + Docker/Trivy/ZAP track):** the
statement above is now stale for the items that HAVE since executed —
`npm ci`, typecheck (server + web, exit 0), build (exit 0), full test
suite on Postgres (574 tests, 573 pass / 0 fail / 1 skipped, plus the
skipped roles test 3/3), Python verifier, and the independent
verification demo (see `BUILD_VALIDATION.json`); the main `Dockerfile`
built via Podman (image `aletheia-proofos-commons:22.0.0`, ID
`9eda739d80b8`, 246 MB) with health/smoke passing; Trivy scanned the
built image (49 CRITICAL/HIGH — see `docs/TRIVY_EXCEPTIONS.md`); ZAP
baseline ran (0 fail, 1 informational warn, 61 pass). Still NOT run
anywhere: `docker build`, `docker compose up`, GitHub CI, Playwright
e2e; 20-repeat closed 2026-11-28 (20 clean data points).

### Package identity

- `package.json`: renamed `aletheia-proofos` →
  `aletheia-proofos-commons`, version `21.0.0` → `22.0.0`, license
  stays `MPL-2.0`, description rewritten for v22 Commons. **No
  dependency added, removed, or re-versioned.**
- `package.json`: `"private": true` **kept** — the tree is not
  publishable (v21 NO-GO carried forward: client coverage, Trivy 48 in
  v21 — **49 on the built v22 image, freshly scanned 2026-11-27**,
  compose-up never run, 20-repeat closed 2026-11-28 / ZAP ran, Tier B
  pending). It is removed only when the gate in `docs/VERIFICATION.md`
  is green.
- New scripts: `ci:install` (`npm ci --no-audit --no-fund`),
  `test:unit`, `test:integration`, `test:security`,
  `coverage:server`, `db:migrate`, `db:seed`, `dev`, `validate`
  (lint + typecheck + build + full suite + Python verifier +
  security tests, failures propagate via `&&`). Existing scripts
  unchanged.

### Deployment

- `Dockerfile`: header rewritten for v22 (carried-forward status
  stated honestly; base digest **unchanged** on purpose — a newer
  digest exists and was deliberately not adopted without a build +
  fresh Trivy scan); stale "default database is SQLite… gate still
  runs on SQLite" paragraph corrected to PostgreSQL 16; OCI labels
  added (title, version 22.0.0, license MPL-2.0).
- `Dockerfile.cell`: header + build-command tag updated to v22
  (`aletheia-proofos-commons:22.0.0`); cell workarounds unchanged.
- `docker-compose.yml`: image retagged
  `aletheia-proofos-commons:22.0.0`; **`postgres` moved out of its
  profile into the default stack** (the app depends on it and its
  URL points at host `postgres`; a plain `up` previously started the
  app without its database); app-facing secrets
  (`ALETHEIA_PG_APP_PASSWORD`, `KEY_SERVICE_TOKEN`,
  `KEY_SERVICE_KEY_ID`) are now **required** (`${VAR:?…}` — compose
  fails closed if unset) instead of `change-me` defaults; the
  disposable local postgres/keycloak bootstrap passwords keep dev-only
  defaults (documented). Header records the v22 verification status
  (compose-up NOT RUN here).
- `.env.example`: rewritten for v22 — added `ALETHEIA_POSTGRES_URL`,
  `ALETHEIA_PG_AUTO_MIGRATE`, `ALETHEIA_POSTGRES_MIGRATOR_URL`,
  key-service, OIDC, SMTP, metrics, and envelope-encryption settings;
  SQLite `ALETHEIA_DB_PATH` / `ALETHEIA_KEY_DIR` lines marked legacy.
- `.gitignore`: added `.docker-cache/`, `sbom.cdx.json`,
  `trusted-keys.json`, `coverage.log`.
- New `scripts/db-migrate.mjs`: migrator-role runner for
  `migrations/pg/` (no seeding, no gate-pattern rows — unlike
  `scripts/postgres-check.mjs`); reads
  `ALETHEIA_POSTGRES_MIGRATOR_URL` with `ALETHEIA_POSTGRES_URL`
  fallback; requires `npm run build` first; prints redacted JSON;
  exit non-zero on failure. **Not executed here** (needs `dist/` +
  live Postgres).
- **Not done:** pnpm migration. pnpm and corepack do not exist in
  this environment (`command not found`, exit 127 each), so no
  `pnpm-lock.yaml` was fabricated; the tree stays on npm +
  `package-lock.json`. See `docs/VERIFICATION.md` §6.

### Developer environment

- New `.devcontainer/devcontainer.json` + `.devcontainer/docker-compose.yml`:
  Node.js 22 image + PostgreSQL 16 service, Python 3.13 feature,
  `npm ci` + `npm run build` as the post-create command. **Not
  launched here** (no Docker daemon); references only files/commands
  that exist in the tree.

### CI

- `.github/workflows/production-ci.yml` (rewritten for v22): separate
  `test-unit`, `test-integration` (Postgres service + two-pass
  roles.sql + `db:migrate`), `test-security`, and `test-e2e` jobs;
  build job keeps lint/typecheck/double-build; coverage, mutation,
  audit+SBOM, docker (build + compose config + compose up + health +
  runtime smoke + Trivy gate), and docs-drift jobs; scoped
  per-job `contents: read` permissions; concurrency
  cancel-in-progress. **Run twice on GitHub since (runs #1 and #6,
  both failed; no green run yet — fixes in progress);** validated
  by reading only before the first run (no actionlint/yamllint here). Actions pinned to
  major tags; immutable-SHA pinning is a follow-up (SHAs must be
  resolved on a host with network access, not invented).
- Deleted `.github/workflows/offline-security-checks.yml` (partial v18
  workflow; its checks are merged into `production-ci.yml`).

### Documentation (new)

- `START_HERE.md` (root): shortest route from checkout to working
  demo, with UNVERIFIED steps marked.
- `docs/VERIFICATION.md`: v22 go/no-go gate — carried-forward Tier A
  table, exact environment blockers, what v22 executed (secret scan;
  SBOM inventory via bun; Python self-test via the audit) vs BLOCKED /
  NOT RUN, and the ordered host checklist.
- `docs/API.md`: all 83 HTTP routes (method + required permission),
  extracted from `src/server/routes.ts`.
- `docs/DATA_MODEL.md`: PostgreSQL schema, 41 tables, three roles,
  append-only enforcement, hash chains.
- `docs/LIMITATIONS.md`: honest boundaries, including the audit's
  live defects (D1/D2/D4), auth gaps (D5–D8), and simulated
  dependencies.
- `docs/CHANGELOG.md` (this file).
- `docs/CONTRIBUTING.md`, `docs/SECURITY.md`,
  `docs/CODE_OF_CONDUCT.md`.
- `docs/ROADMAP.md`: 12-month fellowship research roadmap
  (aspirational vs guaranteed distinguished).
- `docs/FELLOWSHIP_BRIEF.md` and
  `docs/MOZILLA_FELLOWSHIP_TECHNICAL_BRIEF.md`: fellowship briefs
  built only from capabilities the tree actually has.

### Documentation (corrected)

- `docs/DEPLOYMENT.md`: rewritten for v22 — purged the SQLite-era
  statements (§2 187-test suite, §7 `aletheia.db` backup/restore, §9
  "adapter tooling only — the gate still runs on SQLite",
  `migrations/pg/001–004`); now documents Postgres-as-system-of-record,
  two-pass roles, `db:migrate`, the host-side key service, `pg_dump`
  backup (with the audit D2 `verify-chains` caveat), the `seed-demo`
  no-production-guard warning (D15), and the v22 host checklist.
- `docs/ARCHITECTURE.md`: v22 header note (two execution worlds;
  simulated dependencies).
- `docs/THREAT_MODEL.md`: corrected the v19 addendum's "production
  gate still runs on SQLite" sentence; added a v22 addendum recording
  the audit's T8/T2/T11/T17 weakenings (D1/D2/D5–D8).
- `docs/ASVS_MAPPING.md`: V8 key-service row corrected (cutover DONE
  via ADR 020/021, not "NOT DONE" per ADR 009); retention row corrected
  (drill PASSED run 12, not "pending"); Level 3 anchoring citation
  corrected (ADR 008 / CRYPTOGRAPHY §9, not ADR 009).
- `docs/DECISIONS.md`: v22 status note + supersession annotations on
  ADR 001, ADR 009, ADR 010. ADR text itself is history and was not
  rewritten — it is annotated, not purged.

### Authorization / crypto / persistence (Agent B)

- **D1 (revocation-list stale downgrade) FIXED in code.** v2 manifest
  now carries `revocationListHash` (SHA-256 of the canonical list JSON,
  `src/server/proofspine/export-v2.ts`); both verifiers reject a swapped
  embedded list (`revocation.binding`) and union an external list instead
  of replacing the embedded one (`core/verify-core.js`,
  `verifier/python/aletheia_verify.py`, `verifier/aletheia-verify.mjs`).
  Legacy v21 exports (unbound list) warn and the list is still applied
  after signature verification. Flipped tests in
  `tests/adversarial/crypto-adversarial-v21.test.ts` pass under bun
  (42 pass / 1 skip). **Update 2026-11-28:** the D2 CLI path HAS now
  run (CLI test ok 51, "FIXED-IN-v22, D2"; full suite green on Postgres).
- **D2 (`verify-chains` ignores attestations) FIXED in code.** New pure
  `verifyAuthenticatedChain` (`src/server/events.ts`) requires a valid
  attestation for every non-legacy event; `aletheia verify-chains`
  (`src/server/cli.ts`) uses it and anchors each matter chain's head to
  the latest signed ledger record. CLI path HAS now run (CLI test ok 51).
  Flipped D2 test passes under bun.
- **D4 (TOTP envelope not owner-bound) FIXED in code.**
  `src/server/crypto/envelope.ts` binds envelopes to the owner via AAD
  (`aletheia-secret/v1:totp:<ownerId>`); `src/server/auth/totp-store.ts`
  passes the user id; pre-v22 envelopes keep loading (legacy AAD) and
  report `ownerBound: false` until re-enrollment. Flipped tests pass.
- **D5–D8 FIXED in code.** Step-up on 9 routes (`src/server/routes.ts`);
  login revokes prior sessions (`src/server/auth/users.ts`); OIDC
  requires explicit `email_verified: true` (`src/server/auth/oidc.ts`);
  consent revoke restricted to the recording staff member
  (`src/server/domain/consents.ts`). Auth adversarial suite: 26 pass /
  3 skip (PG-guarded) under bun.
- **Authorization state machine + persistence (new).**
  `src/server/proofspine/authorization.ts` (pure, 11 states, frozen
  transition table, binding validation) and `authorization-pg.ts`
  (persists a `release_authorizations` row in the same SERIALIZABLE
  transaction as the gate evaluation; single-use enforced by
  state-guarded UPDATEs and UNIQUE `evaluation_id` / `execution_id`).
  Migrations `migrations/pg/011_v22_authorization_tenant.sql` and
  `migrations/009_v22_authorization_tenant.sql` (SQLite parity): `tenants`,
  `user_tenants`, `matters.tenant_id`, `release_authorizations` with a
  DB transition-guard trigger and RLS (Postgres, defence-in-depth).
  **Update 2026-11-28:** the PG parts HAVE now run — the full suite
  passed on Postgres (573 pass / 0 fail / 1 skipped; see
  `BUILD_VALIDATION.json`), including the PG authorization, dispatcher,
  and adversarial tests.
- **Tenant binding in the gate.** `core/gate-decision.js` + Python
  verifier check 7 now DENYs on requester/matter tenant mismatch
  (`REQUESTER_TENANT_MISMATCH`); absent tenant fields (legacy
  snapshots) skip the check so old evaluations replay exactly.
- **Production startup gate (new).** `src/server/config.ts`:
  `assertProductionSecurityConfig` fails production startup without a
  Postgres URL, with a file signing backend, with an insecure cookie
  flag, with webhook transport and no secret, with envelope encryption
  and no KEK, or with an OIDC issuer and no client secret.
- **Verifier claim reporting (new).** JS + Python verifiers return
  `verifiedClaims` / `unverifiedClaims` / `warningClaims` (additive).
- **Advisor boundary test (new).**
  `tests/adversarial/advisor-boundary-v22.test.ts` (static; passes
  under bun). The dependency-cruiser rule equivalent was requested
  but not applied (`.dependency-cruiser.cjs` outside Agent B's paths).
- **Dispatcher freshness recheck (new).**
  `src/server/proofspine/dispatcher-pg.ts`: re-checks execution /
  action / policy / revocations immediately before send; on staleness
  HALTs with `DISPATCH_AUTHORIZATION_CHANGED`. Residual TOCTOU window
  (transaction commit → transport send) narrowed, not closed.
  **Update 2026-11-28:** the dispatcher recheck HAS now run on Postgres
  (full suite green; see `BUILD_VALIDATION.json`).
- New tests: `tests/unit/authorization-v22.test.ts`,
  `tests/unit/crypto-v22.test.ts`, `tests/unit/config-v22.test.ts`,
  `tests/adversarial/release-gate-v22.test.ts` (pure part passes under
  bun, 31 pass / 5 skip across the five new files. **Update
  2026-11-28:** the PG parts HAVE now run — the full suite passed on
  Postgres (573/0/1; see `BUILD_VALIDATION.json`).
- Full bun sweep reported by Agent B: 365 pass / 141 skip / 14 fail /
  7 errors — the 14 failures are 9 distinct pre-existing/environmental
  tests (key-service needs `dist/`, 2 integration files compute the
  repo root wrong, percent-encoding 404-vs-400 under bun). No typecheck
  ran anywhere in v22 before validation.

### Frontend / vertical slice (Agent C)

- New public `#/demo` page (`web/src/pages/Demo.tsx`), ARIA tabs with
  keyboard support (`web/src/ui.tsx`), manifest preview in the Evidence
  tab (`web/src/pages/Matter.tsx`), Verify status distinctions
  (`web/src/pages/Verify.tsx`, uses new `report.trust`), keyboard-
  operable findings (`web/src/pages/Action.tsx`), skip-to-content link
  + `main` landmark (`web/src/App.tsx`, `PasswordReset.tsx`), i18n
  keys in en + es (`web/src/i18n.tsx`).
- New `examples/` — `licensing-decision` (primary: README,
  `scenario.json`, synthetic evidence, `tamper-evidence.py`) and
  `public-benefits-review` (secondary). All persons/policies/evidence
  fictional.
- New `tests/e2e/licensing-vertical-slice.e2e.mjs` (happy path, denial
  path, replay, export + in-browser verification, tampered package,
  demo page, audit coverage). **Update 2026-11-28:** licensing slice
  PASSED in the PG-mode harness (see `BUILD_VALIDATION.json`).
- Fixed `tests/e2e/v21-client-admin.e2e.mjs` (D11 root cause: TOTP
  still enabled at section-H sign-in → 401 MFA_REQUIRED; also
  `stepUp()` now takes the post-change password). **Update 2026-11-28:**
  admin e2e green in the PG-mode harness (27 steps, 0 console errors).
- Executed by Agent C: web typecheck exit 0 (bun + tsc in /tmp),
  bun bundle 1.43 MB, i18n parity 2 pass, tamper script exit codes
  verified, e2e string cross-check 54/57. No dev server / browser /
  Playwright run. `app.version` still said v20 at Agent C handoff —
  bumped to v22 by the validator (see below).
- `window.prompt()` retained for consent/approval revocation and
  action cancel (replacing it would break the workflow e2e test) —
  known a11y wart.

### Validation reconciliation (validator, 2026-11-27)

- `licensing` matter category added (`src/server/domain/matters.ts`,
  labels in `web/src/messages.ts` en/es); `seed-demo` now seeds the
  licensing matter (Alexandra Fictional); `examples/licensing-decision`
  updated to use it. Template advisor still has no licensing-specific
  text (generic draft) — open.
- D15 production guard added to `seed-demo` (`src/server/cli.ts`):
  refuses when `NODE_ENV=production` unless
  `ALETHEIA_ALLOW_DEMO_SEED=1`; documented in `.env.example`.
- `app.version` bumped v20 → v22 (`web/src/i18n.tsx`).
- Stale D2 caveat fixed in `docs/DEPLOYMENT.md`, `docs/DATA_MODEL.md`,
  `docs/THREAT_MODEL.md` (verify-chains now checks attestations);
  D1/D2/D4/D5–D8/D15 status updated in `docs/LIMITATIONS.md` and
  `docs/VERIFICATION.md` to fixed-in-v22 with residuals stated.
- `README.md` refreshed to v22 (name, version, verified numbers,
  honest limits).
- See `V21_TO_V22_ENGINEERING_AUDIT.md`, `BUILD_VALIDATION.json`,
  and `RELEASE_ACCEPTANCE_MATRIX.md` (root) for the validator's
  executed evidence, scores, and classification.

### Audit (Agent A)

- New `docs/V21_BASELINE_AUDIT.md` (2026-11-27): 77-capability
  classification (35 verified / 8 implemented-but-unverified / 20
  partial / 1 simulated / 6 planned / 5 defective / 2 correctly
  absent), deficiency register D1–D30, release blockers B1–B8.
  Verdict: NO-GO carried forward. One executed check: Python verifier
  self-test, 15 tests OK (1 skipped).

### Not changed in v22 by this agent

- `src/`, `core/`, `web/`, `verifier/`, `tests/`, `migrations/`,
  `evidence/`: untouched by Agent D. (Concurrent agents are editing
  `src/` and `web/`; see the scope note above.)
- `README.md`: still the v21 README (status header, 536-test numbers,
  "Docker image built" claim). It needs a v22 refresh by the docs
  owner; it was not in this agent's owned paths and was left untouched
  rather than half-updated.
- `LICENSE`: verified MPL-2.0, consistent with `package.json`.
  Unchanged.
- No file was published, pushed, or submitted. No secret or private
  key was added.

## v21.0.0 — 2026-11-24

See `docs/V21_FINAL_REPORT.md` (536 tests pass / 0 fail / 0 skipped on
Postgres; mutation 55/55; server coverage 95.32%/85.45%; client
73.0%/65.8%; Postgres cutover complete; Docker image 38e24bc61497;
deployment test 55/55 via containerd). Verdict: NOT production-ready,
NO-GO. The v21 evidence-matrix headline ("16 DONE /
10 PARTIAL / 41 NOT RUN") is slice-scoped and its full-suite
section cites the 325-test baseline, not the final 536-test run
(audit D12).
