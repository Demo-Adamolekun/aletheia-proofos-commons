# Response to the v16 engineering review

Each item from the review forwarded by Nick Bulka, what v17 changed, and how to check it yourself.
"Check" commands assume `npm install && npm run build` has been run in the repository.

## "The release gate is never called by the app"

**Confirmed in v16** (`docs/V16_AUDIT.md` §3.1): `evaluateReleaseGates` was called only from a test, and
its inputs (`humanApprovalValid`, `redactionCleared`, `activeConsent`) were caller-supplied booleans.

**v17:** every protected action goes through `executeProtectedAction()`
(`src/server/proofspine/execution.ts`). In one database transaction it builds the gate input from stored
records (`snapshot.ts`), decides (`core/gate-decision.js`), signs and stores the decision, and only on
PERMIT creates the execution. The database refuses an execution without a PERMIT evaluation. Clients
cannot send authorization facts; the server rejects those fields by name.

**Check:** `node --test dist/tests/integration/acceptance-attacks.test.js` runs the build prompt's 12
attack classes (44 tests in 12 groups) against the real HTTP server, and `dist/tests/integration/architecture.test.js`
verifies there is exactly one execution path.

## "Cryptographically enforced, cannot be bypassed" is not true (HMAC with a shared secret)

**Confirmed in v16** (§3.2). Receipts, capabilities and tokens were HMAC tags, and the "public verifier" needed the secret.

**v17:** Ed25519 signatures over canonical JSON with domain separation. Key IDs derive from the public key.
Keys rotate, and rotation destroys the retired private key. Revocation is supported. Evidence exports as
one JSON file that **two independent verifiers** check offline: one in JavaScript, one in Python with its
own Ed25519 implementation. Neither needs the server, the database or any secret. HMAC remains in one
place where it is the right tool: authenticating webhook deliveries to a receiver that shares the secret.

On "cannot be bypassed": v17 does not make that claim. `docs/THREAT_MODEL.md` lists what is not
defended, including a compromised server operator. `docs/CRYPTOGRAPHY.md` §6 lists what a valid signature
does not prove.

**Check:** `node verifier/aletheia-verify.mjs <package.json> --trusted-keys <keys.json>` and
`python3 verifier/python/aletheia_verify.py <package.json> --trusted-keys <keys.json>`.
`dist/tests/integration/evidence-tamper.test.js` applies the build prompt's 8 required modifications
plus 10 more, and both verifiers reject every one.

## "The mathematical certificates are decoration"

**Confirmed** (§3.3), with one qualification: a few modules are honest elementary statistics, just
unused.

**v17:** all 66 files in v16's five mathematically named or scoring packages were removed; none was retained or replaced (reasons in
`docs/MATH_MODULE_DISPOSITIONS.md`). The cryptography that remains is listed with its property,
assumptions, limits and tests (`docs/CRYPTOGRAPHY.md` §1). A test fails if such modules reappear.

## "The UI is a placeholder"

**Confirmed** (§3.4). The console was 3 lines, and the app rendered hard-coded numbers with no API calls.

**v17:** a React 19 application (`web/`) that renders only data from the API. It covers sign-in, matters,
advisor suggestions, drafting with highlighted redaction findings, consent, redaction review, approvals,
a live release checklist, scheduled releases, the Proof Spine records, the hash-chain timeline, evidence
export, in-browser verification, replay, audit, and administration. Synthetic records are labelled.

**Check:** `node tests/e2e/workflow.e2e.mjs` drives Chromium through the whole workflow as four users and
then verifies the downloaded evidence offline. Screenshots are in `evidence/screenshots/`.

## "There is no AI"

**Confirmed** (A7). v16's only model adapter was a mock.

**v17:** two advisors.
- **Deterministic template advisor.** Labelled "Template, not an AI model" everywhere it appears. It lets
  the workflow run without sending client data anywhere.
- **Anthropic Messages API adapter.** Enabled only with an API key. Its output is schema-checked, and output
  that tries to assert authority is rejected.

**Not yet verified:** the adapter has been tested against a local stub of the documented response format,
not against the live API, because this build environment had no network access. Before relying on it,
run one live request with your own key (see `docs/DEPLOYMENT.md` §6).

## "Dependencies are faked for an offline build"

**Confirmed** (A6): stand-in `zod`, hand-written Node and React types, and a script that writes a fake
`fastify` into `node_modules`.

**v17:** no stand-ins. The server uses only Node built-ins (`node:http`, `node:sqlite`, `node:crypto`,
`node:test`), so there is nothing to fake. Type-checking runs against the real `@types/node`.
React and esbuild are the real packages. `package.json` pins exact versions.

## "The numbers don't line up" (migrations, in-memory store)

**Confirmed** (A5): 7 SQL files that nothing applied, and an in-memory store.

**v17:** one migration that the server applies at startup and checksum-verifies on every start. The data
lives in SQLite with the invariants written as triggers. The counts in this repository's documentation
are generated from the code and test runs (`docs/CLAIMS_AND_EVIDENCE.md`).

## Independent review of v17

After v17 was built and tested, a separate reviewer that had not seen it being built tried to break it and
to find claims the code did not support. It reported 14 confirmed findings and 2 suspected ones, two of them
high severity: a redaction
pattern that a crafted document could make run for hours (freezing the server), and an administrator who
could release a document alone by giving themself extra roles or resetting a reviewer's password. It found
no way for anyone else to get a release past the gate. Each finding, its fix and the regression test that
replays the reviewer's attack are listed in `docs/CLAIMS_AND_EVIDENCE.md` §12. Two findings are documented
limits rather than fixed: database write access defeats the chain-attestation check, and an administrator
can still create a fictitious account (`docs/KNOWN_LIMITATIONS.md`).

## Points about documents and business

The review also raised points about the deployment guide, the pilot, the customer, the market, the
timeline, compensation and litigation. Those are outside the code and this build does not try to
resolve them. One is relevant to the code: the v16 deployment guide promised "a fully deployed product
on the internet in 2–3 hours". v17's `docs/DEPLOYMENT.md` describes what has and has not been tested,
and `docs/KNOWN_LIMITATIONS.md` lists what remains before production use.
