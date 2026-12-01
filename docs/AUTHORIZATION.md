**v18 development addendum:** Before constructing either execute or dispatch snapshot, `requireAuthenticatedMatterChain` validates every signed matter-event attestation with the distinct event-signing key store. Unsigned legacy v17 matter events cause fail-closed denial. This supplements, but does not replace, the 11 v17 gate checks. See `docs/EVENT_ATTESTATIONS_V18.md`.

# Authorization: the release gate

This document specifies how v17 decides whether a protected action may run, and why the decision cannot
be influenced by the caller. It answers build prompt §3 (critical defect one).

## 1. Protected actions

A *protected action* releases a document to someone outside the institution:

| Action type | Example | Recipient kinds allowed by default policy |
|---|---|---|
| `send_client_notice` | Advice or decision letter to the client | client |
| `release_records_to_third_party` | Client file to a housing authority | third party |
| `submit_agency_filing` | Fair-hearing request to a benefits agency | agency |

The content and recipient of an action are frozen in immutable, hash-identified revisions. What is
approved, reviewed, authorized and sent is always one specific `(revision, payloadHash, recipient)`.

## 2. The only execution path

```
POST /api/actions/:id/execute         (caseworker / reviewer)   ─┐
POST /api/admin/actions/:id/execute   (administrator)           ─┼─▶ executeProtectedAction()
scheduled job runner                  (requester = scheduler)   ─┘          │
                                                                            ▼
                         ┌──────────── one SERIALIZABLE PostgreSQL transaction ──────────────┐
                         │ 1. buildSnapshot(): read every input from the database             │
                         │ 2. decide(snapshot, policy): pure function                         │
                         │ 3. sign + persist ReleaseGateEvaluation (PERMIT or DENY)           │
                         │ 4. PERMIT only: insert execution, mark action executed, enqueue    │
                         └──────────────────────────────────────────────────────────────────────┘
                                                                            │
                         dispatcher (later, any worker process)             ▼
                         ┌─ claim outbox message (lease) ─┐ ┌─ decide() again, phase "dispatch" ─┐
                         │                                │ │ DENY → HALTED receipt, no send *   │
                         └────────────────────────────────┘ └─ PERMIT → send → signed receipt ───┘

  * Nothing is sent on this attempt. If an earlier attempt was made and not confirmed (a timeout, a
    crash after sending), the recipient may already have the document, and the receipt says so (§6).
```

Structural guarantees, each enforced and tested:

| Guarantee | Enforced by | Test |
|---|---|---|
| Only `execution.ts` inserts executions or outbox rows | Code review rule, checked automatically | `architecture.test.ts` |
| `executeProtectedAction` is reached only from routes and the job runner | Same | `architecture.test.ts` |
| An execution row cannot exist without a PERMIT evaluation (phase `execute`, same action) | PostgreSQL trigger `executions_require_permit` (`migrations/pg/001_initial.sql`) | `acceptance-attacks.test.ts` §10 |
| An action becomes `executed` / `delivered` / `halted` / `failed` only with the matching execution or receipt | Triggers `actions_status_*` | §10 |
| Evidence tables are append-only | `*_no_update` / `*_no_delete` triggers | §2, §8 |
| Action content changes only in draft | Trigger `actions_content_frozen` | §5 |
| The snapshot builder never reads the HTTP request | Code check | `architecture.test.ts` |

## 3. Gate inputs and checks

The snapshot (`aletheia.gate-input/v1`) is built by `src/server/proofspine/snapshot.ts` from stored state.
For approvals, consents and redaction reviews it records, per record:

- **integrity**: the stored JSON is canonical and hashes to the stored hash, the indexed columns match
  the JSON, **and** an attestation event with that hash exists in the matter's hash chain. A row inserted
  directly into the database without a matching chain event fails this last test. This is a consistency
  check, not a security boundary: the chain has no secret, so someone who can write the database can
  also append a correctly linked event. Database write access is outside what the application can defend
  (`docs/THREAT_MODEL.md`, "Not defended").
- **current status of the person**: whether the reviewer's account is active and which roles they hold
  *now*, not at the time they approved.
- **revocation**: whether a revocation record exists now.

The decision function checks, in this order:

| # | Check | Passes when | Example reason codes on failure |
|---|---|---|---|
| 1 | snapshot | Known schema and phase | `SNAPSHOT_UNSUPPORTED` |
| 2 | policy.active | A policy version is active | `POLICY_NOT_ACTIVE` |
| 3 | policy.integrity | The stored policy hashes to its recorded definition hash | `POLICY_INTEGRITY_FAILURE` |
| 4 | policy.rule | The policy has a rule for this action type (default deny) and the rule respects the hard floors | `ACTION_TYPE_NOT_PERMITTED`, `POLICY_RULE_INVALID` |
| 5 | matter.state | Matter is open | `MATTER_NOT_OPEN` |
| 6 | action.state | The stored payload still hashes correctly. Execute phase: `submitted` and never executed. Dispatch phase: `executed` with a pending execution | `ACTION_PAYLOAD_INTEGRITY_FAILURE`, `ALREADY_EXECUTED`, `ACTION_NOT_SUBMITTED`, `DISPATCH_STATE_INVALID` |
| 7 | requester.authority | Requester is active and holds an executor role named by the policy | `REQUESTER_INACTIVE`, `REQUESTER_NOT_AUTHORIZED` |
| 8 | approvals | No decision record fails its integrity check; no rejection stands; and at least `requiredApprovals` **distinct** valid approvers. A rejection stands while it is for this action, revision and payload and is not withdrawn: it does not expire and does not lapse with a policy change or its author's loss of role. An approval is valid when: integrity holds; same action, revision and payload hash; same policy ID and version, and given no earlier than that version's latest activation; not revoked; `createdAt ≤ now < expiresAt`; reviewer active and holding an approver role now; reviewer ≠ proposer | `APPROVAL_INTEGRITY_FAILURE`, `APPROVAL_REJECTED`, `APPROVAL_MISSING`, `APPROVAL_REVOKED`, `APPROVAL_STALE`, `APPROVAL_POLICY_VERSION_MISMATCH`, `APPROVAL_PREDATES_POLICY_ACTIVATION`, `APPROVAL_EXPIRED`, `APPROVER_INACTIVE`, `APPROVER_NOT_AUTHORIZED`, `APPROVAL_SELF_APPROVAL`, `INSUFFICIENT_VALID_APPROVALS` |
| 9 | consent | If the policy requires consent: at least one consent with integrity, same matter, not revoked, in its validity window, scope including this action type, and (if required) naming this exact recipient | `CONSENT_MISSING`, `CONSENT_REVOKED`, `CONSENT_EXPIRED`, `CONSENT_SCOPE_MISMATCH`, `CONSENT_RECIPIENT_MISMATCH` |
| 10 | redaction | If required: no finding in a blocking category; no current "changes required" review; and at least one valid "cleared" review of this exact revision and payload, by an active reviewer with a permitted role who is not the proposer, acknowledging every finding | `REDACTION_BLOCKING_FINDINGS`, `REDACTION_REVIEW_MISSING`, `REDACTION_REVIEW_STALE`, `REDACTION_FINDINGS_UNACKNOWLEDGED`, `REDACTION_CHANGES_REQUIRED`, `REDACTION_SELF_REVIEW` |
| 11 | recipient | Recipient kind is allowed for this action type | `RECIPIENT_NOT_PERMITTED` |

Decision: **PERMIT only if all 11 checks are present, in order, and passed.** Any exception inside the
function returns DENY (`POLICY_EVALUATION_ERROR`). Every evaluation, PERMIT or DENY, is signed and
stored with its full input snapshot and reasons.

## 4. Hard floors (not configurable)

`core/policy.js` rejects any policy, at creation and again at evaluation, that would:

- require fewer than 1 approval, or allow an approval to stay valid more than 30 days or less than 60 seconds;
- leave approver or executor roles empty, or name unknown roles, recipient kinds or redaction categories;
- name the `admin` role as an approver or redaction-reviewer role;
- contain any field it does not recognize.

Separation of duties (the proposer never approves or reviews for redaction) and default deny for unnamed
action types are coded into the decision function, not configured.

## 5. Policy changes

Policy versions are immutable. Activating a version is an append-only record and a system event.
An approval binds to `(policyId, version)` and counts only if it was given no earlier than that version's
most recent activation. Activating any version, including re-activating an older one, therefore
invalidates every outstanding approval: reviewers approved under the rules in force at the time, and the
rules may have changed in between. Rejections are not affected: a rejection stands until its author
withdraws it or the action is revised. A reviewer may record a new decision on the same revision only
after withdrawing their earlier one (a database trigger enforces one decision in effect per reviewer and
revision).

Only administrators create or activate policy versions. The administrator role holds no approval,
redaction-review or drafting permission, cannot be combined with any other role (enforced in the API and
by a database trigger), and no policy may name it as an approver or redaction reviewer. A policy may name
it as an executor, for the administrative execution route, which goes through the same gate.

**What this does not prevent.** Administrators manage accounts. An administrator can create an account
for a person who does not exist, or reset a real person's password, and then act through that account.
v17 made this harder and visible rather than impossible: a password set by anyone other than its holder
must be replaced at the next sign-in before anything else is allowed, so a reset locks the real person
out and they notice; every account creation, role change and password reset is recorded in the system
hash chain under the administrator's name. v19 adds the two-administrator rule for account, role,
policy and key changes (pending changes: the requester cannot approve their own request; see the
"Pending approvals" tab on the Administration page), but a single administrator can still *request* a
takeover and a second administrator who does not check can approve it. Preventing it outright needs
identities the administrator does not control (single sign-on with multi-factor authentication);
see `docs/KNOWN_LIMITATIONS.md`.

## 6. Concurrency and the evaluation-to-execution interval

- **Gate state**: evaluation and state change happen in one SERIALIZABLE PostgreSQL transaction
  (`runGateTransaction` in `src/server/db/postgres.ts`; the gate execution path is
  `src/server/proofspine/execution-pg.ts`). SERIALIZABLE isolation serializes writers across
  processes: a transaction that conflicts aborts with a serialization failure and is retried
  (up to 15 attempts) on fresh reads rather than deciding on stale ones. A revocation, policy
  activation or role change either commits before the evaluation reads (and is seen) or takes
  effect after the execution commits. There is no unexamined interval for gate state.
  [v23 correction, 2026-12-01: this bullet previously described a SQLite `BEGIN IMMEDIATE`
  transaction and a `node:sqlite` write lock. That was the pre-v21 design. Since the v21 full
  cutover (ADR 020, ADR 024) there is no SQLite gate: when the PostgreSQL gate is not attached,
  protected actions return 503.]
- **Duplicates**: `executions.action_id` is UNIQUE, the gate checks for a prior execution, and
  `Idempotency-Key` replays return the original response. Tested with 25 simultaneous requests in one
  process and 20 split across two processes.
- **External delivery**: a network call cannot be part of a database transaction. The dispatcher therefore
  re-runs the gate (phase `dispatch`) in its own transaction immediately before sending, and halts with a
  signed HALTED receipt if anything changed. **Residual window:** a revocation that commits during the
  send itself (milliseconds for the file transport; up to the webhook timeout for webhooks) cannot recall
  a message already in flight. The receipt records the dispatch-time evaluation, so the order of events
  is always provable.
- **Unconfirmed attempts**: a send that fails without confirmation (a webhook timeout after the receiver
  accepted the message, or a crash after sending) may still have reached the recipient. If authorization
  is withdrawn before the retry, the dispatcher halts, and the signed receipt carries the code
  `DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS` with the attempt count, never the plain
  `DISPATCH_GATE_DENIED` that means nothing was ever sent. Both verifiers check that the code matches the
  attempt count. A FAILED receipt likewise means "not confirmed after the maximum number of attempts", not
  "not received".
- **Crash recovery**: delivery is at-least-once. Every delivery carries a stable idempotency key
  (`aletheia-<executionId>`); the file transport deduplicates, and webhook receivers must honor the
  `Idempotency-Key` header. A worker's lease on a message lasts longer than the longest possible send
  (twice the webhook timeout plus 30 seconds, at least 120 seconds), so another worker cannot take over a
  message that is still being sent; if two workers ever finish the same message, the first receipt stands
  and the second records nothing.

## 7. Failure behavior

| Failure | Behavior | Test |
|---|---|---|
| Database closed or unreachable | 503 `DATABASE_UNAVAILABLE`; nothing executes | `fail-closed.test.ts` |
| Database locked longer than the busy timeout | 503; transaction rolled back; same request succeeds later | same |
| No usable signing key (revoked, deleted, wrong passphrase) | 503 `SIGNING_KEY_UNAVAILABLE`. No evaluation can be signed, so none is recorded and nothing executes | same |
| No active policy | 503 `POLICY_UNAVAILABLE` | same |
| Stored policy altered | DENY `POLICY_INTEGRITY_FAILURE` (signed) | `acceptance-attacks.test.ts` §8 |
| Dispatcher cannot sign | Message stays queued; retried after the lease expires; nothing sent | `fail-closed.test.ts` |
| Transport error | Retries with backoff, then a signed FAILED receipt | same |
| Sign-in flood | Password checks run off the main thread, at most 2 at a time with 16 waiting; further attempts get 429. After 30 failures from one address in 10 minutes, that address gets 429 | `review-findings.test.ts` §8 |

## 8. What clients may send

Request bodies are validated against strict per-route schemas. Unknown fields are refused. Fields that
assert authorization state (`humanApprovalValid`, `redactionCleared`, `activeConsent`, `approvals`,
`evaluationId`, `policy`, `status`, `reviewerId`, … see `src/server/http/validate.ts`) are refused
with `AUTHORIZATION_ASSERTION_REJECTED` and written to the security log. The execute endpoints accept
only `{}` plus an `Idempotency-Key` header. Query strings and headers are never read as authorization.

A signed-in user whose password was set by someone else (an administrator, or the command line at
installation) can only change their password or sign out until they do; every other route answers 403
`PASSWORD_CHANGE_REQUIRED`.

**Self-service password reset (v19).** `POST /api/auth/password-reset/request` and `/reset` are public.
The request response is identical whether or not the email belongs to an account (no user enumeration),
and a request without SMTP configured answers 503 `MAIL_NOT_CONFIGURED` rather than pretending delivery.
Only the SHA-256 of the token is stored; the token is single-use, expires after 60 minutes, and a new
request supersedes earlier unused tokens. At most 5 requests per email per hour (in-memory, per
process). Consuming a token sets the password as the user themselves in the same transaction that marks
the token used, so a used token can never set a password and all sessions are revoked. OIDC-only users
get the generic response and no token.
