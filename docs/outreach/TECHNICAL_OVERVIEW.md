# Aletheia ProofOS Commons v22 — Technical Overview

**For a technical evaluator. Grounded in the real architecture, with the honest limits stated plainly.**

## Honest limits — read first

- **An early development version — development-only / pilot with synthetic (made-up example) data only. Not approved for production.**
- Weighted score 8.39. CI fully green twice (runs #31 and #37, both 10/10, Trivy gate passed).
- 573/574 tests; mutation 55/55 killed; server coverage 95.15% line / 85.11% branch; client coverage 86.9% branch locally, **not CI-verified**.
- No independent penetration test, no human screen-reader audit, no separate human authorization/cryptography code review.
- No hosted live demo app; the demo is verified locally only; `docker compose up` has never run anywhere.
- Four external dependencies are simulated in tests and unproven live: Keycloak (mock issuer), cloud KMS (mock server), the Anthropic advisor (HTTP stub), and a production TSA (local openssl test PKI only). The key service is the exception: proven live against SoftHSM2.
- No pilot partners exist. No endorsement is implied or requested.

## Architecture in brief

Three layers, with a hard boundary between them:

| Layer | Name | Responsibility |
|---|---|---|
| Advisory intelligence | SolomonAI | Suggests actions and drafts. Output is an immutable, `advisoryOnly` recommendation. Cannot approve, authorize, or release. |
| Institutional application | AgentCounselor | People, roles, matters, drafting, consent, redaction review, approvals, evidence presentation. |
| Authorization and verification | Aletheia ProofOS | Release gate, protected execution, dispatch, signed evidence, export, replay, ledger. |

The advisory layer has no import path to the Proof Spine's execution functions, and the frontend makes no authorization decisions. The gate preview on the action page calls the server and is labelled "records nothing and authorizes nothing."

**Runtime:** One process type, Node.js ≥ 22.13: HTTP server plus an optional in-process worker. No third-party server dependencies beyond the `pg` driver, `node:crypto`, and React for the bundled UI.

**System of record:** PostgreSQL 16 is the system of record (full cutover in v21; ADR 020). There is no SQLite runtime path. The release gate is PG-only; with no gate attached, protected actions return 503 `POSTGRES_GATE_UNAVAILABLE`. Migrations live in `migrations/pg/` and are checksum-verified at start. The only SQLite that remains is a test-only `SqliteStore`, built directly by the test harness and never by a production path.

**Authorization state machine (new in v22):** Explicit authorization with single-use consumption persisted in Postgres (`release_authorizations`, migrations `pg/011`), tenant binding (`tenants`, `user_tenants`, `matters.tenant_id`) with row-level-security defence-in-depth, and a dispatcher freshness re-check before dispatch.

**Identity:** Generic OIDC (Keycloak-compatible discovery + JWKS, RS256; tested against a local mock issuer — no real Keycloak was run in the v21 validation), TOTP MFA (RFC 6238), a WebAuthn skeleton (software P-256 only, no hardware), step-up authentication (server-enforced, under 5 minutes) for protected changes, two-person approval for account/role/policy/key changes, and per-matter ethical walls / ACLs.

**Evidence and verification:** Evidence format v2, with 100 signed conformance vectors (50 positive / 50 negative) verified 100/100 by both the JavaScript and Python verifiers. An RFC 9162-style signed Merkle transparency log with inclusion and consistency proofs. Signed key revocation (Ed25519); revoking a key invalidates every signature it ever made, because `signedAt` can be backdated by a compromised key. Signed matter and system event chains; a trusted migration checkpoint for legacy v17 matters that records the observed head and explicitly does not re-sign history.

**The five Proof Spine records:**

| Record | Created when | Purpose |
|---|---|---|
| ReleaseGateEvaluation | Every release attempt and dispatch re-check, PERMIT or DENY | The decision, its reasons, and the exact inputs it was made on |
| ExportReceipt | When a release is delivered, halted, or fails | The outcome, bound to the authorizing and dispatch-time evaluations |
| ReplayVerification | When an auditor replays an evaluation | Shows the recorded decision follows deterministically from its recorded inputs |
| MatterLedgerRecord | When a matter is closed | Seals the matter's hash chain and lists every evaluation and receipt |
| VerificationManifest | Every evidence export | Lists the hash of every item in the package and the chain head |

**Cryptography:** Ed25519 signing (file keystore by default in production; HSM/KMS adapters are interfaces with test backends — SoftHSM2 re-verified end to end, but no cloud KMS). Envelope encryption (AES-256-GCM, per-item DEK wrapped by a KEK) sits alongside plaintext — the plaintext `contents` row is still written, so this is not a replacement. Native CMS/X.509 TSA verification is delivered, but verified only against the local openssl test TSA; no live production-TSA token, no OCSP/CRL.

**What the verifier can and cannot establish:** The verifiers (Node CLI and independent Python) can establish that a package is internally consistent, that its signatures verify, that its revocation list is intact, and that a recorded decision follows deterministically from its recorded inputs. They **cannot** establish that recorded statements are factually true, or that every consequential event was captured. A verifier cannot establish that recorded statements are factually true or that every consequential event was captured — that is a limitation of the design, not a bug to be fixed by more code.

## What to evaluate

We suggest a technical evaluator work through these, in order:

1. **Read the gate decision function** (`core/gate-decision.js`) and the PG gate (`src/server/db/pg-gate.ts`). Is the decision deterministic from its recorded inputs?
2. **Run the verifiers** on a synthetic evidence export, then tamper with it: change one byte, swap the revocation list, backdate a signature. Both verifiers should reject it. See `docs/REVIEWER_FAST_PATH.md` for the tamper demo steps.
3. **Check the boundary:** confirm there is no import path from the advisor (`src/server/advisor/`) to the Proof Spine's execution functions, and no authorization decision made in the frontend (`web/`).
4. **Review the known limitations** (`docs/KNOWN_LIMITATIONS.md`, `docs/LIMITATIONS.md`) and the v22 audit (`V21_TO_V22_ENGINEERING_AUDIT.md`). Tell us which limitation matters most for your setting, and which one we have understated.
5. **Try the failure modes:** revoke a key and confirm earlier signatures fail; attempt a release with no gate attached and confirm the 503; attempt a second use of a consumed authorization and confirm it is refused.

## Repository and verification commands

- Repository: https://github.com/Demo-Adamolekun/aletheia-proofos-commons — release v22.0.0.
- Landing site: https://demo-adamolekun.github.io/aletheia-proofos-commons/
- Quickstart: `npm ci`, `npm run build`, `npm run typecheck`, `npm test`, `npm run test:python`. Postgres tests need `ALETHEIA_TEST_POSTGRES_URL` set to a disposable database (see `docs/VERIFICATION.md`).
- The container route (`docker compose up`) has never run anywhere yet — do not treat it as verified.

## What we want from a technical evaluator

A written verdict, however short: what holds up, what does not, and what would have to change before you would trust this in a pilot with synthetic data. Criticism is more useful than praise. If you find a flaw, report it; if you find an overclaim, name it.

*Prepared 2026-11-29. Sources: `docs/ARCHITECTURE.md`, `docs/KNOWN_LIMITATIONS.md`, `README.md`, `docs/VERIFICATION.md` in the v22 repository.*
