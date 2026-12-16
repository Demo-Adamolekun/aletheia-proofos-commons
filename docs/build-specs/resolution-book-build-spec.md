# Build spec — Slice 3: Resolution Book record layer (RFC-001 ResolutionPath Ledger)

**Direction:** Demo, 2026-12-15 (evening) — build everything in the Hyperliquid directive in sequence; Slices 1 (Integrity Graph, PR #208) and 2 (AOCA, PR #209) are merged on main (`0df925e`); Slice 3 is the Resolution Book. This slice is the RFC-001 record layer reconciled with how Slices 1–2 were actually built — the versioned, hash-sealed record idiom of `src/server/domain/integrity-graph.ts` / `aoca.ts`, not a second integrity machinery.
**Pattern:** the RFC tranche pattern — record layer + migrations + permissions + routes + console UI EN/ES + tests + API.md/build-spec in one PR.
**README:** founder-replaced in full on 2026-12-15; no feature copy added — stated in the PR body.

## What the Resolution Book is in this slice (and what it is not)

The Resolution Book is the institution's ledger of *decisions about findings*: a resolution is a first-class record that states what was decided, why (the rationale), and under what authority, and — when it answers a contradiction recorded in the Integrity Graph — disposes of that finding. Resolutions are versioned by supersession and sealed with the same `recordHash` idiom as the graph records; history is never mutated, and corrections are new versions. The book authorises nothing: recording a resolution does not release, export, or alter any matter record, and the release gate does not read these tables. It computes no score.

## Reconciliation with RFC-001 (where the RFC and the built pattern disagree)

RFC-001 proposes a `ResolutionPath` as an Ed25519-signed chain object in `core/resolution-path.ts`, with RFC 3161 timestamp anchoring, a closure *gate* that evaluates acceptance-test expressions against later signed snapshots, step-up authentication for closure, offline-verifier `resolution_path` checks in the same change, a feature flag, and a matter-nested API (`/api/v1/matters/{matterId}/resolution-paths`). Slices 1–2 established a different, already-merged record-layer idiom. Where they disagree, this slice follows the built pattern and records the deferral:

1. **Integrity mechanism.** RFC-001: signed chain events + TSA tokens + verifier checks. Built pattern: versioned rows sealed by `recordHash` over their own fields, append-only enforced by database triggers, hash re-verified before a record is built on (AOCA's fail-closed posture). **Choice:** the record-layer idiom. Signed chain events, TSA anchoring, and verifier support are an evidence-format change under the both-verifiers rule and belong to a later slice — the same deferral Slices 1–2 recorded for graph snapshots in evidence packages. Neither verifier is touched; v1/v2 fixtures verify unchanged.
2. **API shape.** RFC-001: matter-nested paths. Built pattern: flat `/api/v1/…` routes with tenant resolved from `user_tenants` ("default" fallback, cross-tenant requests refused, foreign keys 404). **Choice:** flat `/api/v1/resolutions…` routes in the graph block's conventions; `matterId` is carried on the record (and inherited from the linked contradiction when not supplied), exactly as graph nodes carry it.
3. **Closure.** RFC-001: closure is a gate decision — acceptance tests evaluated server-side against a later signed snapshot; failing tests refuse closure; state `pending_verification` exists for that flow. **Choice:** the record layer records the closure *decision* (outcome, rationale, authority, who/when, and the finding version it closed over). Test evaluation against snapshots is gate machinery and is deferred with item 1; `pending_verification` is therefore not a state in this slice. States: `open | closed | closed_with_exceptions | withdrawn` (RFC-001's set minus `pending_verification`).
4. **Predicted effects.** RFC-001 carries `predictedMetricDeltas` and a `riskBudget` object; its own non-goals state the deltas are human-stated expectations and forecast scoring is RFC-005. **Choice:** the record stores the human statement — `expectedOutcome` (optional text) and `authority`/`rationale` text — and no metric machinery, no risk score, nothing computed.
5. **Approvals and dissent.** RFC-001: approvers/dissenters are append-only arrays of references to independently signed events; dissent can be answered but never edited or deleted. **Choice:** the same invariants in the versioned-record idiom — approvals and dissents are appended by operations that write a *new version* carrying the full prior arrays forward (built server-side from the current version, never from caller-supplied lists, so an entry cannot be dropped by a later write); a dissent answer is a further entry naming the entry it answers. The signed-event substrate for entries is deferred with item 1; entries record actor, role statement, statement, and time.
6. **Feature flag / step-up.** RFC-001 rollout gates the schema behind `resolution_paths_enabled` and requires step-up for closure. Slices 1–2 shipped neither. **Choice:** neither here; the standard permission model governs (below).
7. **Module home.** RFC-001 proposes `core/resolution-path.ts`. Every record layer since lives in `src/server/domain/` (the core/ tree is the verifier-shared pure layer). **Choice:** `src/server/domain/resolution-book.ts`; the object keeps RFC-001's name — a record is a `ResolutionPath` (schema `aletheia.resolution-path/v1`).

## The record

Table `resolution_paths` — one row per *version* of a resolution, append-only in the database like the graph tables. Columns mirror `integrity_graph_nodes` plus the resolution fields:

- `id` (`newId("rpb")`), `tenant_id`, `resolution_key`, `version`, `lineage_parent_id`, `matter_id` (nullable)
- `title` (≤ 300), `decision_statement` (≤ 5000) — what was decided
- `rationale` (3–5000) — why the decision was taken; the substrate's rationale idiom, required at opening (an amendment may restate it, by supersession like everything else)
- `authority` (≤ 500) — the authority under which the decision is taken (the role/body and instrument, in words)
- `state` — `open | closed | closed_with_exceptions | withdrawn`
- `contradiction_node_key` / `contradiction_version` / `contradiction_record_hash` (nullable triple) — the Integrity Graph contradiction this resolution answers, bound at opening to the finding's then-current version and hash
- `proof_node_keys` (JSON array, ≥ 1) — proof nodes the resolution cites; every entry must resolve to a proof-kind node in the same tenant (the packet-binding rule applied to decisions)
- `expected_outcome` (nullable text) — the human-stated expected effect (RFC-001, item 4 above)
- `approvals` (JSON array) — `{recordedBy, role, recordedAt}` entries, append-only by supersession
- `dissents` (JSON array) — `{statement, recordedBy, role, recordedAt, answersIndex?}` entries, append-only by supersession; an answer is an entry whose `answersIndex` names the entry it answers
- `operation` (JSON object) — what this version did: `{kind: "opened" | "amended" | "approval" | "dissent" | "closed" | "withdrawn", note, decidedBy, decidedAt, …}` where `note` is the rationale for that version's own change (required for amend/close/withdraw, mirroring the decision rationale's bounds); the closure form additionally records `outcome`, and for a linked finding `findingVersionAtClose`, `findingRecordHashAtClose`, `findingDisposition` (`disposed | already_disposed | not_applicable`)
- `record_hash` — `recordHash` over every field above except `id`, `record_hash`, `created_at` (the graph idiom)
- `created_by`, `created_at`; `UNIQUE (tenant_id, resolution_key, version)`; indexes on (tenant, key, version), (tenant, state, key), (tenant, matter, key), (tenant, contradiction_node_key)

**Keys:** caller-supplied `resolutionKey`, validated exactly like graph node keys (≤ 200 chars, the same pattern). Opening is once per (tenant, key): a second open of an existing key is refused `409 RESOLUTION_KEY_EXISTS` — later change goes through the operations below, never a fresh open.

## Operations (domain: `src/server/domain/resolution-book.ts`)

Every operation loads the current version, **recomputes its stored hash and refuses `409 RESOLUTION_INTEGRITY_FAILURE` on mismatch** (fail closed, writes nothing), checks the state machine, and writes the next version server-side carrying all fields forward. `ResolutionBookError` carries stable codes, the graph/AOCA idiom.

- `openResolution` — validates the input; if `contradictionNodeKey` is given: the node must exist in the tenant (`404 RESOLUTION_CONTRADICTION_NOT_FOUND`), be of kind `contradiction` (`400 RESOLUTION_NOT_A_CONTRADICTION`), and verify against its stored graph hash (`409 RESOLUTION_INTEGRITY_FAILURE`); the binding triple is taken from that version, and `matterId` defaults to the finding's. Every `proofNodeKeys` entry must resolve to a proof-kind node in the tenant (`400 RESOLUTION_PROOF_UNRESOLVED` / `RESOLUTION_PROOF_NOT_PROOF`, mirroring the graph's edge refusals). Writes version 1, state `open`, operation `opened`.
- `recordResolutionApproval` — open state only (`409 RESOLUTION_NOT_OPEN`); appends `{recordedBy: caller, role, recordedAt}`; operation `approval`.
- `recordResolutionDissent` — open state only; appends a dissent entry; with `answersIndex`, the index must name an existing entry (`400 RESOLUTION_DISSENT_NOT_FOUND`); operation `dissent`.
- `amendResolution` — open state only; replaces `title` / `decisionStatement` / `expectedOutcome` with the supplied values (at least one required), with a mandatory amendment rationale recorded in the operation; approvals, dissents, binding, and proof keys carry forward untouched. This is the correction path: a new version, never an edit.
- `closeResolution` — open state only; body outcome `closed | closed_with_exceptions` (`400 RESOLUTION_OUTCOME_INVALID` otherwise) and a closure rationale. **Disposal of the linked finding:** if the resolution is bound to a contradiction whose current version is an AOCA detection with status `open`, the finding is disposed first, through Slice 2's existing `disposeGraphContradiction` (disposition `resolved`; rationale names the resolution key and carries the closure rationale; decidedBy = the closing caller) — so the finding's new version and the resolution's closure version are two records of one decision, and neither flow duplicates the other. The closure version records the finding's version/hash at close and the disposal outcome: `disposed` (this closure disposed it), `already_disposed` (a person had already disposed it through the AOCA flow — the resolution still closes; nothing is written twice), or `not_applicable` (no link, or the linked contradiction is not an AOCA detection — e.g. a projected substrate contradiction, whose own disposition flow lives outside the graph). If the finding's hash does not verify at close, disposal throws `AOCA_INTEGRITY_FAILURE`, which this module surfaces as `409 RESOLUTION_INTEGRITY_FAILURE` and **nothing is written on either side** (disposal is attempted before the closure version is written).
- `withdrawResolution` — open state only; rationale required (RFC-001's open question — answered yes for this record layer: a withdrawal without a stated reason is not recorded); state `withdrawn`, operation `withdrawn`. A linked finding is *not* disposed by a withdrawal — the decision was retracted, not taken.
- Reads: `getResolution` (latest), `listResolutionVersions` (full lineage), `listResolutions` (latest per key; `state`, `matterId`, `contradictionNodeKey` filters). Pure helpers exported for unit tests: `validateOpenInput`, `assertResolutionTransition` (the state machine), `appendDissentEntry` (append/answer rules).

## Migrations

SQLite `029_resolution_book.sql` / PG `036_resolution_book.sql` — the next free pair (Slice 1 took 028/035; PG 034 belongs to the staged grants-fix branch and is not used). One table, `resolution_paths`, with the graph tables' append-only enforcement (SQLite `RAISE(ABORT)` triggers; PG `forbid_change()` triggers) and, on the PG side, the inline app-role grants in the PG-035 idiom (guarded on each role existing).

## Permissions

New pair, mirroring `graph.read` / `graph.write` exactly: `resolutions.read` — all four roles; `resolutions.write` — admin, caseworker, reviewer (the auditor stays read-only). A distinct pair rather than reusing `graph.*`: the Resolution Book is its own record family with its own routes, and the established pattern for a new family is its own read/write pair (constitution, controls, grants precedents). Recorded here per the slice direction.

## Routes (all in the graph block's scope, reusing its tenant resolution)

| Method | Path | Access | Returns |
|---|---|---|---|
| POST | `/api/v1/resolutions` | `resolutions.write` | `201 {resolution}` — open |
| GET | `/api/v1/resolutions` | `resolutions.read` | `{resolutions}` — latest per key; `state`, `matterId`, `contradictionNodeKey` filters |
| GET | `/api/v1/resolutions/:resolutionKey` | `resolutions.read` | `{resolution}` — latest; 404 when the tenant holds no such key |
| GET | `/api/v1/resolutions/:resolutionKey/versions` | `resolutions.read` | `{versions}` — full lineage |
| POST | `/api/v1/resolutions/:resolutionKey/approvals` | `resolutions.write` | `201 {resolution}` — record an approval |
| POST | `/api/v1/resolutions/:resolutionKey/dissent` | `resolutions.write` | `201 {resolution}` — record a dissent or an answer |
| POST | `/api/v1/resolutions/:resolutionKey/amend` | `resolutions.write` | `201 {resolution}` — correct an open resolution by supersession |
| POST | `/api/v1/resolutions/:resolutionKey/close` | `resolutions.write` | `201 {resolution}` — close; disposes a linked open AOCA finding (see above) |
| POST | `/api/v1/resolutions/:resolutionKey/withdraw` | `resolutions.write` | `201 {resolution}` — withdraw with rationale |

Error mapping follows the AOCA route idiom: `*_NOT_FOUND` → 404, `RESOLUTION_INTEGRITY_FAILURE` / `RESOLUTION_NOT_OPEN` / `RESOLUTION_KEY_EXISTS` → 409, the rest → 400 with their codes. No edit or delete route exists — the table is append-only.

## Console — Resolution Book section on the Graph page

`web/src/pages/Graph.tsx` gains a Resolution Book section (the findings live on this page; the book is where they are answered — no new nav entry):

- **Open a resolution** form, shown when a selected node is a contradiction (any contradiction node, AOCA or projected): resolution key (prefilled `resolution:<nodeKey>`, truncated to the key bound), title, decision statement, rationale, authority, expected outcome (optional), proof node keys (one per line). Submitting selects the new resolution.
- **Resolutions list**: every resolution in the tenant with its state and linked contradiction; selecting one loads its latest version and full lineage.
- **Resolution detail**: the decision statement, rationale, authority, expected outcome, the binding (contradiction key + version it was opened against), proof keys, the approvals and dissents as recorded (dissent answers shown against the entry they answer), and the operation history by version.
- **Actions on an open resolution** (write roles): record approval (role statement), record dissent (statement, optional "answers entry N"), amend (decision statement + note), close (outcome select + rationale), withdraw (rationale).
- EN/ES strings under `resolution.*` keys in `web/src/i18n.tsx`; the mobile i18n JSON artifacts are regenerated with `scripts/generate-i18n-json.mjs` in the same change (the Slice 2 lesson). Types in `web/src/types.ts` (`ResolutionPath`, `ResolutionOperation`, `ResolutionApproval`, `ResolutionDissent`).
- With every route called from the page, no interface-coverage exception is needed.

## Files

- `src/server/domain/resolution-book.ts` (new) — validation, state machine, the six operations, reads; `ResolutionBookError` with stable codes.
- `migrations/029_resolution_book.sql`, `migrations/pg/036_resolution_book.sql` (new).
- `src/server/auth/permissions.ts` (edit) — `resolutions.read` / `resolutions.write` and the role assignments.
- `src/server/routes.ts` (edit) — the nine routes in a Resolution Book block after the AOCA block.
- `web/src/pages/Graph.tsx` (edit), `web/src/types.ts` (edit), `web/src/i18n.tsx` (edit), `mobile/src/i18n/en.json` + `es.json` (regenerated).
- `tests/unit/resolution-book.test.ts` — pure layer: open-input validation, the transition table, dissent append/answer rules, record-hash determinism and sensitivity.
- `tests/integration/resolution-book-api.test.ts` — the end-to-end scenario (below) + permission gates + refusals + fail-closed tamper.
- `tests/integration/resolution-book-pg.test.ts` — PG-gated open/approve/close round-trip against the finding.
- `docs/API.md` (Resolution Book subsection after AOCA), `docs/build-specs/resolution-book-build-spec.md` (this spec).
- `source-manifest.json` regenerated the established way (decode TSA fixtures first, then the manifest script, then `--check`); the diff vs main is exactly this slice's in-scope files.

## Test scenario (integration)

The §21 institution from Slice 2, reduced to one violating execution: policy (2 approvals, Compliance + Finance) → control → execution txn-101 with one approval → AOCA detection fires, finding `aoca:policy:…:execution:txn-101` open at version 1. Then, through the Resolution Book only:

1. Anonymous 401; auditor write 403.
2. Open refusals: unresolvable proof key (`RESOLUTION_PROOF_UNRESOLVED`), a non-proof citation (`RESOLUTION_PROOF_NOT_PROOF`), a non-contradiction link target (`RESOLUTION_NOT_A_CONTRADICTION`), a missing finding (404), a missing rationale (400).
3. Open against the finding → version 1, state `open`, binding = finding version 1 + its record hash, matter inherited from the finding. Duplicate open → 409.
4. Record an approval (v2), a dissent (v3), an answer to the dissent (v4), an amendment correcting the decision statement (v5) — dissents and approvals carried forward intact at every version; the lineage reads back in order with lineage parents chained.
5. Close with outcome `closed` and a rationale (v6) → the AOCA finding is now at version 2 with status `resolved`, its disposition rationale naming the resolution; the closure version records `findingDisposition: "disposed"` and the finding version it closed over. The resolution's full history (6 versions) verifies: every version's stored hash recomputes from its fields.
6. Terminal-state refusals: approve/dissent/amend/close/withdraw on the closed resolution → 409 `RESOLUTION_NOT_OPEN`. A second resolution opened against the now-disposed finding closes with `findingDisposition: "already_disposed"` and writes no new finding version.
7. A standalone resolution (no contradiction link) opens, and withdraws with a rationale; a withdrawal without one is refused.
8. Cross-tenant: a tenant the caller does not belong to is refused 403; the resolution key is invisible (404) from a tenant that does not hold it.
9. Fail closed: a stored resolution version tampered with in the database (append-only trigger dropped, title rewritten) makes the next operation refuse `409 RESOLUTION_INTEGRITY_FAILURE` and write no new version.

## Not wired in this build (recorded, not silent)

- Signed chain events, RFC 3161 anchoring, and offline-verifier `resolution_path` checks (reconciliation item 1).
- Acceptance-test evaluation and closure against signed snapshots — the closure *gate* (reconciliation item 3); `pending_verification` state.
- Step-up authentication for closure; the `resolution_paths_enabled` flag (reconciliation item 6).
- AOCA findings that are *not* disposed by a resolution keep Slice 2's disposition flow exactly as-is; the two flows write different records and neither replaces the other.
- Mobile: no Resolution Book screen in this build; the mobile i18n artifacts still regenerate from the shared strings.
