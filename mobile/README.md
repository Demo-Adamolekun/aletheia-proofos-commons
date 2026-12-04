# mobile/

Home of the Phase One AgentCounselor mobile app (PHASE1-PLAN §2): a new
top-level tree in this repository, so the app shares the web platform's
licence, provenance, conformance harness, and generated artifacts instead
of forking them. Phase One is the independent, offline verification build
— no sign-in, no server component. Everything here is Classification C /
development-only / synthetic data only.

Layout (Phase One M0.3 + M2 + M3 shell + M4 verification):

- `index.ts`, `App.tsx`, `src/screens/`, `src/content/` — the app
  shell (M3): tab navigation (Home | Verify | Docs | Activity | More)
  and the drafted document screens (proposition, how verification
  works, known limitations, about), English only in this build by
  design — Spanish arrives from the shared locale files, never a
  parallel hand translation. `App.tsx` installs the production crypto
  provider at startup (`src/verification/install-provider.mjs`), so
  the shell and the verification build run the identical,
  conformance-gated stack.
- `src/verification/verify-samples.mjs` + `samples.mjs` +
  `activity.mjs` — verification proper (M4). The Verify tab runs the
  shared core on-device against the bundled sample packages (the
  pinned corpus: the flagship and the explorer set) and their
  published trust material — the flagship under its DEMONSTRATION
  test TSA root pin, labelled at the point of use. Strict
  (fail-closed) mode is the default; results render the claim lists,
  the five-claim status summary, every check, and the result limits
  in full; the JSON report (the CLI's shape, plus app, mode, trust
  material, and timestamp) is shareable from the device; the flagship
  tampering bench re-verifies altered copies and names the rejecting
  check. `verify-samples.mjs` is platform-neutral and is exercised in
  CI exactly as the app calls it (`tests/unit/mobile-m4-verify
  .test.ts`). The Activity tab shows the session's runs from
  `activity.mjs` — in-memory only, on-device, deletable, gone when
  the app closes. Not in this build: importing packages of your own
  and trust-anchor management (later Phase One steps; the strict
  parser entry point they will land on is `parsePackageBytes`).

- `src/i18n/en.json`, `src/i18n/es.json` — the shared EN/ES locale data,
  consumed by the mobile app (and available to any other client).
  First consumer: the Verify tab's verification flow, via
  `src/i18n/strings.mjs` (EN/ES toggle on that tab).
- `package.json`, `app.json`, `tsconfig.json`, `metro.config.js` — the
  Expo (SDK 58) / React Native project scaffold. Metro is configured
  for the repository layout: the app bundles the shared verification
  core from `../core`, never a fork. No icon/splash assets yet (they
  land with the M6 build preparation); no native build has been
  produced in this environment (no Android toolchain — PHASE1-PLAN §5).
- `src/crypto/subtle-provider.mjs` — the production crypto provider
  injected through the shared seam (`core/subtle.js`) on runtimes
  without WebCrypto: `@noble/hashes` + `@noble/curves` for SHA-2,
  Ed25519 and ECDSA, `jsrsasign` for RSA verify. The decision and its
  evidence are recorded in `docs/crypto-provider-decision.md`.
  Verification only — this code replays and checks; it cannot
  authorize anything.
- `conformance/` — the Phase One conformance harness v1 and its pinned
  corpus: `node conformance/run-conformance.mjs` (after `npm ci` in
  this directory) executes the 18 corpus items against the shared core
  with both the platform WebCrypto provider and the production mobile
  provider, comparing claim-for-claim, including the flagship
  fail-closed matrix. In CI it runs inside the Production CI unit
  suite via `tests/unit/mobile-conformance.test.ts`; a dedicated
  path-filtered workflow is prepared in `conformance/README.md`. The corpus items are
  byte-identical copies of the canonical artifacts named in
  `conformance/corpus/corpus-manifest.json` (`pathInRepo`), pinned by
  SHA-256; the harness verifies every pin on every run.
- `docs/` — mobile programme documents that live with the code
  (currently the crypto provider decision).

## Generated files — do not hand-edit

`src/i18n/*.json` are GENERATED from the web client's string sources by
`scripts/generate-i18n-json.mjs`:

- `strings` ← the `STRINGS` table in `web/src/i18n.tsx`
- `messages` ← the gate reason / check / status label tables in
  `web/src/messages.ts`

To change a string, edit the source under `web/src/`, then regenerate:

```
node scripts/generate-i18n-json.mjs          # regenerate
node scripts/generate-i18n-json.mjs --check  # drift gate (also covered
                                              # by tests/unit/i18n-mobile.test.ts)
```

The generator is fail-closed: an en/es key or `{placeholder}` mismatch in
either source, an unparsable table, or a duplicate key aborts generation
without writing. Hand-edits to the JSON will fail the drift gate.
