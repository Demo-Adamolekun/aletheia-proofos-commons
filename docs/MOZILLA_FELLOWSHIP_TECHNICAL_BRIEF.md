# Mozilla Fellowship — Technical Brief: Aletheia ProofOS Commons v22

**Release name:** Aletheia ProofOS Commons v22.
**License:** MPL-2.0. **Status:** development build, NOT
production-ready (not approved for real use — see `docs/VERIFICATION.md`).
**Fellowship LOI due:** December 17, 2026.

This brief covers the ten required points, using only capabilities the
tree actually has. Every number cites its evidence file; every gap is
stated, not smoothed over. The companion short brief is
`docs/FELLOWSHIP_BRIEF.md`; the 12-month plan is `docs/ROADMAP.md`.

## 1. The accountability problem

Legal-aid organisations use AI assistance to draft, advise, and
prepare documents whose release has real consequences for vulnerable
clients: a wrong notice, a misdirected filing, a disclosure that
should never have left the office. When that happens today, nobody can
later show — to the client, to a court, to an auditor, to an outsider
with no access to the system — what was decided, by whom, on what
evidence, under what policy, and under what authority. The decision was
an interaction between a person, a model, and a screen; it left no
record that can be checked independently of the system that made it.

Existing answers fail in opposite directions. A purely procedural
checklist ("two people signed off") is not checkable after the fact:
signatures can be asserted, backdated, or reconstructed. A purely
cryptographic answer ("everything is signed") proves that *someone
with the key* signed *something*, not that the right person approved
the right version of the right document under the right policy before
a deadline. And an AI-safety answer ("the model was aligned") is about
the model, not about the institutional act of release.

The accountability problem, precisely, is: **how does an institution
prove, to a party who does not trust the institution's server, that a
specific release was authorized by the right people, under the right
policy, on the recorded inputs — and that no release happened without
that authorization?** Aletheia ProofOS answers by making the release
itself the accountable object: a deterministic gate, signed evidence,
and offline verification.

## 2. The intellectual contribution

Three contributions, each separable from the others:

1. **The Proof Spine as an architectural pattern.** Authorization is
   separated from advice by construction, not by policy: the advisory
   layer writes immutable `advisoryOnly` recommendations; the release
   gate decides only from database records, re-read inside a
   SERIALIZABLE transaction at execution time; a single execution
   function is the only path to `executions`/`outbox` rows, enforced
   by DB triggers and architecture tests. The pattern generalises
   beyond legal aid to any domain where an AI suggests and an
   institution acts — the "brain" can be swapped (template, Claude,
   any future model) without touching the authority boundary.
2. **Evidence format v2 as a verifiable record.** Five signed record
   types (ReleaseGateEvaluation, ExportReceipt, ReplayVerification,
   MatterLedgerRecord, VerificationManifest) plus a signed Merkle
   transparency log (RFC 9162-style, inclusion/consistency proofs)
   and detached Ed25519 attestations on every hash-chained event.
   Two independent verifiers (JavaScript and Python) agree on a
   100-vector conformance corpus (50 positive / 50 negative), so
   verification does not depend on trusting the server's code.
3. **An honest verification methodology for a public reference
   implementation.** The project publishes its gate (Tier A
   AI-verifiable + Tier B human sign-off), its evidence matrix, its
   characterisation tests for known defects (which assert the
   vulnerable outcome until fixed), and its audit trail — including
   the fact that the verdict is currently not ready — not approved for real use. The methodology is
   part of the contribution: a reference implementation whose
   verification story is itself inspectable.

## 3. Advisory vs authority

**Governing principle: "Brain may improve; Proof Spine must
authorize."**

- The **Brain** (advisory intelligence: the template advisor by
  default, the Anthropic advisor only if opted in) suggests actions
  and drafts. Its output is an immutable, `advisoryOnly`
  recommendation. It has no import path to the Proof Spine's
  execution functions, and the frontend makes no authorization
  decisions.
- The **Proof Spine** (authorization and verification: release gate,
  protected execution, dispatch, signed evidence, export, replay,
  ledger) alone authorizes. The gate is a pure function
  (`core/gate-decision.js`) of a snapshot built from stored records;
  the decision, its reasons, and its exact inputs are recorded in a
  signed `ReleaseGateEvaluation` on every attempt, PERMIT or DENY.
- The client cannot assert authorization: strict body schemas reject
  client-asserted approval fields with their own error code, and the
  gate preview endpoint records nothing and authorizes nothing.
- Two-person approval governs account/role/policy/key changes; the
  administrator role cannot approve or review and cannot be combined
  with roles that can.

This is enforced, not asserted: `tests/integration/architecture.test.ts`
forbids other `executions`/`outbox` inserts, routes call domain only
via `*Async`, and the adversarial suites probe the boundary — under bun
in v22: crypto 42 pass / 1 skip, auth 26 pass / 3 skip
(`BUILD_VALIDATION.json`); the full node suite on Postgres (574 tests,
573 pass / 0 fail / 1 skipped, plus the skipped roles test 3/3 on
re-run) is green, including the D5–D8 step-up / session-revocation /
OIDC / consent-revoke tests.

## 4. Current implementation

**Stack:** Node.js ≥ 22.13 HTTP server (no third-party server
dependencies — `node:http`, `pg` driver, `node:crypto`,
`node:test`); React 19 web client; PostgreSQL 16 system of record;
offline verifiers in JavaScript and Python (stdlib only).

**Verified in v22 (executed 2026-11-27 — evidence in
`BUILD_VALIDATION.json` and `docs/VERIFICATION_DEMO.md`):**

| Area | Result |
|---|---|
| Full suite (Postgres) | **574 tests, 573 pass / 0 fail / 1 skipped** (the skipped roles test passed 3/3 on a separate run — effectively 574/574) |
| Typecheck + build + lint | Server `tsc` exit 0, web `tsc` exit 0, `npm run build` exit 0; `lint:security` exit 0 (99 files); `lint:boundaries` exit 0 (0 errors, 11 warnings) |
| Independent verification demo | Valid v2 package verifies exit 0 under **both** JS and Python verifiers (14 verified / 0 unverified claims, identical); tampered copy (PERMIT→DENY) fails exit 1 under both (identical unverified sets) |
| Auth/crypto defects D1/D2/D4–D8 | **Fixed in code and executed on Postgres** — revocation-list binding, `verify-chains` attestations, TOTP owner binding, step-up on finalize/ACL/retention/legal-hold/TOTP, login revokes prior sessions, OIDC `email_verified` rejection, consent-revoke authorship |
| Container image | Main `Dockerfile` built via **Podman** (Docker is kernel-blocked in the validation environment): `aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, 246 MB, all 21 build steps; health/smoke passed against the running image |
| Trivy | Fresh scan of the built image (Trivy 0.76.2, SHA-verified): **49 CRITICAL/HIGH** (1 CRITICAL + 48 HIGH; app layer adds zero); `trivy fs` 0 vulnerabilities — see `docs/TRIVY_EXCEPTIONS.md` |
| ZAP baseline | Ran against the running image: **0 FAIL-NEW, 1 informational WARN, 61 PASS**, 6 URLs crawled (unauthenticated baseline only) |
| npm audit (prod) | **0 vulnerabilities** |

**Verified in v22 (executed 2026-11-27/28 — evidence in `BUILD_VALIDATION.json`):**
| Mutation | **55/55 killed (100%)** — re-run in v22 (~29.5 min) |
| Server coverage | Node **95.15% line / 85.11% branch**; c8 95.4% / 83.6% (targets 90%/80% met) — re-run in v22 |
| Client coverage | **75.0% branch (973/1297)** (target 80% NOT met — 65 branches short) — re-measured in v22; line % not quotable from the 7-input converter merge |

**Carried forward from v21 (v21 evidence only, not re-run in v22):**

| Area | Result |
|---|---|
| Full suite (Postgres, v21 final tree) | **536 pass / 0 fail / 0 skipped** (`evidence/v21/full-suite-final-pg.log`) |
| Full suite (Postgres, v21 final tree) | **536 pass / 0 fail / 0 skipped** (`evidence/v21/full-suite-final-pg.log` — held back from the public repo; see the evidence note in `README.md`) |
| Gate invariant | **11,877 ops / 0 violations** (Postgres gate) |
| Migration | **41 tables hash-verified** + idempotent re-run + dry-run |
| Live TSA | **16/16** (JS + Python + `openssl ts -verify`, CRL OK, revoked-leaf control rejected) — local openssl TSA, TEST ONLY PKI |
| Key service | **5/5** on real SoftHSM2 + SoftHSM 9/9; v21 deployment test **55/55** via containerd (image 38e24bc61497, 240 MB) |
| Accessibility | Axe **50 runs, 0 violations**; walkthrough **14/14** |
| Ops drills | PITR restore, failover (0 gate decisions lost), SKIP LOCKED leases (0 double-claims), observability, retention/crypto-shredding — all PASSED |
| npm audit / osv-scanner (v21) | **0 vulnerabilities** in 156 packages |

**What the implementation is not:** there is no SQLite runtime path
(Postgres-only since the v21 cutover; the remaining `SqliteStore` is
test-only), no cloud KMS (adapter exists, mock only), no production
TSA token, no OCSP, no distributed rate limiting, and no formal
verification. See §8.

## 5. Verification architecture

Verification is a property of the evidence, not of the server:

1. **At release time:** the gate evaluates inside a SERIALIZABLE
   transaction, re-reading the action, approvals, consents, redaction
   reviews, policy version, and revocations; the decision and its
   inputs are signed and stored. Dispatch re-checks the gate
   (pre-send), and delivery produces a signed `ExportReceipt` bound
   to both evaluations.
2. **After the fact:** an auditor replays any evaluation
   (`ReplayVerification`) to prove the recorded decision follows
   deterministically from its recorded inputs. A matter close seals
   its chain in a signed `MatterLedgerRecord`.
3. **Offline, by outsiders:** an evidence package (format v2) contains
   a signed manifest of every item's hash plus the chain head. The
   JavaScript verifier (`verifier/aletheia-verify.mjs`, downloadable
   as a single file) and the independent Python verifier
   (`verifier/python/`) check signatures, chains, Merkle proofs, and
   the manifest — with no server, no network, and no trust in the
   institution's host. Trusted keys are distributed out-of-band
   (`aletheia keys export-trusted`); the server's `/api/keys/trusted`
   endpoint is a convenience, not a trust anchor.
4. **Fail-closed throughout:** no gate attached → protected actions
   return 503 `POSTGRES_GATE_UNAVAILABLE`; no active key → fail
   closed; revoked key → every signature fails; tampered package →
   both verifiers reject (18 tamper variants tested).

**Former verification defects — fixed in v22, not open:** the manifest
now commits to its revocation list (`revocationListHash`; both
verifiers reject a swapped list) and `aletheia verify-chains` now
requires a valid attestation for every non-legacy event with ledger
anchoring (D1/D2); TOTP envelopes are owner-bound (D4). The
characterisation tests that once asserted the vulnerable outcome were
flipped to expect rejection, and the fixes were executed on Postgres
(full suite green) and via the CLI. Residuals: v21-era exports carry
an unbound revocation list (verifiers warn); pre-v22 TOTP envelopes
stay unbound until re-enrollment. See `docs/LIMITATIONS.md` §2.

## 6. Public interest

Legal aid serves people who cannot afford to be wronged twice — once
by the problem that brought them in, and once by a system that cannot
show what it did with their case. Three public-interest stakes:

1. **For clients:** a release that can be independently verified is a
   release a client can challenge. Evidence that verifies offline
   gives the affected person (or their next advocate) a record that
   does not depend on the institution's goodwill.
2. **For institutions:** small legal-aid organisations cannot afford
   bespoke compliance infrastructure. A public reference
   implementation gives them the gate, the evidence format, and the
   verifiers without a vendor, and without trusting a vendor's claims
   about them.
3. **For the field:** AI accountability is usually argued about
   models. This project argues about *acts* — and gives the field a
   worked example of how to separate "the AI suggested it" from "the
   institution authorized it", with the separation enforced in code.
   That distinction matters wherever AI assists consequential
   decisions (benefits, housing, immigration, health), not only in
   legal aid.

## 7. Open-source importance

Accountability infrastructure cannot be a black box sold to the
institutions it is supposed to hold accountable. If the gate is
proprietary, the institution must trust the vendor's claim that the
gate works; if the verifier is proprietary, outsiders must trust the
vendor's claim that the evidence verifies. Open source breaks that
circle: anyone can read the gate decision function
(`core/gate-decision.js`, pure and dependency-free), run both
verifiers, reproduce the evidence, and re-run the test suite
(`npm run validate`).

MPL-2.0 is the right license for this: file-level copyleft keeps
improvements to the core open, while letting institutions combine it
with their own systems (including proprietary case-management tools)
as a Larger Work. The project ships with contribution, security, and
conduct governance (`docs/CONTRIBUTING.md`, `docs/SECURITY.md`,
`docs/CODE_OF_CONDUCT.md`) precisely because a reference
implementation is only useful if others can safely build on it and
challenge it.

## 8. Limitations (stated plainly)

The full list is `docs/LIMITATIONS.md`; the load-bearing items:

- **Verdict: NOT production-ready — not approved for real use (an
  early development version, development-only / pilot with synthetic
  data only).** Weighted score
  **8.39** (v21: 7.53); no category is 10/10. Open Tier A items:
  client coverage 75.0% branch vs 80% (A4 — 65 branches short); Trivy **49** CRITICAL/HIGH
  on the built image + `docker compose up` never run (A6).
  **Closed since v21:**
  ZAP baseline ran (0 fail, 1 informational warn, 61 pass — A18).
  Tier B human gates (pen test, screen-reader audit, auth/crypto
  review) all pending — packs ready under `docs/human-gates/`.
- **Fixed in v22, not open:** D1/D2/D4 (revocation-list binding,
  `verify-chains` attestations, TOTP envelope owner binding) and auth
  gaps D5–D8 (step-up scope, login revokes prior sessions, OIDC
  `email_verified`, consent-revoke authorship) — fixed in code and
  executed on Postgres. Residuals only: v21-era exports carry an
  unbound revocation list; pre-v22 TOTP envelopes stay unbound until
  re-enrollment; dispatcher TOCTOU narrowed not closed; RLS is
  defence-in-depth, not FORCE.
- **Simulated, not live:** Keycloak (mock issuer in v21 tests),
  cloud KMS (mock server), Anthropic advisor (HTTP stub), production
  TSA (local test PKI only). Real Keycloak login is v20 evidence, not
  re-run in v21 or v22.
- **Deployment story is the weakest verified link:** main
  `Dockerfile` built via Podman in the validation environment (Docker itself is
  kernel-blocked here), `docker compose up` never run anywhere, GitHub
  CI run twice and failed (runs #1 and #6; no green run yet — fixes in
  progress), systemd/Caddy validated by lint only.
- **Not re-run in v22:** `npm run validate` as a single command (its
  components were executed individually). Playwright e2e never ran
  (no browsers). Mutation, server coverage, and client coverage
  **were** re-run/measured in v22 (see §4) — the v21
  numbers (55/55, 95.32%/85.45%, 73.0%/65.8%) are not v22 proof; the
  v22 numbers apply instead.
- **Test/production divergence:** 5 tests in SQLite mode, most
  auth-adversarial tests in SQLite mode; a green SQLite-mode result
  does not prove the Postgres production path. (The full v22 suite did
  run green on Postgres — 574 tests — but the SQLite-mode slices
  remain as labelled.)
- **Evidence-matrix headline must not be quoted:** "16 DONE / 10
  PARTIAL / 41 NOT RUN" is slice-scoped and cites the 325-test
  baseline, not the final 536-test run (audit D12).
- **A verifier cannot establish that recorded statements are
  factually true**, or that every consequential event was captured. A
  compromised host can still sign new false records; the project
  defends the record's checkability, not the host's honesty.

## 9. Proposed research (12 months)

Full plan with Guaranteed/Aspirational labels: `docs/ROADMAP.md`.
The arc — **starting from the v22 state, not from v21** (the v22
rebuild already closed the audit's first milestone: D1/D2/D4 and
D5–D8 fixed and executed, `seed-demo` production guard in place,
main `Dockerfile` built via Podman, fresh Trivy scan, ZAP baseline
run; see `docs/ROADMAP.md` status note):

- **Months 1–3 — prove the deployment story:** `docker build` +
  `docker compose up` on a normal host; verify the in-image Trivy fix
  (pinned libpam + npm@12.2.3, applied 2026-11-28 but unverified until
  a rebuilt image is rescanned — expected 35 findings, down from 49)
  and fix the remaining GitHub CI failures (runs #1 and #6 both failed;
  the fixes are in progress); regenerate the evidence matrix from the
  final v22 tree; re-verification sweep started (real Keycloak,
  multibrowser, knip/depcruise, password-reset, Mailpit/TLS-SMTP) or
  explicit downgrades.
- **Months 4–6 — proof, not prose:** client coverage to 80% branch;
  ZAP re-run with authenticated/SPA coverage; Tier B human gates scheduled;
  adversarial/e2e suites moved to Postgres mode.
- **Months 7–9 — the simulated four:** production TSA token + OCSP
  decision; cloud-KMS build-or-decide; live Anthropic contract test
  (or template-only); external Merkle anchoring prototype; post-purge
  "purged" verifier state.
- **Months 10–12 — hardening and handover:** distributed rate
  limiting; envelope-encryption cutover decision; soak + Alertmanager;
  v23 release with full Tier A re-verification and the version
  recorded *before* the final runs; fellowship final report.

**Research questions the year is designed to answer:** (1) Can a
revocation list be bound into an evidence manifest with a freshness
rule both verifiers enforce, without breaking offline verification?
(2) What does "external anchoring" have to be for a Merkle log to be
meaningful to an outsider who trusts no single party? (3) Which of
the simulated dependencies can be proven live at a legal-aid budget,
and which must be honestly downgraded? A negative answer, documented,
counts as a result.

## 10. Contribution to trustworthy infrastructure

If this work succeeds, the field gets three durable things:

1. **A reference implementation** of the advisory/authority split
   that others can copy, adapt, or argue with — with the boundary
   enforced in code and tested, not described in a white paper.
2. **An evidence format and two independent verifiers** that let any
   institution produce releases a third party can check offline, and
   let any affected person (or their advocate) verify what was
   decided about them without trusting the institution's server.
3. **A verification methodology** — a public gate, a published
   evidence matrix, characterisation tests for known defects, and an
   audit trail that says "not ready" when the evidence says "not ready" — that
   other public-interest software can adopt. Trustworthy
   infrastructure is not software that claims to be trustworthy; it
   is software whose claims can be checked, including the claim that
   it is not ready yet.

That is the contribution this fellowship would fund: not a product
launch, but a proof — or a documented failure to prove — that
AI-assisted institutional action can be made accountable in the open.
