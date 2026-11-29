# Automated checks run by an agent — 2026-11-29 (Aletheia ProofOS Commons v22)

**This document records automated work only. It is NOT a human gate
closure. Gates B1 (penetration test), B2 (screen-reader audit) and B3
(auth/crypto review) all remain PENDING — HUMAN** (see
`docs/human-gates/README.md`). Nothing here was performed or signed by
a human tester, auditor or reviewer, and no result below may be cited
as a human review.

**Build under test:** `aletheia-proofos-commons` v22.0.0 source tree
(repository `main`, head `b3be831b` at the time of the run).
**Verdict unchanged:** NOT production-ready, NO-GO — Classification C,
weighted score 8.39. These checks change neither.

## 1. Local demo run (host route — preparation for B1 and for hosting)

The demo was brought up locally exactly as `docs/DEMO_DEPLOYMENT.md`
§0 describes for the host route (Node + PostgreSQL, no containers),
in a scoped build directory, and verified end to end:

| Step | Result (2026-11-29) |
|---|---|
| `npm run build` (Node v24.22.1) | exit 0 |
| PostgreSQL 16, fresh database; `migrations/pg/roles.sql` two passes as superuser | exit 0 |
| `npm run db:migrate` (as `aletheia_migrator`) | 11 migrations applied (`schema_migrations` count = 11) |
| `aletheia init --admin-email admin@example.invalid` | exit 0; signing key `ed25519:cde04b26a1b30a924274ddb18c2b932c` created; default policy installed |
| `aletheia seed-demo` (with `ALETHEIA_DEMO_PASSWORD` set) | exit 0; 4 demo users (`caseworker@`, `reviewer1@`, `reviewer2@`, `auditor@demo.invalid`); 3 synthetic matters: `M-2026-072562`, `M-2026-428010`, `M-2026-879465` |
| `aletheia serve` on `127.0.0.1:8080` | `GET /api/health` → 200 `{"status":"ok","version":"17.0.0","database":"ok","signing":"ok","policy":"ok"}` |
| Login as `caseworker@demo.invalid` | 200, session cookie issued, `csrfToken` returned |
| `GET /api/matters` (authenticated) | 200; the 3 seeded matters, every one `isSynthetic: true` |
| `GET /assets/app.js` | 200, **455,606 bytes** on this build. This supersedes both earlier figures (452,027 bytes, 2026-11-27 image build; 979,815 bytes, 2026-11-28 local build): the bundle size is build-dependent and must be re-measured per build, as §0/§4 of the deployment guide already warn. |

This closes the open item from the 2026-11-28 verification (the
login + matters check that was lost before it ran): the login and
matters path is now verified on the host route against the current
tree. It does **not** close the `docker compose up` item — see §6.

## 2. B1 (penetration test) — automatable portions executed

The human penetration test has **not** run. The following automated
portions were executed against the locally running demo of §1:

- **Dependency scanning:** `npm audit` against the committed
  lockfile — **0 vulnerabilities** (info 0, low 0, moderate 0,
  high 0, critical 0).
- **HTTP security probes (manual, scripted with curl):**
  - `GET /` → 200 with `Content-Security-Policy: default-src 'self';
    script-src 'self'; style-src 'self'; img-src 'self' data:;
    connect-src 'self'; font-src 'self'; object-src 'none';
    base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
    `Referrer-Policy: no-referrer`. The strict CSP also blocked an
    attempt to inject an inline script into the page during the §3
    accessibility scan — the scanner had to be delivered as a
    same-origin script instead.
  - `GET /api/matters` without a session → **401**.
  - `GET /api/admin/users` without a session → **401**.
  - `POST /api/auth/login` with a wrong password → **401**.
  - `POST /api/matters` with a valid session cookie but **no CSRF
    token** → **401** (rejected; no matter created).
- **Security test suite** (`npm run test:security` — adversarial
  suites plus integration security, fail-closed, acceptance-attacks,
  evidence-tamper and v19 fault-injection files):
  - Run A, without `ALETHEIA_TEST_POSTGRES_URL`: the Postgres-gated
    tests could not attach the release gate and failed/skipped with
    `POSTGRES_GATE_UNAVAILABLE` — the application refused protected
    execution without the gate (fail-closed), but this run is **not**
    a pass and is recorded only as an environment-configuration
    result.
  - Run B, with `ALETHEIA_TEST_POSTGRES_URL` and
    `ALETHEIA_TEST_POSTGRES_APP_URL` set as CI sets them, against a
    disposable `aletheia_test` database: **169 tests, 166 pass,
    0 fail, 0 skipped** at the point the validation environment
    restarted mid-run, during the final file
    (`v19-fault-injection`), leaving 3 tests unaccounted. This is
    **not** a complete green run and must not be cited as one; every
    test that completed passed. A clean re-run of the interrupted
    file is owed when the environment is stable.
  - Completion of Run B, later the same day (2026-11-29): after the
    environment was restored, the interrupted file was re-run in
    full on its own against a freshly prepared `aletheia_test`
    database — `v19-fault-injection`: **6 tests, 6 pass, 0 fail,
    exit 0**. Combined with Run B: every security-suite test that
    was executed to completion in this round passed. No single
    invocation of the entire suite ran to completion in this
    environment (Run B was cut short by the restart), and the round
    should be cited as exactly that — not as one green suite run.
    The demo of §1 was also re-verified after the restart on a
    fresh database: `init` (new signing key), `seed-demo` (4 users,
    3 new synthetic matters), health 200, login 200, matters 200
    with all 3 `isSynthetic: true`.
- **OWASP ZAP: NOT RUN in this round.** The validation environment
  has no Java runtime and no ZAP binary, and external downloads are
  refused from it, so ZAP could not be executed here. The existing
  baseline stands as prior evidence only: 2026-11-27, against the
  Podman-served app — 0 fail, 1 informational warn, 61 pass
  (item A18). A ZAP scan against a hosted demo remains pending the
  hosting step in §6.

**B1 remains PENDING — HUMAN.** The 17 priority attacks in the brief
still require a human tester against a running deployment, a dated
report, and the B1 sign-off form.

## 3. B2 (screen-reader audit) — automatable portion executed

The human screen-reader audit has **not** run. The automated
prerequisite — an axe-core scan of the demo screens — was executed:

- **Tooling:** axe-core 4.10.3 via playwright-core 1.49.1,
  Chromium 1243, driving the locally running demo of §1, signed in
  through the UI as `caseworker@demo.invalid`.
- **Result: 0 axe violation rules on every screen scanned.**

| Screen | Violation rules | Axe passes | Incomplete (manual-review) items |
|---|---|---|---|
| Login | 0 | 35 | 0 |
| `#/demo` (public) | 0 | 32 | 0 |
| `#/matters` | 0 | 36 | 0 |
| Matter detail | 0 | 37 | 0 |
| `#/verify` | 0 | 39 | 0 |
| `#/security` | 0 | 38 | 0 |
| `#/admin` | 0 | 32 | 2 |
| `#/audit` | 0 | 32 | 2 |
| `#/policy` | 0 | 39 | 0 |
| `#/specs` | 0 | 37 | 0 |
| `#/account` | 0 | 37 | 0 |
| `#/reset-password` | 0 | 32 | 0 |

Axe checks only the automatable subset of WCAG; "incomplete" items
are checks axe cannot decide and a human must review. **B2 remains
PENDING — HUMAN:** the NVDA/VoiceOver + keyboard-only pass over the
flows in the checklist, by a human auditor, is still required in
full. Axe 0-violations is a prerequisite, not a substitute — exactly
as the gate pack states.

## 4. B3 (auth/crypto review) — agent self-review executed

A documented, item-by-item **agent self-review** of the cryptography
against `docs/CRYPTOGRAPHY.md` and the B3 brief's Q1–Q18 was executed
and is filed alongside this document:
[`crypto-self-review-agent-2026-11-29.md`](crypto-self-review-agent-2026-11-29.md).

Summary of its findings (all labelled agent self-review findings;
the human verdicts remain the reviewer's to give):

- **SUPPORTED 12 / DISCREPANCY 5 / NOT VERIFIED 1** across Q1–Q18.
- The brief §5.2 independent-verification demo was executed for real:
  both verifiers accept the valid fixture package with identical
  claim sets (14 verified claims, warnings `[revocation, synthetic,
  timestamp]`, as documented) and both reject the tampered package
  with identical unverified sets; the Python self-test ran 15 tests,
  OK (skipped=1 — the OpenSSL-agreement test, "cryptography package
  not available").
- Most significant discrepancy (Medium): the Python verifier's
  `check_crl_revocation()` reports `checked: True` without verifying
  the CRL signature, although its docstring promises verification;
  the TypeScript path does verify. The function is not called by the
  Python offline package-verification path, which bounds the impact,
  but the mismatch is referred to the human reviewer as the
  self-review's D-A finding, with four further documentation/code
  discrepancies (D-B…D-E) and two informational notes (D-F, D-G) —
  including the Cloud KMS wording: the adapter **is** implemented
  (`CloudKmsSigner`) and exercised only against the test-only mock,
  never a real KMS, which two documents misstate as "not built".
  No code was changed in this round; remediation of D-A is a
  decision for the human reviewer and the maintainers.
- Q4 (`verify-chains` live CLI execution) was **not** executed by
  the self-review and is recorded NOT VERIFIED there, per the
  brief's own rule.

**B3 remains PENDING — HUMAN.** The self-review prepares evidence;
it does not answer Q1–Q18 with reviewer verdicts and carries no
sign-off.

## 5. What was deliberately not done

- No human was presented as having tested, audited or reviewed
  anything. No sign-off form (B1/B2/B3) has been filled in.
- No test was weakened, skipped or deleted to obtain any result
  above; Run A of the security suite is reported as the
  environment-configuration result it is, and Run B as interrupted.
- No real client data was used anywhere; the demo holds only the
  seeded synthetic records.

## 6. Still blocked, and on what

1. **`docker compose up` on a real host — not run.** The validation
   environment cannot run containers (kernel-blocked, recorded in
   `START_HERE.md`), and no hosting account exists: no Hetzner (or
   other) account, API token or saved login is on record, and
   creating one requires the user (account creation + payment,
   ~€4.50/mo for the recommended Hetzner CX22). **User action
   needed:** create the Hetzner account (or provide an API token /
   choose another host). Everything preparatory is done and locally
   verified as far as the host route allows: compose overlay,
   27-marker env template, Caddyfile example, key-service launcher,
   and the §3 procedure in `docs/DEMO_DEPLOYMENT.md`.
2. **Public demo URL — not live**, for the same reason. Once a host
   exists: run §3 of the deployment guide on it, put the demo
   behind the TLS proxy, verify the URL from an independent
   logged-out fetch, and only then link it from the README and the
   landing site. No demo link has been added anywhere, because no
   URL exists to link to.
3. **Human gates B1/B2/B3** — pending named humans, as above.
4. **Security-suite re-run** — ~~the interrupted fault-injection
   file is owed a clean run (Run B, §2)~~ **Closed later on
   2026-11-29:** the file was re-run in full, 6/6 pass, exit 0
   (see the Run B completion note in §2). A single uninterrupted
   invocation of the whole suite in this environment remains
   unachieved, for the environmental reason recorded there.
5. **ZAP against a hosted demo** — pending item 1; ZAP also needs a
   Java-capable environment to run in.
