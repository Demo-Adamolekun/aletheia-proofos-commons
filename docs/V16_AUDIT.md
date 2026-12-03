# Aletheia ProofOS v16.0.0 — Source Audit

This audit was performed before any v17 code was written. Every statement below is
backed by a command that was actually run against the v16 codeseed. The
reproduction commands are listed in the final section.

## 1. What was audited

| Item | Value |
|---|---|
| Input | `Aletheia_ProofOS_v16.0.0_Unified_AgentCounselor_Codeseed_2_.md` (1,351,976 bytes) |
| Files in codeseed | 609 |
| Files whose byte count and SHA-256 matched the codeseed header | 609 of 609 |
| TypeScript lines (`.ts` + `.tsx`) | 14,851 |
| Workspace packages | 28 under `packages/`, 3 under `apps/` (`apps/cognitive` contains no TypeScript) |
| SQL migration files | 7 (`migrations/` has 6; `sql/` has a duplicate of `031`). Numbering jumps from `008` to `031`. |
| Migration runner | None. No code applies the SQL files; scripts only grep them. |

## 2. Build and test results (observed, not inferred)

| Step | Result |
|---|---|
| `tsc -b` with TypeScript 6.0.3 (the declared 5.8.3 was unavailable offline) | 1 error: `apps/web/src/main.tsx` side-effect CSS import (TS2882). Caused by a TypeScript 6 default change, not by a v16 defect. |
| `tsc -b` with `noUncheckedSideEffectImports: false` (the TypeScript 5.x default) | 0 errors |
| Type-check against the real `@types/node` instead of v16's hand-written `types/node` | 1 error (`tests/enterprise-identity.test.ts:10`, a `KeyObject`/`JsonWebKey` union passed to `sign`) |
| `npm test` (`node scripts/install-offline-fastify-shim.mjs && node --test build/tests/*.test.js`) | 95 of 95 pass |
| Do the tests exercise the real HTTP server? | No. The test script first writes a stand-in `fastify` package into `node_modules`. Its `listen()` returns a URL string without opening a socket, and requests go through an in-memory `inject()`. |
| Can the API serve HTTP with the shipped code? | Not without `fastify`, which is declared in `apps/api/package.json` but not present. With the shim, `startApiServer()` "succeeds" but binds no port. |

The codebase is internally consistent TypeScript. The problem is not that it fails to compile. It is
that the compiled code is not connected into a working product.

## 3. Findings that confirm the reported criticisms

### 3.1 The release gate is never called by the application — **Defective**
- `packages/proof-spine/src/release-gates.ts` defines `evaluateReleaseGates`.
- The only call site is `tests/release-gates.test.ts`. `apps/api/src/services/gate-evaluator.ts` is a single
  re-export line. No route, service or job calls it.
- Its decisive inputs (`activeConsent`, `authorizedRecipient`, `authorizedPurpose`, `humanApprovalValid`,
  `redactionCleared`, `criticalContradictionsResolved`) are booleans supplied by the caller. Nothing in
  the repository derives them from stored approvals, consent or redaction records.
- **Consequence:** there is no enforced authorization. Anyone wiring this function in would have to
  compute the booleans themselves, which is the whole problem the gate claims to solve.
- **v17 correction:** a server-side gate that builds its inputs from the database inside the same
  transaction that commits the protected effect (`src/server/proofspine/execution.ts`).
- **Validation:** `tests/integration/acceptance-attacks.test.ts` (12 attack classes through real HTTP).

### 3.2 Signing is HMAC with a shared secret — **Defective relative to the claims made**
- Capabilities (`capability.ts`), export receipts (`receipt.ts`) and auth tokens (`apps/api/src/auth.ts`)
  are HMAC-SHA256 tags keyed by environment variables (`RELEASE_CAPABILITY_HMAC_SECRET`,
  `EXPORT_RECEIPT_HMAC_SECRET`, `JWT_HMAC_SECRET`).
- `packages/public-verifier/src/index.ts` (5 lines) verifies a receipt by calling
  `verifyExportReceipt(receipt, secret)`. The "public" verifier needs the private secret.
- `.devcontainer/docker-compose.yml` ships literal secret values.
- An Ed25519 signer exists (`packages/key-management/src/signing.ts`) but is only used by its own test.
- **Consequence:** anyone holding the secret can mint valid receipts; no third party can check one.
- **v17 correction:** Ed25519 signatures over canonical JSON with domain separation, published key
  IDs, rotation and revocation (`src/server/crypto/keystore.ts`, `src/server/crypto/signing.ts`).
- **Validation:** `tests/integration/evidence-tamper.test.ts` and the offline verifiers.

### 3.3 "Mathematical certificates" do not establish their named properties — **Unnecessary / misleading**
66 files in five packages carry mathematical names or compute scores: 31 in
`packages/proof-spine/src/math/`, 13 in `packages/math-certificates/src/`, 13 in
`packages/proof-runtime/src/`, 6 in `packages/metrics/src/` and 3 in `packages/proof-mesh/src/` (count
command in §7; output in `evidence/v16-baseline.txt`). Representative cases:

| Module | Name implies | What the code does |
|---|---|---|
| `math/zk/zk-proof-artifact.ts` | Zero-knowledge proof | Hashes inputs; sets `status: "verified"` if every `publicSafe` flag is true. No proving system, no verifier equation. |
| `math/category/adjunction-boundary.ts` | Adjunction certificate | Returns literal `true`/`false` fields (`unitLeaksAuthority: false`, …) and hashes them. |
| `math/privacy/differential-privacy-ledger.ts` | Differential privacy | "Noise" is derived from a SHA-256 of `{queryId, epsilon, sensitivity}`, so it is deterministic. Deterministic noise gives no DP guarantee. |
| `math/topos/sheaf-gluing.ts` | Sheaf gluing | Ratio of unique hashes to total hashes; "global section exists" if ratio ≥ 0.5. |
| `math/control/h-infinity-control.ts` | H∞ robust control | Ratio of two vector norms compared to a constant γ = 0.65. No plant model or controller synthesis. |
| `proof-mesh/src/dprg/ricci-curvature.ts` | Ricci curvature | Sum of absolute differences labelled a "Wasserstein proxy". |
| `math/stochastic/martingale-audit.ts` | Martingale test | Maximum absolute step in a sequence. |

Not every module is decorative. `metrics/src/survival/kaplan-meier.ts`, `proof-runtime/src/grey/gm11.ts`
(GM(1,1) grey forecasting) and `math-certificates/src/ccer.ts` (calibration error) implement real,
elementary statistics. However, none of them participates in any authorization decision, none is called
from a live route, and none supports a product claim.
- **v17 disposition:** all removed. See `docs/MATH_MODULE_DISPOSITIONS.md`.

### 3.4 AgentCounselor console is a placeholder — **Placeholder**
- `apps/web/src/components/AgentCounselorConsole.tsx` is 3 lines that render a titled frame.
- `apps/web/src/main.tsx` renders a hard-coded object (`evidenceCount: 27`, `releaseBlocked: true`,
  `approvalCount: 2`, …). There are zero `fetch` calls anywhere in `apps/web/src`.
- **Consequence:** every number on screen is fiction presented as live status.
- **v17 correction:** a React application that only renders data returned by the API (`web/src`).
- **Validation:** `tests/e2e/workflow.e2e.mjs` drives Chromium through the full workflow.

## 4. Additional defects found in this audit

| # | Finding | Classification | Consequence | v17 correction | Validation |
|---|---|---|---|---|---|
| A1 | Live API surface is 9 routes (`/health`, `/demo`, `/v1/commercial-nexus`, axiology and math-governance routes). Route files for `matter`, `solomon`, `public-verifier`, `supervision-quality`, `chessman` are never registered. | Partial | No matter, approval, release or export endpoints exist over HTTP. | Full route set registered in one router table. | `acceptance-attacks.test.ts` group 10 (every route, every role) |
| A2 | `POST /v1/proof/axiology/reviews` accepts `actor: {actorId, actorKind, verified, roles}` from the request body. | Defective | Reviewer identity and authority are self-asserted. | Identity comes only from the server session; unknown body fields are rejected. | Forged-approval tests |
| A3 | Auth tokens are base64 JSON + HMAC with a custom format; `verifyAuthToken` is only used by a test. | Unverified / unused | No route authenticates callers. | Server-side sessions, scrypt passwords, CSRF tokens, lockout. | Auth tests |
| A4 | `packages/identity` (OIDC/JWKS RS256 verification) has no production importers. | Unverified | Looks like SSO support; is not wired. | Not carried forward; documented as future work. | n/a |
| A5 | Store is an in-memory object (`apps/api/src/store.ts`). README claims PostgreSQL row-level security and append-only tables. | Defective (docs vs code) | All state is lost on restart; documented DB invariants are not enforced by anything that runs. | SQLite with migrations applied at startup, append-only triggers, foreign keys, unique constraints. | Migration and trigger tests |
| A6 | Stand-in `zod` package (229 lines) and hand-written `types/node` (103 lines) and `types/third-party` (35 lines, declares `fastify`, `react`, `react-dom`). | Defective (verification hygiene) | Type-checks pass against declarations nobody maintains; tests pass against a fake web framework. | No stand-ins. v17 type-checks against the real `@types/node`. The server uses only Node built-ins, so there is nothing to fake. | `npm run typecheck` |
| A7 | Only model adapter is `MockModelAdapter`, which returns "Candidate Resolution Path N". | Placeholder | "Aletheia AI" produces no analysis. | A deterministic template advisor that is labelled as such, plus an Anthropic Messages API adapter that is used only when an API key is configured. | Advisor tests (adapter tested against a local stub, not the live API) |
| A8 | `LocalEd25519Signer` signs the hex payload hash instead of the canonical payload and is forbidden in production by an env check; no production signer is wired. | Partial | Ed25519 exists in name only. | Ed25519 is the only signature scheme and is used for every Proof Spine record. | Crypto tests |
| A9 | Public verifier is 5 lines and requires the HMAC secret. | Defective | Nothing can be verified independently. | Zero-dependency Node verifier plus an independent pure-Python verifier. | Tamper tests run both |
| A10 | `.devcontainer/docker-compose.yml` contains literal secrets. | Defective | Secret hygiene. | No secrets in the repository; keys are generated by `aletheia init`. | `.env.example` contains no secrets |
| A11 | 30-plus packages for advisory "mirrors" (LiquidIT, ChessmanOS, Commercial Nexus, EnBanc, Montecito, SBLC draft agent, …) with few or no production importers. | Unnecessary for the core workflow | Large surface, little function. | Not carried forward. | n/a |

## 5. Component classification

Classification uses the six categories required by the v17 build prompt.

| Component | Classification | Basis |
|---|---|---|
| `shared/canonical.ts` canonical JSON + SHA-256 | Functional | Deterministic key sorting, rejects non-finite numbers. Concept retained in `core/canonical.js` (restricted to integers). |
| `proof-spine/event-chain.ts` hash chain | Functional | Sequence and previous-hash checks are correct. Concept retained with per-matter chains. |
| `proof-spine/release-gates.ts` | Defective | Never called; caller-supplied booleans. |
| `proof-spine/capability.ts`, `receipt.ts`, `hmac.ts` | Defective (for public verification) | HMAC; cannot be verified without the secret. |
| `proof-spine/manifest.ts`, `replay.ts`, `ledger.ts` | Unverified | Built and unit-tested in isolation; never invoked by the API. |
| `proof-spine/math/**` (31 files) | Unnecessary / misleading | See §3.3. |
| `math-certificates` (13 files) | Unnecessary | No production importers. |
| `apps/api` | Partial | 9 live routes, no auth, in-memory store, depends on a missing framework. |
| `apps/web` | Placeholder | Hard-coded data; no API calls. |
| `agent-counselor` | Partial | Review-queue domain types; no persistence or HTTP. |
| `brain` | Placeholder | Mock model only. |
| `key-management` | Partial | Ed25519 present; unused outside tests. |
| `identity` (OIDC) | Unverified | Real verification logic; not integrated. |
| `db` | Placeholder | Port interfaces only; no driver, no runner. |
| `vault` | Unverified | Small helpers; not integrated. |
| `public-verifier` | Defective | Requires the secret. |
| `zod`, `types/node`, `types/third-party`, fastify shim | Defective (test hygiene) | Stand-ins for real dependencies. |
| `supervision-quality` | Unverified | Large policy-evidence pipeline; reachable only via an unregistered route. |
| `liquidit`, `chessmanos`, `commercial-nexus`, `enbanc-v9-integration`, `montecito`, `platform-deactivation`, `enterprise-control`, `matter-recipes`, `clause-graph`, `sblc-*`, `source-integration-ledger`, `metrics`, `proof-runtime`, `proof-mesh`, `advisory-custody` | Unnecessary for v17 scope | Few or no production importers; outside the core accountability workflow. |

## 6. What v17 keeps from v16

The **product idea** (AI proposes; a named, authorized human approves; a deterministic server-side gate
authorizes; the record can be replayed and verified) and two **techniques** (canonical JSON hashing and
hash-chained event logs). No v16 source file is carried forward unchanged; the code was rewritten so that
every retained capability has a caller, a persistence path and a test.

## 7. Reproduction

```sh
# 1. Extract and verify (checks every file's byte count and SHA-256)
python3 -I tools/extract_codeseed.py <codeseed.md> v16src

# 2. Link workspace packages as pnpm would (no downloads)
node tools/link_workspace.mjs v16src

# 3. Build (TypeScript 6.0.3; set noUncheckedSideEffectImports=false to match TS 5.x)
tsc -b tsconfig.json --pretty false

# 4. Tests, as v16's own script runs them
node scripts/install-offline-fastify-shim.mjs && node --test build/tests/*.test.js

# 5. Call sites of the gate
grep -rn "evaluateReleaseGates" --include=*.ts .

# 6. Fetch calls in the web app
grep -rn "fetch(" apps/web/src

# 7. Files in the mathematically named or scoring packages (§3.3)
find packages/proof-spine/src/math packages/math-certificates/src packages/proof-runtime/src \
     packages/proof-mesh/src packages/metrics/src -type f -name '*.ts' | wc -l
```

`evidence/v16-baseline.txt` records the output of steps 4 to 7 from a re-run on 2026-11-20.

The extraction and linking helpers used for this audit are in `tools/` of the v17 repository.
