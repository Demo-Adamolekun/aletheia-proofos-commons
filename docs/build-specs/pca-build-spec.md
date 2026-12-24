# Build Spec — PCA Completion: Typed Advisory Roles (RFC-073)

**Status:** staged, not built. This spec completes the Parliamentary
Cognitive Architecture component (register row 7, 2026-12-24:
"**Specified** (substrate partial) — single Advisor substrate exists;
RFC-073 typed advisory roles specified; no multi-role deliberation,
competing-hypothesis records, or dissent preservation in code"). It
follows the house build-spec pattern of
`docs/build-specs/governed-execution-build-spec.md` and
`docs/build-specs/constitution-engine-build-spec.md`. The
implementation run starts from the staged clone at
`~/workspace/work/pca-staging-2026-12-24/repo` (main @ 5483e58) once
Demo's processing approval for that folder is in hand. Nothing in this
spec is implemented yet; statuses below describe main @ 5483e58
exactly.

**Naming (binding):** public names only, per the rename register
(2026-12-02, rows 7–8, and §7–8 addenda). The six roles are the
RFC-073 typed advisory roles — Signal Review (`sensor`), Impact
Simulation (`simulator`), Rules and Authority Mapping (`rule_keeper`),
Legibility Review (`legibility`), Adversarial Review
(`adversarial_critic`), Consequence Review (`consequence_checker`) —
conducted by the **Advisory Orchestrator**. The directive's chamber
names (Apothecary, Pantheon, Parthenon, and the rest) are internal
source handles: they appear in **no** schema, code identifier, route,
console string, or public document produced by this build. The
Anthropic-backed advisor's product name is **Aletheia AI**; the
retired advisor name appears nowhere new.

## What exists today (verified on main @ 5483e58)

- **Advisor substrate** — `src/server/advisor/types.ts`: a single
  `Advisor` interface (`recommend(matter) → { output, source }`).
  `AdvisorOutput` is a closed shape (summary, rationale,
  proposedActionType, proposedRecipientKind, draftContent, risks)
  under strict field-by-field validation (`checkAdvisorOutput` —
  unknown fields rejected, never repaired). `AdvisorSource` is the
  provenance record: kind (`template` | `anthropic` | `human`), name,
  version, `isAiModel`, model, providerRequestId. The module header
  states the boundary the whole layer keeps: an advisor "cannot create
  an action, approve anything, or influence the release gate"; its
  output is untrusted input, stored as an immutable record marked
  advisoryOnly.
- **Template advisor** — `src/server/advisor/template-advisor.ts`:
  deterministic, same input → same output, `isAiModel: false`,
  labelled "not an AI model" everywhere it appears. This is the
  advisor that runs in the live demo today.
- **Aletheia AI (Anthropic-backed advisor)** —
  `src/server/advisor/anthropic-advisor.ts`: Anthropic Messages API
  transport (PR #148: `x-api-key` for api.anthropic.com, Bearer for
  proxy base URLs, scheme derived from the configured base URL); the
  system prompt forbids claiming anything is approved, authorized,
  consented to, or cleared. Exercised in tests against a local HTTP
  stub only — **not** exercised against the live API, and **not live
  in the demo**: production runs the template advisor, honestly
  labelled (`isAiModel: false`). Aletheia AI go-live is a separate
  programme step (Anthropic Console credit → production API key into
  the deployment's saved secrets → republish → live test) and is
  **not** part of, or a dependency of, this build — see §6.
- **Recommendations** — `src/server/domain/recommendations.ts`:
  sealed records (schema `aletheia.recommendation/v1`,
  `advisoryOnly: true`) carrying the full `AdvisorSource`, a
  `recommendation.recorded` chain event, and the RFC-067 retrieval
  snapshot hash bound into the record (the exact input the advisor
  saw). Routes: `GET /api/matters/:matterId/recommendations`
  (`matters.read`), `POST …/recommendations/generate` and
  `POST …/recommendations` (`recommendations.create`); generation is
  rate-limited per user and per IP, fail-closed
  (`src/server/http/advisor-rate-limit.ts`). Recommendations on a
  closed matter are refused (`MATTER_CLOSED`).
- **RFC-077 action proposals** —
  `src/server/domain/action-proposals.ts` (Minimum Sufficient Action
  Proposals; migrations SQLite 023 / PG 028). The proposal route
  schema already accepts an `advisoryOrigin` carrying an optional
  `debateRecordId` — a reference slot for a deliberation record that
  does not exist yet. Nothing validates that the referenced record
  exists, because there is nothing for it to reference.
- **RFC-016 shadow review** — `core/shadow-review.js` +
  `src/server/domain/shadow-review.ts`: a complete record layer
  (validation invariants, escalation-resolution rules, divergence
  routing, a gate-snapshot field in `core/gate-decision.js` and its
  Python mirror). Its own header records that HTTP wiring is deferred
  — it is a record layer, not a deliberation engine, and this build
  does not change that.
- **Specifications on file** — RFC-012 Advisory Council Protocol and
  RFC-004 Stage-Scoped Agents (documents in `docs/rfcs/`, Proposal
  status); **RFC-073 itself is not in the public registry** (the
  registry holds 67 entries; the id sequence runs …062, 063, 067,
  069, 071, 075 — 073 is absent). RFC-073 is staged privately
  (package 5, item 3.1) and, per the rename register's verification,
  already specifies the orchestrator entirely in the typed-role
  engineering names, with zero chamber-name occurrences.
- **Permissions / console surfaces** — no deliberation permission
  exists; the advisory permission surface is `recommendations.create`
  (admin, caseworker, reviewer) and `matters.read`. The console's
  advisor surface is the Matter page's recommendations panel
  (`web/src/pages/Matter.tsx`: advisor select, source labelling with
  the isAiModel badge), strings in `web/src/i18n.tsx` (EN/ES).

## What this build adds — typed advisory roles and deliberation

One deliberative layer over the existing substrate: six typed roles
analyse the same recorded input, an orchestrator collects their
contributions into one sealed deliberation record, and disagreement
survives in the record. Advice gains structure and provenance; it
gains no authority.

1. **Typed advisory roles** — the six RFC-073 roles, each a pure role
   definition: stable key, public name, a defined input view (the
   matter record plus the RFC-067 retrieval snapshot — the same input
   discipline recommendations already use), and a closed output
   schema validated field-by-field in the manner of
   `checkAdvisorOutput`. Role outputs are *analyses*, not
   recommendations to act: findings, cited record references, risks,
   and — for Adversarial Review — objections. A role's output schema
   has no field that can express approval, authorization, consent, or
   clearance, and the validator refuses any such field rather than
   dropping it.
2. **Role contributions** — each role run produces one sealed
   contribution record (schema `aletheia.advisory-contribution/v1`):
   role key and public name; the input snapshot hash it analysed;
   its typed findings; its full `AdvisorSource` provenance (which
   substrate produced it — template or Aletheia AI — with model and
   provider request id when the model substrate produced it);
   `advisoryOnly: true`; record hash. **Provenance rule (Demo's
   standing wording rule):** every contribution and every synthesis
   carries its reasoning and its provenance attached — the mandated
   public phrase is **"Structured rationale and advisor provenance
   recorded."** Contributions cite *records* (hashes of the snapshot,
   the matter, and referenced records); this build does **not** claim
   per-claim source citations — that is RFC-072's subject, in build
   elsewhere, and no copy in this PR may imply it exists.
3. **The Advisory Orchestrator and the deliberation record** — the
   orchestrator runs the six roles over one input snapshot and seals
   a deliberation record (schema `aletheia.deliberation/v1`) citing
   every contribution by hash. It records where roles agree, and it
   **preserves dissent**: a dissenting contribution (in particular an
   Adversarial Review objection) is carried into the deliberation
   record verbatim, flagged as dissent, and can never be dropped,
   edited, or averaged away by the synthesis. The synthesis is itself
   a sealed record that cites every contribution hash; a synthesis
   over a dissenting contribution must carry the dissent flag and the
   dissenting contribution's reference. A deliberation with zero
   contributions cannot seal. This record is the record the RFC-077
   route schema's `debateRecordId` anticipates: an action proposal
   may cite a deliberation as its advisory origin, and the proposal
   flow validates that the cited deliberation exists and belongs to
   the same matter.
4. **Substrate honesty** — roles run on the existing `Advisor`
   substrate; the build adds no new model integration. On the
   template substrate, contributions are deterministic template
   analyses and are labelled as such (`isAiModel: false` in every
   contribution's provenance and in the console). On the Aletheia AI
   substrate, contributions carry the model provenance per
   contribution. Which substrate produced a deliberation is a fact in
   its record, never a display choice. No copy in this PR claims
   Aletheia AI is live.
5. **Boundary with the Proof Spine (unchanged)** — contributions,
   deliberations, and syntheses are advisory records. None of them is
   an input to the release gate (`core/gate-decision.js`), the Proof
   Spine dispatcher, Governed Execution authorization, or the
   Constitution Engine evaluator, and this build adds no code path by
   which one could become one. The advisory-airlock discipline already
   tested for recommendations (`tests/integration/advisory-airlock.test.ts`)
   extends to the new record types (§Test plan, negative set). The
   only path from advice to action remains the one that exists today:
   a human reads the advice, and a human decision — a recommendation
   adoption, an RFC-077 proposal decided by a human, a Resolution Book
   selection, a Governed Execution authorization — is recorded as a
   human act.
6. **Independence from the Aletheia AI go-live step** — the
   deliberation layer is complete and testable on the template
   substrate. The programme's advisor-verification step (Demo pays
   the Anthropic Console credit; the production key swaps into the
   deployment's saved secrets; republish; live advisor test) changes
   which substrate produces contributions, and nothing else. This
   build must not be blocked on that step, and that step's completion
   report carries the payment prompt, per the programme's standing
   reminders.
7. **RFC-073 publication** — the build carries the RFC-073 document
   from private staging into the public repo (`docs/rfcs/` + a
   registry entry in `src/server/rfc-registry.ts`; registry count
   67 → 68), with the dated naming note the rename register (row 17)
   prescribes for the RFC-073 build PR, recording that the built
   feature bears the typed-role names. The implementation run takes
   the draft's own title and text from the private staging copy at
   fire time; it does not rewrite the draft's substance.

## Exact file set

**New**
- `src/server/advisor/roles.ts` — the six role definitions (keys,
  public names, input views, per-role output types) and the
  closed validators for role outputs, following `types.ts`'s
  reject-don't-repair pattern.
- `src/server/advisor/orchestrator.ts` — the Advisory Orchestrator:
  runs the roles over one snapshot through the configured substrate,
  collects contributions, builds the synthesis (agreement summary +
  dissent preservation), and returns the unsealed deliberation for
  the store to seal.
- `src/server/domain/advisory-deliberation.ts` — persistence and
  views: sealed contribution and deliberation records,
  hydrate-verify fail-closed in the manner of `recommendations.ts`,
  `deliberation.recorded` chain events, and the existence/matter
  check the RFC-077 proposal flow uses for `debateRecordId`.
- `migrations/033_advisory_deliberation.sql` (SQLite) and
  `migrations/pg/040_advisory_deliberation.sql` (PostgreSQL) — two
  append-only tables (`advisory_contributions`,
  `advisory_deliberations`), immutability enforced by triggers in
  both stores, in the manner of migrations 030 / PG 037 (AODA).
  Numbers assume Governed Execution (SQLite 031 / PG 038) and the
  Constitution Engine (SQLite 032 / PG 039) land first; renumber at
  merge time if the order changes (house precedent: renumbering at
  merge has happened before).
- `docs/rfcs/073-typed-advisory-roles.md` — RFC-073 as staged
  privately (package 5, item 3.1), published by this build; exact
  filename follows the staged draft's own title at fire time.
- `tests/unit/advisory-roles.test.ts`
- `tests/integration/advisory-deliberation-api.test.ts`
- `tests/integration/advisory-deliberation-pg.test.ts`
- `docs/build-specs/pca-build-spec.md` — this spec.

**Changed**
- `src/server/advisor/types.ts` — role key types and the contribution
  output types; the existing `Advisor` interface and
  `checkAdvisorOutput` are not modified in behaviour.
- `src/server/routes.ts` — new route block:
  `POST /api/matters/:matterId/deliberations` (run a deliberation;
  access `recommendations.create`; the generation rate limiter covers
  deliberation runs, counting the run against the same fail-closed
  budget), `GET /api/matters/:matterId/deliberations` and
  `GET /api/matters/:matterId/deliberations/:deliberationId`
  (`matters.read`); and the RFC-077 proposal route's `debateRecordId`
  is validated against real deliberation records (same matter,
  existing record) instead of accepted as an opaque string.
- `src/server/auth/permissions.ts` — **no new permission**:
  deliberations are the same advisory class as recommendations, so
  the run sits under `recommendations.create` and reads under
  `matters.read`. (Listed here because the file is a shared union
  surface with Governed Execution and the Constitution Engine — if
  the implementation finds a reason to add a permission, it is added
  here and the PR body says why.)
- `src/server/rfc-registry.ts` — the RFC-073 entry (registry
  67 → 68).
- `web/src/pages/Matter.tsx` — a Deliberation section: run a
  deliberation, read each role's contribution with its provenance
  and substrate labelling, read the synthesis with dissent shown as
  dissent.
- `web/src/i18n.tsx` — the section's strings, English + Spanish,
  including the mandated provenance phrase and the template
  substrate's not-an-AI-model labelling.
- `web/src/types.ts` — console types for contributions and
  deliberations.
- `docs/API.md` — Typed Advisory Roles subsection.
- `source-manifest.json` — regenerated on the union tree by the
  repo's generator; never hand-merged.
- `README.md` and the landing page (`site/`) — the PCA / typed
  advisory roles entries updated in the same PR, per the standing
  rule that a user-visible PR carries its copy with it. Copy claims
  only what the merged build does: structured multi-role advisory
  analysis with provenance recorded and dissent preserved,
  advisory-only. Copy does **not** claim Aletheia AI is live and does
  **not** claim per-claim source citations.

**Explicitly unchanged** — `core/gate-decision.js`, the Proof Spine
(dispatcher, authorization, preflight), Governed Execution, the
Constitution Engine, `src/server/advisor/anthropic-advisor.ts`'s
transport and auth-scheme behaviour, the template advisor's outputs,
and the recommendations record schema. The RFC-016 shadow-review
record layer is untouched; wiring it into routes remains its own
future step, not this build's.

## Test plan

**Unit — roles and orchestrator**
(`tests/unit/advisory-roles.test.ts`)
- Role validation: each role's output validates against its own
  closed schema; an unknown role key is refused; a role output
  carrying an approval/authorization/consent field is refused whole,
  not stripped; a contribution missing any provenance field
  (`AdvisorSource` incomplete) cannot be constructed.
- Determinism (template substrate): the same matter + same snapshot
  produces identical contribution contents and an identical
  deliberation evaluated content across repeated runs.
- Dissent preservation: a deliberation whose Adversarial Review
  contribution objects carries that contribution verbatim, flagged
  as dissent; the synthesis cites every contribution hash including
  the dissenter's; the synthesis over a dissenting contribution
  carries the dissent flag.
- Sealing integrity: editing any stored contribution after sealing
  breaks its hash and fails the load closed; a deliberation citing a
  contribution hash that does not match a stored contribution is
  refused.

**Negative tests — advisory can never authorize (the critical set)**
- Airlock extension: a gate decision computed with a deliberation
  present is byte-identical to the same decision computed without
  one; no contribution, deliberation, or synthesis value appears in
  any gate, dispatcher, execution-order, or constitution-evaluation
  input across the test corpus.
- A forged contribution claiming an authorizing stance fails schema
  validation (no such field exists to forge into).
- An RFC-077 proposal citing a non-existent `debateRecordId`, or a
  deliberation belonging to a different matter, is refused; citing a
  real deliberation changes nothing about the proposal's own human
  decision path.
- A deliberation run on a closed matter is refused (`MATTER_CLOSED`,
  mirroring recommendations); a run by a user without
  `recommendations.create` is refused; another institution's
  deliberations are not reachable by id or by list.

**Provenance completeness**
- Every recommendation path that exists after this build — single
  recommendation, role contribution, deliberation synthesis — leaves
  a sealed record carrying full provenance (substrate kind, name,
  version, `isAiModel`, model, provider request id where the
  substrate supplies one) and the input snapshot hash. A test
  enumerates the three record types and asserts no path seals a
  record with provenance absent.

**Integration — API over SQLite**
(`tests/integration/advisory-deliberation-api.test.ts`)
- Full flow: open matter → run deliberation on the template
  substrate → six contributions + one deliberation retrievable over
  HTTP, hashes verify, substrate labelled not-an-AI-model → an
  RFC-077 proposal citing the deliberation as its advisory origin is
  accepted and still requires its normal human decision.
- Rate limiting: deliberation runs are refused with the advisor rate
  limiter's fail-closed response when the budget is exhausted.

**Integration — PostgreSQL**
(`tests/integration/advisory-deliberation-pg.test.ts`) — the happy
path plus trigger refusals of UPDATE/DELETE on both new tables,
gated on `ALETHEIA_TEST_POSTGRES_URL`, in the manner of
`aoda-pg.test.ts`.

**Regression** — the full suite passes with the pre-existing advisor,
recommendations, advisory-airlock, action-proposal, and shadow-review
suites unchanged and green; no existing advisory boundary was relaxed
to make a new test pass.

## Acceptance criteria

1. All six typed roles produce sealed, provenance-carrying
   contributions over a recorded input snapshot; the orchestrator
   seals a deliberation citing every contribution by hash.
2. Dissent is preserved: a dissenting contribution appears verbatim
   in the deliberation record, flagged, and the synthesis cites it —
   proven by the unit tests, not by inspection.
3. Advisory-only is proven by the negative set: no advisory record
   type can authorize, influence a gate decision, or substitute for
   any human decision, and the airlock tests demonstrate it.
4. Every advisory record — recommendation, contribution, synthesis —
   is sealed with full advisor provenance attached ("Structured
   rationale and advisor provenance recorded"); no path seals an
   unprovenanced record.
5. Substrate honesty: template-produced deliberations are labelled
   not-an-AI-model in record and console alike; nothing in the build
   or its copy claims Aletheia AI is live or claims per-claim source
   citations.
6. RFC-073 is published in the public repo by this build (registry
   67 → 68) under the typed-role names, with the rename register's
   dated naming note in the PR.
7. The full test suite passes locally (exact counts reported in the
   PR) and CI is fully green on the PR head before merge; after
   merge, the main tree is verified to contain the PCA files **and**
   the Constitution Engine files **and** Governed Execution's files
   **and** the keyset fix **and** PR #215's fix files **and** AODA,
   intact.
8. README and landing-page copy land in the same PR and claim only
   what the merged build does.

## Technology stack (Demo's directive, 2026-12-24)

Full table: `~/workspace/work/component-register-2026-12-24/technology-stack.md`.
The parts that bind this build:

- **Agent orchestration:** typed TypeScript orchestration — the
  Advisory Orchestrator and the six typed roles are TypeScript, with
  role inputs/outputs as typed, sealed records.
- **Language models:** provider-independent adapters only. Role
  contributions are produced through the existing `Advisor`
  substrate interface; no vendor SDK or vendor-specific shape enters
  the role, contribution, or deliberation layers, so swapping the
  template substrate for Aletheia AI (or any later provider) changes
  no record schema.
- **API specification:** the deliberation routes are specified in
  OpenAPI terms in `docs/API.md` alongside the existing API surface.
- **Observability:** new deliberation/orchestration telemetry follows
  the platform's OpenTelemetry direction — no ad-hoc logging
  frameworks introduced.
- **Database / keys:** PostgreSQL is the institutional store
  (migrations PG 040 / SQLite 033); cryptography uses established
  libraries and the existing PKCS#11 key infrastructure, untouched.
- **Frontend:** React + TypeScript (the Deliberation section on the
  Matter page); **verification:** Node and Python verifiers remain
  the independent-verification pair — advisory records must verify
  under the same discipline as every other sealed record.

## Dependencies and merge order

See the staging record
(`~/workspace/work/pca-staging-2026-12-24/STAGING-RECORD.md`) for the
full dependency note. In brief: this build merges **after** the
Constitution Engine (and therefore after Governed Execution and the
N1/N2 keyset fix); it shares `src/server/routes.ts`, `docs/API.md`,
`web/src/i18n.tsx`, `web/src/types.ts`, `src/server/auth/permissions.ts`,
`src/server/rfc-registry.ts` (adjacent entries), and
`source-manifest.json` with its predecessors, takes migration numbers
SQLite 033 / PG 040 after the Constitution Engine's 032 / 039, and
publishes RFC-073 (registry 67 → 68). The implementation run re-bases
onto main as it stands when the run fires — not onto 5483e58 by
assumption — and regenerates `source-manifest.json` on the union
tree.
