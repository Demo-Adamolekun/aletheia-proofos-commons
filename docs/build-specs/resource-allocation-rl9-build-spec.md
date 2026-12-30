# Resource Allocation (RL-9, backlog 18A) — build spec

Status: built 2026-12-27 as an extension of AODA, per
`RESOURCE-ALLOCATION-SPEC.md` §§1–3, §7, §8 (staging record:
`reconstruction-lab-staging-2026-12-24`). RL-10 (optimization arm,
sensitivity/tradeoff surface) is a separate slice and is not part
of this build.

## What was built

- `src/server/domain/resource-allocation.ts` — allocation exercise
  records in the AODA idiom (one row per version, supersession with
  lineage parent, recordHash seal, append-only tables, hash
  re-verified before any version is built on):
  - **Resource model (§1):** budget, staff capacity by department
    and role in hours, administrative hours, departmental
    responsibilities, operational deadlines, mandatory obligations,
    project dependencies, institutional priorities — all
    human-supplied recorded inputs. Mandatory obligations are
    subtracted first and shown as committed in every output; no
    later step sees them as available capacity.
  - **Per-intervention requirements (§2):** cost, personnel by
    department/role/hours (never named individuals — the closed
    field set refuses a personnel entry carrying one), completion
    time, dependencies, departments served, expected benefit,
    uncertainty, a human-supplied reversibility class (II-11's
    field is not on main; the spec's staging record expressly
    permits recording the class as a human-supplied input), and
    the AODA criterion values. Opportunity cost is computed
    against the feasible set — the best excluded alternative under
    the same constraints — or reports "no feasible alternative in
    this exercise".
  - **Constraint management (§3):** the spec's constraint classes
    (budget limits, department capacity, required obligations,
    approval requirements, minimum service levels, policy
    restrictions, implementation sequencing), each declared hard
    or soft. Hard violations are surfaced, never silently relaxed:
    an infeasible exercise returns the infeasibility with the
    binding constraints named. Soft trades are named with their
    cost. Approval requirements flag the recommendation's path —
    feasible as analysis, never as action.
  - **AODA feasible-set extension:** AODA's weighted evaluation
    runs over the feasible candidates only, through the new
    `computeAodaResultForCandidates` entry point in
    `src/server/domain/aoda.ts` (AODA's criteria, validation, and
    guardrails unchanged), with the weights recorded on the
    exercise's face.
- Routes (advisory records only, under the existing `aoda.read` /
  `aoda.write` access scopes): `POST/GET
  /api/v1/resource-allocation/exercises`, `GET …/:exerciseKey`,
  `GET …/:exerciseKey/versions`, `POST …/:exerciseKey/amend`,
  `POST …/:exerciseKey/withdraw`.
- Migrations: SQLite `041_resource_allocation.sql`, PostgreSQL
  `048_resource_allocation.sql` (038/045 at build time; renumbered
  at landing 2026-12-30 — 038/045 taken by the grievance workflow,
  040/047 by decision receipts).
- `tests/fixtures/resource-allocation-demo.json` — the §8
  synthetic demonstration: a fictional organization (5
  departments, 20 unresolved matters, limited administrative
  capacity, competing deadlines, a fixed budget, 8 candidate
  interventions), in a feasible variant and a deliberately
  infeasible variant whose output is the named infeasibility.
  Every figure is an authored constant, labelled synthetic in the
  data.

## Guardrails (inherited from AODA, enforced in validation)

- Interventions are the only subject. A requirement record with
  `subjectKind` other than `"intervention"`, or any field the
  record does not define (a person, an organization, a named
  individual), is refused.
- No per-person or per-organization score is computed anywhere in
  the module.
- **§7 no-execution-path rule:** the module exposes record, read,
  amend, and withdraw only. It imports no execution machinery and
  registers no route, connector, or Governed Execution
  registration capable of effecting a transfer, purchase,
  employment action, or financial commitment.
  `tests/unit/resource-allocation-no-execution.test.ts` asserts
  that absence against the shipped module and routes.
- No M0-quarantined construct (Pattern Integrity Score, Compliance
  Load Index, fractal indexing) is computed, shown, or exported.

## Tests

- `tests/unit/resource-allocation.test.ts` — guardrail refusals,
  mandatory-first subtraction, feasible-set-only AODA evaluation
  (with the demonstration's recorded recommendation and utility),
  soft-trade naming with cost, approval flags, opportunity cost
  (best excluded alternative and the no-alternative statement),
  the infeasible variant's named binding constraints, a binding
  minimum service level, the state machine, and the sealed-record
  store round trip.
- `tests/unit/resource-allocation-no-execution.test.ts` — the §7
  property.
