# Build Spec — Privacy-Preserving Learning Signals (RFC-046 surfacing)

**Status:** Build specification for the batch-1 PR of the Build Everything programme (owner direction, 2026-12-03: all five IP families and all RFCs are in build; the Privacy-Preserving Learning Signals family's recorded rejection is reversed on the record).
**Governing specification:** RFC-046 (Institutional Learning Signals & Aggregate Benchmarks), with RFC-030's aggregation discipline, RFC-022 and RFC-006 as bounded carriers of the same family. This document specifies the *surfacing build* — the record-to-report pipeline, API, persistence, and console view. It does not re-specify RFC-046; where this build implements a subset, the subset and the reason are stated.

## 1. What exists, what this build adds

PR #27 implements the pure report builder (`buildLearningReport` over pre-aggregated cells, in `src/server/learning/post-release-learning.ts`) as a library: no database input, no API, no persistence, no view. This build adds everything around a builder with identical discipline:

1. A **collector** that aggregates operational records into RFC-046 cells.
2. A **report builder** with semantics identical to PR #27's (same cohort constants, suppression, person-key and determinism rules), so the two record sources converge on one report shape (`aletheia.institutional-learning-report/v1`).
3. **Persistence** of generated reports as retained snapshots, corrected only by supersession.
4. An **API** and a **console view** (the web app surface), permission-gated to the roles RFC-046 addresses (supervisors, auditors, administrators).
5. A **mobile contract** (§7) — designed here, rendered by the mobile app when its scaffold reaches the surface.

**Reconciliation (recorded):** when PR #27 merges, a follow-on refactor replaces this build's builder body with PR #27's `buildLearningReport` and keeps this build's collector, API, persistence, and view. The cell shape in §3 is field-compatible with PR #27's `LearningCell` by design, so the refactor is mechanical. Neither branch edits the other's files before then.

## 2. Inputs — what the collector may read

Per tenant and period, through the async store, and nothing else:

- `gate_evaluations`: decision, and the named reason codes inside the stored envelope.
- `approvals`: decision, the action each belongs to, and the reviewer — the reviewer id is used **only** to count distinct contributors inside the pipeline; it is never retained in any output, cell, or stored artefact.
- `redaction_reviews`: decision and reviewer (same counting-only rule).
- `recommendations` joined to `actions` by `recommendation_id`: existence and outcome linkage only.
- `matters` / `actions`: status counts and tenant scoping.

The collector never reads document bodies (`contents`), matter titles, client names, or descriptions. No output — report, cell, snapshot, or API response — contains a matter id, an action id, or a person id. The builder rejects any cell or report carrying a person-key field, at any depth.

## 3. Cells and signal types

A **cell** is one signal type's aggregate over the period: distinct-matter count, distinct-contributor count, and source counts (`matters`, `editorialOperations`, `editDeltas`, `lowConfidencePaths`, `blockedExports`). Cells are computed for these types from records that exist today:

| Signal type | Records | Reading |
|---|---|---|
| `policy_gap` | Gate DENYs with reasons `ACTION_TYPE_NOT_PERMITTED`, `POLICY_RULE_INVALID`, or `POLICY_NOT_ACTIVE` | Matters repeatedly require acts no profile describes |
| `source_quality_issue` | Gate DENYs with reasons `ACTION_PAYLOAD_INTEGRITY_FAILURE` or `POLICY_INTEGRITY_FAILURE` | A source class repeatedly fails integrity checks |
| `correction_cluster` | Redaction reviews decided `changes_required` | Human corrections concentrate on one artefact path |
| `planner_overreach_pattern` | Approvals decided `reject` on actions that originated from a recommendation | Reviewers repeatedly reject the advisor's suggested class of act |

Deferred, with the record source each awaits (stated here so the absence is a decision, not an omission):

- `recurring_contradiction` — awaits first-class contradiction records (Package 1 / the Clause Integrity Graph batch).
- `gate_false_positive`, `gate_false_negative` — RFC-046 permits these only from recorded later outcomes (a correction, a replay failure, a supersession); they await the supersession records of RFC-035. Never asserted at detection time.
- `replay_drift_pattern` — awaits RFC-045.
- `low_confidence_cluster` — no confidence value is recorded anywhere in the system, by design; the type remains in the closed set and computes nothing.
- `engagement_quality_gap` — no defensible proxy exists in current records; not approximated.

**Benchmarks** are distributions only — gate verdict outcomes, matter status, action status, each as band → count over the period cohort — and are subject to the same cohort floor as signals. A report never contains a single-figure summary of institutional quality.

## 4. Cohort floor and suppression

- Series minimum: **5 distinct matters and 3 distinct contributors** (`SERIES_MINIMUM_COHORT`, identical to PR #27). A profile may set a higher floor, never a lower one; the builder refuses a lower floor with `COHORT_FLOOR_BELOW_SERIES_MINIMUM`.
- A cell below the floor is **not computed**: its type is named in `suppressedCells`, with no partial counts anywhere in the report. Benchmarks below the floor are likewise withheld and named (`benchmarks`).
- On a small instance the honest report is mostly suppressions; the console view says so in plain words rather than presenting an empty page as health.

## 5. The report object

```jsonc
{
  "schema": "aletheia.institutional-learning-report/v1",
  "reportId": "ilr_<content hash>",       // derived, see determinism
  "tenantId": "string",
  "periodStart": "string", "periodEnd": "string",
  "cohortFloor": { "minMatters": 5, "minContributors": 3 },
  "signals": [ { "signalType": "policy_gap", "severity": "watch | material",
                 "signalSummary": "templated, over counts only",
                 "sourceCounts": { }, "recommendedAction": "addressed to a process owner",
                 "surfacedTo": ["supervisor", "auditor"] } ],
  "benchmarks": { "bandDistributions": { "verdict_outcomes": { "PERMIT": 0, "DENY": 0 } } },
  "suppressedCells": ["correction_cluster"],
  "generatedAt": "string",
  "internalOnly": true
}
```

- **Determinism.** The report id and the stored hash derive from the canonical report content (everything except `reportId`, `generatedAt`, and the hash itself). Identical records and configuration yield the identical report; generating twice for the same period stores one snapshot. A snapshot's hash is re-verified on every read; a mismatch is an integrity error, not a report.
- **Severity** is a band over the cell's matter count (`watch` below twice the floor, `material` at or above it) — a label on a count, not a computed score of anything or anyone.
- **Summaries are templates over counts.** No free text is generated from per-matter narratives; a summary containing anything but the type, counts, and period is non-conformant.
- Snapshots are corrected only by a superseding snapshot for the same period, with both retained.

## 6. API and permissions

This codebase's route conventions apply (the RFC's `/api/v1` sketch is not adopted):

| Route | Access | Behaviour |
|---|---|---|
| `GET /api/learning/report` | `learning.read` | Computes the live report for a tenant + period (`tenantId`, `periodStart`, `periodEnd` query parameters; defaults: the caller's first tenant membership, all records to now) |
| `POST /api/learning/reports` | `learning.manage` | Generates and retains a snapshot; returns the report and whether it was newly stored |
| `GET /api/learning/reports` | `learning.read` | Lists retained snapshots for the tenant (summaries) |
| `GET /api/learning/reports/:reportId` | `learning.read` | Returns one snapshot, hash re-verified |

New permissions: `learning.read` (admin, auditor), `learning.manage` (admin). Tenant scope resolves from the caller's `user_tenants` memberships (falling back to the seeded `default` tenant); a requested tenant outside membership is refused. RFC-046's acknowledge endpoint is deferred to a follow-on: acknowledgements are process acts that belong with the phase-review surface, and are recorded here as remaining work rather than approximated.

The report authorises nothing and changes nothing: the module writes only to its own snapshot table.

## 7. Surfaces

- **Console / web app** (this PR): `#/learning` — period and floor, signals, benchmark distributions, suppressed cells named by type, snapshot generation (admin) and snapshot list/open, EN/ES. The standing notice is part of the view: patterns over matters, no person named or scored, small groups withheld.
- **Live demo**: after merge, the standing republish + fresh-visit verification applies; the demo's small synthetic cohort means its report is expected to be mostly suppressed, and the view must read honestly in that state.
- **Mobile contract**: the report JSON above is the contract. The mobile app renders `GET /api/learning/report` and `GET /api/learning/reports/:reportId` read-only (signals, distributions, suppressed cells, the same notice), labelled internal-only, placed with the app's activity/more surfaces when its scaffold reaches them. No mobile-side aggregation; generation stays a console admin act. The app describes the feature only once a merged mobile build actually renders it.
- **Description**: README showcase and the landing page carry the feature from this PR (rolling-out section until merge, running-today section after). Clinic-website copy is a follow-on owned by the clinic workstream.

## 8. Tests

- Unit: floor refusal below the series minimum; suppression at and below the floor (named by type, no partial counts); computation exactly at the floor; determinism (identical input → identical report and id); person-key rejection at any depth; benchmark distributions and their suppression; severity bands; the deferred types never emitted by the collector.
- Integration: unauthenticated 401; a role without `learning.read` refused; auditor reads; admin generates, lists, and re-reads a snapshot with its hash verified; tenant outside membership refused; the small-cohort honesty case (a fresh instance's report is all suppressions, stated as such).
- The interface-coverage and i18n-parity suites cover the new routes and strings by construction.
