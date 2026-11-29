# Technical Audit — Aletheia ProofOS Commons v22

**Scope.** An independent, read-only audit of the v22 source tree at commit
`2bd15c6` (the head at the time of the audit), carried out before any new
functionality is added. The audit read the actual code, migrations, workflow
file, and documentation, spot-checked the claims in `BUILD_VALIDATION.json`
against the tree, and re-ran a small number of checks itself (listed in
section 8). No source code was changed. Nothing in this audit changes the
project's classification.

**Verdict, unchanged.** Weighted score **8.39 / 10** (the project's own
weighted framework). **Classification C — development-only / pilot with
synthetic data only. NO-GO for production.** The governing principle stands
as written in the code and docs: *the brain may improve; the Proof Spine
must authorize.* The advisory layer (template or AI advisor) can only
suggest; only the release gate can authorize a protected action, and this
audit found that separation intact in the code paths examined.

**Headline result.** No defect was found that would let an unauthorized
release execute, forge a verification result, or read another tenant's data
in the paths examined. The material findings are of a different kind: one
documented feature (multi-tenant execution) is broken in the fail-closed
direction under the production database role; one headline v22 improvement
(the v2 evidence export with its bound revocation list) is not reachable
from the running server at all; and several guarantees rest on narrower
conditions than their surrounding prose suggests. Counts: **0 P0, 4 P1,
10 P2.** Every defect below gives a location, the evidence, the impact, a
suggested fix (not implemented), and the verification that would confirm
the fix.

---

## 1. What was verified — the Proof Spine invariants

The audit checked the invariants that the Proof Spine depends on, in code
(not only in the validation record):

| Invariant | Status | Evidence |
|---|---|---|
| A protected execution exists only behind a PERMIT evaluation, enforced in the database as well as in code | **Verified** | `migrations/pg/001_initial.sql` trigger `executions_require_permit` (an execution row requires a PERMIT, execute-phase evaluation for the same action); append-only triggers (`forbid_change`) on evidence tables; `actions_status_check` requires receipts for delivered/halted/failed states. Mutation check #23 kills the suite when the SQLite equivalent of this trigger is removed. |
| The gate decision is a pure, deterministic function that never throws and fails closed | **Verified** | `core/gate-decision.js`: `decide()` wraps `evaluate()` and returns DENY with `POLICY_EVALUATION_ERROR` on any internal error. A PERMIT requires every check in `CHECK_IDS` to be present and passed (`finish()` recomputes completeness). |
| The 11-state authorization state machine has no edge from an unauthorized state to execution | **Verified** | `src/server/proofspine/authorization.ts` (`AUTHORIZATION_TRANSITIONS`): `denied`, `failed`, `revoked`, `verified` are terminal; the only path to `executed` is `authorized -> executing -> executed`. The same edge table is enforced a second time by the database trigger in `migrations/pg/011_v22_authorization_tenant.sql`, which also forbids changes to every binding column and forbids DELETE. The SQLite mirror (`migrations/009_v22_authorization_tenant.sql`) carries the same table. |
| Authorizations are single-use | **Verified (by construction on the Postgres path)** | `src/server/proofspine/execution-pg.ts`: the authorization row is minted and consumed (`authorized -> executing -> executed`, `executionsUsed = 1`) inside the same SERIALIZABLE transaction as the evaluation and the execution row. `evaluation_id` and `execution_id` are UNIQUE in migration 011, and the row update in `authorization-pg.ts` is guarded by the expected prior state, so a concurrent second consumption updates 0 rows and fails. See P2-3 for an important qualification about the binding validator. |
| Replay of an earlier authorization does not execute twice | **Verified** | Idempotency records are keyed by (user, key) in `execution-pg.ts`; the same key replay returns the recorded response, the same key for a different action is rejected (422). Database-level duplicate-execution guards and the gate's `ALREADY_EXECUTED` check provide the second layer. See P2-6 for a minor inefficiency in the concurrent case. |
| Event chains are authenticated, and attestations are verified as of the event's own time | **Verified** | `src/server/events.ts:453` and `src/server/proofspine/events-pg.ts:188` both call `verifyEnvelope(..., { nowIso: e.occurredAt })` — the chain-clock fix (defect D31) is present in **both** chain checkers, so a legitimate attestation is not rejected as signed-in-the-future when the checking clock has moved past the event. The `signedAt === occurredAt` field check remains, so this does not open a backdating hole within the chain rules. |
| A revoked key's signatures are rejected by the independent verifiers | **Verified (logic); not re-run end-to-end by this audit** | `core/verify-core.js` `verifyEnvelope` returns `KEY_REVOKED` for a key whose trusted-keys status is revoked and `KEY_REVOKED_BY_LIST` for a key named by a signature-verified revocation list; embedded and external lists are unioned, never substituted, and a list whose signature fails is an error, not a silent downgrade. The v2 manifest's `revocationListHash` binding is checked before the embedded list is applied (`core/verify-core.js:532-538`). This audit did not itself run a revoked-key package through both verifiers — see section 7. |
| Deterministic replay of a recorded evaluation | **Verified (code)** | `src/server/proofspine/replay.ts`: replay re-runs `decide()` on the stored snapshot under the recorded policy version and requires signature validity, snapshot-hash match, policy-definition-hash match, and field-by-field equality of decision, reasons, and checks before reporting `matches: true`. It is explicit about what it does not prove (that the recorded inputs were truthful). |
| Tenant isolation in the gate itself | **Verified** | `core/gate-decision.js` (check 7): when both the requester and the matter carry a tenant and they differ, the decision is DENY with `REQUESTER_TENANT_MISMATCH`. The snapshot builders (`snapshot-pg.ts:152-154`) choose the requester's tenant so that a mismatch can only DENY, never PERMIT. See P1-1 for the separate row-level-security defect, which breaks availability, not isolation. |
| Migration 012 (empty tenant context) is present and correct | **Verified** | `migrations/pg/012_tenant_rls_empty_context.sql` recreates all three tenant policies from migration 011 with `COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default')` in both USING and WITH CHECK. The header's root-cause account (a transaction-local setting restoring to the empty string rather than to unset on a pooled connection) is consistent with the failure it describes, and the fix does not widen any tenant's view: an empty context names no tenant, so falling back to `default` matches migration 011's documented intent. |
| The run #32 multiprocess fix is present in the Postgres dispatcher | **Verified** | `src/server/proofspine/dispatcher-pg.ts:457-503` (`runPgOutbox`): only the `processPgOutbox` call is wrapped; on a post-claim throw the message is re-queued with bounded backoff (`min(300, 2 ** attempts)` seconds) and the execution is restored to `pending_dispatch`, instead of stranding behind its 120-second lease. The claim transaction keeps SERIALIZABLE isolation. CI run #37 went 10/10 green on this code. See P1-3: the sibling SQLite dispatcher does not have the equivalent protection. |
| The advisory layer cannot authorize | **Verified** | Recommendations are produced by `src/server/advisor/*` and stored as recommendations only; no route from a recommendation reaches the gate except through the ordinary execute path with its own approvals, consent, and redaction checks. The Anthropic adapter's output is validated before use (and, per `docs/DEPLOYMENT.md` section 6, has only ever been exercised against a local stub — see section 6). |
| Production startup refuses a file signing key | **Verified** | `src/server/config.ts:121-122` (`productionSecurityViolations`, enforced by `loadConfig` when `NODE_ENV=production`) plus `signerFromConfig` refusing a file keystore in production. The key service (`src/server/crypto/key-service.ts`) keeps the private key on a PKCS#11 token, refuses export (403 for every key), compares its bearer token in constant time, and binds loopback by default. See P2-5 for the non-production default. |

### Invariants this audit could NOT verify

- **That the full test suite passes at this head.** The 573 pass / 0 fail /
  1 skipped figure (of 574, on Postgres) comes from the validation record
  and from CI runs #31 and #37; this audit did not re-run the suite (no
  Postgres instance was available to it) and did not re-run the mutation
  check (55/55 killed, from CI run #24 / the recorded run of 2026-11-28).
- **Anything requiring a container.** `docker compose up` has never run
  anywhere — not in this audit, and not before it (section 6).
- **Revoked-key agreement between the two independent verifiers** on a live
  revoked-key package (section 7).
- **Client coverage in CI.** The 86.9% branch figure is a local measurement
  (reproduced exactly by this audit — section 8); the CI job that would
  verify it had not produced a green verdict at the time of the audit
  (run #47 in progress).
- **The human gates.** Independent penetration test, screen-reader audit,
  and auth/crypto review are all still pending; the briefs in
  `docs/human-gates/` are prepared and unexecuted.

---

## 2. P0 defects — could undermine a core guarantee

**None found** in the scope of this audit (static review of the Proof Spine,
crypto, migrations, dispatcher, and verifiers, plus the targeted re-runs in
section 8). This is a scoped statement, not a proof: the audit did not
re-run the full suite, did not run the system against Postgres, and did not
exercise any container deployment. The adversarial and acceptance test
suites in the tree (which were green in CI runs #31 and #37) cover attack
classes this audit only read.

---

## 3. P1 defects — material correctness or security gaps

### P1-1. Row-level security context is set too late: non-default tenants cannot execute under the production database role

- **Location:** `src/server/proofspine/execution-pg.ts:98` (action lock
  query), `src/server/proofspine/snapshot-pg.ts:138-161` (snapshot reads and
  the `set_config` call), and the same pattern in the dispatch recheck
  (`src/server/proofspine/dispatcher-pg.ts`, `recheckDispatchPg`).
- **Evidence:** The gate transaction's first statement locks the action row
  (`SELECT id FROM actions WHERE id = $1 FOR UPDATE`). The snapshot builder
  then reads the action and the matter **before** it sets the tenant
  context (`SELECT set_config('aletheia.tenant_id', $1, true)` at
  `snapshot-pg.ts:161`). Until that call, the transaction runs under
  whatever tenant context the pooled connection already carries — which,
  after migration 012, resolves to the `default` tenant (unset and empty
  both map to `default`). The application connects as the `aletheia_app`
  role in the documented deployment (`docker-compose.yml`,
  `ALETHEIA_POSTGRES_URL`), and migration 011 enables row-level security
  on `matters`, `actions`, and `release_authorizations` for that role.
  A non-default tenant's action row is therefore invisible to the lock
  query, and execution fails with "Action not found" (404) before the
  snapshot is ever built. The same ordering affects the gate preview and
  the dispatch recheck. All existing tests use the `default` tenant (the
  tenant tests are unit tests of the pure binding validator and the gate;
  no Postgres test executes as a non-default tenant under the app role),
  so CI green is consistent with this defect.
- **Impact:** The multi-tenant feature added in v22 does not work for any
  tenant other than `default` in the documented deployment. The failure is
  fail-closed — it denies service; it does **not** leak data or permit a
  cross-tenant release, and the gate's own tenant check remains the real
  isolation enforcement. It is a P1 because a documented, security-relevant
  feature is silently broken in exactly the configuration (app role + RLS)
  that production is supposed to use, and the failure mode (404) gives an
  operator no hint that tenant configuration is the cause.
- **Suggested fix:** Resolve the tenant before the first RLS-filtered read.
  For example: load the requester's tenant memberships (the `users` and
  `user_tenants` tables are not RLS-filtered) and set the context from
  them before the lock query, then fail closed if the matter's tenant —
  read after the context is set — is not the context tenant; or provide a
  narrowly-scoped lookup (for example a SECURITY DEFINER function that
  returns only an action's tenant id) used solely to set the context.
  Apply the same ordering to the preview and dispatch-recheck paths.
- **Verification that would confirm the fix:** An end-to-end Postgres test,
  run as the `aletheia_app` role with RLS active, that creates a second
  tenant, a member user, a matter and an action in that tenant, and
  executes, previews, and dispatches successfully — plus a negative test
  that a non-member still cannot see or execute the action.

### P1-2. The v2 evidence export is not reachable from the running server, so the v22 revocation binding never reaches a real export

- **Location:** `src/server/routes.ts:979-995` (the evidence-package
  endpoint), `src/server/proofspine/export.ts:172` (v1 format),
  `src/server/proofspine/export-v2.ts:83,130` (the v2 builder and the
  `revocationListHash` binding).
- **Evidence:** The HTTP endpoint serves packages built by
  `buildEvidencePackageAsync`, which produces the v1 format
  (`aletheia.evidence-package/v1`). The v2 builder
  (`buildEvidencePackageV2` / `upgradeToV2`) — the code that embeds the
  signed revocation list, commits the manifest to it via
  `revocationListHash`, and attaches the CMS timestamp and transparency
  proof — has **no caller anywhere in `src/` or `scripts/`**; only tests
  import it. The v2 package used in `docs/VERIFICATION_DEMO.md` is a test
  fixture (`tests/fixtures/tsa/v2-package-cms.json`), not a server export.
- **Impact:** The v22 fix for the stale-revocation-list problem (defect D1:
  a swapped or stale embedded list cannot be detected) is real, tested
  code — but it is not on the path a user actually takes. Every package
  the server produces today is a v1 package, for which the verifiers can
  only warn that an embedded revocation list is unbound. A reader of the
  release notes could reasonably believe exported packages carry the
  binding; they do not.
- **Suggested fix:** Wire the export endpoint (and any CLI export) to the
  v2 builder, passing the institution's current signed revocation list,
  and keep the v1 builder only as the internal first stage it already is
  inside `buildEvidencePackageV2`.
- **Verification that would confirm the fix:** Export a package from a
  running server, confirm its format is v2 and that the manifest's
  `revocationListHash` equals the digest of the embedded list; then swap
  the embedded list for a different validly-signed list and confirm both
  independent verifiers reject the package with the binding error.

### P1-3. The SQLite dispatcher does not have the run #32 post-claim protection

- **Location:** `src/server/proofspine/dispatcher.ts:124-141`
  (`Dispatcher.runOnce`), contrasted with
  `src/server/proofspine/dispatcher-pg.ts:457-503`.
- **Evidence:** The Postgres dispatcher was fixed so that a throw after a
  message is claimed re-queues the message with bounded backoff instead of
  stranding it behind its lease (verified in section 1). The SQLite
  dispatcher's loop calls `await this.process(claimed)` with no equivalent
  protection: a throw after the claim propagates out of `runOnce`, and the
  message stays `claimed` until its lease expires.
- **Impact:** Scoped, and stated plainly: in the documented production
  shape this path is not used — when the Postgres gate is attached,
  `runOnce` delegates entirely to the Postgres dispatcher, and the server
  requires Postgres. The defect affects development and test runs on the
  SQLite store, where a stranded message looks like a lost delivery and
  can mask real bugs during evaluation. It is the same defect class as a
  production incident that took a CI cycle to diagnose, left unported to
  the sibling implementation.
- **Suggested fix:** Give the SQLite loop the same post-claim handling:
  catch a processing throw, re-queue with the same bounded backoff, and
  restore the execution to `pending_dispatch`.
- **Verification that would confirm the fix:** The multiprocess/failure
  test shape used for the Postgres fix, run against the SQLite dispatcher:
  force a throw after the claim and assert the message is retried promptly
  rather than waiting out its lease.

### P1-4. A re-sent webhook delivery can be delivered twice; one code comment overstates the protection

- **Location:** `src/server/proofspine/dispatcher-pg.ts:465` (the comment
  in `runPgOutbox`), `src/server/transports/transports.ts` (the two
  transports).
- **Evidence:** The re-queue comment says a re-send after an unconfirmed
  send "cannot double-deliver", citing the file transport's deduplication
  by idempotency key. That is true for `FileTransport`, which suppresses a
  duplicate and reports `ALREADY_DELIVERED`. `WebhookTransport` has no
  deduplication of its own: it sends an `Idempotency-Key` header and
  relies on the receiving system to honor it. `docs/DEPLOYMENT.md`
  (section 5, step 4) does state that obligation to operators — a webhook
  receiver "must honor `Idempotency-Key`" — so the residual risk is a
  documented contract. The unqualified comment, however, describes a
  stronger guarantee than the webhook path provides: if the first send
  reached the receiver but its receipt transaction failed, the retry will
  POST the same delivery again, and a receiver that ignores the header
  will process it twice.
- **Impact:** For webhook deployments, a duplicate delivery of a released
  document to a non-conforming receiver is possible in exactly the
  crash window the re-queue fix handles. The signed receipt honestly
  distinguishes "nothing sent" from "after unconfirmed attempts", so the
  duplication would be visible in the evidence — but not prevented.
- **Suggested fix:** Qualify the comment to name the condition (file
  transport, or a webhook receiver that honors `Idempotency-Key`), and
  consider recording a durable "send attempted" marker before the send so
  a retry can distinguish "never sent" from "sent, unconfirmed" without
  relying solely on the receiver.
- **Verification that would confirm the fix:** A test with a recording
  webhook receiver that ignores the idempotency header, a forced failure
  after a successful first send, and an assertion about what the second
  attempt does — whichever behavior the project decides is correct, the
  test should pin it and the comment should match it.

### Post-audit resolution of the P1 defects (2026-11-29)

The audit above is a dated record at commit `2bd15c6` and is not rewritten.
The four P1 defects were fixed later the same day in commit `5466b5c6`
("Fix P1 defects: RLS tenant context ordering, v2 evidence export wiring,
SQLite dispatcher re-queue, webhook idempotency", 18 files). Local
verification on the fixed code: full node suite on PostgreSQL, 585 tests,
583 pass / 0 fail / 2 skipped (baseline 574: 573 pass / 1 skipped). CI
confirmation: run #53 (head `5466b5c6`) finished 9/11 with Integration and
Docker green; run #54 (head `c68c7652`, which adds the fixes for run #53's
two unrelated failures) finished 11/11 — the first fully green run on code
containing the P1 fixes.

- **P1-1 — FIXED.** Tenant context is now resolved before any RLS-filtered
  read: a resolver probes the action under each candidate tenant from the
  non-RLS membership tables and sets the matter's tenant context,
  fail-closed to not-found. The new regression test
  `tests/integration/postgres-tenant-rls.test.ts` fails on the unpatched
  code and passes on the fix; it passed in run #53's Integration job and
  again in run #54.
- **P1-2 — FIXED.** The HTTP export route now serves the v2 evidence
  package with the signed revocation list bound into the manifest
  (`buildEvidencePackageV2` wired into the export route;
  `currentRevocationList` helper). Two completion gaps found during the
  fix were also closed: trusted-keys publishing now includes the event
  keystore, including the key-service signer in key-service deployments.
  The new test `tests/integration/evidence-export-v2.test.ts` verifies the
  v2 format, the manifest binding, and dual-verifier acceptance/rejection
  through the real route; run #53's and #54's Docker jobs exercised the
  export end-to-end in a key-service deployment.
- **P1-3 — FIXED.** The SQLite dispatcher's `runOnce` now mirrors the
  Postgres re-queue protection: on a post-claim throw the execution is
  restored to `pending_dispatch` and the outbox row is re-queued with the
  same bounded backoff. Regression coverage in
  `tests/integration/v21-proofspine-async.test.ts` fails on the unpatched
  code and passes on the fix.
- **P1-4 — CLAIM CORRECTED (no transport change needed).** Investigation
  showed retries already reuse a stable `Idempotency-Key`, minted once per
  execution and transmitted verbatim; the overstated comments were
  corrected to state the guarantee precisely: exactly-once for the file
  transport; at-least-once with a stable key for webhooks, so a receiver
  that honors the header can deduplicate and a receiver that ignores it
  may process a retry twice. The new `tests/unit/webhook-transport.test.ts`
  pins the key's stability.

None of this changes the audit's verdict for its own snapshot, and it does
not change the project's classification: Classification C, weighted score
8.39, stands.

---

## 4. P2 defects — quality and robustness

### P2-1. Dispatch freshness check has two narrow blind spots (one already admitted in the code)

- **Location:** `src/server/proofspine/dispatcher-pg.ts:173,179`
  (`verifyDispatchFreshnessPg`).
- **Evidence:** Revocations are detected with
  `created_at > recheckedAt`, comparing millisecond timestamps as text. A
  revocation recorded in the same millisecond as the recheck timestamp is
  not detected by this check (it would still be caught by the next
  dispatch attempt's full gate re-evaluation, and the execution must still
  be `pending_dispatch`). Separately, the function's own header comment
  admits that a redaction review arriving between the freshness commit and
  the send is not caught here. The residual window between the freshness
  transaction's commit and the transport send is likewise documented as
  narrowed, not closed — that honesty is correct and should stay.
- **Impact:** Very small in practice (same-millisecond timing, plus a
  documented residual window), but the freshness check is the last line
  before a send, so its exact limits matter.
- **Suggested fix:** Compare against a transaction sequence or a
  `>=` bound combined with the recheck evaluation's own recorded state,
  rather than a strict text `>` on millisecond timestamps.
- **Verification:** A test that records a revocation with the same
  timestamp as the recheck and asserts the dispatch halts.

### P2-2. A failed outbox claim aborts the whole Postgres dispatch sweep

- **Location:** `src/server/proofspine/dispatcher-pg.ts:457` (the claim is
  outside the per-message error handling), `:195` (the claim runs in a
  plain transaction with the default retry budget of 8, not the gate
  budget of 15).
- **Evidence:** Per-message processing errors are caught and re-queued,
  but a claim error — for example exhausted SERIALIZABLE retries under
  many competing workers — propagates out of `runPgOutbox`, so every other
  due message waits for the next worker tick. The claim also selects
  without `FOR UPDATE SKIP LOCKED`; correctness rests entirely on
  SERIALIZABLE retry, which the multiprocess test does exercise.
- **Impact:** Liveness only. No message is lost or double-sent; a busy
  moment delays the whole queue by one worker interval.
- **Suggested fix:** Treat a claim failure like a per-message failure (log
  and end the sweep cleanly), and consider `SKIP LOCKED` for the claim
  select, keeping SERIALIZABLE for the gate transactions themselves.
- **Verification:** A multi-worker contention test that forces claim
  serialization failures and asserts the sweep still processes other due
  messages.

### P2-3. The authorization binding validator is never called by production code

- **Location:** `src/server/proofspine/authorization.ts`
  (`validateAuthorizationBinding`); callers exist only in
  `tests/unit/authorization-v22.test.ts`.
- **Evidence:** The function that checks every binding dimension (matter,
  tenant, actor, operation, resource and revision, policy version and
  digest, evidence and action digests, origin, expiry, prior consumption)
  is thoroughly unit-tested but has no production caller. Production
  enforcement instead rests on mint-and-consume-in-one-transaction, the
  state-guarded update, and the database trigger — which are sound — and
  the dispatch path re-evaluates the gate from scratch rather than
  re-validating the stored binding.
- **Impact:** No live hole was found. The risk is forward-looking: the
  binding validator reads like the enforcement point, so a future code
  path that consumes an authorization by id could reasonably assume the
  binding is re-checked when it is not.
- **Suggested fix:** Either call the validator at the dispatch-freshness
  step (where the stored authorization is already re-read) or document
  explicitly, at the function, that it is a specification artifact and
  name the mechanisms that actually enforce the binding.
- **Verification:** A test that corrupts one binding column of a stored
  authorization (as the app role, bypassing the trigger in a test
  database) and asserts dispatch refuses to send.

### P2-4. A package can verify as `valid: true` while carrying warnings on exactly the claims a reader cares about

- **Location:** `core/verify-core.js:550` (no revocation list → warning),
  `:1112` (CMS timestamp chain verified but root not pinned out of band →
  warning), and the fingerprint trust mode (key status taken from the
  package itself → warning).
- **Evidence:** These behaviors are documented in the code and are
  defensible individually: revocation cannot be checked without a list,
  and a timestamp chain can be internally consistent without being
  anchored. But they compose into a usability hazard: the demonstration
  fixture that verifies as valid carries three warnings (`revocation`,
  `synthetic`, `timestamp`), so warnings are the normal case, and a
  consumer who reads only the `valid` boolean will over-trust packages
  whose revocation status was never checked and whose timestamp is
  anchored to nothing outside the package. The claim-level reporting
  (`verifiedClaims` / `unverifiedClaims` / `warningClaims`) mitigates
  this for consumers who read it.
- **Impact:** A relying party can accept a package as "verified" while
  its signing key's revocation status and its timestamp's provenance
  were, in fact, not established.
- **Suggested fix:** Add an explicit strict mode to both verifiers (for
  example `--strict`) in which a warning on trust, revocation, or
  timestamp makes the result not valid, and recommend strict mode for
  any non-demo reliance.
- **Verification:** Run both verifiers in strict mode on the
  demonstration fixture: both should report not valid, for the same
  warning claims, and agree exactly.

### P2-5. Timestamp revocation is opt-in on the server and absent from the offline verifiers; OCSP is not implemented anywhere

- **Location:** `src/server/crypto/tsa.ts:189,553`
  (`checkChainRevocation`, default: no revocation check),
  `core/cms.js` header (CRL checking lives server-side and is opt-in;
  OCSP responder URLs are reported, never queried).
- **Evidence:** The CMS verifier checks the chain, the TSA leaf's
  time-stamping EKU and key usage, validity at generation time, the
  imprint, and the nonce. It does not check whether a chain certificate
  was later revoked unless the server-side client was configured to fetch
  CRLs; the common case (no CRL distribution point) returns
  `checked: false`, honestly labelled, rather than "not revoked". OCSP
  status must be obtained out of band.
- **Impact:** A timestamp from a TSA whose certificate was revoked after
  issuance can still verify. This is a known, documented limit of the
  timestamp claim, not of the release gate itself.
- **Suggested fix:** None required for Classification C. Before any
  production reliance on timestamps, decide whether CRL checking is
  mandatory at verification time and record the decision in
  `docs/CRYPTOGRAPHY.md`.
- **Verification:** The Python verifier's CRL tests (which this audit ran
  as part of the Python test file — see section 8) already demonstrate
  revoked-leaf detection when a CRL is supplied; a package-level test
  with a revoked TSA leaf would close the loop.

### P2-6. Concurrent duplicate execution requests do redundant work, and the loser's DENY is discarded

- **Location:** `src/server/proofspine/execution-pg.ts` (idempotency
  check before the action lock).
- **Evidence:** The idempotency lookup runs before the action row is
  locked. Two concurrent requests with the same key both miss the lookup;
  the loser builds a snapshot, records a DENY (the action is now
  executed), then fails inserting its idempotency record, rolls back, and
  on retry returns the winner's recorded response. The final answer is
  correct — an idempotent replay of the PERMIT — but the loser's signed
  DENY evaluation is rolled back with its transaction, so the audit trail
  shows one evaluation where two were computed.
- **Impact:** Minor: wasted work under contention and a slightly thinner
  evaluation trail for duplicate submissions. No correctness or safety
  effect.
- **Suggested fix:** Re-check the idempotency record after acquiring the
  action lock, inside the same transaction.
- **Verification:** The existing concurrent-execution tests, extended to
  assert the number of persisted evaluations for a same-key race.

### P2-7. The file signing keystore remains the default outside production, and its passphrase is optional

- **Location:** `src/server/app.ts:226,337` (file keystore initialization),
  `src/server/crypto/keystore.ts:151` (private keys are passphrase-
  encrypted only when a passphrase is configured), `src/server/config.ts`
  (the production gate).
- **Evidence:** Unless the key service is configured, the application
  loads file signing keys — a design the code itself labels a development
  fallback. The production gate refuses this configuration, but only when
  `NODE_ENV=production`. A pilot or demo deployment that does not set
  `NODE_ENV=production` and does not configure a key passphrase stores
  private keys as unencrypted PEM files (mode 0600) on the same host as
  the application.
- **Impact:** Acceptable for the sanctioned use (synthetic data only),
  and honestly documented. It becomes a real exposure the moment a
  deployment drifts from synthetic data without adopting the production
  configuration.
- **Suggested fix:** Require a key passphrase (or the key service) for
  `aletheia init` outside an explicitly-named demo mode, and say so in
  the deployment guide's first-run steps.
- **Verification:** Start the server with no passphrase and no key service
  in a non-production, non-demo configuration and assert it refuses, with
  a message naming the missing setting.

### P2-8. The two migration sets are not one-to-one, and the difference is not documented in one place

- **Location:** `migrations/` (SQLite set) and `migrations/pg/`
  (Postgres set).
- **Evidence:** The SQLite set has `005_v19_evidence.sql` with no Postgres
  counterpart; the Postgres set has `008_v21_app_role_hardening.sql`,
  `010_v21_pending_change_applied.sql`, and
  `012_tenant_rls_empty_context.sql` with no SQLite counterparts. Some of
  this is principled (row-level security and role hardening are
  Postgres-only; migration 009 does faithfully mirror migration 011's
  tables and trigger in SQLite dialect), but no single document states
  which differences are intentional, so a future migration author cannot
  tell drift from design.
- **Impact:** Maintenance risk rather than a live defect: the SQLite store
  is now test/development-only, but tests that pass against it are used as
  evidence about the Postgres behavior.
- **Suggested fix:** Add a short parity note (in `docs/DATA_MODEL.md` or
  the migrations directory) listing each non-mirrored migration and why.
- **Verification:** A checklist review against both directories; no code
  test can substitute for the document.

### P2-9. Documentation drift: the client-coverage figure and the Dockerfile header

- **Location:** `docs/VERIFICATION.md` (item A4), `site/index.html`,
  `site/evidence.html`, `evidence/v22/coverage/gap10-summary.json`,
  `Dockerfile` (header comment).
- **Evidence:** Three places still state client coverage as **87.0%
  branch (1,193/1,372)**: `docs/VERIFICATION.md` A4, the landing page,
  and the site's evidence page. The current, reproducible figure is
  **86.9% branch (1,191/1,371)** — stated in `README.md` and in
  `coverage-client/client-coverage-branch-summary.json`, and reproduced
  exactly by this audit from the ten committed coverage inputs
  (section 8). Worse, A4 cites `evidence/v22/coverage/gap10-summary.json`
  as the source of the 87.0% figure, but the copy of that file in the
  tree is the output of the pre-fix converter: its web/src totals read
  0/0, so the cited file does not support the cited number at all.
  Separately, the `Dockerfile` header still describes its Trivy fix as
  "applied but UNVERIFIED" and the built image as stale — true when
  written, superseded since by CI runs #31 and #37, in which the Trivy
  gate passed on freshly built images.
- **Impact:** No code effect. But this project's credibility rests on its
  numbers being checkable; a cited source that does not contain the cited
  figure is exactly the kind of drift the evidence discipline exists to
  prevent.
- **Suggested fix:** Update A4 and the two site pages to 86.9%
  (1,191/1,371) citing the branch summary, regenerate or remove the
  stale gap10 summary, and refresh the Dockerfile header to point at the
  CI record.
- **Verification:** Re-run the branch converter on the ten committed
  inputs and confirm every published figure matches its output.

### P2-10. CI verdicts are fragile to unrelated pushes, and the client-coverage job has no green verdict yet

- **Location:** `.github/workflows/production-ci.yml:55`
  (`cancel-in-progress: true`), the `coverage-client` job (line 404), and
  the workflow header's own note that action references are pinned to
  major tags rather than immutable commit SHAs.
- **Evidence:** The workflow cancels an in-progress run whenever a new
  commit lands on the same branch. The mutation job takes roughly
  36 minutes, so documentation pushes repeatedly cancelled runs that were
  one job from a verdict (the run history shows this pattern across runs
  #36 and #38-#46). Runs #31 and #37 did complete 10/10 green, so the
  pipeline can produce a verdict — but a verdict at the current head,
  including the new 11th job (`coverage-client`), did not exist at the
  time of this audit: run #47 was still in progress. The header comment
  at the top of the workflow file is also stale: it describes the state
  after run #6 and says no green GitHub run exists, which runs #31 and
  #37 superseded.
- **Impact:** The project's strongest evidence (a full green CI run) is
  easy to destroy accidentally and, at the audited head, does not yet
  cover client coverage. Nothing here weakens a passing run's meaning.
- **Suggested fix:** Exclude documentation-only paths from the cancel
  behavior (or move the mutation job to a schedule), update the workflow
  header, and treat the first green run that includes `coverage-client`
  as the point at which the 86.9% figure becomes CI-verified.
- **Verification:** A completed run at a fixed head with all 11 jobs
  green, including `coverage-client`.

---

## 5. What is genuinely strong (with evidence)

1. **The gate is enforced at three independent layers, and each layer was
   tested by trying to break it.** The pure decision function
   (`core/gate-decision.js`) requires every check to pass; the application
   path re-reads all state inside one SERIALIZABLE transaction
   (`execution-pg.ts`); and the database itself refuses an execution
   without a PERMIT, evidence edits, and illegal authorization
   transitions (migration 001 triggers, migration 011 trigger). The
   mutation record (`evidence/v22/mutation-report.md`, 55/55 killed)
   shows the test suite catching the removal of each of these layers
   individually — including the database trigger, the dispatcher's
   pre-send re-check, and the verifier's signature, manifest, and
   chain-head checks.
2. **Fail-closed behavior is consistent, including in unfashionable
   places.** `decide()` converts any internal error into a DENY with a
   constant reason. A payload that fails its integrity check after a
   PERMIT is never sent ("payload integrity failure after a PERMIT;
   refusing to send", in both dispatchers). A malformed authorization
   record is unusable rather than approximately valid
   (`validateAuthorizationBinding` returns specific reason codes for every
   malformed field). The Postgres gate fails closed when no gate is
   attached instead of falling back to the SQLite store
   (`execution.ts`). A revocation list with a bad signature is an error,
   never a silent "no revocations".
3. **The two independent verifiers agree exactly — re-run by this
   audit.** On the demonstration package, the JavaScript and Python
   verifiers both returned valid, with the same 14 verified claims and
   the same 3 warning claims; on a tampered copy (one recorded decision
   flipped), both returned not valid with the identical set of 5
   unverified claims (section 8). Independent implementations agreeing
   field-for-field is the strongest single piece of evidence in the
   project, and it reproduces from the tree with no server, database, or
   network.
4. **Honest accounting of the dispatch window.** The code distinguishes
   "nothing was sent" from "sent, unconfirmed" in its signed receipts,
   re-checks authorization immediately before sending
   (`verifyDispatchFreshnessPg`), and documents the residual window it
   cannot close instead of claiming it closed. The run #32 incident and
   its fix are recorded in the code where the fix lives.
5. **Migration discipline.** Applied migrations are checksum-verified and
   a changed migration refuses startup; migration 012 fixes its problem
   with a new migration rather than by editing the applied migration 011,
   and its header explains the verified root cause. Roles are separated
   (application / migrator / auditor), the application role is not a
   superuser and cannot bypass row-level security, and role passwords are
   handled so they are not echoed into logs (a leak that happened once is
   recorded in `migrations/pg/roles.sql` as a warning to future editors).

## 6. What is unproven or was never run

Stated plainly, so no reader has to infer it:

- **`docker compose up` has never run anywhere.** The Dockerfile was built
  and run via Podman in a development environment (image
  `aletheia-proofos-commons:22.0.0`, 246 MB, health and smoke checks
  passed), and the CI Docker job builds the image, validates the compose
  file, and runs a runtime smoke test — but the compose stack itself
  (Postgres, the application, the key service, and the optional Keycloak
  and Mailpit profiles coming up together) has never been brought up.
  Deployment reproducibility therefore rests on the compose file being
  correct by inspection plus CI's partial exercises of its steps.
- **Client coverage is not CI-verified.** 86.9% branch on `web/src` is a
  local measurement (reproduced by this audit, section 8). The CI job
  that would verify it exists but had no green verdict at audit time.
- **The human gates have not happened.** No independent penetration test,
  no screen-reader audit, no external auth/crypto review. The briefs are
  written; all three are pending.
- **The Anthropic advisor has never called the live API** (local stub
  only, per `docs/DEPLOYMENT.md` section 6). The template advisor is the
  only advisor with real exercise.
- **The 20-repeat suite run and the ZAP baseline are recorded but their
  raw logs are not in the repository** (the validation record says the
  20-repeat logs are retained by the maintainer). Their results — 20
  clean runs at 573 pass / 0 fail, and ZAP 0 fail-new / 1 informational
  warning / 61 pass — are therefore claims this audit could not
  independently re-derive from the tree.
- **The full Trivy picture after the gate passed is not in evidence.**
  The CI gate (fixable CRITICAL/HIGH only, `ignore-unfixed`) passed in
  runs #31 and #37, but no full scan table from those runs was read, so
  the count of unfixed findings in the current image is unconfirmed. The
  49 CRITICAL/HIGH findings on record are from the 2026-11-27 local scan
  of the pre-pin image; the `libzstd1` pin in the Dockerfile is what
  cleared the single fixable finding the gate could see.
- **No SBOM is committed to the tree.** One is generated as a CI artifact
  by the `audit-sbom` job; the tree itself contains only the generator
  script.
- **Playwright end-to-end tests did not run in the validation
  environment** (no browsers installed there); the browser-level evidence
  comes from the CI runs and the coverage e2e scripts' recorded outputs.

## 7. Documentation claims checked against the code

Mostly, the documentation is unusually careful — `README.md`,
`docs/VERIFICATION.md`, and `BUILD_VALIDATION.json` state the
classification, the never-run items, and the local-only status of client
coverage in plain terms, and this audit confirmed those statements. The
exceptions found:

| Claim | Where | What the tree actually shows |
|---|---|---|
| Client coverage 87.0% branch (1,193/1,372), sourced to `evidence/v22/coverage/gap10-summary.json` | `docs/VERIFICATION.md` A4; also `site/index.html`, `site/evidence.html` | The reproducible figure is 86.9% (1,191/1,371); the cited summary file in the tree reads 0/0 for web/src (pre-fix converter output). See P2-9. |
| v22 exports bind the revocation list into the manifest (D1 fix) | Release framing; `docs/VERIFICATION_DEMO.md` demonstrates it on a fixture | True of the v2 builder and the verifiers; not true of any package the server currently produces, because the v2 builder is not wired to the export endpoint. See P1-2. |
| A re-send after an unconfirmed send cannot double-deliver | Comment in `src/server/proofspine/dispatcher-pg.ts` | True for the file transport; for webhook it depends on the receiver honoring `Idempotency-Key` (an obligation the deployment guide does state). See P1-4. |
| Dockerfile Trivy fix "applied but UNVERIFIED"; tested image stale | `Dockerfile` header | Superseded: the CI Trivy gate passed on freshly built images in runs #31 and #37. The header was not refreshed. See P2-9. |
| Workflow header: "No green GitHub run exists yet" | `.github/workflows/production-ci.yml` header | Superseded by runs #31 and #37 (both 10/10). See P2-10. |
| Weighted score 8.39; Classification C; 573/574 tests; mutation 55/55; server coverage 95.15% line / 85.11% branch | `README.md`, `BUILD_VALIDATION.json` | Consistent with the recorded evidence in the tree (mutation report, coverage summaries, validation record). This audit did not re-run the suite or the mutation check, so these remain recorded results, not audit-reproduced ones. The one stale figure an earlier review noted inside `BUILD_VALIDATION.json` (a nested 8.27) has been corrected: the nested and top-level figures both read 8.39 in the audited tree. |
| "PostgreSQL is the system of record; there is no SQLite runtime path" | `Dockerfile` header; `docs/DEPLOYMENT.md` | True for the gate and the server entry points (the execution path fails closed without the Postgres gate). A SQLite store implementation remains in the tree and is used by tests and development runs; the statement is accurate for production shapes and should not be read as "the SQLite code is gone". |

## 8. What this audit ran itself

All runs were read-only inspections or executions against the tree as
found; no source was modified, and a temporary coverage summary written
during the converter check was removed afterwards.

| Check | Result |
|---|---|
| Strict typecheck, server (`tsc -p tsconfig.json --noEmit`) | Pass (exit 0) |
| Strict typecheck, web client (`tsc -p tsconfig.web.json --noEmit`) | Pass (exit 0) |
| `npm audit` (all dependencies, and production-only) | 0 vulnerabilities in both views |
| Python verifier tests (`python3 -I verifier/python/test_aletheia_verify.py`) | 15 tests, OK (1 skipped); self-test passed |
| JavaScript verifier on the demonstration package (`tests/fixtures/tsa/v2-package-cms.json` with its trusted-keys file) | Valid; trust = trusted-keys file; 14 verified claims, 0 unverified, warnings: revocation, synthetic, timestamp |
| Python verifier on the same package | Valid; verified, unverified, and warning claim sets **identical** to the JavaScript verifier |
| Both verifiers on a tampered copy (first evaluation's decision flipped PERMIT → DENY, written outside the tree) | Both not valid; unverified claims identical in both: manifest coverage, signatures, attestation, evaluations, receipts |
| Client-coverage converter re-run on the ten committed coverage inputs in `coverage-client/` | Reproduced the committed summary exactly: web/src branch **1,191/1,371 = 86.9%**, line 4,497/5,158 = 87.2%, functions 589/711 = 82.8% |
| Revoked-key package through both verifiers | **Not run.** No revoked-key demonstration package is wired for a command-line run in the tree; the revocation logic was verified by reading `core/verify-core.js` and its unit tests only. This remains an open verification item (see P2-4/P2-5 for the adjacent warning-mode issue). |
| Full test suite, mutation check, Postgres-backed tests | **Not run** (no Postgres instance available to this audit). Relied on the recorded results and CI runs #31/#37, as labelled wherever they are cited. |
| Any container build or `docker compose up` | **Not run** (no container daemon available to this audit) — consistent with the project's own record that compose-up has never run anywhere. |

## 9. Bottom line

The Proof Spine's core guarantees — gate-only authorization, single-use
authorizations bound to their evaluation, database-level enforcement,
authenticated event chains, deterministic replay, and independent
verification that two implementations agree on — are present in the code
and, where this audit could execute them, behave as documented. The work
that matters most before anything new is built on top is short: make
non-default tenants work under the production database role (P1-1), put
the v2 export on the path users actually take (P1-2), and correct the
handful of places where the prose promises slightly more than the code
delivers (P1-4, P2-9). None of it changes the verdict for today:
**Classification C, development-only, synthetic data only, NO-GO for
production.**
