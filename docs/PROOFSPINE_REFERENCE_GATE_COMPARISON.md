# ProofSpine reference gate — differential comparison against the release gate on main

**Finding, headline first: no defect in the gate on main was proven by this
comparison.** Every case in which the reference gate denies and the gate on
main can permit was examined individually (see "Candidate defects in main,
examined" below). In each case the record the reference treats as a veto —
a self-approval, a stale approval, a self-review — contributes nothing in
main: it is not counted, and the release still requires the full number of
distinct, current, valid approvals by people other than the proposer, plus
valid consent and redaction review where the policy requires them. The
safety property is preserved; the difference is veto-versus-not-counted,
which is a design difference, not a safety gap. Neither gate was changed
by this record.

**Canonical set: the 11-check gate on main is canonical.** The reasoning is
in "Which set is canonical" below; in short, it is the shipped gate, its
evaluations are signed and stored with their full input snapshot and
replayed by two independent verifiers that must agree, its checks are
pinned by tests in which each check is individually load-bearing, and it
enforces strictly more than the reference gate on approvals, consent,
redaction, requester authority and recipient. The reference gate
(`release-gate/1`) is a design-lineage implementation: a clean, smaller
statement of the same idea, with several deployment concerns explicitly
out of its scope.

## Scope, sources and method

This is a findings record only. It compares two decision functions as
written; it changes neither, and it proposes no code change.

| | Gate on main | Reference gate |
|---|---|---|
| Code | `core/gate-decision.js` | `src/server/proofspine/gate.ts` in the standalone ProofSpine reference package |
| Decision function | engine `aletheia-release-gate`, version `17.0.0` | `release-gate/1` (`DECISION_FUNCTION`) |
| Input format | snapshot, schema `aletheia.gate-input/v1` | `GateInput` (records passed directly, plus `registeredPolicyHash`, `revocations` and `executionCount`) |
| Checks | 11, in the frozen order of `CHECK_IDS` | 10 evaluated entries: `inputs_well_formed` first, then the 9 ids in `GATE_CHECKS` |
| Phases | two: `execute` and `dispatch` | one: a single evaluation, no phase |
| Evidence read for this record | the gate code; `core/policy.js` (rule validation and hard floors); `tests/unit/gate-decision.test.ts`; `tests/unit/v19-gate-redaction.test.ts`; `docs/AUTHORIZATION.md` | the gate code; `src/server/proofspine/records.ts` (record shapes); the package README's gate table; `test/gate.test.ts` |

Prior record reconciled: the AgentCounselor reconciliation (item D8)
established that an earlier prompt/reference lineage describes an 8-check
gate under `aletheia.gate-snapshot/v1`, while main runs 11 checks including
consent (RFC-033), redaction and recipient under `aletheia.gate-input/v1`,
and that where that lineage and main's code disagree, main's code and tests
win. This reference package's gate is a **newer, different variant**
(10 checks, `release-gate/1`) — not the 8-check lineage of D8 — so D8 does
not settle this comparison; the check-by-check diff below is of this gate.
Nothing in this record contradicts D8: the conclusion is again that main's
gate is the record, for the reasons stated on this page.

## Mapping — main's 11 checks to the reference gate

| # | Main check | Reference counterpart | Match |
|---|---|---|---|
| 1 | `snapshot` — schema is `aletheia.gate-input/v1` and phase is `execute` or `dispatch`; failure ends the evaluation | `inputs_well_formed` — the whole `GateInput` conforms to its schema (`conformsTo(input, 'GateInput')`); failure ends the evaluation with that single check recorded | Partial. Both are the fail-closed front door, but they validate different things: main checks two fields and lets any other malformed field fail closed as `POLICY_EVALUATION_ERROR` inside `decide()` (its tests feed it garbage and require DENY); the reference validates the entire input shape up front, including field types, unknown fields and schema-level rule constraints (its tests treat a policy with `minApprovals: 0` as malformed input). |
| 2 | `policy.active` — the snapshot's policy is active | `policy_active_and_intact` (first half) | Counterpart, merged in the reference (see next row). |
| 3 | `policy.integrity` — the snapshot's `integrityVerified` flag is true; the hash of the stored definition is computed by the caller (the snapshot builder) | `policy_active_and_intact` (second half) — the gate itself recomputes `hashOf(policy)` and compares it with `registeredPolicyHash` | Partial, with a trust-boundary difference: the reference recomputes the policy hash inside the gate; main's gate consumes a precomputed integrity result from its snapshot builder. See "Integrity and revocation models". |
| 4 | `policy.rule` — a rule exists for the action type (default deny) **and** the rule passes `validateRule`: hard floors on approval count (1–5), approval lifetime (60 seconds to 30 days), non-empty known approver/executor roles, `admin` never an approver or redaction reviewer, consent and redaction sub-rules well-formed, recipient kinds known | `rule_permits_action_kind` — a rule with `actionKind` equal to the action's kind exists in the policy | Partial. Existence matches; validation does not. The reference gate's rule check is existence only — its rule shape (`minApprovals`, `requireConsent`, `requireRedactionReview`) has no roles, lifetimes or recipient kinds to validate, and its one floor (at least one approval) is enforced by input-schema conformance, not by this check. Main enforces its floors again at evaluation time, so a loosened rule that reaches the gate is denied `POLICY_RULE_INVALID` (tested). |
| 5 | `matter.state` — the snapshot matter's status is `open` | `matter_open` — status is `open` **and** the matter's id equals the action's `matterId` | Partial. The reference also checks matter↔action linkage inside the gate. Main's snapshot carries no `matterId` on the action at all, so its gate has nothing to compare: the linkage is established by the snapshot builder, which builds the snapshot for one action from stored state (see "Candidate defects", item 4). |
| 6 | `action.state` — payload integrity (`payloadIntact`), lifecycle status and already-executed guard, per phase: in `execute`, no execution exists yet and the status is `submitted`; in `dispatch`, the status is `executed` with a `pending_dispatch` execution | Split across two checks: `action_unchanged_since_approval` and `action_not_already_run` | Partial, split. See the two reference rows below for the detail; main additionally has lifecycle-status and dispatch-phase semantics the reference does not model (the reference action record has no status field; its state machine sits outside the gate). |
| 7 | `requester.authority` — the person requesting execution is active, holds an executor role named by the rule, and (where both sides carry one) belongs to the matter's tenant | **No counterpart** | Main-only. The reference `GateInput` has no requester at all; its actors are plain identifiers and its README lists identity as out of scope for the package. Note this is a different actor from the proposer: main separately bars the **proposer** from approving (in `approvals`) and from redaction review (in `redaction`). |
| 8 | `approvals` — distinct valid approvers at least `requiredApprovals`, with per-approval validity, rejection handling and integrity handling (detailed below) | Split across two checks: `distinct_approvals_sufficient` and `proposer_not_approver`; staleness aspects also feed `action_unchanged_since_approval` | Partial, split, and materially different in what counts as a valid approval. See "Approvals in detail". |
| 9 | `consent` — if the rule requires consent, at least one consent is valid: integrity holds, same matter, not revoked, in its validity window (expiry may be null), scope includes the action type, and — where the rule requires it — the consent names this recipient (kind and address) | `consent_in_order` — if the rule requires consent, at least one consent for this matter with `purpose` equal to the action kind is live (not revoked) and current (`grantedAt <= now < expiresAt`) | Counterpart, with differences: main adds per-record integrity, an explicit scope list (the reference's single `purpose` string plays the scope role), optional (nullable) expiry where the reference requires an `expiresAt`, and recipient coverage, which the reference has no equivalent of. The reference consent carries a `subjectId` that its gate never checks; main's consent check has no subject field to check either — neither gate binds consent to a named subject, both bind it to the matter. |
| 10 | `redaction` — if the rule requires review: no finding in a blocking category; no standing "changes required" review; and at least one valid "cleared" review of this exact revision and payload, by an active reviewer holding a permitted role, who is not the proposer, acknowledging every finding's fingerprint | `redaction_review_in_order` — if the rule requires review, at least one live review of this action exists, at least one is of the current action hash, and **every** current review has outcome `approved` | Partial. Both bind the review to the exact action version and both let a "changes required" outcome block. Main adds findings (blocking categories and fingerprint acknowledgement — the reference has no findings model at all), reviewer active/role checks, and the proposer bar. The reference's every-current-review-approved rule and main's any-`changes_required`-blocks rule agree in effect for current reviews; stale or otherwise invalid reviews block in neither (they simply do not count in main, and are filtered out before the "current" test in the reference). |
| 11 | `recipient` — the action recipient's kind is in the rule's `allowedRecipientKinds` | **No counterpart** | Main-only. The reference action carries a free-text `recipient` string and its rule has no recipient field, so there is nothing for its gate to check the recipient against. (Main's consent recipient coverage, check 9, is likewise main-only.) |

## Mapping — the reference gate's 10 checks to main

| # | Reference check | Main counterpart | Match |
|---|---|---|---|
| 1 | `inputs_well_formed` | `snapshot` | Partial — see main row 1. |
| 2 | `policy_active_and_intact` | `policy.active` + `policy.integrity` | Counterpart, split in main, with the hash-recomputation difference in main row 3. |
| 3 | `rule_permits_action_kind` | `policy.rule` | Partial — existence in both; hard-floor validation only in main (schema conformance carries the reference's one floor). |
| 4 | `matter_open` | `matter.state` | Partial — main has no in-gate matter↔action linkage check to match the `matter_mismatch` half. |
| 5 | `action_unchanged_since_approval` — **any** live approval of this action whose `actionHash` differs from the current action hash fails the check, even if enough current approvals also exist; passes vacuously when there are no live approvals | Folded into `approvals` (and `action.state`'s payload-integrity half) | Partial, with the veto-versus-not-counted difference: in main a stale approval (revision or payload hash differs) is classified `STALE` and does not count, but does not by itself deny; the payload itself is separately guarded by `payloadIntact` in `action.state`, and redaction reviews are likewise bound to revision and payload. Examined as a candidate defect below (item 2). |
| 6 | `action_not_already_run` — `executionCount` is 0 | Folded into `action.state` | Counterpart, folded. Main's execute-phase guard is an existing execution record; its dispatch phase then **requires** the executed state the reference would deny — a phase the reference does not have. |
| 7 | `distinct_approvals_sufficient` — distinct approvers, among live approvals of the current action hash, excluding the proposer, at least the rule's `minApprovals` | `approvals` | Partial — see "Approvals in detail". |
| 8 | `proposer_not_approver` — **any** live approval of this action by the proposer fails the check outright, even one that does not count toward sufficiency (for example a stale one) | Folded into `approvals` as the `SELF_APPROVAL` classification | Partial, with the veto-versus-not-counted difference: in main a self-approval does not count toward the required number, but its presence does not by itself deny when enough other distinct valid approvers exist. Examined as a candidate defect below (item 1). |
| 9 | `consent_in_order` | `consent` | Counterpart — see main row 9. |
| 10 | `redaction_review_in_order` | `redaction` | Partial — see main row 10. |

Summary of the shape: **no check in either gate is wholly unmatched in
intent**, but three main checks have no reference counterpart at all in
substance — `requester.authority`, `recipient`, and the hard-floor half of
`policy.rule` — and two reference checks (`action_unchanged_since_approval`,
`proposer_not_approver`) exist in main only as classifications inside
`approvals`, with different (non-veto) force. Everything else maps one-to-one
or by a split/merge.

## Approvals in detail

This is where the two gates differ most, because they start from different
approval records. The reference `Approval` is `{ actionId, actionHash,
approverId, approvedAt }` and nothing else. Main's snapshot approval carries
a revision, a payload hash, a policy id and version, a decision
(`approve`/`reject`), an expiry, a revoked flag, per-record integrity, and
the reviewer's current active status and roles.

| Question | Main `approvals` | Reference (`distinct_approvals_sufficient` + `proposer_not_approver`) |
|---|---|---|
| What counts | An `approve` decision that is: integrity-valid (record hash and chain event); for this action; not revoked; of the current revision and payload hash; of the current policy id and version and given at or after that version's latest activation; within `createdAt <= now < expiresAt`; by a reviewer who is **currently** active and **currently** holds an approver role; and not the proposer. Distinct reviewer ids are counted against `requiredApprovals`. | A live (not revoked) approval record for this action whose `actionHash` equals the current action hash, by someone other than the proposer. Distinct approver ids are counted against `minApprovals`. No expiry exists on the record, so none is checked; `approvedAt` is never compared with `now` or with any policy activation; there is no policy-version binding, no reviewer role or active status, and no per-record integrity test inside the gate. |
| Rejection | A standing rejection **blocks** the release (`APPROVAL_REJECTED`). A rejection counts as standing while it is integrity-valid, for this action, revision and payload, and not withdrawn — it does not expire and does not lapse on a policy change or when its author loses the role or is disabled (all three behaviours are pinned by tests). | No counterpart: the reference has no rejection record or decision field. An objection can only be expressed outside the gate (for example by revoking an approval). |
| Integrity failure | **Blocks** the release (`APPROVAL_INTEGRITY_FAILURE`): any decision record for the action that fails its integrity check denies, even when another approval is valid (tested). | No counterpart inside the gate: liveness is the only per-approval test (the record's hash is not in the revocation set). |
| Self-approval | Does not count (`SELF_APPROVAL`); not a veto. | A veto (`proposer_not_approver`), covering even stale self-approvals. |
| Stale approval | Does not count (`STALE`); not a veto. | A veto via `action_unchanged_since_approval`, for any live approval of a different version. |
| Revoked approval | Does not count (`REVOKED`); a revoked rejection stops blocking. | Does not count: revocation removes the record from the gate's live set entirely, for approvals, consents and reviews alike. |

## Integrity and revocation models

- **Integrity.** The reference gate recomputes the hashes it relies on
  inside the gate: the policy hash against the registered hash, and the
  action hash that approvals and reviews are bound to. Main's gate works
  on a pre-digested snapshot: `integrityVerified` for the policy,
  `payloadIntact` for the action, and a per-record `integrity` object
  (record hash valid, chain event present) for each approval, consent and
  review, all computed by the snapshot builder. `docs/AUTHORIZATION.md`
  is explicit about what that integrity is: a consistency check, not a
  security boundary, with database write access outside what the
  application defends. The recorded decision is still replayable, because
  the snapshot — flags included — is stored in full with the signed
  evaluation and both verifiers replay `decide()` on it.
- **Revocation.** The reference passes a revocation list into the gate and
  treats any record whose hash is a revocation target as not live, for
  every record kind uniformly. Main's snapshot carries a per-record
  `revoked` flag for approvals and consents (redaction reviews have no
  revoked flag; an invalid review simply does not count), resolved by the
  snapshot builder from the revocation records in the store.

## Evaluation shape

- The reference evaluates **all** of its checks and reports every failure,
  except that malformed input returns after `inputs_well_formed` alone.
  A check that throws is recorded as failed with `internal_error`.
- Main returns early in two places — a failed `snapshot` check, and a
  missing or invalid `policy.rule` — and otherwise evaluates every
  remaining check even after failures. Its `finish` step permits only
  when the checks present are exactly the 11 `CHECK_IDS`, in order, all
  passed; an incomplete evaluation denies with `INCOMPLETE_EVALUATION`.
  Any exception inside `decide()` denies with `POLICY_EVALUATION_ERROR`.
- Both are pure functions of their inputs (time is an input in both),
  order-independent in effect, and fail closed. Both are replayed by
  independent verifiers in their own trees; the two replay corpora cannot
  cross-replay, because the input schemas and decision-function identities
  differ — a stored main evaluation cannot be reproduced by
  `release-gate/1`, nor the reverse.

## Candidate defects in main, examined

The reference denies four kinds of case that main's gate can permit. Each
was checked against main's code and tests before this record concluded
that none is a proven defect:

1. **A self-approval exists, alongside enough valid approvals by others.**
   Reference: DENY (`proposer_not_approver`). Main: PERMIT is possible —
   the self-approval is classified `SELF_APPROVAL` and not counted, and
   the required number of distinct, valid, non-proposer approvers must
   still be present. The separation-of-duties property the check exists
   for — no release on the proposer's own say-so, and no counting of it —
   holds in both. The reference adds a veto on the attempt; main ignores
   the attempt. Design difference, not a safety gap.
2. **A stale approval exists, alongside enough current approvals.**
   Reference: DENY (`approved_version_differs`). Main: PERMIT is possible —
   the stale approval is `STALE` and not counted; every counted approval
   is bound to the current revision and payload hash, the payload's own
   integrity is checked in `action.state`, and redaction reviews are
   bound to the same revision and payload. The release rests only on
   approvals of the exact version being released, in both gates. Design
   difference, not a safety gap.
3. **A self-review (or otherwise invalid redaction review) exists,
   alongside a valid cleared review.** Reference: its gate has no
   reviewer-identity concept, so this case cannot arise there; the
   nearest reference behaviour is that every *current* review must be
   `approved`. Main: the invalid review does not count; a standing
   `changes_required` review **does** block, as does any blocking
   finding — matching the reference's veto where the reference has one.
   No gap.
4. **Matter↔action linkage and hash recomputation happen outside main's
   gate** (snapshot builder), where the reference checks them inside the
   gate. This is a real trust-boundary difference and is recorded here so
   it stays visible: main's gate, taken in isolation, cannot detect a
   snapshot that paired an action with the wrong matter, or that asserted
   `integrityVerified`/`payloadIntact` falsely. It is **not** recorded as
   a defect, because the gate is not deployed in isolation: per
   `docs/AUTHORIZATION.md`, the snapshot is built by the server from its
   own database inside the transaction that commits the effect, nothing
   in it comes from the request body, and the integrity fields are
   documented as consistency checks against a threat (database write
   access) the system explicitly does not defend. No evidence was found
   that the builder mis-binds a matter or asserts integrity it did not
   compute. If that evidence ever appears, this item is the one to
   re-open first.

In the other direction, the reference gate permits several cases main
denies — approvals with no expiry and no policy-version binding, approvers
with no role or active-status requirement, a rule with no hard-floor
validation at the check itself, releases to any recipient, execution
requested by anyone — mostly because the corresponding records and
identity machinery are outside the reference package's scope, as its
README states. Those are scope differences in a reference implementation,
not defects in it, and they are the reason the reference gate cannot
simply be adopted in main's place.

## Which set is canonical

**Main's 11-check gate is canonical for this repository.** Reasoning,
grounded in main's code and tests rather than asserted:

1. **It is the shipped, operating gate.** `decide()` in
   `core/gate-decision.js` is the only decision function on the execution
   path described in `docs/AUTHORIZATION.md`: the snapshot is built
   inside the committing transaction, every evaluation (PERMIT or DENY)
   is signed and stored with its full input snapshot, and the dispatcher
   re-runs the same function in the `dispatch` phase before anything is
   sent. The reference gate has no dispatch phase and no execution path
   in this repository.
2. **Its decisions are replayed and pinned by two verifiers.** The gate
   file's own header records that the offline verifier imports the same
   file to replay recorded decisions and that
   `verifier/python/aletheia_verify.py` is an independent
   re-implementation that must agree. Changing the check set would break
   replay of every stored evaluation; the reference's evaluations cannot
   replay main's, nor the reverse.
3. **Its checks are individually load-bearing in tests.**
   `tests/unit/gate-decision.test.ts` starts from a permitting snapshot
   and breaks exactly one fact per case, covering every check and most
   reason codes (including the rejection-does-not-expire and
   rejection-survives-policy-change cases, the hard-floor case, and the
   dispatch-phase case); `tests/unit/v19-gate-redaction.test.ts` covers
   the remaining consent and redaction statuses and the fail-closed
   behaviour on garbage input. The canonical gate is the one the
   repository's test record actually pins.
4. **It enforces strictly more on the shared ground** — approval expiry,
   policy-version and activation binding, reviewer role and current
   active status, rejection handling, per-record integrity blocking,
   consent recipient coverage, redaction findings, requester authority,
   tenant binding and recipient kinds — while matching the reference on
   every property the reference enforces in a different form (see the
   candidate-defect examination for the three veto-versus-not-counted
   cases, where the enforced property is the same).
5. **The reference package scopes itself as a reference.** Its README
   describes a runnable implementation of a process diagram, with storage,
   key custody, external anchors and identity explicitly not included and
   an in-memory store standing in. That is design lineage — a clear
   statement of the same idea in smaller form — not a replacement
   specification for the shipped system. This matches the standing rule
   from the prior reconciliation (D8): where a reference lineage and
   main's code disagree, main's code and tests win.

Adopting the reference gate, or merging the two check sets, would be a
gate change requiring its own design record, new vectors and verifier
lockstep work. This record makes no such proposal and changes neither
gate.

## Status

- Documentation only: this file (and its index entry in
  `docs/README.md`). No code, test, policy or gate file is changed.
- No README or website copy accompanies this record: it is an internal
  assurance record, not a user-visible development.
- Validation for a documentation-only change is the repository's lint;
  the full test suite is CI's verdict on the pull request, as usual.
