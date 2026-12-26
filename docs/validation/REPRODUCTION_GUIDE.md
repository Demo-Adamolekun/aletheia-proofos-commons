# Reproduction Guide — Aletheia ProofOS Commons

**EX-8 validation document set · Master Execution Directive §9**

How to reproduce the project's published validation results from a
clean checkout. Each procedure states its expected result; a result
that differs is a finding, and the register for findings is
`KNOWN_FAILURES.md` in this folder.

Environment used for the recorded results: Node.js 22, Python 3.12/3.13,
PostgreSQL 16 for the integration and security suites. The standalone
verifiers need no database, no server, and no network.

## 1. Verify an evidence package offline (both verifiers)

From the repository root:

```sh
node verifier/aletheia-verify.mjs tests/fixtures/flagship/flagship-package.json
python3 -I verifier/python/aletheia_verify.py tests/fixtures/flagship/flagship-package.json
```

Expected: exit 0 and a **valid** result from each verifier, with
identical claims detail. The full recorded procedure — including the
TSA package and the tamper experiment, in which a one-word change to a
copy of the package is rejected by both verifiers (exit 1) — is
`docs/VERIFICATION_DEMO.md`, executed 2026-11-27.

The same check runs without a checkout: the published sample records
in `site/explorer-records/` (one valid, one tampered, one signed with
a key the trusted set marks revoked) verify offline with both
verifiers; the exact commands and expected results are in
`docs/CHALLENGE.md`.

## 2. Run the test suites

```sh
npm ci
npm run test:unit          # unit suite
npm run test:python        # Python verifier tests
npm run test:integration   # requires PostgreSQL 16 (roles + migrations per the CI workflow)
npm run test:security      # adversarial, fail-closed, and tamper suites (PostgreSQL)
npm run test:e2e           # browser end-to-end workflow
npm run validate           # lint + typecheck + build + the suites above + model and differential checks
```

Expected: the counts recorded for the corresponding gate in
`TEST_MATRIX.md`. The Production CI workflow
(`.github/workflows/production-ci.yml`) is the standing gate; its
eleven named checks and the per-name judging rule are inventoried in
the matrix.

## 3. Check the source manifest

```sh
node scripts/source-manifest.mjs --check
```

Expected: no output and exit 0 — the committed manifest (RFC-063)
matches the tree. The manifest's declared scope excludes documentation
and the landing site by design; the scope is recorded inside the
manifest itself.

## 4. Reproduce the internal evaluation's verification steps

The internal evaluation of 2026-12-26
(`docs/assurance/INTERNAL_EVALUATION_2026-12-26.md` — an internal
evaluation by the project's steward, labelled as such) ran the
standalone verifiers against a fresh per-matter export from the live
demonstration. To reproduce its T3/T4 steps:

1. Sign in to the live demonstration with the public demo account and
   export one matter's evidence package.
2. Download the deployment's trusted-keys export in the same session.
3. Run both verifiers from §1 against the exported file, offline.
   Expected: exit 0, valid, with identical claims detail from each.
4. Change one word in a copy of the export and re-run both verifiers.
   Expected: exit 1, valid: false, the integrity claim group failed.

## 5. Environment limitations

- A Docker daemon is unavailable in some restricted sandboxes
  (kernel-level restrictions on network namespaces and overlay
  mounts). The image build is then reproduced through the Docker
  check in Production CI, which runs it on every change; see
  `KNOWN_FAILURES.md` (KF-07).
- In the internal evaluation's offline environment the Node verifier
  was executed under the Bun runtime; its output was identical to the
  Python verifier's on every package in that run, as recorded in the
  evaluation report.
- Test failures that occur only inside a restricted local sandbox
  (the SoftHSM/CMS environment class and the loopback-bind
  expectation) are recorded per run and are not product results;
  the CI picture on the same tree governs. See `KNOWN_FAILURES.md`
  (KF-11).
