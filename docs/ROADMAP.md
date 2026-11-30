# Roadmap — Aletheia ProofOS Commons v22 (12-month fellowship research)

**How to read this file.** Every item is labelled **Guaranteed** or
**Aspirational**, and the labels mean something specific:

- **Guaranteed** — work that can be done with the existing verified
  core, by fixing, proving, or documenting what is already here. No new
  external dependency, no unproven primitive, no human gate outside
  our control. If it is labelled Guaranteed and it does not happen, the
  plan failed.
- **Aspirational** — research whose outcome is genuinely uncertain: it
  depends on a live external service, a human gate, a design question
  with no settled answer, or a proof that may come back negative. If it
  is labelled Aspirational and it does not happen, the research still
  produced knowledge (including a documented "not built" decision).

Nothing here is a promise that the software will be production-ready
by a date. Production-readiness is a property of the gate in
`docs/VERIFICATION.md`, not of this calendar.

**Status note (2026-11-27):** written before the proposed
fellowship year starts — the twelve months of funded work this
roadmap describes, which would run under a Mozilla Foundation
fellowship if it is awarded. The
v22 rebuild already closed several Months 1–3 items — **R1** (D1/D2/D4
fixed in code, tests flipped, PG/CLI paths executed), **R2** (D5–D8
closed, PG suite green), **R6** (`seed-demo` production guard) are
**done**; **R3 is partial** (main `Dockerfile` built via Podman, fresh
Trivy scan 49 findings with written exceptions; `docker compose up`
still never ran); **R8 is partial** (ZAP baseline ran: 0 fail, 1
informational warn, 61 pass; 20-repeat closed 2026-11-28, 20/20 clean).
A fellowship plan built from this file should start from that state,
not re-fund R1/R2/R6. See `docs/VERIFICATION.md` for the live gate.

**Update 2026-11-29:** GitHub CI has now gone fully green twice —
runs #31 and #37, both 10/10 (29 November 2026) — so **R5 is done**.
Client coverage has reached **86.9% branch (1,191/1,371) measured
locally** on 29 November 2026, so **R7 is done locally but NOT
CI-verified** — the CI coverage job measures server/core only, and the
new client-coverage job has not yet gone green in CI. **R3 is still
partial**: the main `Dockerfile` builds and runs, but `docker compose
up` has still never run anywhere.

## Months 1–3: correctness first (the audit's first milestone)

| # | Item | Class | Depends on |
|---|---|---|---|
| R1 | Fix D1/D2/D4 and flip their characterisation tests to expect rejection: revocation-list binding + freshness in both verifiers; `verify-chains` attestation checking + signed-head anchoring; TOTP envelope AAD bound to owner | Guaranteed | Existing code + tests; no new primitive |
| R2 | Close auth scope gaps D5–D8: step-up on finalize/ACL/retention/legal-hold/TOTP disable; revoke prior sessions on login; reject OIDC tokens omitting `email_verified`; consent-revoke authorship | Guaranteed | Existing auth modules; pinning tests already exist |
| R3 | Build the main `Dockerfile` + run `docker compose up` on a normal host; fresh Trivy scan; record the log as v22 evidence | Guaranteed | A normal Docker host (outside the validation environment) |
| R4 | Regenerate the evidence matrix from the final v22 tree; fix the generator so slice-scoped NOT RUN rows cannot masquerade as project state (audit B7) | Guaranteed | `scripts/generate-evidence-matrix.mjs` |
| R5 | First green GitHub CI run of `.github/workflows/production-ci.yml` — **done 2026-11-29**: run #31 (10/10) was the first fully green run, repeated by run #37 (10/10) | Guaranteed | The public repo + connected runner |
| R6 | `seed-demo` production guard (audit D15): refuse to run when the target is not a demo database, or require an explicit flag | Guaranteed | CLI change + test |

## Months 4–6: proof, not prose

| # | Item | Class | Depends on |
|---|---|---|---|
| R7 | Client coverage 75.0% → 80% branch — **target met locally 2026-11-29: 86.9% branch (1,191/1,371)**; still open: CI verification of client coverage (the coverage-client job exists in the workflow but has not yet gone green in CI) | Guaranteed | Test-writing effort; no design change |
| R8 | 20-repeat suite run green (closed 2026-11-28); ZAP baseline run (closed 2026-11-27); deterministic double build re-run in v22 scope | Guaranteed | Runner time; ZAP availability |
| R9 | Re-verification sweep (audit B8): real Keycloak login, multibrowser e2e, knip/depcruise, password-reset, Mailpit/TLS-SMTP — or explicitly downgrade each claim to "v20 evidence, not re-verified" | Guaranteed | Live Keycloak + browsers on the host |
| R10 | Tier B packs executed: independent pen test, human screen-reader audit, separate human auth/crypto review (or a dated plan with named reviewers) | Aspirational | Independent humans; outside our control |
| R11 | Move the auth-adversarial and e2e suites to Postgres mode (or mark SQLite-mode results as non-production evidence) — audit D28 | Guaranteed | Test-harness work |

## Months 7–9: external proofs (the simulated four)

| # | Item | Class | Depends on |
|---|---|---|---|
| R12 | Production TSA token fetched and verified (not a local openssl TSA); OCSP position decided — implement the client or document a "not built, here is the compensating control" decision | Aspirational | A production TSA; OCSP design |
| R13 | Cloud KMS: build a real adapter against one provider, or decide explicitly "not built" with reasons | Aspirational | A KMS account + the adapter design |
| R14 | Live Anthropic advisor contract test (real API shape, error modes, output validation against real model output) — or keep the advisor template-only and say so | Aspirational | API access + institutional approval for PII |
| R15 | External Merkle anchoring beyond the log itself (third-party timestamp / publication of chain heads) — design + prototype | Aspirational | An anchoring mechanism with a trust story |
| R16 | Post-purge "purged" verifier state (ADR 014): post-purge full export verifies as purged instead of failing | Guaranteed | Verifier + format change; format v2 compat rules apply |

## Months 10–12: hardening and handover

| # | Item | Class | Depends on |
|---|---|---|---|
| R17 | Distributed rate limiting (replace per-process login counting) + per-IP limits behind the proxy contract | Aspirational | Shared store design; multi-instance testing |
| R18 | Envelope-encryption cutover decision: remove the plaintext `contents` row, or document permanent defence-in-depth status with the exact residual risk | Aspirational | Gate + snapshot path changes; migration plan |
| R19 | Soak test + Alertmanager paging run; load re-baseline on Postgres | Guaranteed | Runner time; Alertmanager setup |
| R20 | v23 release: full Tier A re-verification from the final tree, matrix regenerated, version recorded *before* the final runs (audit D30), publishable package (`"private"` removed only if the gate is green) | Guaranteed | All of R1–R11 + R16 done |
| R21 | Fellowship final report: what was proven, what was downgraded, what remains open — with evidence files, not adjectives | Guaranteed | The year's evidence |

## Explicitly not on this roadmap

- Zero-knowledge proofs, blockchain, formal verification of critical
  flows, "trustless" operation. Correctly absent; any of these is a
  new research programme, not a roadmap item.
- A production deployment for real client data. That decision belongs
  to the Tier A gate + Tier B sign-off, not to this calendar.
- A pnpm migration, unless a real `pnpm-lock.yaml` can be produced and
  committed (see `docs/VERIFICATION.md` §6).

## What success looks like

At month 12, the honest outcomes are: D1/D2/D4 fixed and their tests
flipped; D5–D8 closed; compose-up and the main Dockerfile proven on a
normal host; CI green on GitHub; client coverage at 80%; the
simulated four each either proven live or downgraded in writing; and
the Tier A gate either green for pilot/synthetic data or still
open with named, dated reasons. Any of those is a result. A roadmap
item silently dropped is not.
