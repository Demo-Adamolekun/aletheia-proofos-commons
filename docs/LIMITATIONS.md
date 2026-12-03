# Limitations — Aletheia ProofOS Commons v22

Read this before deploying, demonstrating, or citing this project.
Every item below is a boundary that is true today. Nothing here is a
plan disguised as a fact; planned work is labelled as planned and lives
in `docs/ROADMAP.md`.

## 1. The headline limitation

**NOT production-ready. NO-GO.** The v21 verdict carries forward
unchanged into v22 (see `docs/VERIFICATION.md` for the gate table).
Safe only for pilot / synthetic data, in the configuration actually
tested (single container, local auth + TOTP, Postgres gate, host key
service, file transport). No real client data until Tier A is green
and Tier B human sign-off exists (independent pen test, human
screen-reader audit, separate human auth/crypto review).

## 2. Fixed in v22 (audit D1/D2/D4 — tests flipped to expect rejection)

Fixed in code in v22; the flipped adversarial tests pass under bun
(pure paths). **Update 2026-11-27 (validator): the PG/CLI execution
paths for these fixes HAVE now run** — the full node suite on Postgres
is 574 tests, 573 pass / 0 fail / 1 skipped (the skipped roles test
passed 3/3 on a separate run), and the CLI test exercises seed-demo,
verify-chains (D2), key rotation, revocation, and backup
(`BUILD_VALIDATION.json`).

| # | Defect | Severity | v22 status |
|---|---|---|---|
| D1 | **Revocation-list stale downgrade.** The v2 manifest now commits to its embedded list via `revocationListHash`; both verifiers reject a swapped list (`revocation.binding`) and union an external list instead of replacing the embedded one | HIGH | FIXED in code; residual: v21-era exports carry an unbound list (verifiers warn, list still applied after signature verification — re-export binds them) |
| D2 | **`verify-chains` ignored attestations.** It now requires a valid attestation for every non-legacy event and anchors chain heads to signed ledger records (`src/server/events.ts`, `src/server/cli.ts`) | HIGH | FIXED in code; **CLI path now executed** (CLI test ok 51, "FIXED-IN-v22, D2") and the independent verification demo passes under both verifiers (`docs/VERIFICATION_DEMO.md`) |
| D4 | **TOTP envelope not bound to owner.** Envelopes are now owner-bound via AAD (`aletheia-secret/v1:totp:<ownerId>`); a copied envelope no longer decrypts under another user | MED | FIXED in code; residual: pre-v22 envelopes stay unbound until re-enrollment (`ownerBound: false`) |

## 3. Fixed in v22 (audit D5–D8)

- Step-up authentication (< 5 min, server-enforced) is now **required**
  on finalize, ACL grant/revoke, retention/legal-hold changes, and
  TOTP verify/disable.
- **Login now revokes prior sessions** (in the same transaction as the
  new session insert).
- An OIDC token that **omits `email_verified` entirely** is now rejected
  (`OIDC_EMAIL_UNVERIFIED`); only an explicit `true` verifies the email.
- **Consent revoke now has an authorship check:** only the staff member
  who recorded the consent may revoke it.
- Pure-path tests for all four pass under bun; **the PG-guarded D5
  finalize test has now run** — it is part of the full node suite on
  Postgres (574 tests, 573 pass / 0 fail / 1 skipped;
  `BUILD_VALIDATION.json`), which is green.
- Auditor job metadata lists walled matters' `matter_id`/timing
  (reported in the v21 final report; route-level filtering not
  verified — audit D21).

## 4. Deployment gaps (the weakest verified link)

- **`docker compose up` has never run.** Not in v21 (libnetwork
  `setns(2)` blocked) and not in v22 (Docker is kernel-blocked in this
  VM; see below). *(Correction 2026-12-01, v23 Phase 8 / F15: the base
  compose stack does run in the CI Docker job — with a generated
  override. A new CI job, `compose-unmodified`, is prepared to run the
  shipped `docker-compose.yml` with no override (delivered by the
  web-UI route with the Phase 8 workflow files, since the GitHub App
  cannot write workflow files); its first run is a CI result, not a
  local one. `docker compose up` on a normal operator host remains
  unrun.)* The compose file validates (`docker compose config`
  rc=0 in v21) and the v21 deployment test passed 55/55 via containerd
  — neither proves compose-managed networking. The v22 image was built
  and run by hand via Podman instead (see next bullet), which proves
  the Dockerfile and the image, not compose.
- **The main `Dockerfile` has now been built — via Podman, not Docker.**
  `docker build` is kernel-blocked in the validation environment (4 attempts, all denied:
  iptables NAT, overlay mount, "network bridge not found", runc
  `setns: operation not permitted`). The same Dockerfile built
  successfully under Podman 4.9.3 (crun + vfs + cgroupfs + host
  network): image `aletheia-proofos-commons:22.0.0`, ID
  `9eda739d80b88a880e9df03ab9938d7c22337e063117578e8dc43327311dc402`,
  246 MB, all 21 build steps completed; the image was started, health /
  smoke checks passed, and a ZAP baseline ran against it
  (see `docs/VERIFICATION.md` §4). Caveat: Podman builds OCI format, so the Dockerfile
  `HEALTHCHECK` is dropped from this image (a `docker build` would
  preserve it); the app still exposes `/api/health`. `docker build`
  and `docker compose up` themselves still need a normal host.
- **Trivy: 49 CRITICAL/HIGH on the built v22 image** (1 CRITICAL zlib
  CVE-2023-45853 with no bookworm fix; 34 Debian HIGH with no bookworm
  fix; 4 Debian HIGH fixable via libpam 1.5.2-6+deb12u3; 10 Node HIGH in
  the base image's bundled npm, not app-reachable). Freshly scanned
  2026-11-27 with Trivy 0.76.2 (SHA-verified): `trivy fs` 0
  vulnerabilities in the lockfile, base image 49, built image 49 — the
  app layer adds zero findings. The v21 count was 48; the one new
  finding is CVE-2026-124851 (libzstd1, HIGH, no fixed version). No
  candidate base improves this (newer bookworm digest: identical 49;
  trixie: 61; node 24: 45 but a runtime-major change). See
  `docs/TRIVY_EXCEPTIONS.md` for the per-finding exceptions and close
  conditions. CI fails on any unresolved CRITICAL/HIGH — expect it to
  fail until the base image is updated or the exceptions are formally
  accepted.
- **GitHub CI has run twice and failed; no green run yet.** The repo is
  public at `github.com/Demo-Adamolekun/aletheia-proofos-commons`
  (main branch); runs #1 and #6 both failed. The v22 workflow was
  validated by reading only before the first run; fixes for the run #6
  failures are in progress.
- **Systemd unit and Caddy example: validated by lint/YAML parse
  only — never run.**
- **No in-app Postgres backup path.** `aletheia backup` fails closed
  with `pg_dump` instructions by design; backup depends entirely on
  operator runbooks (which exist and were exercised in drills).
- **20-repeat suite run: CLOSED 2026-11-28 (A11 done).** 20 clean data
  points (573 pass / 0 fail each; runs 4, 5, 6, 16, 18, 19 needed
  clean re-runs after invalid runs were root-caused — see
  `BUILD_VALIDATION.json`). Raw logs are not in this repo. **ZAP baseline:
  RAN 2026-11-27** against the running Podman-built v22 image: 0
  FAIL-NEW, 1 informational WARN (rule 10109 "Modern Web Application",
  an SPA-coverage note, not a vulnerability), 61 PASS, 6 URLs crawled —
  unauthenticated baseline only; React SPA routes and authenticated
  flows were not crawled
  (see `docs/VERIFICATION.md`). Soak test and Alertmanager paging: NOT RUN.
- **Rate limiting is per-process only.** No distributed limiter;
  multi-instance deployments do not share failure counts. No
  per-IP rate limiting; put a reverse proxy with rate limits in front.

## 5. Coverage and interface gaps

- **Client coverage 75.0% branch (973/1297) vs the 80% target**
  (server/shared passes both tools). 65 more covered branch paths
  needed. (The 73.0% line / 65.8% branch figures are the v21
  measurement; the v22 line % is not quotable from the 7-input
  converter merge.) Worst web files: `Audit.tsx` (~37.5% line),
  `Matter.tsx` (53.4% line, up from 21.7%).
- **Admin e2e green in the PG-mode harness, not in a browser.** `tests/e2e/v21-client-admin.e2e.mjs`
  runs 27 steps green with 0 console errors (six latent failures
  root-caused and fixed — see `BUILD_VALIDATION.json`); the licensing
  slice also passed. Playwright multibrowser e2e is still NOT RUN
  (no browsers). The 14/14 walkthrough does not cover this path.
- **Multibrowser not re-proven in v21.** Chromium/Firefox/WebKit
  14/14 is v20 evidence. The WebKit CSP console gate flaked once in
  v20 (2 clean re-runs); root cause undetermined.
- **i18n is shell-deep.** English/Spanish shell, sign-in, password
  flows, matters list; deep workflow pages still render English.
- **Human screen-reader audit: NOT RUN** (Tier B). Axe 50 runs, 0
  violations, does not prove a screen-reader user can complete the
  workflow.

## 6. Crypto and verification boundaries

- **No production TSA token ever fetched.** Live TSA verification
  (16/16) used a local openssl TSA with TEST ONLY PKI. Production TSA:
  NOT RUN. **OCSP: not implemented** (responder URLs reported with an
  out-of-band `openssl ocsp` command only). CRL checking is opt-in.
- **Cloud KMS: NOT BUILT.** The adapter exists with a test-only mock
  KMS server; no real KMS was ever used.
- **External anchoring of the Merkle log: NOT DONE.** The live TSA
  timestamps a tree head locally only. No formal verification of
  critical flows.
- **Envelope encryption is defence-in-depth only.** The plaintext
  `contents` row is still written, so it adds no at-rest protection
  for a database copy; off by default; envelope-only payloads fail
  closed in the dev snapshot path.
- **Post-purge full export does not verify by design.** Verifiers
  have no "purged" state (ADR 014). Pre-purge packages verify.
- **Gate attestations are signed inside the SERIALIZABLE gate
  transaction** (ADR 020 residual). The key-service signer cache
  survives rotation until restart. The release-signature keystore is
  still file-based and outside the production guard.
- **A verifier cannot establish that recorded statements are
  factually true**, or that every consequential event was captured.
  "Immutable" means append-only DB records, not proof against the DB
  operator — a compromised host can still sign new false records.
  Verification requires out-of-band trusted-keys distribution;
  `/api/keys/trusted` is a convenience, not a trust anchor.

## 7. What is simulated, not live (audit §8.1)

Four external dependencies were proven only against test doubles in
v21 and must be proven live (or downgraded) in v22:

| Dependency | Test double used in v21 | Live proof |
|---|---|---|
| Keycloak / OIDC | Local mock issuer | v20: real Keycloak 26.4.7 login 25/25 — **not re-run in v21** |
| Cloud KMS | Mock KMS server over real HTTP | None — adapter not built |
| Anthropic advisor | Local HTTP stub returning the documented Messages API shape | None — live API never called; sends client name + matter facts when enabled |
| Production TSA | Local openssl test PKI | None — no production token fetched |

The key service is the counterexample: proven live against a real
SoftHSM2 token (9/9 + 5/5) and in the deployment test.

## 8. Test / production divergence (audit D28)

- **5 tests deliberately left in SQLite mode**; most of the
  auth-adversarial suite runs in SQLite mode (only the 3
  protected-action tests run in Postgres mode); the e2e harness builds
  a SQLite `Database` directly. A green SQLite-mode result does not
  prove the Postgres production path for those tests.
- The dev-only `snapshot.ts` is plaintext-only; the production paths
  are the `-pg` modules.
- OIDC, password-reset, Mailpit/TLS-SMTP, knip/depcruise, and the
  deterministic double build are **v19/v20 evidence, not re-verified
  in v21** (audit B8). They are carried as "implemented but
  unverified", not as v21 proof.

## 9. Operational footguns

- **`seed-demo` production guard (audit D15) — FIXED in v22.** It now
  refuses to run when `NODE_ENV=production` unless
  `ALETHEIA_ALLOW_DEMO_SEED=1` is set (disposable demo deployments
  only). It still creates users with printed passwords
  (`passwordChangeRequired: false`). Never run it against production data.
- **TOTP secrets stored unencrypted at rest when no KEK is
  configured** (legacy plaintext rows persist even with a KEK).
- **No retention delete/purge path in the UI beyond the drill** —
  purge exists as a domain path (crypto-shredding since v23 Phase 6:
  per-matter key destruction plus a signed, anchored purge event;
  ADR 048); there is no matter-deletion path in the UI.
- **Evidence provenance wrinkles (audit D30):** v21 evidence log
  headers still read `aletheia-proofos@20.0.0` (the version bump
  landed after the final runs) and `gate-invariant-pg.json` carries a
  stale v20 parenthetical. Neither changes the results, but both weaken
  provenance — record the package version *before* the final runs in
  v22.
- **Knip dead-code state unknown in v21:** the v20 triage flagged 26
  truly-dead exports; no knip/depcruise evidence exists under
  `evidence/v21/`. CI now runs both lints on every push.

## 10. What this project does NOT claim

- No zero-knowledge proofs, blockchain, formal verification, or
  "trustless" operation — correctly absent, enforced by an
  architecture test. Do not add such claims.
- No independent penetration test, human screen-reader audit, or
  separate human auth/crypto review. This has not been independently reviewed.
- No claim that the advisor (template or AI) is authoritative. Its
  output is `advisoryOnly`; the gate decides only from DB records.
- The v21 evidence-matrix headline ("16 DONE / 10 PARTIAL /
  41 NOT RUN") understates v21 (slice-scoped; full-suite section cites
  the 325-test baseline, not the final 536-test run). The v22 baseline is the audit plus the final-run evidence
  files.
