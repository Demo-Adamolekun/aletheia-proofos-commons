# Coverage re-measurement (v20, Workstream G)

Measured 2026-11-23 ~00:03-00:15 UTC on a fresh `npm run build` of the current
tree (dist hashes: redaction-scan 5d254f3ca2…, verify-core 2f585fb5fd…,
gate-decision 6d2144b294…, web app.js a0b9f400d2… — identical to the tree the
47/47 mutation run used). Full suite in the coverage runs: 325 tests,
314 pass, 0 fail, 11 skipped (vs 308/302/6 at the earlier baseline — two new
test files were added since by sibling work: tests/integration/postgres-http-gate.test.ts
and tests/unit/tsa-cms.test.ts, whose Postgres tests mostly skip with no live URL).

## Server / core — targets ≥90% line, ≥80% branch

Two independent tools, same suite, same build:

| Tool | Line | Branch | Funcs |
|---|---|---|---|
| Node 24 built-in (`--experimental-test-coverage`, includes `dist/core/**` + `dist/src/**`) | 88.52% | 80.39% | 87.28% |
| c8 (`--include dist/core + dist/src`, `--all=false`) | 88.57% | 78.60% | 85.45% |

- **Line: MISS under both tools (~88.5% vs 90% target, short by ~1.4 pts).**
- **Branch: borderline — passes under Node's counting (80.39%) but misses
  under c8's (78.60%).** The two tools count branches differently (V8 vs
  Istanbul semantics); both numbers are reported, neither is hidden.
- **core alone PASSES both targets (c8): 91.24% line, 83.92% branch.**
  Per-file core: gate-decision 100/98.95, policy 100/100, redaction-scan
  100/90.24, canonical 98.43/97.29, merkle-log 98.86/81.81, cms 91.61/71.30,
  verify-core 81.93/80.00.
- Main drags (c8): `src/server/db` 70.23% line (the sibling's new Postgres
  gate code — pg-gate-fixture 13.91%, snapshot-pg 16.84%, events-pg 22.79%,
  records-pg 23.81%, execution-pg 36.04%, postgres.js 47.03%, pg-gate 50.00% —
  exercised only by Postgres-gated tests that skip without a live URL) and
  `src/server/proofspine` 72.51% line. Other dirs: http 97.85/81.39,
  src/server 96.35/80.78, advisor 94.80/75.00, domain 93.55/66.45, auth
  92.57/73.16, transports 92.50/80.00, crypto 89.42/76.35, mail 83.02/80.00.

Logs: `evidence/v20/coverage/server-coverage.log` (Node built-in),
`evidence/v20/coverage/server-coverage-c8.log` + `evidence/v20/coverage/c8/`
(c8 text + coverage-final.json).

## Client — target ≥80% line, actually measured

Method (per `evidence/v20/testing-notes.md` "Prepared tooling"): non-minified
bundle with external sourcemap built with esbuild (same flags as
`scripts/build.mjs` minus minify), swapped into `dist/web/assets/app.js`
for the e2e run only, e2e run with `ALETHEIA_E2E_BROWSER=chromium
ALETHEIA_E2E_JS_COVERAGE=1` (E2E PASSED, 5 V8 coverage entries), converted
with `evidence/v20/coverage/convert-client-coverage.mjs` (v8-to-istanbul
9.3.0, installed at /tmp/v8cov). The converter needed two fixes for 9.3.0,
now in the file: require the package main (no `lib/index.js` in 9.x) and
pass the PARSED sourcemap JSON (9.x `load()` reads
`rawSourceMap.sourcemap.sources` directly; a path string throws). The
shipped minified bundle was restored afterwards by `npm run build` and
verified byte-identical (sha256 a0b9f400d2…); the stray `app.js.map` was
removed so `dist/web/assets/` is back to `app.js` + `styles.css`.

| Scope | Line |
|---|---|
| Whole bundle as the converter counts it (incl. React) | 42.6% (10842/25469) |
| **web/src only (the client) — the meaningful number** | **60.5% (2900/4791, 17 files)** |
| web/src + core/* in the bundle (all first-party) | 60.0% (4915/8197) |
| node_modules (React et al.) in the bundle | 34.3% (5927/17272) |

- **Client: MISS (60.5% web/src vs 80% target).** The 42.6% whole-bundle
  figure is dominated by React's 16,049-statement production build
  (react-dom-client 34.3%) and must not be quoted as "client coverage".
- Lowest web/src files (one e2e happy-path flow only): Security.tsx 6.7%
  (20/297), PasswordReset.tsx 11.7% (19/162), Matter.tsx 21.7% (146/672),
  webauthn-client.ts 36.6%, Audit.tsx 37.5%, Action.tsx 38.7%. Highest:
  App.tsx 94.7%, Verify.tsx 93.4%, i18n.tsx 99.2%, messages.ts / nav.ts /
  Policy.tsx / main.tsx 100%.
- Path note: the summary JSON's file keys are mangled
  (`dist/home/hatch/workspace/.../web/src/...`) because the sourcemap's
  sources are relative to the /tmp build dir while v8-to-istanbul resolves
  them against dist/; file identities are still unambiguous.
- The converter exits 1 by design when the overall figure is < 80%
  (42.6% < 80%); the summary JSON was still written.

Logs: `evidence/v20/coverage/client-e2e.log` (E2E PASSED),
`evidence/v20/coverage/client-js-coverage.json` (raw V8 ranges),
`evidence/v20/coverage/client-convert.log`,
`evidence/v20/coverage/client-coverage-summary.json`.
