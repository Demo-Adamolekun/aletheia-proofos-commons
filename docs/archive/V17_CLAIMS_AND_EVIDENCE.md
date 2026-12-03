# Claims and evidence

The build prompt says: *do not claim that any component works unless its functionality is supported by
executable code and appropriate validation.* This document lists every requirement of the prompt and every
claim made elsewhere in this repository, the code that implements it, the test or recorded run that
supports it, and its status.

| Status | Meaning |
|---|---|
| **Verified** | An automated test or recorded run demonstrates it. The evidence column names the test or file. |
| **Verified, with stated limit** | Verified, but the guarantee has a boundary that is stated next to it. |
| **Implemented, not verified here** | The code or configuration exists but could not be executed in the build environment. |
| **Not implemented** | Stated so that nobody assumes it. |

Test references use the file name and the group or test title, for example
`acceptance-attacks` §6 means `tests/integration/acceptance-attacks.test.ts`, group "6. revoking required
consent". Integration tests start the real server on a real port with its own SQLite database and Ed25519
keys, and talk to it over HTTP with cookies and CSRF tokens, as the browser does
(`tests/helpers/harness.ts`). The only test-specific substitutions are a controllable clock and cheaper
password hashing; neither is reachable through the API.

## 1. Recorded runs

Every run below is reproduced by `scripts/verify-all.sh`, which writes the outputs to `evidence/`.
Environment: Linux, Node.js 22.23.5 (second run on 24.22.3), Python 3.13.18 (verifier also run on
3.11.18 and 3.12.3), Chromium 157 through Playwright 1.63.0, recorded 2026-11-20
(`evidence/environment.txt`).

| Run | Command | Result | Evidence |
|---|---|---|---|
| Build with strict type-check | `node scripts/build.mjs` | 0 type errors (TypeScript 6.0.3 strict, `noUncheckedIndexedAccess`, JavaScript checked too) | `evidence/build.txt` |
| Unit and integration tests | `node --test "dist/tests/**/*.test.js"` | 187 of 187 pass (14 files) | `evidence/test-run.txt` |
| Same tests on a second Node.js version | `ALETHEIA_SECOND_NODE=… scripts/verify-all.sh` | 187 of 187 pass on 24.22.3 | `evidence/node24-run.txt` |
| Coverage of server and core code | `--experimental-test-coverage` on the run above | 95.1 % of lines, 79.6 % of branches, 94.7 % of functions | `evidence/coverage.txt` |
| Python verifier unit tests | `python3 -I verifier/python/test_aletheia_verify.py` | 10 of 10 pass | `evidence/python-tests.txt` |
| Browser workflow | `node tests/e2e/workflow.e2e.mjs` | 15 of 15 steps pass; no console or Content-Security-Policy errors | `evidence/e2e-run.txt`, `evidence/screenshots/` (17 images) |
| Production file layout | `node scripts/runtime-smoke.mjs` | 40 of 40 checks pass (see §11) | `evidence/runtime-smoke.txt` |
| Mutation check | `node scripts/mutation-check.mjs` | 34 of 34 planted defects caught | `evidence/mutation-report.md` (recorded 21:36 UTC, before the last change: strict UTF-8 decoding in the verifiers, which no mutant touches; every other file in `evidence/` is from the final code) |
| Independent adversarial review | A separate reviewer with its own copy of the repository (§12) | 14 confirmed findings and 2 suspected; all resolved or documented | §12; `tests/integration/review-findings.test.ts` |
| v16 baseline | commands in `docs/V16_AUDIT.md` §7 | v16's own 95 tests pass; its gate is called only by a test | `evidence/v16-baseline.txt` |

## 2. Release gate: the seventeen mandatory requirements (prompt §3)

| # | Requirement | How v17 meets it | Evidence | Status |
|---|---|---|---|---|
| 1 | Centralized authorization enforcement service | `executeProtectedAction()` (`src/server/proofspine/execution.ts`) calls the pure decision function `decide()` (`core/gate-decision.js`) | `architecture`: "executeProtectedAction is reached only from the HTTP routes and the job runner", "the gate decision function is only invoked by execution, dispatch and replay" | Verified |
| 2 | Integrated into every protected execution pathway | The user, administrator and scheduled-job paths call `executeProtectedAction()`; the dispatcher calls `decide()` again before sending. A database trigger refuses any execution row without a PERMIT evaluation for the same action | `architecture`: "only the execution module creates executions and outbox messages"; `acceptance-attacks` §10, §11 | Verified |
| 3 | Reject caller-supplied authorization assertions | Strict request schemas; assertion fields refused with `AUTHORIZATION_ASSERTION_REJECTED` and logged; query strings and headers never read as authorization | `acceptance-attacks` §2, §3; `architecture`: "no server code reads v16-style authorization assertions", "the snapshot builder never reads the HTTP request" | Verified |
| 4 | Validate the identity and authority of the approving human | The approver is the signed-in user; the reviewer's account status and roles are re-read at evaluation time; proposers cannot approve their own action; the administrator role cannot approve or be combined with roles that can; a password set by someone else must be replaced before any use | `acceptance-attacks` §2, §4; `review-findings` §2 | Verified, with stated limit: an administrator can still create a fictitious account or take over a real one (§12, finding 2) |
| 5 | Enforce approval scope and expiration | An approval binds to the action, its revision, its content hash and the policy version, must postdate that version's latest activation, and expires after the policy's time limit. A rejection stands until withdrawn or the action is revised | `acceptance-attacks` §5; §8 "activating a new policy version invalidates approvals given under the old one"; `review-findings` §3, §13 | Verified |
| 6 | Enforce consent requirements | Consent records with scope, optional recipient, expiry and append-only withdrawal; checked at execution and again at dispatch | `acceptance-attacks` §6 | Verified |
| 7 | Enforce redaction clearance | A redaction review of the exact revision, acknowledging every finding; categories the policy blocks cannot be cleared | `acceptance-attacks` §7 | Verified |
| 8 | Resolve the applicable policy version | The active policy version is read and its hash checked at every evaluation; a tampered policy fails closed | `acceptance-attacks` §8 | Verified |
| 9 | Evaluate before protected execution | Evaluation and execution in the same transaction, in that order; the database refuses an execution without a PERMIT | `acceptance-attacks` §10 "the database refuses protected state written by any other code path" | Verified |
| 10 | Deny when required conditions are missing | `decide()` permits only when all 11 checks are present and pass; any exception yields DENY | `gate-decision` unit tests (40), including "no input crashes the function; garbage always yields DENY"; every `acceptance-attacks` group | Verified |
| 11 | Persist authorization decisions | Every evaluation, PERMIT or DENY, is signed, stored and attested in the matter's hash chain | `evidence-tamper` "remove a denial (evaluation) from the package"; browser step "denial recorded" | Verified |
| 12 | Explicit reasons for denials | Each denial carries reason codes; the interface shows plain-language text for each | `gate-decision` unit tests; browser step "plain-language reasons displayed" (screenshot 07) | Verified |
| 13 | Prevent duplicate execution | Unique execution per action, a prior-execution check in the gate, and idempotency keys | `acceptance-attacks` §9, §12 | Verified |
| 14 | Concurrent approvals and execution attempts | `BEGIN IMMEDIATE` serializes writers across processes; no `await` inside the transaction | `acceptance-attacks` §12 (25 simultaneous requests; revocation racing execution); `multiprocess` (two server processes, 20 requests) | Verified |
| 15 | No unexamined interval between evaluation and execution | Same transaction for local state; for external delivery, a second evaluation immediately before sending | `acceptance-attacks` §6 "consent revoked after execution but before delivery halts the release", §11 "the dispatcher re-checks authorization and halts…" | Verified, with stated limit: a withdrawal that commits during the network send itself cannot recall the message (`docs/AUTHORIZATION.md` §6) |
| 16 | Background jobs and administrative paths use the same mechanism | Scheduled jobs and the administrator route call `executeProtectedAction()` | `acceptance-attacks` §10 "the administrative execution route uses the same gate", §11 | Verified |
| 17 | Secure behavior when the database, policy or signing is unavailable | Fails closed with 503 and no partial state; dispatcher leaves messages queued | `fail-closed` (9 tests) | Verified |

**Transactional integrity.** Local state changes and the decision that authorizes them commit together or
not at all (`fail-closed`: "database locked by another writer: 503, no partial state, then recovers").
v17 does **not** claim that the database transaction and the external delivery are atomic. Delivery uses a
transactional outbox, leases and a stable idempotency key, which gives at-least-once delivery that a
cooperating receiver can deduplicate (`fail-closed`: "a worker that dies after sending but before
recording…", "a failure while sending is retried with the same idempotency key").

## 3. The twelve attack classes (prompt §3, critical acceptance test)

All 44 tests run against the real server over HTTP. Each attack test asserts that no execution row, no
outbox message, no delivered receipt and no delivery file was produced. Positive controls show that the
same setup succeeds when it is legitimate, so the denials are not caused by a broken fixture.

| # | Attack | Tests | Result |
|---|---|---|---|
| 1 | Omitting human approval | 2 | Blocked (`APPROVAL_MISSING`, or rejection recorded) |
| 2 | Forging approval data | 6 | Blocked: wrong role, approval in someone else's name, approval objects in the body, forged cookie, row inserted directly into the database, in-place edit refused by the database |
| 3 | Supplying `humanApprovalValid: true` | 2 | Rejected and logged; query string and headers ignored |
| 4 | Unauthorized reviewer | 4 | Blocked, including role removed or account disabled after approving, and self-approval |
| 5 | Expired or stale approval | 2 | Blocked |
| 6 | Revoking required consent | 4 | Blocked, including revocation between execution and delivery (release halted) |
| 7 | Omitting required redaction | 3 | Blocked |
| 8 | Modifying the applicable policy state | 5 | Blocked: only administrators change policy, hard floors hold, new versions invalidate old approvals, tampering detected, request-supplied policy rejected |
| 9 | Replaying an earlier authorization request | 4 | No second execution; keys and evaluations cannot be reused for another action |
| 10 | Calling alternative backend routes | 5 | No route, called by any role with an assertion-laden body, produces a protected effect; the database refuses protected state from any other code path |
| 11 | Triggering execution through background processing | 4 | Jobs go through the gate; the dispatcher re-checks |
| 12 | Concurrent duplicate requests | 3 | Exactly one execution and one delivery |

## 4. Signing and independent verification (prompt §4)

| # | Required capability | Implementation | Evidence | Status |
|---|---|---|---|---|
| 1 | Secure private key generation | Node's OpenSSL-backed `generateKeyPairSync("ed25519")` | `crypto-and-data` keystore tests; `cli` test (`init`) | Verified |
| 2 | Appropriate private key storage | PKCS#8 files, mode 0600 in a 0700 directory; encrypted with AES-256-CBC when `ALETHEIA_KEY_PASSPHRASE` is set; retired keys' private halves are deleted | `crypto-and-data`: file modes, "keystore with a passphrase encrypts private keys at rest" | Verified. Hardware or cloud key storage is recommended but not implemented (`docs/CRYPTOGRAPHY.md` §5) |
| 3 | Public key export | `aletheia keys export-trusted`, `GET /api/keys/trusted`, download button | `cli` test; runtime smoke test; browser step "downloaded … the public keys" | Verified |
| 4 | Stable key identifiers | `ed25519:` plus the first 32 hex digits of SHA-256 of the raw public key | `crypto-and-data` (identifier recomputed from the key) | Verified |
| 5 | Explicit signature algorithm | Every signature names `alg: "Ed25519"`, which is inside the signed bytes; verifiers refuse any other value | `evidence-tamper` "signature algorithm label" | Verified |
| 6 | Versioned evidence schemas | `aletheia.evidence-package/v1` and a `schema` field on every signed record | `evidence-tamper` "evidence format version"; `docs/EVIDENCE_FORMAT.md` | Verified |
| 7 | Deterministic canonical serialization | A restriction of RFC 8785, implemented separately in JavaScript and Python | `crypto-and-data`; Python `CanonicalTests`; `cross-implementation` (300 random values, byte-for-byte equal) | Verified |
| 8 | Signature generation | `src/server/crypto/signing.ts`, with a domain-separation prefix | Every signed record in every test | Verified |
| 9 | Independent verification | Two verifiers that share no code: JavaScript (WebCrypto) and Python (its own RFC 8032 implementation) | `evidence-tamper` "verifies in the Node verifier and in the independent Python verifier"; Python RFC 8032 vectors and agreement with OpenSSL on 40 random keys | Verified |
| 10 | Key rotation | `aletheia keys rotate` | `evidence-tamper` "records signed before a key rotation still verify…"; `cli` test | Verified |
| 11 | Verification of historical records | Retired keys stay in the trusted-keys file with their validity period | Same test | Verified |
| 12 | Explicit trust requirements | Verifiers need a trusted-keys file or a pinned fingerprint; the embedded keyset is untrusted unless explicitly allowed | `evidence-tamper` "verification fails closed without trusted keys", "verification by fingerprint pinning…", "a complete forgery signed with an attacker's key passes ONLY if you trust the keys embedded in the package" | Verified |
| 13 | Compromised or revoked keys | `aletheia keys revoke`; a revoked key fails every record it signed; the server refuses to sign without an active key | `evidence-tamper` rotation and revocation test; `fail-closed` signing-key tests; `cli` test (revoke, then rotate) | Verified |

**Independence.** The verifiers need only the package and the trusted-keys file: no access to the
application, its database, its private key, its environment, a login, or any network service. The runtime
smoke test downloads the single-file verifier and the Python verifier from the running server into an empty
directory and verifies there; the browser test does the same with files downloaded through the interface.
**Verified.**

**Tampering.** The eight modifications the prompt requires (approval identity, authorization decision,
policy version, execution outcome, evidence content, manifest, signature, signing key identifier) and ten
more (policy metadata, signature algorithm, format version, removing or reordering chain events, removing
a denial, hiding a consent withdrawal, changing an approval time, altering the sealed ledger record,
re-signing with a different key) are each rejected by both verifiers (`evidence-tamper`, 18 tests). Two
further tests cover validly signed but inconsistent packages: a manifest naming the wrong chain head, and a
signed PERMIT whose recorded inputs do not support it, which replay catches. After the independent review
(§12), both verifiers also reject files that different parsers would read differently (duplicate member
names, numbers such as `1.0` or `-0`), duplicated records, an edited notice, extra top-level members, and a
validly signed HALTED receipt whose code hides earlier unconfirmed attempts (`review-findings` §4, §5).
**Verified.**

**Cryptographic honesty.** What signatures do and do not establish, including the six points listed in the
prompt, is in `docs/CRYPTOGRAPHY.md` §6. This is a documentation requirement, not a testable property.

## 5. Mathematical modules (prompt §5)

All 66 files in v16's five mathematically named or scoring packages were removed; none was retained or
replaced (`docs/MATH_MODULE_DISPOSITIONS.md`; counts in `evidence/v16-baseline.txt`). The
`architecture` test "no decorative mathematics remains…" fails if such modules reappear. The mechanisms
v17 does use (SHA-256 over canonical JSON, Ed25519, hash chains, signed chain heads, scrypt, HMAC for
webhooks only, random tokens) are listed in `docs/CRYPTOGRAPHY.md` §1 with property, implementation,
assumptions, limits and validation. **Verified.**

## 6. The AgentCounselor application (prompt §6)

The browser test drives Chromium through the interface as four people in separate sessions. Capabilities
the browser test does not click through are covered at the API level, which the interface calls.

| Capability | Interface | Evidence | Status |
|---|---|---|---|
| Authentication | Sign-in, sign-out, password change (required before anything else when someone else set the password) | Browser test (every session signs in; the auditor must first choose a password, screenshot 17); `security` tests; `review-findings` §2, §8 | Verified |
| Role management | Administration page: create people, change roles, disable and enable accounts. Password resets are API-only | `security` "role boundaries…", "administrators cannot lock themselves out…"; `review-findings` §2; screenshot 11 | Verified at API level; the browser test only opens the page |
| Matter management | Create, view, edit, close | Browser steps "opened a matter" and "closed the matter" (screenshots 01, 16); `workflow` test; matter edit at API level only | Verified |
| Recommendation management | Template suggestion or AI advisor; adopt as draft | Browser step "advisor suggestion adopted as a draft" (screenshot 02); `advisor` tests | Verified (AI advisor against a stub only, §9) |
| Human review | Approve or reject with reasoning; withdraw | Browser step "reviewer cleared redaction and approved" (screenshot 05); `acceptance-attacks` §1, §4, §5 | Verified |
| Consent management | Record, inspect, withdraw | Browser step "recorded the client's consent" (screenshot 14); withdrawal at API level (`acceptance-attacks` §6) | Verified |
| Redaction management | Findings highlighted in the text; review form | Browser steps "findings highlighted", "reviewer cleared redaction" (screenshots 03, 05) | Verified |
| Policy evaluation | Release policy page; live checklist on each action | Screenshots 04 (checklist before approval) and 12 (policy page) | Verified |
| Release gate execution | Release button calls the server's gate | Browser steps "release permitted…" and "unapproved release denied…" (screenshots 06, 07) | Verified |
| Protected execution | Delivery and signed receipt shown | Browser step "release permitted, re-checked at dispatch, delivered, signed receipt shown" (screenshot 06) | Verified |
| Proof Spine records | Evidence tab, timeline with chain check, outcome panel | Screenshots 08, 09, 15, 16 | Verified |
| Evidence export | Full, or without document text | Browser step "auditor downloaded…" (full export); hashes-only export at API level (`evidence-tamper`) | Verified |
| Independent verification | In-browser verifier, downloadable verifiers | Browser steps "in-browser verification", "verified offline by the bundled Node verifier and the independent Python verifier" (screenshot 10) | Verified |
| Replay | Replay button on each recorded decision | Browser step "reviewer replayed the authorizing decision" (screenshot 15) | Verified |
| Audit history | Audit page: events, chain status, security log | Browser step "admin, policy and audit pages show live data" | Verified |
| Scheduled releases | Schedule form on the action page | `acceptance-attacks` §11 | Verified at API level only |

| User-experience requirement | Status |
|---|---|
| Every operational button invokes real functionality | Implemented: the client has no mock data; every button calls the API. The browser test exercises the buttons of the main workflow, not every button. |
| Every success notification corresponds to a real outcome | Implemented: success messages are shown only after the server confirms (`useAction` in `web/src/ui.jsx`). Exercised by the browser test for the notices it waits for. |
| Failed authorizations show an understandable reason without exposing protected information | Verified (screenshot 07); error responses carry codes and plain text, never stack traces or SQL (`security` "internal errors do not leak…"). |
| No fictional results presented as live | Implemented: there is no demo mode; all data comes from the server. |
| Synthetic records explicitly identified | Verified: the synthetic flag is shown in the interface and recorded in the signed manifest (`isSyntheticData`). |

**Acceptance criterion** (a representative matter from creation through approval, authorization, execution,
evidence export and verification, through the interface): **Verified** by the browser test.

Not verified: a formal accessibility (WCAG) audit, screen readers, browsers other than Chromium.

## 7. The Proof Spine records (prompt Part IV)

**ReleaseGateEvaluation** (`src/server/proofspine/records.ts`), signed, one per execution attempt and one
per dispatch re-check:

| Required information | Field |
|---|---|
| 1. Evaluation identifier | `evaluationId` |
| 2. Matter identifier | `matterId` |
| 3. Proposed action identifier | `actionId` (revision and content hash in `inputSnapshot.action`) |
| 4. Authenticated request identity | `requestIdentity.userId`, `requestIdentity.requestId`; `origin` (app, administrator, scheduled job, dispatcher) |
| 5. Approval references | `approvalRefs` (identifier and record hash) |
| 6. Consent references | `consentRefs` |
| 7. Redaction review references | `redactionReviewRefs` |
| 8. Policy identifier | `policyRef.policyId` |
| 9. Policy version | `policyRef.version`, `policyRef.definitionHash` |
| 10. Relevant input state | `inputSnapshot` and `inputSnapshotHash` |
| 11. Evaluation timestamp | `evaluatedAt` |
| 12. Decision | `decision` (PERMIT or DENY) |
| 13. Rationale | `checks` (11 named checks with outcome and detail), `reasons` |
| 14. Integrity information | Ed25519 signature envelope; record hashes; attestation event in the matter's hash chain |
| 15. Schema version | `schema: "aletheia.release-gate-evaluation/v1"`, `engine` name and version |

It is created only by `executeProtectedAction()` and the dispatcher, from database state
(`architecture` tests). Replay checks that the decision follows from the recorded inputs (`evidence-tamper`
"a validly signed evaluation whose recorded decision does not follow from its inputs is rejected by
replay").

**VerificationManifest**, **ExportReceipt**, **ReplayVerification**, **MatterLedgerRecord**: the prompt's
text is cut off partway through §8 (it ends at "3. Approval evidence"), so the fields of these four records
follow v16's own Proof Spine design. Their fields are specified in `docs/EVIDENCE_FORMAT.md`, all are signed,
all are exported, and all are checked by both verifiers (`evidence-tamper` "the package contains every
record type"; the browser test checks that the exported package contains the consent, replay, denial and
ledger records). **Verified.**

## 8. Security controls beyond the prompt

`security` tests (12): security headers on every response, HttpOnly SameSite=Strict session cookie (Secure
in production, checked by the runtime smoke test), CSRF token on every state-changing request, JSON-only
bodies, account lockout without revealing whether an account exists, idle and absolute session expiry,
role boundaries on every route, administrators unable to lock themselves out or escalate, limits on body
size, malformed JSON and prototype keys, no stack traces or SQL in errors, no path traversal out of the web
root, and the AI advisor disabled unless configured. Content-Security-Policy allows only same-origin
scripts; the browser test fails on any CSP violation. Added after the independent review (§12): password
checks off the main thread with bounded concurrency and a per-address failure limit, forced replacement
of passwords set by someone else, and the administrator role separated from every other role
(`review-findings` §2, §8). **Verified.**

## 9. AI advisor

The template advisor is deterministic and labelled "Template, not an AI model" (`advisor` tests; screenshot 02). The Anthropic Messages API adapter (`src/server/advisor/anthropic-advisor.ts`) sends a request in
the documented format, checks the output against a schema and rejects output that claims authority; it was
tested against a local stub server that returns the documented response format (`advisor` tests). **Not
verified against the live API**: the build environment had no network access. Run one request with your own
key before relying on it (`docs/DEPLOYMENT.md` §6).

## 10. Defects found by the tests during development

| Defect | How it was found | Fix |
|---|---|---|
| After revoking the last signing key, `aletheia keys rotate` failed, because the CLI opened the full application, which requires an active key | `cli` test | Key administration opens the keystore in an administration mode that does not require an active key |
| Records created in the same millisecond were listed in random order, so the dispatch re-check could appear before the execution it followed | Intermittent test failure | Every time-ordered query has a stable tie-breaker (`rowid`) |
| A delivered action's page said "Not releasable yet", because the live preview correctly reported `ALREADY_EXECUTED` | Reviewing the browser test's screenshots | Settled actions show their outcome and the decision that authorized them |
| Closing a matter reloaded the whole page, so the confirmation disappeared immediately | Extending the browser test | The page refreshes its data in place and keeps the confirmation |
| Two planted defects survived the first mutation run: a disabled chain-head comparison and a disabled manifest hash comparison for policy versions | `scripts/mutation-check.mjs` | Tests added: "a manifest signed by the real key but naming the wrong chain head…", "3b. policy version metadata" |
| Nine planted defects were not applied in an early mutation run, because the compiled code wrapped lines differently from the source | The mutation report | Patterns match regardless of whitespace, and a defect that cannot be applied now fails the run |
| Several documents gave different counts of v16's mathematical modules (28, 41, 61) | Re-counting for this document | Recounted with a reproducible command (66 files in five packages); all documents corrected |

## 11. Production file layout

The Dockerfile's runtime stage contains only `package.json`, `dist/`, `migrations/`, `core/` and
`verifier/`, with no `node_modules`. `scripts/runtime-smoke.mjs` copies exactly that set into an empty
directory and, with `NODE_ENV=production` and production password-hashing cost, runs `init` and `users add`,
starts `serve`, checks the page, its CSP and the downloads, checks that the command-line-issued passwords
must be replaced before anything else and replaces them, drives one release from draft to delivery over
HTTP (including a denial before approval), exports the evidence, verifies it with the bundled verifier, the
downloaded single-file verifier and the downloaded Python verifier (on each installed Python version),
checks that a one-character change is rejected, stops the server with SIGTERM, and runs `verify-chains` and
`backup`. **Verified** on Node.js 22.23.5 and 24.22.3 (`evidence/runtime-smoke.txt`,
`evidence/node24-run.txt`). The Docker image itself was **not built** (no Docker daemon).

## 12. Independent review

After the work above, a separate reviewer that had not seen v17 being built was asked to break it: to find
any way past the release gate, any tampering the verifiers accept, other security issues, and claims the
code does not support. It worked on its own copy of the repository and confirmed each finding with a
proof-of-concept script against a running server. It reported 14 confirmed findings (the last groups three
minor items) and 2 suspected ones, and found no way for anyone other than an administrator to get an
execution, an outbox message or a delivery past the gate.

Each finding below was then fixed or, where it cannot be fixed in this version, documented as a limit.
`tests/integration/review-findings.test.ts` replays the reviewer's attacks; its section numbers match the
finding numbers. New mutants in the mutation check (§1) confirm that the new tests catch the defects if
they return.

| # | Severity | Finding | Resolution | Evidence |
|---|---|---|---|---|
| 1 | High | A crafted document ("account" followed by thousands of spaces) made the redaction scan backtrack polynomially: 4,000 characters took 17 s, a maximum-size document hours, freezing the server (the scan also runs inside the gate's write transaction and in both verifiers). The date-of-birth and e-mail patterns had the same flaw in milder form | **Fixed.** All patterns rewritten so no two unbounded quantifiers compete; the e-mail local part is bounded at 64 characters. Same change in the Python verifier | `redaction-performance` (crafted maximum-size inputs for every detector, both implementations); `review-findings` §1; mutant "Scan pattern with competing quantifiers" |
| 2 | High | An administrator could release a document alone: grant themself caseworker and reviewer roles and approve through a second account they created, or reset a real reviewer's password and approve as that reviewer. A policy could also name `admin` as approver | **Fixed in part.** The admin role cannot be combined with any other role (API and database trigger); administrators cannot change their own roles or set their own password through administration; no policy may name `admin` as approver or redaction reviewer; a password set by anyone but its holder must be replaced before any other use, which locks the real person out of a taken-over account. **Not fixed:** an administrator can still create a fictitious account or take over a real one; this is now stated as a limit (`docs/AUTHORIZATION.md` §5, `docs/KNOWN_LIMITATIONS.md`) | `review-findings` §2; browser step "had to choose a password before anything else" (screenshot 17); mutants for both checks |
| 3 | Medium | A rejection silently lapsed after the approval time limit, after any policy activation, or when its author was disabled, and the rejecting reviewer could not record it again | **Fixed.** A rejection stands until its author withdraws it or the action is revised; a decision record that fails its integrity check blocks the release; a reviewer who withdraws a decision may record a new one (database trigger: one decision in effect per reviewer and revision) | `gate-decision` (5 new cases); `review-findings` §3; mutants |
| 4 | Medium | After a send whose outcome was unknown (timeout, crash), a later revocation produced a signed HALTED receipt reading as "nothing sent" while the recipient had the document | **Fixed.** Such a receipt carries `DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS`; both verifiers check that the code matches the attempt count; the interface and documents say "may have received it" | `review-findings` §4; mutant "Halted receipt always claims nothing was sent" |
| 5 | Medium | Both verifiers accepted duplicate JSON member names, so one file could show a person `HALTED` and a verifier `DELIVERED` | **Fixed.** Packages are parsed strictly (duplicates, non-integer numbers, negative zero, excessive nesting rejected) by both command-line verifiers and the browser | `review-findings` §5; mutant "Strict JSON parser accepts duplicate member names" |
| 6 | Medium | Replaying one evaluation twice made every later export of that matter fail verification (replay records were identified by the replayed evaluation) | **Fixed.** Each signed record type has its own identifier field, in the server and both verifiers | `review-findings` §6; mutant |
| 7 | Medium | A row inserted directly into the database together with a correctly linked chain event passed the "chain attestation" check, contrary to the documentation | **Documented.** The check is a consistency check, not a boundary: the chain has no secret. Database write access is outside the defended boundary, and the documents now say so (`docs/AUTHORIZATION.md` §3, `docs/THREAT_MODEL.md`, `docs/KNOWN_LIMITATIONS.md`). Signing or MAC-ing events with a key outside the database is listed as the remedy, not implemented | — |
| 8 | Low-medium | Unauthenticated sign-in requests ran production-cost password hashing on the main thread; a flood stalled every request for 3 to 10 s | **Fixed.** Password checks run off the main thread, at most 2 at a time with 16 waiting (429 beyond); 30 failures from one address in 10 minutes block that address | `review-findings` §8 (production cost; `/api/health` stays under 1 s during a flood) |
| 9 | Low | Verifiers accepted duplicated records, an edited `notice`, and extra top-level members | **Fixed.** All three rejected by both verifiers | `review-findings` §5; mutant "Verifier accepts duplicated records" |
| 10 | Low | The verifiers disagreed on numbers written `1.0` (JavaScript valid, Python invalid) and `-0` (the reverse) | **Fixed** by the strict parsing of finding 5: both reject both | `review-findings` §5 |
| 11 | Low | Blocking identifier categories were missed in common variants: an SSN without dashes or with dots, non-breaking hyphens, fullwidth digits, a card number with dots, "born 01/02/1990" | **Fixed in part.** Look-alike characters are mapped to ASCII before scanning and these formats are recognized. Deliberate disguise (words, zero-width characters) is still possible and is documented; the human review is the control | `redaction-performance` (third test); Python `test_lookalike_characters_and_common_formats`; cross-implementation scan cases |
| 12 | Low | Closed matters still accepted approval and consent withdrawals, contrary to "closed matters are read-only" | **Fixed.** Refused by the API and by database triggers. The rule is restated precisely: no new decisions after closing; audit records (exports, replays) are still added | `review-findings` §12; mutant |
| 13 | Low | Re-activating an older policy version revived approvals that a newer version had invalidated | **Fixed.** An approval counts only if given no earlier than the latest activation of its policy version | `gate-decision`; `review-findings` §13; mutant |
| 14 | Info | Malformed `%`-encoding in a cookie or path caused a 500; the bundle's source map was served; the evidence export is a GET request that records an event | **Fixed:** malformed encoding gives 400 or is ignored; no source map is built. **Accepted and documented:** the export GET (SameSite=Strict cookies stop cross-site use; an extra export record is harmless) | `review-findings` §14 |
| S1 | Suspected | A dispatcher lease (120 s) no longer than the maximum webhook timeout (120 s) could let a second worker resend mid-send, and the second receipt would fail its unique key and retry forever | **Fixed.** Leases last twice the webhook timeout plus 30 s (at least 120 s); a second worker that finishes the same message records nothing | `review-findings` §4, second test |
| S2 | Suspected | In fingerprint mode a key's revocation status came from the package itself, and `--fingerprint` silently overrode `--trusted-keys` | **Fixed:** the two options are mutually exclusive and fingerprint mode warns that revocation is unchecked. **Documented:** a fingerprint cannot convey revocation (`docs/EVIDENCE_FORMAT.md` §1) | `review-findings` §5, third test |

The reviewer also listed documentation claims the code did not support. Each was corrected: the
administrator claims (`AUTHORIZATION.md`, `THREAT_MODEL.md`, `DEPLOYMENT.md`); the direct-insert claim;
"activating a new version invalidates approvals" (now true, finding 13); "HALTED means nothing was sent"
(finding 4); "closed matters are read-only" (finding 12); the evidence-format rules on duplicate names,
identifiers and verifier agreement (findings 5, 6, 10); inconsistent counts of tamper cases (now 18
throughout), attack tests (44) and mathematical modules (66); a test file named in comments that does not
exist (now pointing to the real tests); this document, which did not yet exist when the review started;
the Python verifier not printing the limits statement (it now does, and both include it in JSON output);
"basic login throttling" (finding 8); the scan's place in the threat model (finding 11); and
`KNOWN_LIMITATIONS.md`, which now includes the limits above.

## 13. Not verified or not implemented

The complete list is `docs/KNOWN_LIMITATIONS.md`. The most important items:

- **Not run:** the Docker image, the compose file, the systemd unit and the Caddy example; the Anthropic
  adapter against the live API; Node.js versions other than 22.23.5 and 24.22.3; browsers other than
  Chromium; a formal accessibility audit.
- **Not implemented:** single sign-on and multi-factor authentication, a two-administrator rule for account
  changes, per-matter access restrictions, client-facing consent capture, external anchoring of chain heads
  (for example RFC 3161 timestamps), signed or MAC-ed chain events, hardware key storage, retention and
  deletion workflows, notifications, multi-tenancy.
- **Stated limits:** an administrator can create a fictitious account or take over a real one (visible, not
  prevented); database write access defeats the chain-attestation check; delivery is at-least-once; a
  withdrawal during the network send cannot recall the message; the redaction scan is pattern-based and is
  a safety net, not the control; a fully compromised server can rewrite history that was never exported or
  sealed.

## 14. Size

| Part | Lines |
|---|---|
| Server (TypeScript, `src/server/`) | 5,858 |
| Shared core (JavaScript, `core/`) | 1,734 |
| Web client (`web/src/`, including 816 lines of CSS) | 3,156 |
| Verifiers (Node.js command line 80, Python 1,299) | 1,379 |
| Database schema (`migrations/`) | 471 |
| Tests (`tests/`) | 3,600 |

For comparison, v16 contained 14,851 lines of TypeScript, most of it unconnected to a running application
(`docs/V16_AUDIT.md`).
