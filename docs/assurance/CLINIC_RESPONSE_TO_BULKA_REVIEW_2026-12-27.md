# Response to Nicholas Bulka's External Review of November 19, 2026 — Current-State Mapping

**Prepared by the Santa Barbara Legal Clinic, 2026-12-27.**

## What this document is

On November 19, 2026, Nicholas Bulka of Brightfield reviewed Aletheia ProofOS at the Clinic's request. His method, in his own description: he read all four documents sent to him, unpacked the codeseed into a scratch folder (609 files, all hashes matched), and read the source. He did not build or run it; everything in his review is from reading the code. The codeseed he reviewed was the November state of the platform (the v16 codebase, 14,851 lines of TypeScript).

His review was direct. He found the core idea sensible, the engineering brief the best document in the set, and the capability, receipt and release-gate code in `packages/proof-spine` coherent. He also found that most of the codeseed did not support the claims made for it, and he itemized the defects. A first response to the same review, written when v17 was built, stands in the repository as `docs/BULKA_RESPONSE.md`. This document updates that mapping to the platform's current state, because several of v17's answers have themselves been superseded.

**Basis of this mapping.** Source: the public repository, `main` at commit `fd5d2050771b7b6297d6ca5e1d819b50f5582108` (2026-12-27). Running behaviour: the public demonstration at https://aletheiaproofos.com (v22.0.1) and the Clinic's internal evaluation of that deployment on 2026-12-26 (`docs/assurance/INTERNAL_EVALUATION_2026-12-26.md`). The demonstration lags `main` by one pending republish (the Constitution Engine work, PRs #284, #286, #291, is merged but not yet live); where a point below turns on that difference, it is stated. This mapping was prepared by code inspection; the test suite was not re-executed for it.

---

## 1. "The release gate is never called by the app"

*His point:* `evaluateReleaseGates` was invoked only from a test file; the API merely re-exported it; its inputs (`humanApprovalValid`, `redactionCleared`, `activeConsent`) were booleans the caller passed in, so nothing computed or enforced them.

**Status today: Fixed.**

The gate is now `decide(snapshot, policyDefinition)` in `core/gate-decision.js`. It is called on the running request paths, not from tests: `src/server/proofspine/dispatcher-pg.ts:173`, `src/server/proofspine/dispatcher.ts:272`, and `src/server/proofspine/execution-pg.ts:117,224`. The HTTP surface reaches it — for example `POST /api/v1/executions/orders/:orderKey/dispatch` (`src/server/routes.ts:3502`) calls `dispatchOrder`, which re-runs the gate at dispatch time inside the effect transaction.

The caller-supplied booleans are gone; the names he cited no longer exist in the tree. The gate's input is built by `src/server/proofspine/snapshot-pg.ts` from stored records only, in its own words: approvals, consents and redaction reviews are re-hashed and checked against their stored hashes, their indexed columns, and their attestation event in the matter's hash chain; reviewer and requester roles and account status are read as they are now; revocations are looked up now; the document's redaction findings are recomputed from the stored payload now. Nothing in the snapshot reads the HTTP request, and the reads and the protected effect share one SERIALIZABLE transaction.

## 2. "'Cryptographically enforced, cannot be bypassed' is not true"

*His point:* signing was HMAC with a shared secret in an environment variable; whoever ran the server could mint any capability or receipt, and a third party could not verify one without the secret.

**Status today: Fixed, with the limits stated in §2.1.**

Record signing is Ed25519 — asymmetric, publicly verifiable. See `src/server/crypto/signing.ts` (domain-separated signing inputs, purpose-separated domains for release, checkpoint and keyset signatures), `src/server/crypto/keystore.ts` (key IDs derived from the public key: `ed25519:` plus the first 32 hex characters of its SHA-256), and `src/server/crypto/keyset.ts` (signed key statements, rotation, revocation). In production configuration the private keys are held by a key service backed by a PKCS#11 token (SoftHSM2 in the demonstration environment; `services/key-service-pkcs11/`), and the application refuses a file keystore when `NODE_ENV=production` (`docs/DEPLOYMENT.md` §1, §4).

Third-party verification no longer needs any secret: two standalone verifiers — `verifier/aletheia-verify.mjs` and the Python verifier under `verifier/python/` — check an evidence package offline against the public keys the checker chooses to trust. This was exercised end-to-end against the live deployment in the Clinic's internal evaluation of 2026-12-26: a fresh export verified as valid, and the same package with one character changed was rejected.

HMAC remains only where it is the conventional tool: TOTP authenticator codes (`src/server/auth/totp.ts`), webhook delivery signatures to a receiver that shares the secret (`src/server/transports/transports.ts`), and a SigV4-style derivation for an external timestamping/storage service (`src/server/crypto/signer.ts`). It signs no records.

The absolute language he objected to does not appear in the current README, claims documents, cryptography documentation, or landing site.

### 2.1 Limitations

A valid signature proves a record's origin and integrity; it does not prove the recorded statements are true, and it does not defend against a compromised server operator. The project's own threat model says so (`docs/THREAT_MODEL.md`, `docs/CRYPTOGRAPHY.md`). The interface to a hardware token is implemented and tested against SoftHSM; no physical HSM is in use.

## 3. "The mathematical certificates are decoration"

*His point:* the zero-knowledge "proof" hashed its inputs and marked itself verified; the adjunction certificate returned hard-coded true/false fields; the differential-privacy noise was deterministic.

**Status today: Fixed — by removal.**

Every module he named, and the rest of that family, was removed in v17 and none has returned: the ZK proof artifact and verifier bundle, the adjunction boundary and category-theory bundles, the differential-privacy ledger, the sheaf-gluing and topos bundles, the H-infinity and model-predictive control bundles, the structural-causal modules, the VCG allocation module, and the entire `math-certificates` package — 66 files across five packages. The per-module dispositions, with what each one actually computed, are published at `docs/MATH_MODULE_DISPOSITIONS.md`. A regression test stands guard: `tests/integration/architecture.test.ts` ("no decorative mathematics remains") fails if a module with any of those names reappears. No `math/` directory exists in the current tree. Selective disclosure, where the ZK claim had been doing rhetorical work, is handled by the hashes-only export, whose property — bodies withheld, hashes still verifiable — is stated in those terms and tested.

## 4. "The UI is a placeholder"

*His point:* `AgentCounselorConsole.tsx` was three lines that rendered a titled frame.

**Status today: Fixed.**

That component no longer exists. The console is a React 19 application in `web/src`: 34 TypeScript/TSX files, 17,402 lines, 21 page components — matters and the matter workspace, the guided tour, advisor suggestions, approvals, the release checklist, evidence export and in-browser verification, audit, controls, the Constitution Engine face, reviewer grants, the integrity graph, the compliance workspace, administration — rendering data from the API, with synthetic records labelled as synthetic. The running application is the public demonstration at https://aletheiaproofos.com. On 2026-12-26 an unaided walkthrough of the guided tour was completed end-to-end on that deployment using only the public demo credentials, and the Clinic's internal evaluation session ran against it for 55 minutes the same day.

## 5. "There is no AI"

*His point:* the only model adapter was a mock returning "Candidate Resolution Path 1, 2, 3".

**Status today: Fixed, with one limitation stated in §5.1.**

The mock is gone; that string exists nowhere in the tree. `src/server/advisor/anthropic-advisor.ts` is a real Anthropic Messages API adapter: it sends matter facts to the model, schema-checks the response, and rejects output that asserts authority. The model is configured at `src/server/config.ts` (default `claude-sonnet-5-5`); selecting the Anthropic advisor without an API key fails closed (`src/server/config.ts:257`). The advisor's tool surface is ten typed tools of kinds read, compute and recommend; there is no execute tool, and proposals return as pending records for human authorization (`docs/architecture/ADVISOR_DESIGN.md`).

The deterministic template advisor remains available as a fallback and is labelled "Template, not an AI model" wherever it appears, so a deployment without a model key never presents template output as AI output.

The v17 response to this review recorded that the adapter had been tested only against a local stub, not the live API. That is superseded: on 2026-12-26 the AI advisor was exercised against the production deployment during the internal evaluation, answering on a live matter record with a recorded, grounded recommendation (`docs/assurance/INTERNAL_EVALUATION_2026-12-26.md`).

### 5.1 Limitation

The internal evaluation's advisory-boundary test was established at the tool layer against the compiled build and from observed live advisor behaviour; the separate live-fire airlock audit (`scripts/audit-advisory-airlock.mjs`, a disposable-PostgreSQL adversarial run) was not executed in that session. The evaluation's Limitations section states this.

## 6. "Dependencies are faked for an 'offline build'"

*His point:* the codeseed shipped its own stand-in `zod` package, hand-written Node types, and a script that wrote a fake `fastify` into `node_modules` so the tests would pass.

**Status today: Fixed.**

There are no stand-ins. `package.json` carries a short, genuine dependency list: the OpenTelemetry packages, `react` and `react-dom` at runtime; `pg` as an optional dependency; and, for development, the published `@types/node` (26.6.3 — the real DefinitelyTypes package, replacing the hand-written types), TypeScript, esbuild, Playwright, the `@noble` cryptography libraries, jsrsasign, dependency-cruiser and knip. `package-lock.json` resolves all of them from the public registry.

Neither `zod` nor `fastify` appears in `package.json` or `package-lock.json` at all. The server is built on Node's built-in HTTP stack with the project's own router and validation (`src/server/http/server.ts`, `src/server/http/router.ts`, `src/server/http/validate.ts`), so there is nothing for a stand-in to imitate. No script in `scripts/` writes into `node_modules`.

## 7. "Numbers don't line up"

*His point:* about 14,900 lines of TypeScript across 30+ packages; 7 SQL migration files though the documents referred to migrations "through 036"; the store was in-memory.

**Status today: Fixed — the counts now reconcile, and the store is PostgreSQL.**

The counts he cited were accurate for the codeseed he had (the dispositions document puts v16 at 14,851 lines, most of it never reached by a running application). The current tree, counted on the basis above:

| Measure | November codeseed | Current main (2026-12-27) |
|---|---|---|
| Files in the package | 609 | 1,138 |
| Application source | ~14,900 lines TS | 61,711 lines TS/TSX (`src`, `web`, `services`) + 6,765 lines JS (`core`) |
| Tests | — | 47,092 lines (`tests`) |
| SQLite migrations | 7 files | 32 files, numbered 001–037 |
| PostgreSQL migrations | — | 36 files, numbered 001–044, plus `roles.sql` |
| Store | in-memory | PostgreSQL 16 |

Migrations are applied and checksum-recorded by the migration runner (the `schema_migrations` record is what the live deployment carries). PostgreSQL 16 is the system of record: `openStore()` is Postgres-only and fails closed with no URL or an unreachable server, and the SQLite store is test-only — built directly by the test harness, never by a production path (`docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`). Documented counts are generated from the tree (`source-manifest.json`; version constants are generated by `scripts/generate-version.mjs` under a drift gate) rather than typed into prose.

## 8. "Sometimes the documents contradict each other"

*His point:* the "Complete Deployment Guide" promised a fully deployed product on the internet in 2–3 hours with no coding experience, while the brief said it was an unfinished pilot; the brief also told the reader to start from a 10 November pilot zip, with a pilot password and JSON persistence, that was not in the codeseed he received.

**Status today: Fixed in the current documents, with one residue stated in §8.1.**

The 2–3-hours promise survives only as a quotation in `docs/BULKA_RESPONSE.md`, recording what the v16 guide said. The current deployment document, `docs/DEPLOYMENT.md`, opens with a dated status that separates what has been run from what has never been run — it names the systemd unit, the Caddy example and the compose file as reviewed templates, not tested artifacts — describes the deployment as pilot-grade, and directs the reader to `docs/LIMITATIONS.md` and the verification tiers in `docs/VERIFICATION.md` before any real client data is contemplated. The pilot-zip instructions belong to the retired v16 brief; provisioning today is performed by the platform's own CLI against PostgreSQL (`aletheia init`; `aletheia pilot-provision`), which is the path used to build the dedicated evaluation instance this week.

### 8.1 Limitation

The repository retains its version history in `docs/` — audit and final-report documents for v16 through v22 sit alongside the current documents. Each describes the version it was written for, and a reader who opens a historical document can still find statements that were true, or claimed, only for that version. The current-state documents are `docs/DEPLOYMENT.md`, `docs/ARCHITECTURE.md`, `docs/CLAIMS_AND_EVIDENCE.md` and `docs/KNOWN_LIMITATIONS.md`.

---

## What he got right that was not a defect

The core he identified as coherent — capability, receipt and release-gate code in `packages/proof-spine` — is the part of the codeseed that survived. It is now `src/server/proofspine/` (authorization, dispatcher, execution, records, replay, transparency log, evidence export), and the rest of the platform was rebuilt around it rather than the other way round. His recommendation to treat the November state as a paid-assessment-stage artifact rather than a product was, in substance, how the Clinic proceeded: the versions since are labelled development builds, and the documentation states the production limitations rather than arguing with them.

## What this response does not cover

His review was a read of the November codeseed. It predates the Verdict Test framework's execution entirely: the six Verdict Tests were first run, against the live deployment, as the Clinic's internal evaluation on 2026-12-26 — internal, and labelled as such. The independent, hands-on evaluation — an evaluator working the test circuit on a provisioned instance, in their own environment, and authenticating their own findings — remains a separate and outstanding step, and nothing in this response substitutes for it. Where this mapping and his review disagree about the current code, the repository is public and the file paths above are the arbiter.
