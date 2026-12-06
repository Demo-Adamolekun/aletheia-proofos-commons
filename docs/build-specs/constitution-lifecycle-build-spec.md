# Build Spec — Constitution Amendment Lifecycle, Server Wiring (RFC-028)

**Status:** built in this PR. The lifecycle ledger itself
(`src/server/domain/constitution.ts`) predates this build: a pure domain
module enforcing RFC-028's transitions, instantiated only in its unit
test. This build is the wiring its header recorded as rollout steps —
persistence, HTTP routes, permissions, and the console surface — so the
lifecycle runs in the deployed system. Proof Pack export of entry
chains, offline-verifier replay, a real trial-period mechanism, and
replacing the stored shadow-review reference with a live RFC-016 call
remain recorded rollout steps, not part of this build.

## What ships

- **Migrations** — SQLite `027_constitution_lifecycle.sql`, PostgreSQL
  `033_constitution_lifecycle.sql` (renumbered at merge time: 026 and
  PG 032 were claimed by RFC-098's control library, PR #197, while this
  change was in flight). Four tables, all append-only or immutable in the
  database itself (triggers, both stores):
  - `constitution_proposals` — one sealed snapshot per proposal state;
    each transition appends the next `seq`; reads take the highest seq.
  - `constitution_versions` — one row per ConstitutionVersion, written
    once at canonization in its as-ratified form, with the ledger's
    sealed copy beside it. No UPDATE or DELETE.
  - `constitution_version_events` — the only post-canonization changes:
    `superseded` and `rolled_back` event rows, reapplied at hydration
    in `event_seq` order.
  - `constitution_ratifications` — one row per Human Ratification Event.
- **Domain** — `ConstitutionLedger` gains `snapshotState()` /
  `ConstitutionLedger.fromState()` and `listProposals()` (additive; no
  lifecycle rule changed). New `src/server/domain/constitution-store.ts`:
  hydration verifies every sealed row's hash and fails closed on a
  mismatch; each transition runs hydrate → ledger transition → append
  delta inside one store transaction, so a refused transition persists
  nothing.
- **Permissions** — `constitution.read` (admin, auditor),
  `constitution.manage` (admin). The ledger additionally requires a
  human actor for every transition and the admin role for ratification
  and rollback, and refuses self-ratification — the route permission is
  the outer gate, the ledger rules are the inner one.
- **Routes** (`src/server/routes.ts`) —
  `GET /api/constitution/proposals`,
  `POST /api/constitution/proposals`,
  `GET /api/constitution/proposals/:proposalId` (with its ratification
  events — the RFC-039 supervision-record section),
  `POST …/:proposalId/shadow-review`, `POST …/:proposalId/commit`,
  `POST …/:proposalId/verification`, `POST …/:proposalId/ratify`,
  `POST …/:proposalId/reject`,
  `POST /api/constitution/versions/:versionId/rollback`,
  `GET /api/constitution/clauses/:clauseId/history` (lineage + the
  version in effect), and
  `GET /api/constitution/amendments/:entryId` — RFC-062's resolution
  surface: only a ratified ConstitutionVersion id resolves.
  Every route resolves the caller's institution from memberships; a
  proposal or version belonging to another institution is not reachable.
- **Console** — a Constitution page (`#/constitution`, nav entry under
  `constitution.read`, English + Spanish): propose a (explicitly inert)
  amendment, work it through shadow review, commit (dissent and rollback
  conditions entered as structured lines), verification, ratification or
  rejection, read a clause's history and the version in effect, and
  record a rollback with what was and was not restored.

## Semantics preserved, exactly

- A proposal has no effect at any point before ratification.
- Commit requires a recorded shadow review, a human actor, and at least
  one rollback condition; dissent and conditions are copied
  byte-identically onto the version at ratification.
- Verification checks rollback-condition evaluability (a condition
  naming no metric, indicator value, or time bound cannot be recorded
  as passing) and canonization requires `verificationPassed === true`.
- Ratification and rejection require a human holding the admin role who
  is not the proposer; advisory origin is preserved verbatim onto the
  version and is never converted into authority.
- Versions are immutable as ratified; supersession and rollback are
  later records about a version, never edits to it. The effective
  version of a clause remains a pure function of its chain.
- Nothing in this lifecycle authorises any product action: it sequences
  and records amendment of the rule-book itself.

## Tests

- `tests/integration/constitution-api.test.ts` — the full lifecycle over
  HTTP (two amendments, supersession, rollback restoring the prior
  version), every specified refusal (premature ratification, commit
  before shadow review, self-ratification, missing rollback conditions,
  non-evaluable conditions at verification, failed verification,
  double rollback), the rejection path with its supervision-record
  event, RFC-062 resolution (version id resolves, proposal id 404s),
  role boundaries, and database-level refusal of UPDATE/DELETE on the
  evidence tables.
- `tests/integration/postgres-constitution.test.ts` — the same happy
  path plus trigger refusals on PostgreSQL, gated on
  `ALETHEIA_TEST_POSTGRES_URL`.
- The pre-existing `tests/unit/constitution-lifecycle.test.ts` is
  unchanged and continues to pin the ledger's pure semantics.

## Public copy

README's Constitutional lifecycle entry and the landing page's matching
entry state the wired behaviour (persistence, routes, console) and keep
the recorded remainder (export, verifier replay, trial period) named as
next steps. The Design Lineage generator records RFC-028 as baseline
with this build's evidence.
