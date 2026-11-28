# Aletheia ProofOS v17 / AgentCounselor

A web application for legal aid organizations and other institutions that release documents with
consequences: letters to clients, records to third parties, filings with agencies. An advisor (a template,
or optionally an AI model) may suggest; staff draft; a reviewer approves the exact text. **The server, not
the person clicking, decides whether a release is authorized.** It makes that decision from its own
records, signs it with Ed25519, and produces an evidence package that anyone holding the institution's
public key can check offline, without the server.

Version 17 replaces v16's architectural prototype with working software. The v16 audit that motivated
each change is in [`docs/V16_AUDIT.md`](docs/V16_AUDIT.md); the point-by-point response to the
engineering review is in [`docs/BULKA_RESPONSE.md`](docs/BULKA_RESPONSE.md).

## Status

Pilot-grade, single institution per deployment. What has been verified, how, and what has not, is in
[`docs/CLAIMS_AND_EVIDENCE.md`](docs/CLAIMS_AND_EVIDENCE.md). In short:

- **Verified by automated runs** (outputs in [`evidence/`](evidence/)): a strict type-checked build; 187
  tests against a real HTTP server, real SQLite database and real keys, on Node.js 22.23.5 and 24.22.3,
  including the build prompt's 12 attack classes and 18 kinds of evidence tampering; a browser test of
  the whole workflow in Chromium; a smoke test of the production file layout; and a mutation check in
  which the tests caught 34 of 34 deliberately planted defects.
- **Independently reviewed:** a separate reviewer attacked the finished system. It confirmed 14 findings,
  two of them serious (a crafted document could freeze the server; an administrator could release a
  document alone). All were fixed or are documented as limits, and each attack is now a regression test
  ([`docs/CLAIMS_AND_EVIDENCE.md`](docs/CLAIMS_AND_EVIDENCE.md) §12).
- **Not run here:** the Docker image, the systemd unit and the reverse-proxy example (no Docker or systemd
  in the build environment), and the Anthropic API adapter against the live API (no network; it was
  tested against a local stub). See [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md).

## How a release works

1. A caseworker opens a matter and drafts an action: a letter to the client, a release of records to a
   third party, or a filing with an agency. An advisor suggestion can be used as the starting draft; it is
   recorded as advisory only and authorizes nothing.
2. On submission the server scans the exact text for identifiers such as Social Security, card and bank
   account numbers, and highlights them.
3. A reviewer who did not propose the action records a redaction review of that exact revision and
   approves or rejects it. Staff record the client's consent where the release policy requires it.
4. Someone with authority presses Release. In one database transaction the server builds the decision's
   inputs from stored records only, evaluates 11 checks against the active policy, signs and stores the
   decision (PERMIT or DENY, with reasons), and, only on PERMIT, records the execution and queues the
   delivery. A denial is shown with plain-language reasons.
5. Immediately before sending, the dispatcher evaluates the gate again. If an approval or consent was
   withdrawn in the meantime, it halts. Every outcome gets a signed receipt.
6. An auditor exports the matter's evidence package. Anyone can verify it offline with the institution's
   published keys, using either of two independent verifiers, one in JavaScript and one in Python.

## Quick start (local, synthetic data)

Requires Node.js 22.13 or later (tested on 22.23.5 and 24.22.3). Python 3.11 or later is needed only for
the Python verifier.

```sh
npm install                                   # React, plus build and test tools; the server itself has no npm dependencies
npm run build                                 # strict type-check, compile, bundle the web app and the downloadable verifier
npm run cli -- init --admin-email admin@example.org   # creates ./data, the signing key, the default policy;
                                              # prints the administrator's initial password once
                                              # (the administrator must choose a new one at first sign-in)
npm run cli -- seed-demo                      # synthetic users and matters, labelled as synthetic everywhere
npm start                                     # http://127.0.0.1:8080
```

`seed-demo` prints the demo users' passwords. Sign in as `caseworker@demo.invalid` to draft,
`reviewer1@demo.invalid` to review and approve, and `auditor@demo.invalid` to export and verify. Accounts
created any other way (command line, Administration page, password reset) must choose their own password
at first sign-in. The administrator role cannot be combined with any other role, so an administrator
never drafts, reviews or approves.

## Verifying an evidence package

The institution publishes its trusted-keys file (or the key fingerprints) through a channel verifiers
already trust. The package also embeds a copy of the keys; that copy is for convenience only and is not
trusted by default.

```sh
npm run cli -- keys export-trusted --out trusted-keys.json        # done once by the institution; publish it

node verifier/aletheia-verify.mjs evidence.json --trusted-keys trusted-keys.json
python3 verifier/python/aletheia_verify.py evidence.json --trusted-keys trusted-keys.json
```

Exit status 0 means valid, 1 invalid, 2 a usage error. The running application also offers a single-file
JavaScript verifier and the Python verifier for download, and can verify a package inside the browser.
The format is specified in [`docs/EVIDENCE_FORMAT.md`](docs/EVIDENCE_FORMAT.md), in enough detail to
write a third verifier.

## Tests and evidence

```sh
npm test                           # build, then all 187 tests (unit, integration over real HTTP, multi-process)
npm run test:python                # the Python verifier's own tests (RFC 8032 vectors and more)
npm run test:e2e                   # browser workflow; needs `npx playwright install chromium` once
node scripts/runtime-smoke.mjs     # production file layout, no node_modules, production settings
node scripts/mutation-check.mjs    # plants 34 defects and checks that the tests catch each one
scripts/verify-all.sh              # all of the above plus coverage; writes the outputs to evidence/
```

## Configuration and deployment

Every setting is an environment variable with a safe default; see [`.env.example`](.env.example).
Secrets have no defaults: signing keys are generated by `init`, and the optional Anthropic key must be
supplied. Deployment (systemd, container, reverse proxy, backups, key rotation and revocation) is in
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Repository layout

| Path | Contents |
|---|---|
| `core/` | Dependency-free JavaScript shared by the server, the browser and the JavaScript verifier: canonical JSON, the gate decision function, the policy schema, the redaction scan, package verification |
| `src/server/` | The server: HTTP, authentication, domain records, the Proof Spine (snapshot, execution, dispatcher, jobs, signed records, export, replay, ledger), keys and signing, advisors, delivery transports, the `aletheia` command |
| `migrations/` | The SQLite schema, with authorization and append-only invariants written as triggers |
| `web/` | The React AgentCounselor application |
| `verifier/` | The offline verifiers: Node.js command line, and an independent Python implementation |
| `tests/` | Unit, integration (real HTTP server), multi-process, cross-language and browser tests |
| `scripts/` | Build, runtime smoke test, mutation check, `verify-all.sh` |
| `deploy/`, `Dockerfile`, `docker-compose.yml` | Deployment templates (not executed in the build environment) |
| `evidence/` | Recorded outputs of every verification run, and the browser test's screenshots |
| `docs/` | The documentation listed below |
| `tools/` | Helpers used to extract and audit the v16 codeseed |

## Documentation

| Document | What it covers |
|---|---|
| [`CLAIMS_AND_EVIDENCE.md`](docs/CLAIMS_AND_EVIDENCE.md) | Every requirement and claim, the test or run that supports it, and what is not verified |
| [`AUTHORIZATION.md`](docs/AUTHORIZATION.md) | The release gate: inputs, the 11 checks, transactions, dispatch, residual risks |
| [`CRYPTOGRAPHY.md`](docs/CRYPTOGRAPHY.md) | Each cryptographic mechanism with its property, assumptions, limits and tests; what signatures do not prove |
| [`EVIDENCE_FORMAT.md`](docs/EVIDENCE_FORMAT.md) | The evidence package and the verification algorithm |
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Layers, runtime, the five Proof Spine records, request lifecycle |
| [`THREAT_MODEL.md`](docs/THREAT_MODEL.md) | Assets, adversaries, threats, controls, and what is not defended |
| [`DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Installation, configuration, operations |
| [`KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md) | What remains before production use |
| [`V16_AUDIT.md`](docs/V16_AUDIT.md) | The audit of v16, with reproduction commands |
| [`BULKA_RESPONSE.md`](docs/BULKA_RESPONSE.md) | Each point of the v16 review and what changed |
| [`MATH_MODULE_DISPOSITIONS.md`](docs/MATH_MODULE_DISPOSITIONS.md) | What happened to each of v16's mathematically named modules |
