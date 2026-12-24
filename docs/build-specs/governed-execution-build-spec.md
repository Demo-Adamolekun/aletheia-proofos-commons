# Slice 6 — Governed Execution: Build Spec

**Status: BUILT as specified, with the deviations recorded in §8.**
Prepared 2026-12-17 (spec); implemented 2026-12-17 after the owner approved
processing the cloned repository in plain words — the §0 block recorded in
the spec's first draft. Base: main head `9228097` (PR #211 merge) unioned
locally with PR #213 (AODA, `feat/aoda-slice4`, head `7840ff4`) and PR #214
(endpoint fixes, `fix/graph-endpoint-fixes`, head `0b580c2`), both open at
build time; the publish step re-verified against the then-current main and
re-unioned before merging.

---

## 0. Base state (verified at build time)

- Main head `9228097`; registry 67 RFCs; migration tops on main: SQLite 029 /
  PG 036. AODA (PR #213) claims SQLite 030 / PG 037. The endpoint fixes
  (PR #214) add no migrations. This slice's pair is therefore **SQLite 031 /
  PG 038**, re-verified against the base tree at build time (the union tree's
  tops were exactly 030 / 037).
- The directive's governed-execution definition (§9, "Phoenix Kernel") is
  authorization-gated by construction — see §2. **No stop-at-spec conflict
  exists**: nothing in the definition requires autonomous execution or any
  computed score. This slice is buildable under the standing rules as soon as
  the processing block is lifted.

---

## 1. What governed execution is, per the directive

**Governed execution is the platform's execution layer (directive §9, the
"Phoenix Kernel"; Milestone 06): the governed environment that translates a
specifically authorized organizational decision into a controlled
institutional action.** Its required capabilities, in the directive's own
terms: action validation, execution scope enforcement, durable execution
records, idempotency, controlled connectors, execution reconciliation, and
signed receipts — under the absolute constraint that the execution layer
"must not possess independent authority to approve its own actions": every
consequential action must receive valid authorization through the Proof
Spine. The deep-dive pipeline is: receive action intent → validate action
schema → request Proof Spine evaluation → confirm authorization scope →
reserve execution identifier → dispatch permitted action → record execution
result → generate execution receipt → update institutional state → return
evidence package; and it adds two honesty requirements this spec adopts
verbatim: an action approved for one target may not be substituted with an
action affecting another, and confirmed execution must be distinguished from
an uncertain outcome — exactly-once must never be claimed where the
connector cannot guarantee it. In the §21 end-to-end workflow it is the step
"Execute the specifically authorized synthetic intervention through Phoenix
Kernel," occurring only after human authorization and Proof Spine
verification. (Naming: the repo's standing rule is descriptive professional
names for public surfaces, so the module, routes, and console section are
named **Governed Execution**; "Phoenix Kernel" appears only as the
directive's name for this layer, cited in the spec and module header — the
same treatment AOCA/AODA received.)

## 2. Reconciliation with what already exists

- **Proof Spine dispatcher / execution path** (`src/server/proofspine/
  dispatcher.ts`, `execution.ts`, `authorization.ts`): the existing
  functional analog. It is the *release/export* path — PG-only, matter-scoped,
  executing matter actions (package release) through the release gate's
  PERMIT evaluations, with its own authorization state machine
  (draft → … → authorized → executing → executed) and outbox receipts. This
  slice does **not** route through it and does not modify it: governed
  execution here is the *institutional-action* layer over the tenant-scoped
  record layers (graph, resolutions, evaluations), which is where the
  directive's §21 workflow needs an executor. What this slice adopts from
  the Proof Spine is its discipline, applied in the Slices 1–4 record idiom:
  a durable, single-use, tightly bound authorization; dispatch-time
  re-verification (the dispatcher's step 2 — re-evaluate before sending,
  replay the recorded authorization, refuse outright if it no longer
  reproduces); refusal records at the point of refusal (RFC-080); and
  receipts that record what was verified at dispatch time so the order of
  events is provable.
- **Resolution Book closures (Slice 3)** are the human authorization act this
  layer consumes: a closed resolution is a recorded human decision about a
  finding, reached through recorded approvals. An execution order must bind
  one by key + version + recordHash, and the stored hash is re-verified at
  request, at authorization, and again at dispatch — a resolution that does
  not verify, or is not closed, authorizes nothing.
- **AODA evaluations (Slice 4, PR #213)** are advisory input only: an order
  may bind one by key + version + recordHash (hash-verified the same way) so
  the record shows which evaluation informed the decision. An evaluation is
  never sufficient to authorize, and its absence never blocks an order whose
  resolution is in order — the algorithm recommends; it does not authorize.
- **Integrity Graph (Slice 1)** is the institutional state the connectors act
  on, and already has Execution and Outcome node kinds. Dispatch writes
  through the graph's own domain functions (never around them), so every
  graph invariant (versioning, hash seals, kind vocabularies) holds.
- **Refused Action Records (RFC-080, `domain/refused-actions.ts`)**: every
  dispatch-time refusal also writes an RFC-080 record (actor class `human`
  or `system` as applicable, severity `authority`, sourceRef = the order
  key), per that module's rule that the refusal record is written by the
  refusing subsystem at the point of refusal and a failed write fails the
  operation.

## 3. The record: Execution Order

Domain module `src/server/domain/governed-execution.ts`, schema tag
`aletheia.execution-order/v1`, table `execution_orders` (migrations SQLite
031 / PG 038), in the exact Slices 1–4 idiom: one row per version,
supersession lineage, `recordHash` seal over the version's own fields,
append-only DB triggers, stored hash re-verified before any version is
built on (mismatch → `EXECUTION_INTEGRITY_FAILURE`, nothing written).

States: `requested → authorized → executed | refused | failed`;
`requested | authorized → withdrawn`. `executed`, `refused`, `failed`,
`withdrawn` are terminal. Actions: `authorize`, `dispatch`, `withdraw`.

Fields per version: order key, version, lineage parent, tenant, matter
(inherited from the bound resolution, else null), state; the **intent**
(actionKind, targetKey, payload as canonical JSON, and `intentHash` = the
recordHash of the intent's canonical form, sealed into the version);
the **idempotency key** (caller-supplied, UNIQUE per tenant across all
versions of all orders — the reserved execution identifier; a second order
carrying a used key is refused at request with `EXECUTION_IDEMPOTENCY_KEY_USED`,
and a re-dispatch of an executed order returns the recorded receipt with
`idempotentReplay: true` instead of acting again); bindings (resolution
key/version/recordHash; optional evaluation key/version/recordHash);
authorization (recordedBy, role, recordedAt — present from the `authorized`
version onward, binding the exact (version, intentHash) it authorized);
receipt (present on the `executed` version: connector kind, confirmation
`confirmed | reported`, created/changed graph node keys with their versions
and record hashes, dispatchedBy, dispatchedAt); refusal (reason codes on
the `refused` version); failure (error code on the `failed` version);
operation log in the established `operation` JSON idiom; createdBy /
createdAt.

### Action kinds (the controlled connectors — closed set, internal only)

1. **`apply_node_version`** — the kernel itself performs the institutional
   state change: payload is a complete graph node record (kind, title,
   summary, sensitivity, attributes) for `targetKey`. Dispatch records the
   new node version through the graph domain (version 1 if the key is new;
   kind must match the standing node's kind otherwise →
   `EXECUTION_TARGET_KIND_MISMATCH`). Confirmation is **`confirmed`**: after
   writing, dispatch reads the node back and verifies its stored recordHash
   before issuing the receipt; a read-back mismatch is a `failed` dispatch,
   never a receipt. Idempotent application: if the target node's current
   version already carries the intent's payload hash, dispatch treats the
   action as already applied and receipts that standing version.
2. **`record_execution_outcome`** — the intervention was performed outside
   the platform (the normal case for an institutional action); the kernel
   records its durable account: payload carries the execution and outcome
   node records plus the proof node keys the `resulted_in` edge must cite
   (the graph requires proof citation for edges). Dispatch records an
   Execution node (key `execution:<orderKey>` — deterministic, so a retry
   after partial failure converges instead of duplicating), an Outcome node
   (key `outcome:<orderKey>`), and the edge. Confirmation is **`reported`**:
   the receipt states plainly that the execution is recorded as reported by
   the executing actor; the platform confirms only that the record was
   written and verifies. This is the directive's confirmed-vs-uncertain
   distinction, implemented honestly rather than claimed away.

No other action kinds exist. There is no external connector, no network
call, and no path by which dispatch can affect anything outside the
tenant's Integrity Graph.

### The authorization gate, enforced in code (not in comments)

`dispatchExecutionOrder` performs these checks in order, inside the
operation, and any failure writes the `refused` version (plus the RFC-080
record) and changes no state:

1. The order's current version verifies (recordHash) and its state is
   `authorized` — dispatch from any other state →
   `EXECUTION_NOT_AUTHORIZED`.
2. The authorization on record binds **this** version and **this**
   intentHash — an intent amended after authorization (a new version) has
   no authorization → `EXECUTION_AUTHORIZATION_STALE`. (Amendment of the
   intent is a new `requested` version that voids prior authorization;
   there is no path that carries an authorization across an intent change.
   This is the no-substitution rule: what was authorized is bit-for-bit
   what may execute.)
3. The bound resolution is re-read and its stored hash re-verified; it must
   still stand **closed** (or closed_with_exceptions) at the bound version
   → else `EXECUTION_AUTHORIZATION_SOURCE_INVALID`.
4. If an evaluation is bound, its hash is re-verified (a tampered advisory
   record refuses dispatch — advisory input is still evidence).
5. Scope: if the order's matter and the target node's matter are both
   recorded and differ → `EXECUTION_SCOPE_MISMATCH`.
6. The authorizer is not the requester — enforced earlier, at `authorize`
   time (`EXECUTION_SELF_AUTHORIZATION`, mirroring the constitution
   lifecycle's proposer-cannot-ratify rule), and re-checked at dispatch
   from the sealed fields.

`authorize` itself requires the order to stand `requested`, verifies the
order and its bound resolution (hash + closed) at authorization time, and
records the authorizer's identity and role from the session — never from
caller-supplied fields. The requester can never authorize, and no role —
including admin — bypasses the two-person rule; admin's privilege is the
permission, not an exception.

## 4. Surfaces

- **Permissions** (`src/server/auth/permissions.ts`): `executions.read`
  (admin, caseworker, reviewer, auditor) / `executions.write` (admin,
  caseworker, reviewer) — the Slices 1–4 pattern. Authorization and
  dispatch are `executions.write` operations; the two-person rule is a
  domain invariant, not a permission.
- **Routes** (`src/server/routes.ts`), tenant resolved the graph-route way,
  cross-tenant keys 404, keys decoded with `decodeURIComponent` at the
  handler (the endpoint-fix convention):
  - `POST /api/v1/executions/orders` — request an order.
  - `GET /api/v1/executions/orders` — list (state / matter / resolution
    filters).
  - `GET /api/v1/executions/orders/:orderKey` — current version.
  - `GET /api/v1/executions/orders/:orderKey/versions` — all versions.
  - `POST /api/v1/executions/orders/:orderKey/authorize`
  - `POST /api/v1/executions/orders/:orderKey/dispatch`
  - `POST /api/v1/executions/orders/:orderKey/withdraw`
  - `GET /api/v1/executions/orders/:orderKey/reconcile` — re-verifies the
    receipt against standing graph state (for `confirmed` receipts: the
    applied node version exists and its hash verifies; for `reported`: the
    execution/outcome nodes exist and verify) and returns
    `consistent | diverged` with per-item detail. A read; writes nothing.
- **Console**: a "Governed execution" section on the Graph page
  (`web/src/pages/Graph.tsx`) in the AODA section's shape — request form
  (resolution key/version, optional evaluation binding, action kind,
  target, payload JSON, idempotency key), orders list, detail showing the
  intent hash, authorization, and the receipt decomposed, with authorize /
  dispatch / withdraw forms. EN/ES strings in `web/src/i18n.tsx`; types in
  `web/src/types.ts`; mobile i18n JSON regenerated via
  `scripts/generate-i18n-json.mjs`. The console sends keys with
  `encodeURIComponent`, exactly as it does for graph/resolution routes.
- **Docs**: `docs/API.md` gains the Governed Execution subsection; this
  spec is copied to `docs/build-specs/governed-execution-build-spec.md`.
  README untouched (stated in the PR body). Registry unchanged at 67 — this
  slice adds no RFC; if that changes, it is reported explicitly.

## 5. Tests (planned, in the established style)

- `tests/unit/governed-execution.test.ts` — intent hashing/canonical form,
  transition table (illegal edges fail closed), idempotency-key validation,
  payload validation per action kind.
- `tests/integration/governed-execution-api.test.ts` — the full §21-shaped
  flow over the console's exact request shapes (URL-encoded keys
  throughout): graph policy → AOCA finding → resolution opened, approved,
  closed → (optional AODA evaluation bound) → order requested →
  self-authorization refused → second actor authorizes → intent amendment
  voids the authorization → re-authorize → dispatch `apply_node_version` →
  receipt `confirmed`, node version standing in the graph → re-dispatch
  returns `idempotentReplay` → reconcile `consistent`; the
  `record_execution_outcome` path with receipt `reported`; dispatch from
  `requested` refused with an RFC-080 record written; tampered bound
  resolution refused fail-closed; cross-tenant keys 404; scope mismatch
  refused.
- `tests/integration/governed-execution-pg.test.ts` — the PG mirror in the
  Slice 3/4 form (skips without a local PostgreSQL; CI provides one).

## 6. Publish sequence (when unblocked)

1. Re-check main and the state of PRs #213/#214; branch
   `feat/governed-execution-slice6` from the then-current main and re-union
   this slice's files onto it (the manifest procedure: main's manifest in
   place, decode TSA fixtures, `--write`, `--check`).
2. Verify migration pair against the base tree (expected SQLite 031 /
   PG 038).
3. Local gates: build, typecheck, lint, affected suites, full suite.
4. Push the slice files via the connector, open the PR (body states:
   README untouched; registry 67; the directive §9 reconciliation in §2),
   drive CI to full green (all 11 job types), merge.
5. Read-backs: governed-execution files present on main, registry still 67,
   Slices 1–4 and Proof Spine files untouched, prior heads' content intact.
6. Note for the coordinator: the live demo needs a Replit workspace sync +
   republish to show the Governed Execution section — handled separately.

## 7. Judgment calls recorded in this spec

1. **The Proof Spine dispatcher is not reused as the dispatch path.** It is
   the release/export gate (PG-only, matter-action scoped, with its own
   authorization table and outbox). Bolting institutional actions onto it
   would create a second meaning for its records; instead this layer
   consumes Resolution Book closures as the authorization source and
   applies the dispatcher's verification discipline in the record idiom.
   If the owner wants literal routing through `executeProtectedActionAsync`,
   that is a different, larger slice and should be directed explicitly.
2. **Authorization is a distinct recorded act by a second person**, not
   implied by resolution closure alone: closure decides *what* is to be
   done; authorization binds *this exact intent* to an accountable
   authorizer. The directive's pipeline separates "request Proof Spine
   evaluation / confirm authorization scope" from the decision record, and
   the constitution lifecycle's separation-of-duties rule is the repo's
   own precedent.
3. **No wall-clock expiry on authorizations.** Prior record layers bind by
   version + hash rather than by time; an authorization here is voided by
   any intent change, which is the substitution risk expiry would only
   partially address. Recorded so the omission is a decision, not an
   oversight.
4. **Reconciliation is a read, not a record.** It computes verification
   status from standing records at request time; writing it would create a
   record whose own staleness then needs reconciling.

## 8. Deviations recorded at build time

1. **Amendment is exposed as a ninth route** (`POST
   /api/v1/executions/orders/:orderKey/amend`). §4 lists eight routes, but
   §3's gate check 2 and §5's test flow both turn on intent amendment
   (amendment voids the authorization; the amended intent is
   re-authorized), and §5 requires the flow to be driven over the
   console's exact request shapes — impossible without the route. The
   domain operation follows §3 exactly (full intent replacement by
   supersession, landing at `requested` with no authorization); only
   the surface count differs from §4's list.
2. **The idempotency reservation is a partial unique index, not a
   table.** §3 calls the key "the reserved execution identifier";
   the build enforces one order per (tenant, idempotency key) with a
   UNIQUE index over version-1 rows in both migrations (SQLite 031 /
   PG 038), alongside the domain-level pre-check that produces the
   `EXECUTION_IDEMPOTENCY_KEY_USED` error. No second table is
   introduced; the reservation is the version-1 row itself.
3. **Dispatch on a terminal order is a plain conflict, not a refused
   version.** §3's gate writes a refused version for a dispatch that
   fails check 1, and §5 exercises that from `requested`. A refused,
   failed, or withdrawn order is terminal — its history stands — so
   dispatch against one returns `409 EXECUTION_ORDER_TERMINAL`
   without writing; the refused-version path applies to the states
   from which dispatch could plausibly have proceeded (`requested`,
   `authorized`). An executed order's re-dispatch returns the
   recorded receipt with `idempotentReplay: true`, per §3.
4. **The authorization column is `authorization_json`.** §2 names the
   JSON columns after their records; `AUTHORIZATION` is a reserved
   word in PostgreSQL and cannot name a column, so the column
   follows the repository's existing `_json` convention
   (`record_json`, `recipient_json` in migration 001). The record
   field stays `authorization` in the schema and the API; only the
   storage column name differs. Caught by running the Postgres
   suite against a real database before publishing.
