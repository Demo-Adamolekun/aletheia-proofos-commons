# Build spec — AOCA contradiction detection over the Integrity Graph (Slice 2)

**Item:** Slice 2 of the compliance-engine build directed by the founder on 2026-12-15 (Integrity Graph first, then AOCA). Slice 1 (the RFC-014 Integrity Graph record layer) merged via PR #208; this slice adds AOCA contradiction detection over that graph, the disposition flow for detected contradictions, and the graph/trace console view deferred from Slice 1.
**Pattern:** the RFC tranche pattern — domain + routes + console UI (EN/ES) + tests + API.md/build-spec in one PR. No new migrations: detection and disposition write through the existing graph tables by supersession. No verifier changes. No new permissions (`graph.read` / `graph.write` govern the new routes).
**README note:** the founder replaced the README in full on 2026-12-15 (PR #206) with a standalone overview that carries no feature sections. This build therefore adds no README copy; the PR body records that the README-update step is intentionally limited to that statement. `docs/API.md` carries the route documentation instead.

## What AOCA is in this slice (and what it is not)

AOCA here is a deterministic detection pass over recorded institutional state. It finds executions whose recorded approvals do not satisfy the structured approval requirement carried on a policy node, and records each finding as a first-class contradiction in the graph — evidence-bound, hash-verified, idempotent. It computes **no score**, ranks nothing, proposes no intervention, and authorises nothing. Humans dispose of findings; the release gate does not read the graph in this slice (unchanged from Slice 1).

## The structured requirement (policy node attributes)

A policy node participates in detection when its latest version's `attributes.requirements` is an object of the shape:

```json
{ "requiredApprovals": 2, "requiredRoles": ["role:compliance-officer", "role:finance-director"] }
```

- `requiredApprovals` — required; an integer ≥ 1.
- `requiredRoles` — optional; an array of role node keys (duplicates removed, order normalised by sort in all derived records).

A policy whose `requirements` is present but malformed (wrong types, `requiredApprovals` < 1, a role entry that is not a valid node key) is **skipped with a recorded reason** in the run result — never silently, never guessed at. A policy with no `requirements` attribute is not an approval-requirement policy and is not scanned.

## Subject executions and approval facts

For a participating policy P:

- **Controls** of P: targets of `governs` edges out of P whose kind is `control`.
- **Subject executions**: execution-kind nodes E with an `implements` edge E → C for some control C of P, plus execution-kind targets of `governs` edges out of P directly.
- **Approvals of E**: targets of `approved_by` edges out of E (kind actor or role, per the Slice 1 kind-pair rule). An approver's roles: the approver itself when it is a role node; for an actor, the role-kind targets of its `assigned_to` edges.
- **Evidence nodes**: evidence-kind sources of `evidences` edges into P's controls.
- **Proof keys**: the sorted union of the `evidence` lists of every edge the detection relied on (governs / implements / approved_by / assigned_to / evidences). By the packet-binding rule this union is never empty for a subject execution.

**Violation:** distinct-approver count < `requiredApprovals`, or any required role uncovered (a role is covered when an approver is that role node or an actor assigned to it).

## Integrity: fail closed

Before any fact is relied on, the stored `recordHash` of every node and edge the detection reads is recomputed from its fields (the exact hash inputs of `createNode` / `createEdge` in `domain/integrity-graph.ts`, including the edge confidence's string form). Any mismatch aborts the whole run with `AOCA_INTEGRITY_FAILURE` and writes nothing — the same fail-closed posture as the contradiction substrate's hash check and Slice 1's projection.

## What a detection writes

- **Contradiction node**, key `aoca:<policyKey>:<executionKey>` (if that exceeds the 200-char key bound, `aoca:<sha256 hex of policyKey + "\n" + executionKey>`), kind `contradiction`, title/summary stating the finding in words. Attributes: `detection: "aoca"`, `rule: "approval_requirement"`, `status: "open"`, `policyNodeKey`, `policyVersion`, `executionNodeKey`, `executionVersion`, `controlNodeKeys`, `requiredApprovals`, `requiredRoles`, `observedApprovals` (per approver: key, kind, role keys), `observedApprovalCount`, `missingRoles`, `evidenceNodeKeys`, `proofNodeKeys`, `fingerprint`, `detectedBy`, `detectedAt`. `matterId` from the execution node, else the policy node. Sensitivity `internal`. `sourceRef`: `aoca:approval_requirement:<policyKey>`.
- **Fingerprint:** `recordHash` over the rule, both node keys + versions + record hashes, the requirement, the observed approvals, and the control/evidence/proof key sets. **Idempotency:** if the existing node's fingerprint equals the freshly computed one, the run reports it and writes nothing (the three edges below are still ensured, so an interrupted run heals). If the facts changed, the node is superseded by a new version describing the current facts; a prior disposition, if any, is carried forward under `priorDisposition` and the status reopens — history (including the disposition) is never mutated, only superseded.
- **Edges** (each written only when no edge with the same type, endpoints and evidence set already exists):
  - `contradicts`: execution → policy (the recorded practice contradicts the requirement).
  - `records`: contradiction → execution.
  - `cites`: contradiction → policy.
  All cite the detection's proof keys.

## Disposition flow

`disposeGraphContradiction` — dispositions `acknowledged` | `disputed` | `resolved`, each requiring a recorded rationale (3–5000 chars, the substrate's idiom). The disposition is a **new version** of the contradiction node: same title/summary, attributes carried forward with `status` set to the disposition and a `disposition` object `{kind, rationale, decidedBy, decidedAt}`; an existing disposition object is first moved to `priorDisposition`. Refusals: node missing (`AOCA_CONTRADICTION_NOT_FOUND`, 404), node is not an AOCA detection (`AOCA_NOT_A_DETECTION`, 400 — including projected substrate nodes), hash does not recompute (`AOCA_INTEGRITY_FAILURE`, 409), already disposed (`AOCA_ALREADY_DISPOSED`, 409), invalid disposition or rationale (`AOCA_DISPOSITION_INVALID` / `AOCA_RATIONALE_REQUIRED` / `AOCA_NODE_KEY_INVALID`, 400).

## Routes (both `graph.write`, tenant resolved as in Slice 1)

| Method | Path | Returns |
|---|---|---|
| POST | `/api/v1/graph/detections` | `201 {run}` — counts, per-detection `{node, created}`, skipped policies with reasons |
| POST | `/api/v1/graph/contradictions/:nodeKey/dispose` | `201 {node}` — the disposition version |

## Console view — `web/src/pages/Graph.tsx` (route `/graph`, nav gated on `graph.read`)

The read/trace surface deferred from Slice 1, in the console's form-based idiom:

- Node list with kind filter (GET nodes); selecting a node loads its latest version (GET node), lineage (GET versions), edges (GET edges) and a depth-5 trace (GET trace) rendered as the recorded chain — nodes grouped with their kinds, edges as from —type→ to — so the regulation → policy → control → evidence → contradiction → decision → approval → execution → outcome chain is readable end to end.
- Record forms for a node (POST nodes) and an edge (POST edges), and a projection form (POST projections) — the write surface that lets the Slice 1 routes leave the interface-coverage exceptions list truthfully.
- **Run AOCA detection** button (POST detections) with the run result; a disposition form (POST dispose) on a selected open AOCA contradiction.
- EN/ES strings for all chrome, statuses, dispositions, node kinds and edge types (`tests/unit/i18n.test.ts` parity).
- With the page calling all eight Slice 1 routes plus the two new ones, the eight graph entries come out of `tests/integration/interface-coverage.test.ts`'s exceptions and its header note is updated.

## Files

- `src/server/domain/aoca.ts` (new) — requirement parsing, hash verification, detection, disposition; `AocaError` with stable codes.
- `src/server/routes.ts` (edit) — the two routes in the graph block.
- `web/src/pages/Graph.tsx` (new), `web/src/App.tsx` (route + nav), `web/src/types.ts` (graph types), `web/src/i18n.tsx` (EN/ES strings).
- `tests/unit/aoca.test.ts` — pure helpers: requirement parsing (valid/malformed/absent), approval evaluation (count, role coverage, missing roles), node-key derivation incl. the long-key hash fallback, fingerprint determinism/sensitivity.
- `tests/integration/aoca-api.test.ts` — the §21 scenario end to end over HTTP (below) + permission gates + refusals.
- `tests/integration/aoca-pg.test.ts` — PG-gated detection + disposition round-trip.
- `tests/integration/interface-coverage.test.ts` (edit) — exceptions removal.
- `docs/API.md` (AOCA section), this build spec.
- `source-manifest.json` regenerated (diff vs main = this slice's in-scope files only).

## Acceptance tests (§21 scenario, synthetic)

A fictional financial institution: regulation → policy ("two approvals, one from Compliance, one from Finance", structured requirement on the policy node) → control; evidence of repeated practice; three executions — one with a single approval (violation), one with two approvals from the wrong roles (violation), one compliant (no finding). Detection fires exactly twice; contradiction nodes cite the proof and evidence nodes; re-running detection writes nothing new (idempotent); adding the missing approval and re-running supersedes the finding with the new facts; a disposition (acknowledged, with rationale) lands as a new version and a second disposition is refused; a tampered stored hash (direct SQL) makes detection refuse and write nothing; trace from the regulation node shows the full chain including the contradiction; auditor may read but not run detection or dispose (403); anonymous 401.

## Not in this slice (recorded, not silent)

- Resolution Book / AODA intervention evaluation, Phoenix-style execution, hypothesis generation (PCA) — later slices. Detection names the contradiction; it does not propose or evaluate interventions.
- Any computed score (no OII, no risk values). No gate integration: findings do not block release in this slice.
- Substrate contradiction records keep their own disposition endpoint; the graph disposition flow covers AOCA-detected graph contradictions only (projected substrate nodes are refused with `AOCA_NOT_A_DETECTION`).
- Mobile graph screens; evidence-package inclusion of graph/AOCA records (a both-verifiers change, future RFC).

## Addendum (2026-12-24): the retention-period rule

**Direction:** Demo, 2026-12-24 — the README's five-minute path runs detection on the retention worked example and the live demo reported zero findings; diagnose and fix at the rule/input layer, never by special-casing the example.

**Diagnosis.** The pass as specified above evaluated exactly one rule — approval-requirement compliance — and the worked example's purge satisfied it: the policy (`policy:retention`, "Case records are retained for seven years") carries the top-level requirement `{requiredApprovals: 1, requiredRoles: ["records-administrator"]}` and the purge execution (`execution:purge-at-year-3`) holds an approval from that role. The seven-year term existed only in the policy's title prose: no structured retention term was recorded on any node, and no rule read one. The contradiction standing in the graph arrived by projecting a substrate contradiction record, which this spec already records is not a detection input. Detection therefore had nothing to find: the failure was a missing rule plus a missing structured input, not a matching defect.

**The rule.** A policy participates when its latest version carries a structured retention term — `attributes.retention = {retentionYears: <integer ≥ 1>}` or the top-level `attributes.retentionYears` (nested wins; malformed is skipped with a recorded reason, as with the approval requirement). A subject execution (the same candidate set as the approval rule) participates when it states a disposal — `attributes.disposal` exactly `true` — with `attributes.recordCreatedAt` and `attributes.executedAt` as date/datetime strings; a disposal missing either date is skipped with a recorded reason naming the execution, and dates are never inferred from the node's creation time. Violation: `executedAt` before the retention anniversary of `recordCreatedAt`. The finding is a contradiction node keyed `aoca:retention:<policyKey>:<executionKey>` with `rule: "retention_period"`, the term, both dates and the computed deadline, the same three edges, and the same fingerprint/supersession/disposition machinery (its own fingerprint space, rule field `retention_period`). The console's run summary and attribute guidance now describe both rules (EN/ES).

**Data half of the fix (not in the code change).** The live worked example must be re-recorded in structured form — a new version of the policy node adding `retentionYears: 7` beside its existing approval requirement, and a new version of the purge execution adding `{disposal: true, recordCreatedAt, executedAt}` with the example's own scenario dates three years apart — before the live click path can show the finding. Until both halves land, the README's detection claim for this example remains unsupported.

**Tests.** `tests/unit/aoca.test.ts` (term/disposal parsing, deadline evaluation, key and fingerprint behaviour) and `tests/integration/aoca-retention-api.test.ts` (detection over the worked example in structured form: the retention finding fires, the satisfied approval requirement produces none, idempotency, disposition; a full-term disposal and a routine execution produce none; a dateless disposal and a malformed term are skipped with reasons).
