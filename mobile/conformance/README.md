# conformance/ — Phase One mobile conformance harness v1

`run-conformance.mjs` executes the pinned corpus in `corpus/` (18
items; every file's SHA-256 and size are verified against
`corpus/corpus-manifest.json` on every run) against the shared
verification core in `core/` — twice:

1. with the platform WebCrypto provider (the implementation the CLI
   and browser verifiers use), and
2. with the production mobile provider
   (`mobile/src/crypto/subtle-provider.mjs`) injected through the
   shared seam (`core/subtle.js`).

The two runs must agree claim-for-claim (valid, error count, and the
verified / unverified / warning claim sets), must equal the manifest's
expected record (itself the JS + Python claim-level agreement from the
M0.2 corpus pinning), and — for the explorer cases — must equal the
pinned precomputed JS outputs. The flagship package also runs the
fail-closed matrix: pinned TSA root verifies; unpinned fails closed on
the `timestamp` claim alone in strict mode and warns in ordinary mode;
tampered packages fail in both modes. Any disagreement exits 1: a
disagreement is a defect, never a weaker success.

Run it locally (Node 22):

```
npm ci --prefix mobile   # or: cd mobile && npm ci
node mobile/conformance/run-conformance.mjs          # human table
node mobile/conformance/run-conformance.mjs --json   # machine record
```

The harness makes no Hermes, JSC, emulator, or device claim: it runs
on Node, and on-device behaviour remains unproven until the M1 device
half can run (PHASE1-PLAN §5).

## CI wiring

The harness is a gate in the Production CI **Unit tests** job via
`tests/unit/mobile-conformance.test.ts`, which executes it as a child
process and fails the suite on any disagreement. (The provider's
libraries are root devDependencies so module resolution from
`mobile/src/crypto/` finds them in the root install; the mobile tree
keeps its own lockfile for the app build.)

A dedicated path-filtered workflow is the intended long-term shape.
It is prepared here so it can be installed verbatim under
`.github/workflows/mobile-conformance.yml` by a maintainer with
workflow-file write access:

```yaml
name: Mobile conformance
on:
  push:
    branches: [main]
    paths: ["mobile/**", "core/**", ".github/workflows/mobile-conformance.yml"]
  pull_request:
    paths: ["mobile/**", "core/**", ".github/workflows/mobile-conformance.yml"]
  workflow_dispatch:
permissions:
  contents: read
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
env:
  NODE_VERSION: "22.16.0"
jobs:
  conformance:
    name: Mobile conformance harness v1
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: npm
          cache-dependency-path: mobile/package-lock.json
      - name: Clean install from committed lockfile (mobile/)
        working-directory: mobile
        run: npm ci --no-audit --no-fund
      - name: Conformance harness (pinned corpus, both provider modes)
        working-directory: mobile
        run: node conformance/run-conformance.mjs
```

## The corpus

Items are byte-identical copies of the canonical artifacts named in
the manifest's `pathInRepo` fields (spec vectors, explorer records,
the flagship sample), copied so the app and the harness own a stable,
pinned sample set that cannot drift when the canonical artifacts are
regenerated. The flagship entry was pinned WT-PROVISIONAL during M0.2
and is merged on main since PR #42 with identical bytes (SHA-256
`bcbef4ec…`). The flagship's TSA root is a DEMONSTRATION/test PKI —
labelled as such in the manifest and wherever the app presents it.
The v3 conformance vectors file remains absent from main and is
recorded in the manifest's `absentInputs`; the harness is shaped to
swap it in when it lands.
