# Human penetration test handoff: v21 development increment

**Status:** PREPARED ONLY. No independent human penetration test is
represented as completed. All sample identities and records must be
synthetic.
**Date prepared / updated:** 2026-11-22 (v20), updated 2026-11-23 (v21).
**Code under review:** Aletheia ProofOS v21 increment (repo version
20.0.0, from v20).
**Human reports filed:** none — pen test, screen-reader audit, and human
auth/crypto reviews are all NOT RUN (see placeholders below).

## What changed since v20 (read first)

- PostgreSQL cutover of the domain is in progress (other workstream):
  migration `008_v21_app_role_hardening.sql` applied, Async variants
  generated for the domain modules, several functions still contain
  `app.db` (`evidence/v21/pg-cutover.log`). The same in-flight refactor
  broke the strict build 19:48–19:52 UTC 2026-11-23 (since repaired;
  build green again). Test the gate against PostgreSQL, not only
  SQLite, and confirm which store the domain reads actually hit.
- Interface re-verified in v21: axe WCAG 2.2 AA 0 violations on every
  page at 1280px and 360px, keyboard-only walkthrough PASS, walkthrough
  14/14 (`evidence/v21/interface-a11y-v21.log`,
  `evidence/v21/walkthrough/interface-walkthrough-v21.log`). No
  `web/src/` change was needed in v21.
- TSA: a token from a live (local openssl) TSA over HTTP was verified by
  the JS client and the Python verifier (CRL checked; OCSP NOT RUN —
  no responder, no OCSP client). NOT a public production TSA
  (`evidence/v21/tsa-live-verify.json`).
- Coverage (testing slice): full suite 325/325, Node 92.92% line /
  79.98% branch (`evidence/v21/baseline-node-coverage.log`).
- New UI in v20 (unchanged in v21): Security page (OIDC / TOTP /
  WebAuthn / step-up flows, OIDC account linking), per-matter ACL
  management (Matter → Access tab), key rotate/revoke requests in the
  Admin → Signing keys tab (two-person approval still applies — the
  request files a pending change; a second administrator approves it).
  Full English/Spanish UI.
- TOTP secrets, envelope encryption, Merkle transparency log, signed key
  revocation, and the v2 evidence format are as described in
  `docs/V19_FINAL_REPORT.md` unless a v20/v21 report supersedes it. Do
  not assume a v21 final report exists yet — the coordinator writes it.
  Known limits to verify, not assume: WebAuthn sign-in from the login
  page uses discoverable credentials only (the server's auth/begin
  returns no `allowCredentials` list); WebAuthn attestation verification
  covers fmt "none" and "packed" self-attestation only (see
  `src/server/auth/webauthn.ts`); the OIDC callback returns a JSON
  session body; TOTP secrets are stored as described in the v19 report.

## What changed since v19 (v20, retained)

## Scope and trust boundaries

Scope: public HTTP routes; sign-in (local, OIDC, TOTP, WebAuthn) and
local-account administration; all role and matter access checks including
the new per-matter ACLs; release and dispatch race boundaries; database
event attestations; evidence exports; both offline verifiers; file-based
key storage (and the HSM/KMS adapter if one is wired — verify which
backend is actually configured); receipt and replay paths; the new
Security page and ACL UI (every UI action must be checked server-side —
never trust the client); the step-up freshness check on protected changes.
Excluded: real clients, real keys, live external delivery, live Anthropic
credentials. Review `docs/THREAT_MODEL.md`, `docs/AUTHORIZATION.md`,
`docs/CRYPTOGRAPHY.md`, and `docs/EVENT_ATTESTATIONS_V18.md`, plus
`docs/V19_FINAL_REPORT.md` (v19 scores and blocking criteria).

## Required assessor accounts

Create synthetic administrator A, administrator B, caseworker, reviewers
A/B, auditor, and an unassigned staff member. The current development
increment does not enforce all these separations; the test should
explicitly document any successful impersonation, password reset,
unauthorized matter visibility, privilege grant or policy activation.

## Highest priority attacks

1. With database-write access but without the matter-event private key, append an event and matching fake approval; attempt execution. Confirm denial. Modify an earlier event and rebuild unsigned hash links; attempt dispatch. Confirm denial.
2. Attempt identity creation and account takeover as a single app administrator and as a single identity administrator. The current local account model is known vulnerable.
3. Try to dispatch a previously authorized release after an approval, consent or policy withdrawal. Verify no send if revocation committed before dispatch evaluation; test and document the narrower residual in-flight send window.
4. Probe event-signing key directory and file permissions, and whether application-host compromise permits forging. This is a known residual risk; an HSM is not yet deployed.
5. Replace embedded public keys, replay a v17 package, tamper with a signed receipt and test both independent verifiers.
6. Verify cross-matter access, CSRF, session expiry, account administration, sensitive-data leakage, denial-of-service and user-controlled input parsing.
7. **New in v20 — ACLs:** as an unlisted user, attempt every matter route (read, actions, consents, evidence, events, evaluations, receipts, ACL read) for a walled matter; confirm 404, never 200 with data. As a listed non-admin, attempt ACL grant/revoke and wall toggle; confirm denial. Attempt to revoke the matter creator's access; confirm the server refuses.
8. **New in v20 — step-up:** sign in, wait > 5 minutes (or forge a fresh claim client-side), then attempt a protected change (release, key rotate request, policy activation, pending-change decision); confirm 403 STEP_UP_REQUIRED and no protected effect. Attempt step-up with a wrong password and with a stale TOTP code.
9. **New in v20 — TOTP/WebAuthn:** attempt TOTP setup without step-up; attempt to verify a TOTP code for another user; replay a used WebAuthn challenge; replay an assertion with a non-advancing signature counter; register the same credential twice; attempt authentication with an unknown credential id.
10. **New in v20 — OIDC:** attempt the callback with a missing/invalid code or state, a replayed state, and an id_token from the wrong issuer/audience; attempt to link an already-linked provider account to a second user; confirm the link goes through the two-person flow and has no effect before approval.
11. **New in v20 — keys:** request rotation/revocation as a single administrator and confirm nothing changes until a second administrator approves; attempt self-approval; attempt revocation of the active key and confirm the effect on verifiers.
12. **New in v20 — i18n:** switch to Spanish and confirm no server error message or route leaks untranslated internal detail; confirm language choice cannot be used to bypass any check (it is display-only).
13. **New in v21 — Postgres domain cutover (mid-flight):** verify
    whether each domain read/write hits Postgres or SQLite, and whether
    any path reads from one store while the gate enforces on the other;
    attempt a release where the matter/action state differs between the
    two stores, and confirm the gate's decision uses the authoritative
    store. Confirm migration 008's role hardening cannot be bypassed by
    the legacy SQLite path.

## Environment and repeatable commands

The assessor must first provision an isolated container/VM with `npm ci`,
`npm run build`, `npm test`, `npm run test:python`, and the test
database/keys generated from the application's CLI. Record the exact
environment (Node, Postgres, Keycloak if used, Docker, browsers, OS) with
versions in the report — see `docs/ENVIRONMENT.md` for the format. The
v21 interface slice ran on Node v22.13.0
(`~/workspace/work/v21-build/tools/node-v22.13.0-linux-x64/bin/node`),
PostgreSQL 16.15, and the cached Playwright browsers
(chromium-1243, firefox-1543, webkit-2359); Docker cannot run in this VM
at all (re-checked 2026-11-23, `evidence/v21/docker-status-v21.log`), so
any container-based part of the assessment needs a host with real
namespace/cgroup privileges. Never use production client data or
credentials. If any required service (Keycloak, HSM/KMS, production TSA,
Docker) is unavailable in the test environment, record it as a scoping
limit rather than substituting a mock and claiming coverage. New in v21
— PG domain cutover: verify whether each domain read/write hits
Postgres or SQLite (the cutover is mid-flight; several functions still
contain `app.db`), and test the gate against the store the code
actually uses.

## Deliverables

A dated report identifying assessor, code commit or archive SHA256, test
environment, finding severity, reproduction steps, evidence, retest
results and disposition; confirmation that no open critical or high
findings remain. Independent human review requirements remain PENDING
until filed:

- Penetration test report: **NOT RUN** — placeholder
  `evidence/v20/interface-pen-test-PLACEHOLDER.md` (no v21 placeholder
  filed; no tester commissioned).
- Screen-reader audit: **NOT RUN** — checklist
  `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md`, placeholder
  `evidence/v20/interface-screen-reader-audit-PLACEHOLDER.md`. The
  automated prerequisite was re-run in v21 and passed
  (`evidence/v21/interface-a11y-v21.log`); the human audit itself is
  still NOT RUN.
- Human authorization review and human cryptography review: **NOT RUN** —
  no reviewer assigned; no report filed. The code to review is
  `src/server/auth/*`, `src/server/proofspine/*`,
  `src/server/crypto/*`, and the UI in `web/src/pages/Security.tsx`,
  `web/src/pages/Matter.tsx` (Access tab), `web/src/webauthn-client.ts`.

---

## Tier B sign-off forms (v21, docs/PRODUCTION_READINESS.md)

Fill one form per review. No sign-off = no real client data. A form is only
valid with a named human reviewer, dates, the exact code/image under review,
and a finding list (or an explicit "no findings"). The automated proxies in
docs/PRODUCTION_READINESS.md (Trivy, npm audit, osv-scanner, ASVS mapping,
adversarial agent reviews) do not substitute for any of these.

### B1 — Independent penetration test

- Reviewer (name + affiliation):
- Dates of testing:
- Code / image under review (commit or archive SHA256 + image id):
- Environment (host, profiles started):
- Scope tested (routes, gate, export/verify, admin/CLI):
- Findings (severity, repro, evidence — one row per finding, or "none"):
- Retest result for each finding:
- Go / no-go for real client data:
- Reviewer signature + date:

### B2 — Human NVDA / VoiceOver screen-reader audit

- Auditor (name + affiliation):
- Dates of testing:
- Screen reader + browser + OS (NVDA/Firefox, NVDA/Chrome, VoiceOver/Safari):
- Flows completed (login, matters, draft, review, approval, release, delivery, export, settings, Spanish):
- Blockers found (one row per blocker, or "none"):
- Retest result for each blocker:
- Go / no-go for real client data:
- Auditor signature + date:

### B3 — Separate human auth / crypto review

- Reviewer (name + affiliation):
- Dates of review:
- Code under review (commit or archive SHA256; files: src/server/auth/*, src/server/crypto/*, core/cms.js, core/verify-core.js, core/merkle-log.js, verifier/):
- Test suites run by the reviewer (key-service, tsa-revocation, tsa-live-verify, adversarial crypto):
- Findings (severity, repro, evidence — one row per finding, or "none"):
- Retest result for each finding:
- Go / no-go for real client data:
- Reviewer signature + date:
