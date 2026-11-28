# Human gates — index (Aletheia ProofOS Commons v22)

**Status: ALL THREE GATES PENDING — HUMAN. No human gate is closed. Nothing in this directory claims a human review happened.**
**Date prepared:** 2026-11-27. **Build:** `aletheia-proofos-commons` v22.0.0 (public repo `github.com/ewhisktennesse/aletheia-proofos-commons`, main branch; local working tree `~/workspace/work/v22-build/aletheia-proofos-commons-v22/`).
**Overall verdict on the build:** NOT production-ready, NO-GO — see `docs/VERIFICATION.md` and `docs/LIMITATIONS.md` §1. Closing these three gates is necessary, not sufficient, for real client data: the open Tier A items (A4 client coverage, A6 Trivy **49** CRITICAL/HIGH + `docker compose up` never run, A11 20-repeat closed 2026-11-28 (20 clean data points)) remain open regardless, and are owned by other work. **A18 (ZAP baseline) closed 2026-11-27** (0 fail, 1 informational warn, 61 pass).

## The three gates

| # | Gate | Pack | Status | What it is | What closes it |
|---|---|---|---|---|---|
| B1 | Independent penetration test | [`01-pen-test-brief.md`](01-pen-test-brief.md) | **Pending — human, not run** | Human tester (not a code author) probes the running demo: auth, authorization bypass, tenant isolation, evidence tampering, replay, key handling. Scope, demo environment (normal host — Docker cannot run in this VM; `docker compose up` has never run anywhere), demo credentials (seed-demo accounts only — no fixed password exists in the tree), 17 priority attacks, finding-vs-limitation rules, and the B1 sign-off form. | Dated report filed under `evidence/v22/` (directory to be created in the repo when the first report lands) + filled B1 form, with retests. Vulnerabilities reported privately per `docs/SECURITY.md` (never a public issue). |
| B2 | Human screen-reader audit | [`02-screen-reader-audit-checklist.md`](02-screen-reader-audit-checklist.md) | **Pending — human, not run** | Human auditor (not a code author) completes the flows with NVDA (Windows) or VoiceOver (macOS) + keyboard only: sign-in, matters, the primary demo flow (create matter → policy → evidence → advisory → evaluation → authorize/deny → release → verify), redaction, Security, Admin, Audit, Policy, Verify page (with its v22 verification-state distinctions), password reset, Spanish pass, and the new `#/demo` page. Step-by-step NVDA/VoiceOver procedures, per-item pass/fail criteria, and a results table. | Dated, signed report filed under `evidence/v22/` + filled B2 form, with a retest for every Blocker/Major finding. Axe 0-violations (v21 evidence) is a prerequisite, not a substitute. |
| B3 | Separate human auth/crypto review | [`03-crypto-review-brief.md`](03-crypto-review-brief.md) | **Pending — human, not run** | Human cryptographic reviewer (not a code author) checks the algorithms and libraries actually used (Ed25519, SHA-256/canonical JSON, CMS/X.509 TSA with CRL opt-in, Merkle log, signed revocation list, salted commitments, scrypt, envelope encryption), key generation/custody/rotation/revocation (including the two-key split: key-service matter-event keys vs file-based release keystore), the two independent verifiers and the runnable demo in `docs/VERIFICATION_DEMO.md`, the trust model and its limits, the claims that must not be accepted without evidence, and 18 questions each requiring a verdict (Accept / Reject / Accept with condition). | Dated report filed under `evidence/v22/` + filled B3 form, with the Q1–Q18 verdict table complete. |

## What each pack contains (common structure)

- **Status header** stating the gate is pending-human and that no human review has happened.
- **Scope and sources** — every claim traced to a file in the tree (paths cited throughout).
- **The v22 deltas that must be verified live, not trusted from code reading:** D1 revocation-list binding, D2 `verify-chains` attestation checking, D4 TOTP envelope owner binding, D5–D8 step-up / session revocation / OIDC `email_verified` / consent-revoke authorship, tenant binding + authorization state machine + dispatcher freshness recheck, and the v22 UI changes (skip link, ARIA tabs, Verify status distinctions, keyboard-operable findings, Demo page). Pure-path tests for these pass under bun; **the PG/CLI paths HAVE now run** (full node suite on Postgres green, `BUILD_VALIDATION.json`); the live/human paths have not.
- **A "gaps" section** in each pack recording where the tree lacked information a human would need (no assigned tester/auditor/reviewer, no provisioned environment, no fixed demo password, no v22 export fixture with a bound revocation list). **Update 2026-11-27:** two gaps from the original list are closed — a v22 image now exists (Podman-built, see `START_HERE.md`) and the stale `docs/API.md` "Known gaps" box (D5–D7 listed as open) has been corrected to "Fixed in v22".
- **A sign-off form** (B1/B2/B3 from `docs/SECURITY_REVIEW_PACK.md`) to fill in the filed report.

## Predecessors

- `docs/SECURITY_REVIEW_PACK.md` (v21 pen-test handoff, PREPARED ONLY, no human report filed) and `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md` (v20/v21 screen-reader checklist, PREPARED ONLY — NOT RUN). These three packs supersede them for v22; the predecessors remain the background record.

## Rules for these gates

- Synthetic data only. Never test against a deployment holding real client data.
- Do not publish, push to GitHub, or submit anything on the basis of these packs. The packs prepare human work; they do not perform it.
- A report that says "no findings" is valid only with the named reviewer, dates, exact code/image under review, and the scope actually tested. An unanswered question or an untested flow leaves the gate open.
