# Build Spec — Constitution Engine Completion (directive Step 4)

**Status: BUILT as specified, with the one deviation recorded below.**
Staged 2026-12-24; implemented 2026-12-26 on main @ f63e7c6 and superseded
onto main @ 82040e52 (PR #277, PG-034, landed during the first PR's CI run;
routes.ts re-merged three-way without conflicts, manifest regenerated over
the union tree), and again onto main @ 632f0586 (PR #280, OpenTelemetry,
landed during the second PR's CI run; the only overlap was the manifest,
regenerated over the union tree). Migration
numbers as reserved — SQLite 032 / PG 039, re-verified free on main at
build time (Governed Execution holds 031 / 038; the financial workflow
holds 034 / 041). Deviation (§2, registry registration): each document
version carries its adoption reference (`rfc028:<ConstitutionVersion
id>`) on its engine record, and the version resolves through the
ledger's `resolveRatifiedAmendment` surface before it can take
effect — but no RFC-062 registry row is written, because the registry
admits five template kinds and none of them specifies policy-document
content ("a kind is admitted only when an RFC specifies its content",
core/rule-templates.js); registering a policy document under a kind
that does not describe it would misstate the register, and admitting
a kind is outside this build's file set (it would also require the
Python verifier's mirrored kind list to change). The registration
lands when a policy-document kind is admitted. Everything else in
this spec is built as written; the sections below are the staged
spec, unaltered.

## What exists today (verified on main @ 5483e58)

- **Amendment lifecycle (RFC-028)** — `src/server/domain/constitution.ts`
  (pure ledger: `ConstitutionalPatchProposal`,
  `HumanRatificationEvent`, `ConstitutionVersion`,
  `resolveRatifiedAmendment`) + `src/server/domain/constitution-store.ts`
  (sealed persistence; hydrate → transition → append delta in one
  transaction; fails closed on a hash mismatch). Migrations SQLite
  `027_constitution_lifecycle.sql` / PG `033_constitution_lifecycle.sql`
  (four append-only/immutable tables). Routes under
  `/api/constitution/…` in `src/server/routes.ts`, permissions
  `constitution.read` (admin, auditor) / `constitution.manage` (admin).
  Console Constitution page (`web/src/pages/Constitution.tsx`, EN/ES).
  Tests: `tests/unit/constitution-lifecycle.test.ts`,
  `tests/integration/constitution-api.test.ts`,
  `tests/integration/postgres-constitution.test.ts`. Semantics: a
  proposal is inert until ratified; ratification is human-only, never
  the proposer's own; versions are immutable as ratified; the effective
  version of a clause is a pure function of its chain.
- **Release-policy evaluation** — `core/policy.js`
  (schema `aletheia.policy/v1`: a `PolicyDefinition` of per-action-type
  `ActionRule`s — requiredApprovals, approverRoles, executorRoles,
  approvalTtlSeconds, consent, redaction, allowedRecipientKinds — with
  `HARD_FLOORS` enforced in code) + `src/server/domain/policies.ts`
  (immutable versions, append-only activation records; the gate
  evaluates the active version; an approval is valid only under the
  exact version it was given under) + `core/gate-decision.js` (the pure
  gate decision function: deterministic, never throws, any internal
  error yields DENY, replayed by the offline verifiers).
  Outcomes today are **PERMIT / DENY only**. A missing rule is a DENY
  (`ACTION_TYPE_NOT_PERMITTED`, default-deny floor). There is no
  INDETERMINATE, no NOT_APPLICABLE, no exception mechanism, no delegated
  authority, no conflict detection between rules, and no regulatory
  provenance carried on a rule. Effective dating is the activation
  instant only.
- **Rule Template Registry (RFC-062)** — `core/rule-templates.js` +
  `src/server/domain/rule-templates.ts`, routes
  `/api/v1/rule-templates…`: registration records whose lifecycle route
  is a pure function of declared class; a rule-of-decision template
  takes effect only through RFC-028, and activation refuses an adoption
  reference from the wrong lifecycle.
- **Integrity Graph (Slice 1)** — typed nodes/edges including
  Regulation and Policy, so provenance references have somewhere to
  point.

## What this build adds — the recursive engine

One engine that evaluates an institution's encoded rules as structured
data, where the rules themselves live under the constitution's own
lifecycle — the recursion the directive's Step 4 names: the engine's
policy documents change only by the amendment process the constitution
already governs, and the engine reads the version in effect from that
process's record.

1. **Policy documents as data** — schema `aletheia.policy-document/v1`.
   A document is a set of rules. Each rule carries: `ruleId`; `action`
   (the governed action class); `conditions` (typed predicates over the
   evaluation context — e.g. `riskClass = high`, amount thresholds,
   recipient kind, evidence attributes); `requirements`
   (`requiredApprovals`, `requiredRoles`, required evidence kinds, and
   further named checks); `exceptions` (references, §3); `provenance`
   (§5); and an optional document-declared `priority`. The directive's
   canonical example is the fixture shape:

   ```json
   { "policyId": "POL001", "version": 1, "action": "financialTransaction",
     "conditions": { "riskClass": "high" },
     "requirements": { "requiredApprovals": 2,
       "requiredRoles": ["ComplianceOfficer", "FinanceDirector"] } }
   ```

   Validation is strict and closed (unknown fields refused), in the
   manner of `core/policy.js`'s validator. The release policy
   (`aletheia.policy/v1`) is **not** redefined by this schema; see §7.

2. **Versioning and effective dates** — a policy document version takes
   effect only as a ratified `ConstitutionVersion` through the RFC-028
   lifecycle (proposed → shadow-reviewed → committed → verified →
   ratified); before ratification it is inert, exactly like a clause
   amendment. The version carries `effectiveFrom` / `effectiveTo`; the
   engine resolves the version in effect **at the evaluation instant**
   from the constitution chain, so a past decision can be re-evaluated
   against the rules actually in force when it was made (historical
   reconstruction). Each document version is registered in the RFC-062
   registry as class `rule_of_decision` with the ConstitutionVersion as
   its adoption reference — the registry already refuses any other
   route.

3. **Exceptions** — first-class sealed records: scope (one rule or the
   whole document), the requirement(s) excepted, the recorded human
   authorization that created the exception, and a mandatory expiry.
   An exception applies only when live, in scope, and recorded; when it
   fires it is named in the evaluation trace. An expired, out-of-scope,
   or unrecorded exception is treated as absent. An exception can never
   widen a requirement — it can only except the requirements it names,
   and it never applies to the hard floors (§7).

4. **Delegated authority** — sealed delegation records: delegator,
   delegatee, scope (action classes and/or roles), effective window.
   An approval offered by a delegatee counts only under a live,
   in-scope delegation, and never beyond the authority the delegator
   holds. Delegation is single-hop: a delegatee cannot re-delegate
   unless the policy document itself says so, and that statement is
   data in the versioned document, evaluated like any other rule.
   Self-delegation is refused.

5. **Regulatory provenance** — every rule carries provenance references
   (regulation source, provision, and reference text or URI). The
   evaluation record cites the provenance of every rule it applied. A
   rule without provenance still evaluates, and the trace says so —
   provenance is recorded, never invented.

6. **Policy conflicts** — when two applicable rules in the effective
   document impose incompatible requirements or outcomes, or an
   exception collides with a rule it does not name, the evaluation is
   **INDETERMINATE** with a conflict record naming the rules involved.
   The engine never picks a winner silently. A priority resolves a
   conflict only where the document itself declares it; the priority is
   part of the versioned document, its use is named in the trace, and
   changing it is an amendment like any other.

7. **Four outcomes, one pure evaluator** — `evaluate(document, context,
   atInstant)` is a pure function (no wall clock, no randomness, no
   I/O; the instant is an input), returning a sealed evaluation record
   (schema `aletheia.policy-evaluation/v1`) that cites the document id,
   version, and definition hash; the input context hash; the outcome;
   and a per-rule trace (conditions evaluated, requirements checked,
   exceptions and delegations applied, provenance cited):
   - **PERMIT** — every applicable mandatory requirement is satisfied.
   - **DENY** — a mandatory condition has failed.
   - **INDETERMINATE** — a required context attribute is absent or
     unresolved, an interpretation is ambiguous, or a conflict (§6) is
     unresolved.
   - **NOT_APPLICABLE** — no rule in the effective document governs
     the action.
   
   **Determinism:** the same versioned policy and the same input
   produce the same evaluation — the evaluated content of the record is
   byte-identical across runs (record id and recording timestamp sit
   outside the evaluated content, as with the gate's decision records).
   **INDETERMINATE never silently becomes authorization:** the outcome
   is a terminal value of the evaluation type; there is no override
   flag, no coercion path in the engine or its routes, and a
   re-evaluation with more input is a new evaluation record. The
   engine authorizes nothing — see §8.

8. **Boundary with the Proof Spine (unchanged)** — the release gate
   (`core/gate-decision.js` over the active `aletheia.policy/v1`
   version) remains the sole decider for the protected action types,
   and its `HARD_FLOORS` cannot be configured away by a policy
   document, an exception, or a delegation. The engine generalizes
   evaluation to institution-defined action classes; where an action
   class is one of the gate's protected types, the gate's decision
   governs any release and the engine's evaluation is a record beside
   it. This build creates no alternative authorization pathway, and
   Governed Execution's invariant is untouched: an engine PERMIT is
   evidence an execution order may cite, never authority.

## Exact file set

**New**
- `src/server/domain/constitution-engine.ts` — types
  (`PolicyDocument`, `PolicyRule`, `PolicyException`,
  `AuthorityDelegation`, `EvaluationContext`, `PolicyEvaluation`),
  strict validation, and the pure evaluator. Follows
  `constitution.ts`'s pure-module pattern.
- `src/server/domain/constitution-engine-store.ts` — persistence:
  effective-document resolution from the constitution chain (reusing
  `constitution-store.ts`'s hydration, no lifecycle rule changed),
  sealed evaluation/exception/delegation records, hydrate-verify
  fail-closed in the `constitution-store.ts` manner.
- `migrations/032_constitution_engine.sql` (SQLite) and
  `migrations/pg/039_constitution_engine.sql` (PostgreSQL) — four
  append-only tables (`policy_documents`, `policy_exceptions`,
  `policy_delegations`, `policy_evaluations`), immutability enforced by
  triggers in both stores, in the manner of migration 027 / PG 033.
  Numbers assume Governed Execution (SQLite 031 / PG 038) merges first;
  renumber at merge time if the order changes (house precedent:
  constitution lifecycle renumbered at its merge).
- `tests/unit/constitution-engine.test.ts`
- `tests/integration/constitution-engine-api.test.ts`
- `tests/integration/constitution-engine-pg.test.ts`
- `docs/build-specs/constitution-engine-build-spec.md` — this spec.

**Changed**
- `src/server/routes.ts` — new route block:
  `GET /api/constitution-engine/documents` (effective document +
  version lineage), `POST /api/constitution-engine/evaluate`,
  `GET /api/constitution-engine/evaluations/:evaluationId`,
  `POST /api/constitution-engine/exceptions`,
  `POST /api/constitution-engine/delegations` (authoring under
  `constitution.manage`; evaluation under the new permission below).
  Every route resolves the caller's institution from memberships, as
  the constitution routes do.
- `src/server/auth/permissions.ts` — add `constitution.evaluate`
  (admin, caseworker, reviewer); evaluation records read under
  `constitution.read`.
- `web/src/pages/Constitution.tsx` — an Engine section: select the
  effective policy document, enter a case context, run an evaluation,
  read the outcome and its full trace.
- `web/src/i18n.tsx` — the section's strings, English + Spanish.
- `web/src/types.ts` — console types for documents and evaluations.
- `docs/API.md` — Constitution Engine subsection.
- `source-manifest.json` — regenerated on the union tree by the repo's
  generator; never hand-merged.
- `README.md` and the landing page (`site/`) — the Constitution Engine
  entries updated in the same PR to state the engine's behaviour
  (structured policy evaluation, four outcomes, exceptions, delegated
  authority, provenance, conflicts), per the standing rule that a
  user-visible PR carries its copy with it.

**Explicitly unchanged** — `core/gate-decision.js`, `core/policy.js`
semantics and `HARD_FLOORS`, the Proof Spine, and every lifecycle rule
in `src/server/domain/constitution.ts` (the engine consumes the
lifecycle; it does not amend it).

## Test plan

**Unit — the pure evaluator** (`tests/unit/constitution-engine.test.ts`)
- Outcome matrix: PERMIT (all requirements met), DENY (a mandatory
  requirement failed — missing approval; wrong role), NOT_APPLICABLE
  (no governing rule), INDETERMINATE (a condition's context attribute
  absent; an ambiguous condition).
- The directive's POL001 fixture: high-risk financial transaction —
  PERMIT with both required roles approving; DENY with one; 
  INDETERMINATE with `riskClass` absent from the context.
- Determinism: the same (document version, context, instant) evaluated
  repeatedly produces an identical evaluated-content hash; the same
  context with shuffled JSON key order produces the identical hash;
  evaluations run at different wall-clock times with the same
  `atInstant` are identical.
- Effective windows: version selection before / within / after a
  version's window; a historical instant resolves the version then in
  force; overlapping effective versions yield INDETERMINATE with a
  conflict record, never a pick.
- Conflicts: two applicable rules with incompatible requirements →
  INDETERMINATE naming both; a document-declared priority resolves the
  same pair deterministically and the trace names the priority's use.
- Exceptions: a live in-scope exception changes the outcome and is
  named in the trace; an expired exception is ignored; an exception
  cited against a rule it does not name is ignored; an exception record
  without a recorded authorization is treated as absent.
- Delegation: a delegatee's approval counts only under a live
  in-scope delegation; an expired or out-of-scope delegation does not
  count; a delegation cannot elevate beyond the delegator's authority;
  self-delegation is refused; re-delegation is refused unless the
  document permits it.
- INDETERMINATE safety: no input, flag, or route parameter coerces
  INDETERMINATE to PERMIT (negative tests over the evaluator's input
  space and the route's request schema).

**Integration — API over SQLite**
(`tests/integration/constitution-engine-api.test.ts`)
- Full flow: propose a policy document as a clause amendment → inert
  (evaluation before ratification resolves no document) → ratify
  through the RFC-028 lifecycle → evaluate over HTTP → the evaluation
  record is retrievable and its hashes verify.
- Role boundaries: evaluation requires `constitution.evaluate`;
  exception/delegation authoring requires `constitution.manage`;
  another institution's documents and evaluations are not reachable.
- A tampered stored document or evaluation row fails the load closed.

**Integration — PostgreSQL**
(`tests/integration/constitution-engine-pg.test.ts`) — the happy path
plus trigger refusals of UPDATE/DELETE on the engine's tables, gated
on `ALETHEIA_TEST_POSTGRES_URL`, in the manner of
`postgres-constitution.test.ts`.

**Regression** — the full suite passes with the pre-existing
constitution, policy, and gate suites unchanged and green; no lifecycle
or gate semantics were altered to make a new test pass.

## Acceptance criteria

1. Same versioned policy + same input ⇒ same evaluation, proven by the
   determinism tests at the evaluated-content level.
2. All four outcomes are reachable and distinguished; INDETERMINATE is
   terminal and non-authorizing — no code path in the engine or its
   routes converts it, and the engine issues no authorization of its
   own.
3. A policy document has no effect before ratification, and its
   effective window is respected, including evaluation at a past
   instant against the version then in force.
4. Conflicts surface as INDETERMINATE with the rules named; exceptions
   and delegations apply only when live, in scope, and recorded, and
   are named in the trace when they fire.
5. Every evaluation leaves a sealed record citing document id +
   version + hash, input hash, outcome, and the full per-rule trace
   with provenance references.
6. The full test suite passes locally (exact counts reported in the
   PR) and CI is fully green on the PR head before merge; after merge,
   the main tree is verified to contain the engine files **and**
   Governed Execution's files **and** PR #215's fix files **and**
   AODA, intact.
7. README and landing-page copy land in the same PR and claim only
   what the merged build does.

## Dependencies and merge order

See the staging record
(`~/workspace/work/constitution-engine-staging-2026-12-24/STAGING-RECORD.md`)
for the full dependency note. In brief: this build merges **after**
the N1/N2 trusted-keyset fix and **after** Governed Execution
(Slice 6); it shares `src/server/routes.ts`, `docs/API.md`,
`web/src/i18n.tsx`, `web/src/types.ts`,
`src/server/auth/permissions.ts`, and `source-manifest.json` with
Governed Execution's 16 paths, and possibly `routes.ts` /
`source-manifest.json` with the keyset fix. The implementation run
re-bases onto main as it stands when the run fires — not onto 5483e58
by assumption — and regenerates `source-manifest.json` on the union
tree.
