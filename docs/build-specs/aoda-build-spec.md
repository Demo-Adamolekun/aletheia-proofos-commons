# Build spec — Slice 4: AODA intervention evaluation (directive §12)

**Direction:** Demo, 2026-12-15 (evening) — build everything in the Hyperliquid directive in sequence; Slices 1 (Integrity Graph, PR #208), 2 (AOCA, PR #209), and 3 (Resolution Book, PR #210) are merged. Slice 4 is AODA, the Aletheia Organizational Decision Algorithm.
**Decision:** the owner, 2026-12-17 — **Option A** of the Slice 4 stop report (`~/workspace/work/aoda-slice4-2026-12-16/BUILD-SPEC.md`, retained in the build record): the no-computed-scores rule is lifted narrowly for AODA. Scores attach to *interventions only* — never to persons, never to organizations (OII stays unbuilt); every input (criterion values, weights) is a recorded, human-supplied value carried in the sealed record, so any score is reproducible from the record alone; the computation is the directive's interpretable weighted-sum baseline plus Pareto comparison and sensitivity analysis — no learned models; the output is advisory only (a recorded recommendation or abstention), authorizing nothing.
**Pattern:** the RFC tranche pattern — record layer + migrations + permissions + routes + console UI EN/ES + tests + API.md/build-spec in one PR.
**README:** founder-replaced in full on 2026-12-15; no feature copy added — stated in the PR body.

## What AODA is in this slice (and what it is not)

AODA evaluates candidate *interventions* — the corrective actions an institution might take about a finding — between candidate generation (recorded in the Resolution Book, Slice 3) and human authorization (the Proof Spine). It implements directive §12's required components in the record-layer idiom Slices 1–3 established: mandatory constraint filtering, multicriteria optimization (the deep-dive weighted utility, extended to all eight §12 criteria), Pareto comparison, sensitivity analysis, uncertainty assessment (the uncertainty criterion, weighted like the others), transparent recommendation explanations (generated deterministically from the recorded numbers), and abstention when evidence is inadequate.

It is not an authorizer: a recommendation takes effect only through a human decision recorded in the Resolution Book, and the release gate does not read these tables. It is not a scorer of people or organizations: the candidate record's field set is closed and its subject kind is the literal `"intervention"` — enforced in domain validation (`AODA_SUBJECT_NOT_INTERVENTION`, `AODA_CANDIDATE_FIELD_UNKNOWN`), not by convention. Anything in the directive that would score a person or an organization is out of scope for this slice.

## Design decisions

1. **Integer scales.** Criterion values are integers 0–100 (the recorded percentage of a criterion's full attainment) and weights are integers 0–1000. This is forced by the platform's canonical record form, which admits only safe integers — and it is a virtue: the utility is an exact integer sum of integer products, reproducible from the record alone with no rounding anywhere. The sensitivity analysis perturbs weights hypothetically (halved/doubled) and records only which candidate would lead, never a fractional weight, so the sealed record stays in exact integers.
2. **The criteria and the utility.** The eight §12 criteria: benefit, operational effectiveness, procedural fairness, implementation cost, risk, uncertainty, reversibility, institutional learning. Goods (benefit, effectiveness, fairness, reversibility, learning) enter positively; burdens (cost, risk, uncertainty) enter negatively — the deep-dive baseline's shape. A permitted candidate must record a value for every criterion (the full set or no score), and the weights must record the full set with at least one positive.
3. **Constraint filtering is a recorded input, not a server judgment.** The filter's outcome (`permitted`) and, for an exclusion, the constraint cited are human-recorded facts in the sealed record — the Constitution Engine idiom (a Permit/Deny determination against recorded constraints), matching the stop report's judgment that filtering is not scoring. The server enforces the record's completeness (an exclusion without a cited constraint is refused) and never scores an excluded candidate.
4. **Evidence adequacy and abstention.** A permitted candidate with no recorded evidence references is excluded as evidence-inadequate. When no candidate can be scored, the outcome is `abstained` if any candidate was permitted (the evidence failed, not the filter) or `all_excluded` if every candidate fell to the constraint filter. The evaluation never invents a recommendation.
5. **Pareto and sensitivity are part of the sealed result.** Dominance is computed over the full criterion vector (burdens inverted); a recommended candidate that is dominated is named as such in its explanation — it leads only under the recorded weights. Sensitivity halves and doubles each positive weight in turn; a change of leader is recorded as a flip, and the explanation says so.
6. **Bindings.** An evaluation may be bound at creation to an AOCA finding (contradiction node, by version + record hash, hash-verified) and to a Resolution Book record (by version + record hash, hash-verified), inheriting the matter from the finding, else the resolution, unless one is named. Bindings are fixed at creation and carried forward by supersession, as in Slice 3.
7. **Amendment is full replacement.** An amendment supplies a complete new input set (title, rationale, weights, candidates) with a recorded note, and the result is recomputed from it. Partial edits to a sealed computation's inputs would make versions hard to compare; a complete restatement keeps every version independently reproducible.
8. **Record idiom, migrations, permissions, routes, console** — exactly the Slice 1–3 pattern: `src/server/domain/aoda.ts` (schema `aletheia.aoda-evaluation/v1`, `newId("aod")`), migrations SQLite 030 / PG 037 (PG 034 untouched — claimed by the staged grants repair), `aoda.read` (all roles) / `aoda.write` (admin, caseworker, reviewer), flat routes under `/api/v1/aoda/evaluations…` with tenant resolved as the graph routes resolve it, and a console section on the Graph page with EN/ES strings and regenerated mobile i18n JSON. Verifiers are untouched; v1/v2 fixtures verify unchanged.

## The record

Table `aoda_evaluations` — one row per *version* of an evaluation, append-only in the database like the graph tables:

- `id` (`newId("aod")`), `tenant_id`, `evaluation_key`, `version`, `lineage_parent_id`, `matter_id` (nullable)
- `title` (≤ 300), `rationale` (3–5000) — what is being decided among the candidates, and why the evaluation is recorded
- `state` — `recorded | withdrawn`
- `outcome` (column, denormalized from the result for filtering) — `recommended | abstained | all_excluded`
- `contradiction_node_key` / `contradiction_version` / `contradiction_record_hash` (nullable triple) — the finding this evaluation answers, bound at creation
- `resolution_key` / `resolution_version` / `resolution_record_hash` (nullable triple) — the Resolution Book record it is recorded against, bound at creation
- `weights` (JSON object) — the recorded weight for each of the eight criteria
- `candidates` (JSON array) — `{candidateKey, subjectKind: "intervention", title, summary, permitted, constraint, values, evidenceRefs}` entries, exactly as supplied and validated
- `result` (JSON object) — the computed outcome: per-candidate status, utility and signed contributions, rank, Pareto standing and dominators; the frontier; the sensitivity entries; and the generated explanation
- `operation` (JSON object) — `{kind: "created" | "amended" | "withdrawn", note, decidedBy, decidedAt}`
- `record_hash` — `recordHash` over every field above except `id`, `record_hash`, `created_at` (the graph idiom — inputs and computed result sealed together)
- `created_by`, `created_at`; `UNIQUE (tenant_id, evaluation_key, version)`; indexes on (tenant, key, version), (tenant, state, key), (tenant, outcome, key), (tenant, matter, key), (tenant, contradiction_node_key), (tenant, resolution_key)

## Verification

- Unit tests (pure layer): weight/candidate validation, the guardrail refusals, the state machine, the seal, and the computation — filtering, decomposition, Pareto, abstention, all-excluded, and a sensitivity flip.
- API integration (SQLite): the Slice 3 scenario extended — detection → resolution → evaluation bound to both, guardrail refusals over the wire, binding refusals, amendment recomputing under corrected weights, withdrawal terminal, full lineage verifying, tenant isolation, and a tamper test that fails closed.
- PG mirror: the same flow on real PostgreSQL with the append-only trigger asserted (CI provides the database).
