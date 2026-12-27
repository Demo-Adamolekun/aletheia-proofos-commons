# Build Spec — Policy as Code PC3 (seven-state face)

**Status:** built in the PC3 implementation run. This spec carries the
PC3 slice definition from the Policy as Code staging
(`POLICY-AS-CODE-SPEC.md` §11 and its staging record, item 57):
**PC3 is the runtime seven-state presentation layer over the
Constitution Engine evaluator (PC2), plus policy simulation and
AI-proposed rule translation.** It depends entirely on PC2, which
landed as PR #284 (policy documents as data, the four-outcome
evaluator, exceptions, delegations, provenance, conflicts). PC1
(authoring front end, static conflict checks, conflict queue) is a
separate slice and is **not** built here; where the seven-state
vocabulary names the conflict queue as a review option, PC3 renders
that option from the evaluation record — it does not build the queue.

## What PC3 adds

1. **Seven-state runtime presentation + the explanation contract**
   (Policy as Code spec §8, directive §07/§08) —
   `src/server/domain/policy-presentation.ts`, a pure module.
   The seven states are an evaluation-and-presentation layer, not
   seven new gate outcomes:

   | Directive state | Produced by |
   |---|---|
   | Permitted | Engine PERMIT / gate PERMIT |
   | Prohibited | Engine DENY / gate DENY where a mandatory condition has failed in a way no further evidence or authorization can cure for the action as presented (a forbidden check or evidence kind present, a named check that ran and failed) |
   | Additional evidence required | Engine DENY decomposed: a named evidence requirement is unsatisfied and satisfiable |
   | Additional authorization required | Engine DENY decomposed: a named approval/role requirement is unsatisfied and satisfiable |
   | Policy ambiguity | Engine INDETERMINATE from an unresolved conflict or an ambiguous condition interpretation |
   | Independent review required | Engine INDETERMINATE whose only unresolved items are absent results for a review requirement the document itself names (a required check named `independentReview` or prefixed `independent-review:`) |
   | Unable to evaluate | Engine INDETERMINATE from a required context attribute or check result that is absent or unresolved |

   An engine NOT_APPLICABLE is presented as NOT_APPLICABLE — it is
   not one of the seven states and is never rendered as one.
   **Fail-closed is total across the seven states:** exactly one
   state (Permitted) permits; every other state, and NOT_APPLICABLE,
   blocks. There is no override flag, no administrator setting, and
   no coercion path from any blocking state to Permitted — a new
   evaluation with more input is a new evaluation record. Where a
   DENY carries both a prohibition and satisfiable deficits, the
   state is Prohibited and the deficits are still listed in the
   explanation. Where a DENY carries both evidence and authorization
   deficits, the state is Additional evidence required (the
   corrective order the Golden Scenario uses: evidence first, then
   authorization) and both deficits are listed.

   Every presentation carries the explanation contract, rendered
   only from fields the underlying record contains: which rule
   applied · why it applied (the conditions that matched) · which
   evidence was considered · which conditions are satisfied · which
   remain unresolved · who may approve an exception (a recorded
   exception that names the requirement, with its recorded
   authorizer; or "no exception path exists for this requirement"
   where none does — for gate evaluations, that no exception is
   available against the gate's hard floors) · what review options
   exist (the policy conflict queue where a conflict is unresolved,
   or "none" stated plainly). Every presentation also carries the
   Policy as Code notice verbatim in substance: *policy enforcement
   by this system is an evaluation against the institution's encoded
   rules; it is not a definitive determination of legal compliance.*

   The release gate remains the sole decider for the protected
   action types; a gate PERMIT/DENY is presented (PERMITTED /
   PROHIBITED) from the gate record's own checks and reason codes,
   and the presentation invents no field the gate record does not
   contain. A missing rule for a gate-protected type remains DENY
   (`ACTION_TYPE_NOT_PERMITTED`); the presentation layer never
   renders a gate-protected action as NOT_APPLICABLE.

2. **Policy simulation** (Policy as Code spec §5, directive §04) —
   `src/server/domain/policy-simulation.ts`, a pure module.
   Administrators test a **draft** policy document (never the live
   one) against synthetic scenarios. Simulation never runs against
   live institutional records. For each scenario the report gives
   the draft's seven-state presentation and, against the version
   currently in effect for the same policy (the baseline, where one
   exists): actions that would become prohibited · additional
   approval requirements imposed (approval-count delta and added
   required roles) · conflicting obligations detected (from the
   evaluations' own conflict records) · missing authority
   assignments (a required role no scenario approval or live
   delegation fills) · potential operational bottlenecks
   (approval-count deltas and, where the scenario carries a
   recorded timeline, a latency delta computed from that timeline
   and labelled replayed arithmetic, not prediction) · unintended
   consequences as a structured human-review checklist the
   simulation assembles (rules whose scope widened against the
   baseline, exceptions orphaned by the change, delegations
   invalidated), labelled as prompts for review, not computed
   claims. The output is a sealed report record citing the draft
   document's hash and the scenario set's hash, so a simulation
   result is reproducible and citable in a ratification record.

3. **AI-proposed rule translation** (Policy as Code spec §4,
   directive §03) — `src/server/domain/policy-translation.ts`.
   An authorized administrator submits an approved policy
   document's text as provisions; a translator proposing structured
   rules works through the `PolicyTranslator` interface (the
   advisor path). The bundled implementation is the deterministic
   fixture translator — it extracts machine-readable rule blocks
   from provisions, is labelled with `isAiModel: false`, and makes
   no translation-quality claim; free-text translation quality
   waits for the live advisor and is not claimed before then.
   The proposal record enforces the spec's binding rules:
   - **Display rule:** source provisions and proposed rules are
     carried side by side, provision by provision; provisions no
     rule covers are listed as *untranslated* and rule elements
     with no source provision are listed as *unsourced* — both
     lists are computed and rendered even when empty.
   - **Ambiguity rule:** where the source is ambiguous, the
     proposal carries an ambiguity record; a provision whose rule
     block cannot be read as exactly one valid rule produces an
     ambiguity record, never a silent resolution.
   - **Activation rule:** a proposal is a draft like any other.
     It takes effect only through explicit human validation — a
     named administrator's recorded confirmation, which must
     disposition every ambiguity record — **and** the RFC-028
     ratification lifecycle. There is no path, no confidence
     threshold, and no administrator setting by which a
     translation activates itself; PC3 records the validation and
     nothing more.

## Exact file set

**New**
- `src/server/domain/policy-presentation.ts` — the seven-state
  presentation and explanation contract (engine + gate), pure.
- `src/server/domain/policy-simulation.ts` — the simulation
  evaluator and report assembly, pure.
- `src/server/domain/policy-translation.ts` — the translator
  interface, the fixture translator, proposal/coverage/ambiguity
  machinery, and validation-record validation.
- `src/server/domain/policy-pc3-store.ts` — sealed persistence for
  simulation reports, translation proposals, and translation
  validations (hash-verified reads, fail closed).
- `migrations/037_policy_pc3.sql` (SQLite) and
  `migrations/pg/044_policy_pc3.sql` (PostgreSQL) — three
  append-only tables (`policy_simulation_reports`,
  `policy_translation_proposals`,
  `policy_translation_validations`), immutability enforced by
  triggers in both stores, in the manner of migration 032 / PG 039.
  Numbers verified free on main at build time (latest on main:
  SQLite 035 / PG 042); built as 036 / 043 and renumbered at
  landing, because PC1 (PR #286) took SQLite 036 / PG 043 first.
- `tests/unit/policy-presentation.test.ts`
- `tests/unit/policy-simulation.test.ts`
- `tests/unit/policy-translation.test.ts`
- `tests/integration/policy-pc3-api.test.ts`
- `tests/integration/policy-pc3-pg.test.ts`
- `docs/build-specs/policy-as-code-pc3-build-spec.md` — this spec.

**Changed**
- `src/server/routes.ts` — new route block under the Constitution
  Engine section: `GET
  /api/constitution-engine/evaluations/:evaluationId/presentation`
  (constitution.read), `POST /api/constitution-engine/simulations`
  (constitution.evaluate), `GET
  /api/constitution-engine/simulations/:reportId`
  (constitution.read), `POST /api/constitution-engine/translations`
  (constitution.manage), `GET
  /api/constitution-engine/translations/:proposalId`
  (constitution.read), `POST
  /api/constitution-engine/translations/:proposalId/validate`
  (constitution.manage).
- `web/src/pages/Constitution.tsx` — a Policy as Code section under
  the Engine section: the seven-state presentation of the recorded
  evaluation, the simulation form and report, and the translation
  form with its side-by-side proposal and validation form.
- `web/src/i18n.tsx` — the section's strings, English + Spanish.
- `web/src/types.ts` — console types for presentations, simulation
  reports, translation proposals, and validations.
- `docs/API.md` — Policy as Code (PC3) subsection.
- `README.md` and the landing page (`site/`) — the Constitution
  Engine entries extended in the same PR with the seven-state
  presentation, simulation, and translation behaviour, using the
  staged spec's own vocabulary.
- `source-manifest.json` — regenerated on the built union tree by
  the repo's generator; never hand-merged.

**Explicitly unchanged** — `core/gate-decision.js`, `core/policy.js`
and its `HARD_FLOORS`, the Proof Spine, every lifecycle rule in
`src/server/domain/constitution.ts`, and the PC2 evaluator and its
records in `src/server/domain/constitution-engine.ts` (PC3
consumes PC2's evaluations; it does not amend them).

## Test plan

**Unit — presentation** (`tests/unit/policy-presentation.test.ts`)
- All seven states reached from engine evaluations built on PC2's
  evaluator, plus NOT_APPLICABLE presented as itself; PERMITTED is
  the only permitting state.
- The §9 fixture shapes that belong to this layer: missing
  evidence → Additional evidence required, named; conflicting
  rules → Policy ambiguity with the rules named; absent context →
  Unable to evaluate; absent review-check result alone →
  Independent review required; a forbidden evidence kind present →
  Prohibited even where an evidence deficit also exists.
- Explanation contract completeness: applied rule + matched
  conditions, evidence considered, satisfied vs unresolved split,
  exception path named from a recorded exception and "no exception
  path exists" where none is recorded, review options naming the
  conflict queue only when a conflict is unresolved.
- Gate presentation: PERMIT → PERMITTED, DENY → PROHIBITED with
  the gate's own checks and reasons, hard-floor exception text.
- Determinism: the same evaluation presents identically twice.

**Unit — simulation** (`tests/unit/policy-simulation.test.ts`)
- A draft that tightens POL001 (three approvals, an added role, an
  added evidence kind) against scenarios: newly prohibited named,
  approval deltas and added roles computed, missing authority
  named, conflicts detected from the draft's own evaluations,
  bottleneck arithmetic labelled replayed, checklist naming the
  widened rule / orphaned exception / invalidated delegation.
- A draft evaluated with no baseline in effect: comparisons are
  against no document, stated as such.
- Determinism: identical inputs produce an identical report hash.

**Unit — translation** (`tests/unit/policy-translation.test.ts`)
- A provision carrying one valid rule block yields a draft rule
  citing it; a provision with no block is listed untranslated; a
  rule citing no provision is listed unsourced (translator stub);
  an unreadable or multiple block yields an ambiguity record and
  no rule.
- Coverage lists render when empty (both lists present, empty).
- Validation input refuses a disposition set that leaves an
  ambiguity undispositioned (store-level test in the API suite).

**Integration — API over SQLite** (`tests/integration/policy-pc3-api.test.ts`)
- Presentation of a recorded evaluation over HTTP, with role
  boundaries (constitution.read).
- Simulation over HTTP: a draft is simulated without being
  ratified (the engine still resolves no live document for it),
  the report is sealed and retrievable, and a tampered report row
  fails the read closed.
- Translation over HTTP: proposal recorded under
  constitution.manage, read under constitution.read, validation
  refused while an ambiguity is undispositioned, validation
  recorded with every ambiguity dispositioned, second validation
  refused; the validated proposal still has no effect until
  ratified through the lifecycle (the engine resolves no document
  for it).
- Closed request schemas: unknown/coercion fields refused on the
  new routes, in the PC2 manner.

**Integration — PostgreSQL** (`tests/integration/policy-pc3-pg.test.ts`)
— the simulation + translation happy path plus trigger refusals of
UPDATE/DELETE on the PC3 tables, gated on
`ALETHEIA_TEST_POSTGRES_URL`, in the manner of
`postgres-constitution.test.ts`.

**Regression** — the full suite passes with the pre-existing
constitution, engine, policy, and gate suites unchanged and green;
no PC2 or gate semantics were altered to make a new test pass.

## Acceptance criteria

1. Every engine evaluation and gate evaluation presents in the
   seven-state vocabulary with the full explanation contract, and
   exactly one state permits; no input, flag, or route parameter
   coerces a blocking state to Permitted.
2. A draft policy document can be simulated against synthetic
   scenarios without taking effect, and the sealed report names
   what would become prohibited, the added approval requirements,
   detected conflicts, missing authority, bottleneck arithmetic
   (labelled replayed), and the human-review checklist.
3. A translation proposal carries its source provisions and
   proposed rules side by side with computed untranslated and
   unsourced lists and ambiguity records; human validation is a
   sealed record that must disposition every ambiguity, and a
   validated proposal still takes effect only through RFC-028
   ratification.
4. The full test suite passes locally (exact counts reported in
   the PR) and CI is fully green on the PR head before merge;
   after merge, the main tree is verified to contain the PC3
   files and PC2's engine files intact.
5. README and landing-page copy land in the same PR and claim
   only what the merged build does.
