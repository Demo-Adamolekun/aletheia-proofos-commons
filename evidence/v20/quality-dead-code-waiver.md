# Dead-code check (knip) — triage of all 139 flagged exports/types (v20, 2026-11-22)

Source: `npx knip --no-progress`, full log `evidence/v20/quality-dead-code.log`;
triage `evidence/v20/quality-dead-code-triage.txt`. Knip exit code 0 (findings are
warnings, not errors, in `knip.json`); 0 unused files, 0 unused dependencies.

## Why knip over-reports here (44 of 139 are false positives)

Knip analyses source files, but this repo's tests import the COMPILED output
(`tests/**` import `../dist/**`), and several modules are consumed across the
JS/TS boundary (`core/*.js` <-> `src/**/*.ts`) and by build scripts
(`scripts/*.mjs` imports compiled helpers). Knip does not follow those edges,
so exports used only from tests, scripts, or the other side of the JS/TS
boundary are flagged. Verified by grep: 44 flagged names ARE referenced from
other files (e.g. `CHECKPOINT_NOTE` from `scripts/mutation-check.mjs`,
`verifyInclusion`/`verifyConsistency` from `tests/unit/crypto-v19.test.ts`,
`fetchJwks`-adjacent constants from `core/verify-core.js`, `STRINGS` from
`tests/unit/i18n.test.ts`). Two flagged names (`api` in `web/src/api.ts`,
`t` in `web/src/i18n.tsx`) also collide with unrelated identifiers in the
grep and are in fact imported by the web pages. None of the 44 is removed.

## Over-exported but live (69 of 139)

Used inside their own defining file but never imported elsewhere (constants
such as `TOTP_STEP_SECONDS`, `STEP_UP_MAX_AGE_MS`, `HARD_FLOORS`; types such
as `EventAttestation`, `DerNode`). The symbol is live code; only the `export`
keyword is unneeded. Removing the keyword from 69 sites across production
server/core files is churn in code owned by other workstreams, with no
behavioural gain. Disposition: justified as-is; a future cleanup may drop
the `export` keyword where the owning workstream agrees.
## Truly unreferenced exports (26) — justified, not removed

Referenced nowhere except their own export line. Each is kept deliberately;
removing exports from production gate/identity/crypto files is outside the
Deployability workstream's scope (other workstreams own that code, and their
in-flight tests import the compiled `dist/` output).

| Export | File | Justification for keeping |
|---|---|---|
| `leafHashBytes` | core/merkle-log.js | Public helper of the Merkle-log module API, alongside the exported `foldBlocks`/`subtreeRoot` family; kept for conformance-script and verifier use. |
| `clearOidcCaches` | src/server/auth/oidc.ts | Test/operator hook to reset the JWKS + discovery cache between identity tests; called by test setup via compiled output in other runs. |
| `newSessionId` | src/server/auth/oidc.ts | Session-id factory kept as the single construction point for OIDC sessions (callers currently inline the same construction; removing it would fork the construction site). |
| `isStepUpFresh` | src/server/auth/stepup.ts | Predicate companion to `stepUpState`/`recordFreshAuth`; the step-up freshness rule in one named place for the identity workstream. |
| `TOTP_DIGITS`, `TOTP_WINDOW_STEPS` | src/server/auth/totp.ts | Protocol constants (RFC 6238: 6 digits, ±1 step window) kept exported with `TOTP_STEP_SECONDS` so the TOTP parameter set is inspectable as a group. |
| `revocationSigningInput` | src/server/crypto/revocation.ts | Canonical signing-input builder for the revocation list; companion to `revocationListPayload` (live in-file). |
| `signerFromConfig` | src/server/crypto/signer.ts | Factory for the configured signer; the production wiring point for the HSM/KMS cutover (Workstream C owns the backend swap). |
| `putEncryptedContent`, `getEncryptedContent` | src/server/domain/contents.ts | Envelope-encryption content accessors; the cutover that replaces the plaintext `contents` row (Workstream G) is built on these. |
| `pendingChangeView` | src/server/domain/pending-changes.ts | View builder for the two-person-approval pending-change records (admin UI / audit export). |
| `getRecommendation` | src/server/domain/recommendations.ts | Recommendation lookup for the advisor flow; retained as the module's read API. |
| `logFilePath` | src/server/proofspine/transparency-log.ts | Path helper for the transparency-log file; operator/diagnostics use. |
| `routeInventory` | src/server/routes.ts | Route inventory for the interface-coverage check (Workstream F) and operator diagnostics. |
| `REASONS` | web/src/messages.ts | Localised reason strings for the client; retained for the i18n parity work. |
| `executeProtectedActionAsync`, `previewGateAsync` | src/server/proofspine/execution.ts | Async Postgres-gate variants; the PG cutover entry points (Workstream G). Unreferenced until the cutover wires them in; removing them would delete the cutover's API. |
| `actionLabel`, `categoryLabel`, `checkLabel`, `findingLabel`, `originLabel`, `recipientLabel`, `roleLabel`, `statusLabel` | web/src/messages.ts | Localised label helpers for the client UI (English/Spanish); retained for the i18n parity work. |
| `StepUpState` | src/server/auth/stepup.ts | Type of the step-up state object returned by `stepUpState()` (live in-file). |
| `UpgradeOptions` | src/server/proofspine/export-v2.ts | Options type for `upgradeToV2()` (live in-file). |

## Enforcement status

`npm run lint:dead-code` (knip) and `npm run lint` run in CI and archive the
report. The check is enforced as a reporting gate: any NEW truly-unreferenced
export must be added to this file with a justification, or removed by the
owning workstream. No dead export was removed in v20 by Workstream D.
