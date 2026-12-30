# API — Aletheia ProofOS Commons v22

**Source of truth:** `src/server/routes.ts` (128 routes, extracted
2026-12-04 by parsing the route table — method, path, and the
`access` permission shown; the four Matter Risk Mode routes were
added 2026-12-02, and the reviewer-grant, action-proposal and
legal-analysis routes with RFC-076, RFC-077 and RFC-075).
If this file and `routes.ts` disagree,
`routes.ts` wins; report the drift.

**Conventions (verified in code, `src/server/http/server.ts` +
`routes.ts` + `src/server/http/validate.ts`):**
- Auth is an HttpOnly `SameSite=Strict` session cookie + a per-session
  CSRF token, enforced on every mutating call. Bodies are JSON only,
  size-limited, strictly schema-validated: unknown fields are refused,
  and client-asserted authorization fields (`humanApprovalValid`,
  `approved`, `roles`, `decision`, …) get their own error code.
- Errors use stable codes; unexpected errors return a generic 500 with
  a request ID, never a stack trace.
- The gate preview (`GET /api/actions/:actionId/gate-preview`) records
  nothing and authorizes nothing.
- A release preflight (RFC-079) is the preview made durable: the same
  snapshot and decision, recorded under the distinct type
  `release_preflight` with the hash of the snapshot it evaluated. It
  writes no gate evaluation, satisfies no approval, and is refused by
  the evidence-package builder if ever offered as gate evidence. A
  preflight whose snapshot no longer matches the action's state reads
  back as expired, never as passing.
- Roles: `admin`, `caseworker`, `reviewer`, `auditor`. The `admin` role
  cannot be combined with any other role and can never approve or
  review. Permissions are checked server-side on every route; the web
  client makes no authorization decisions.
- `access: public` below means no session is required; `session` means
  any authenticated session.

## Health, meta, metrics

| Method | Path | Access |
|---|---|---|
| GET | `/api/health` | public — 200 `{status: "ok", version, database, signing, policy}` or 503 `degraded` if any of database / signing / policy is unavailable |
| GET | `/api/meta` | session |
| GET | `/api/rfcs` | session — the RFC specification registry generated from `docs/rfcs/` (`{registry}`: 31 RFCs, all at maturity M1 — Specified, not implemented, per RFC-031 — plus the M0 concept records) |
| GET | `/api/metrics` | `audit.read` — Prometheus text; 503 `METRICS_DISABLED` when disabled |

## Learning signals (RFC-046)

Aggregate patterns over matters and processes, under a minimum-cohort rule (series minimum 5 matters / 3 contributors). Reports name no person and no matter; a group below the floor is reported as suppressed by type, with no partial counts. Tenant scope resolves from the caller's tenant memberships.

| Method | Path | Access |
|---|---|---|
| GET | `/api/learning/report` | `learning.read` — compute the live report (`{report}`; `tenantId`, `periodStart`, `periodEnd` query parameters) |
| GET | `/api/learning/reports` | `learning.read` — list retained report snapshots (`{reports}` summaries) |
| POST | `/api/learning/reports` | `learning.manage` — generate and retain a snapshot (`{report, created}`; identical records produce the identical report, stored once) |
| GET | `/api/learning/reports/:reportId` | `learning.read` — one retained snapshot, content hash re-verified on read |

## Lineage Packets (RFC-074)

One sealed, hash-chained packet per significant output, citing its formation records by hash and reference (cited, not carried). Packets are matter-confidential: both reads are tenant- and matter-scoped behind matter read permission, and the single-packet read resolves cited records to references (existence and record hash), never to bodies. Only the existence-and-recomputation fact for a released artifact may ever be public. In the LP-2 pilot scope, packets are written for action outputs (creation, revision, submission) in the same transaction as the output's own write; a recommendation that never becomes an action gets no packet yet.

| Method | Path | Access |
|---|---|---|
| GET | `/api/matters/:matterId/artifacts/:artifactRef/packets` | `matters.read` — the artifact's packet chain, newest first, with the chain walk's verdict (`{chain}`) |
| GET | `/api/packets/:packetId` | `matters.read` — one packet with its citation check (`{packet, citations}`); matter access is enforced from the packet's matter before anything is returned |

The chain walk is also available offline: `aletheia packets verify --artifact <id>` against the database, `aletheia packets verify --file <packets.json>` over a JSON file, and the same walk in both offline verifiers (`core/verify-core.js`, `verifier/python/aletheia_verify.py`) from the shared conformance vectors in `tests/fixtures/lineage-packets/chain.json`.

## Reviewer access grants (RFC-076)

| Method | Path | Access |
|---|---|---|
| POST | `/api/reviewer-grants` | `grants.manage` — issue a time-boxed grant to a named reviewer (`{grant}`; issuance fails closed: explicit non-empty matter scope, future expiry, reviewer and matters must exist in the tenant) |
| GET | `/api/reviewer-grants` | `grants.read` — list grants for the caller's tenant (`{grants}`) |
| GET | `/api/reviewer-grants/:grantId` | `grants.read` — one grant with its access receipts and refusal records (`{grant, receipts, refusals}`) |
| POST | `/api/reviewer-grants/:grantId/revoke` | `grants.manage` — revoke a grant (immediate; idempotent) |
| POST | `/api/reviewer-grants/:grantId/access` | signed-in — exercise a grant; only the named reviewer may, allowed exercises return `201 {receipt}`, refused exercises return `403 GRANT_ACCESS_REFUSED` and are recorded |

## Integrity Graph (RFC-014)

The shared map of institutional state: typed nodes (organization, department, actor, role, regulation, policy, control, evidence, contradiction, hypothesis, decision, approval, execution, outcome, proof) versioned by supersession — a change is a new version with a lineage parent, never an edit — and first-class edges that must cite proof nodes in the same tenant (an edge with an empty or unresolvable evidence list is refused). The graph records claims about what happened; it authorises nothing, and the release gate does not read it. Tenant scope resolves from the caller's tenant memberships.

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/graph/nodes` | `graph.write` — create a node, or supersede it with a new version (201 `{node}`) |
| GET | `/api/v1/graph/nodes` | `graph.read` — latest version of every node (`{nodes}`; `kind`, `matterId` filters) |
| GET | `/api/v1/graph/nodes/:nodeKey` | `graph.read` — the latest version, or the version in effect at `?at=` (`{node}`) |
| GET | `/api/v1/graph/nodes/:nodeKey/versions` | `graph.read` — the full lineage (`{versions}`) |
| POST | `/api/v1/graph/edges` | `graph.write` — record an edge; evidence must resolve to proof nodes in the tenant (201 `{edge}`) |
| GET | `/api/v1/graph/nodes/:nodeKey/edges` | `graph.read` — edges touching a node (`{edges}`; `type`, `direction` filters) |
| GET | `/api/v1/graph/nodes/:nodeKey/trace` | `graph.read` — bounded traversal of the recorded links (`{trace}`; `depth`, `at`) |
| POST | `/api/v1/graph/projections/contradictions/:contradictionId` | `graph.write` — mirror a sealed contradiction record into the graph, idempotently (`{node, created}`); the projected node's key (`contradiction:<record id>`) is accepted as the identifier, and a contradiction node already standing in the graph under the given key is returned unchanged |

### AOCA contradiction detection (Slice 2)

AOCA is a deterministic detection pass over the graph. A policy node participates when its latest version carries the requirement either as `attributes.requirements`, an object of the form `{requiredApprovals: <integer ≥ 1>, requiredRoles?: [<role node key>, …]}`, or as the same two fields recorded as top-level attribute keys (`attributes.requiredApprovals`, `attributes.requiredRoles`) — the shape the console's attribute guidance describes; the nested object wins when both are present. The pass compares that requirement against the approvals recorded on the executions linked to the policy — execution-kind targets of the policy's `governs` edges, plus executions with an `implements` edge into a control the policy governs. An approver covers a required role when the approver is that role node or an actor with an `assigned_to` edge to it. An execution violates the requirement when the distinct-approver count is below `requiredApprovals` or any required role is uncovered. A policy whose `requirements` is present but malformed is skipped with a recorded reason in the run result — never guessed at.

Every node and edge the pass reads is verified against its stored record hash before it is relied on; any mismatch aborts the run with `409 AOCA_INTEGRITY_FAILURE` and writes nothing. Each violation is recorded as a contradiction node keyed `aoca:<policyKey>:<executionKey>` (a hash-keyed fallback applies when that exceeds the key bound), citing the proof nodes the finding rests on, with `contradicts` (execution → policy), `records` (contradiction → execution) and `cites` (contradiction → policy) edges. Detections are idempotent: a fingerprint over the facts means a re-run over unchanged facts writes nothing; when the facts change, the finding is superseded by a new version and any prior disposition is carried under `priorDisposition` with the status reopened. AOCA computes no score and authorises nothing.

The pass evaluates a second rule, the retention period. A policy node carries a structured retention term either as `attributes.retention`, an object of the form `{retentionYears: <integer ≥ 1>}`, or as the top-level key `attributes.retentionYears`; the nested object wins when both are present, and a malformed term is skipped with a recorded reason, exactly as a malformed requirement is. An execution linked to the policy participates in this rule only when it states that it disposed of a record — `attributes.disposal` is exactly `true` — and states when the record's retention clock started and when the disposal executed (`attributes.recordCreatedAt`, `attributes.executedAt`, date or datetime strings); a disposal missing either date is skipped with a recorded reason naming the execution, and dates are never inferred from the node's own creation time. A disposal executed before the retention anniversary of the record's creation violates the term; a disposal on or after it does not. Each violation is recorded as a contradiction node keyed `aoca:retention:<policyKey>:<executionKey>`, carrying `rule: "retention_period"` with the term, both dates and the computed deadline, wired with the same three edges and governed by the same fingerprint, supersession and disposition flow as an approval-requirement finding. These two rules are the whole of the pass: a contradiction stated only in prose (a title, a summary) is not a rule and is never detected, and contradiction records projected from the substrate are not detection inputs.

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/graph/detections` | `graph.write` — run detection over the caller's tenant (`201 {run}`: scanned counts, per-finding `{node, created}`, skipped policies with reasons) |
| POST | `/api/v1/graph/contradictions/:nodeKey/dispose` | `graph.write` — record a disposition (`acknowledged` \| `disputed` \| `resolved`, rationale required) as a new version of the finding (`201 {node}`); a second disposition is refused `409 AOCA_ALREADY_DISPOSED`, a node that is not an AOCA detection `400 AOCA_NOT_A_DETECTION` |

### Resolution Book (RFC-001, Slice 3)

The institution's ledger of decisions about findings. A resolution is a first-class record (schema `aletheia.resolution-path/v1`) versioned by supersession and sealed per version with the same record-hash idiom as the graph: it states what was decided (`decisionStatement`), why (`rationale`), and under what authority (`authority`), and it must cite at least one proof node recorded in the same tenant — a decision with no proof behind it is not recorded (`400 RESOLUTION_PROOF_REQUIRED`; an unresolvable key `400 RESOLUTION_PROOF_UNRESOLVED`, a non-proof node `400 RESOLUTION_PROOF_NOT_PROOF`). When a resolution answers a contradiction, it is bound at opening to the finding's version and record hash (a key that names no node is `404`, a node of another kind `400 RESOLUTION_NOT_A_CONTRADICTION`) and inherits the finding's matter unless one is named. Opening is once per key (`409 RESOLUTION_KEY_EXISTS`); every later change is an operation on the open resolution.

Approvals and dissent follow RFC-001's rules in this idiom: they are appended by operations that write a new version carrying the full prior arrays forward, built server-side from the current version — an entry can be answered (a dissent entry may name the index it answers; an index that names nothing is `400 RESOLUTION_DISSENT_NOT_FOUND`) but never edited or dropped. An amendment corrects the decision's own fields by supersession, with its reason recorded. Every operation first re-verifies the current version's seal; a record that does not verify is refused `409 RESOLUTION_INTEGRITY_FAILURE` and nothing is written. A closed or withdrawn resolution is terminal — every operation on it is refused `409 RESOLUTION_NOT_OPEN`, and a new decision is a new resolution.

Closing records the outcome (`closed` or `closed_with_exceptions`) and its rationale. When the resolution answers an AOCA finding that still stands open, the finding is disposed first, through the disposition flow above with disposition `resolved` and a rationale naming the resolution — the finding's new version and the resolution's closure version are two records of one decision, and the closure version records the finding's version and hash at close and the disposal (`findingDisposition`: `disposed`). A finding already disposed by a person is left exactly as it stands (`already_disposed`); a linked contradiction that is not an AOCA detection is not this flow's to dispose (`not_applicable`). A withdrawal records its reason and does not dispose a linked finding. The book authorises nothing, computes no score, and the release gate does not read it.

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/resolutions` | `resolutions.write` — open a resolution (201 `{resolution}`) |
| GET | `/api/v1/resolutions` | `resolutions.read` — latest version of every resolution (`{resolutions}`; `state`, `matterId`, `contradictionNodeKey` filters) |
| GET | `/api/v1/resolutions/:resolutionKey` | `resolutions.read` — the latest version (`{resolution}`; 404 when the tenant holds no such key) |
| GET | `/api/v1/resolutions/:resolutionKey/versions` | `resolutions.read` — the full lineage (`{versions}`) |
| POST | `/api/v1/resolutions/:resolutionKey/approvals` | `resolutions.write` — append an approval (`{role}`) as a new version (201 `{resolution}`) |
| POST | `/api/v1/resolutions/:resolutionKey/dissent` | `resolutions.write` — append a dissent entry (`{statement}`, optional `role`, optional `answersIndex`) as a new version (201 `{resolution}`) |
| POST | `/api/v1/resolutions/:resolutionKey/amend` | `resolutions.write` — supersede the decision's fields (`title`, `decisionStatement`, `rationale`, `expectedOutcome`; at least one required) with a recorded `note` (201 `{resolution}`) |
| POST | `/api/v1/resolutions/:resolutionKey/close` | `resolutions.write` — close with an `outcome` and `rationale`; disposes a linked open AOCA finding as part of the same decision (201 `{resolution}`) |
| POST | `/api/v1/resolutions/:resolutionKey/withdraw` | `resolutions.write` — withdraw with a recorded `rationale` (201 `{resolution}`) |

### AODA intervention evaluation (directive §12, Slice 4)

AODA evaluates the candidate interventions recorded for a finding, under the owner's Option A decision (2026-12-17): computed scoring of *interventions only* — never of persons, never of organizations. A candidate must declare `subjectKind: "intervention"` and may carry no fields beyond the record's own (`400 AODA_SUBJECT_NOT_INTERVENTION`; an unknown field `400 AODA_CANDIDATE_FIELD_UNKNOWN`). An evaluation (schema `aletheia.aoda-evaluation/v1`) is versioned by supersession and sealed per version with the same record-hash idiom; every operation first re-verifies the current version's seal (a mismatch is `409 AODA_INTEGRITY_FAILURE` and nothing is written). Creating is once per key (`409 AODA_KEY_EXISTS`); a withdrawn evaluation is terminal (`409 AODA_NOT_RECORDED`).

The record carries its inputs exactly as a person supplied them: the mandatory constraint filter's outcome per candidate (a candidate recorded as not permitted must cite the constraint that excludes it, `400 AODA_CONSTRAINT_REQUIRED`), the criterion values (integers 0–100 over the directive's eight criteria — benefit, effectiveness, fairness, reversibility, learning, cost, risk, uncertainty; a permitted candidate is scored on the full set or not at all), the evidence references behind each candidate, and the weights (integers 0–1000, the full set, at least one positive). The server computes the result from those recorded inputs and seals it into the same record: per candidate, the weighted utility (goods added, burdens subtracted) with its signed per-criterion contributions, so every number decomposes into the record's own inputs; the Pareto frontier over the scored candidates; and a sensitivity record (each positive weight halved and doubled in turn, the leading candidate recomputed). A permitted candidate with no recorded evidence references is excluded as evidence-inadequate; when no candidate can be scored the outcome is `abstained` (or `all_excluded` when every candidate fell to the constraint filter) — the evaluation never invents a recommendation. The computation is the directive's interpretable baseline only: no learned models, and all arithmetic is exact integer arithmetic, so a result is reproducible from the record alone.

An evaluation may be bound at creation to the AOCA finding it answers (a key that names no node is `404`; a node of another kind `400 AODA_NOT_A_CONTRADICTION`) and to the Resolution Book record that carries its candidates (a missing key is `404`), each by the version and record hash they stand at, every relied-on record hash-verified first; the matter is inherited from the finding, else the resolution, unless one is named. An amendment replaces the full input set by supersession, with its reason recorded, and the result is recomputed; the bindings carry forward untouched. The evaluation recommends — it authorises nothing, executes nothing, and the release gate does not read it.

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/aoda/evaluations` | `aoda.write` — record an evaluation (`{evaluationKey, title, rationale, weights, candidates}`, optional `matterId`, `contradictionNodeKey`, `resolutionKey`) (201 `{evaluation}`) |
| GET | `/api/v1/aoda/evaluations` | `aoda.read` — latest version of every evaluation (`{evaluations}`; `state`, `outcome`, `matterId`, `contradictionNodeKey`, `resolutionKey` filters) |
| GET | `/api/v1/aoda/evaluations/:evaluationKey` | `aoda.read` — the latest version (`{evaluation}`; 404 when the tenant holds no such key) |
| GET | `/api/v1/aoda/evaluations/:evaluationKey/versions` | `aoda.read` — the full lineage (`{versions}`) |
| POST | `/api/v1/aoda/evaluations/:evaluationKey/amend` | `aoda.write` — supersede the full input set (`title`, `rationale`, `weights`, `candidates`) with a recorded `note`; the result is recomputed (201 `{evaluation}`) |
| POST | `/api/v1/aoda/evaluations/:evaluationKey/withdraw` | `aoda.write` — withdraw with a recorded `rationale` (201 `{evaluation}`) |

### Governed Execution (directive §9, Slice 6)

Governed execution is the platform's execution layer — the directive's "Phoenix Kernel" under the repo's descriptive-name rule. An execution order (schema `aletheia.execution-order/v1`) binds one **closed** Resolution Book resolution by the version and record hash it stands at (a missing key is `404`; an unverifiable one `409 EXECUTION_INTEGRITY_FAILURE`; one that stands open `409 EXECUTION_RESOLUTION_NOT_CLOSED`) and carries one exact intent: an action kind, a target, and a payload whose field set is closed per kind (an undefined field is `400 EXECUTION_PAYLOAD_FIELD_UNKNOWN`), sealed by an intent hash over its canonical form. The order inherits the resolution's matter. An AODA evaluation may be bound the same way, as advisory input only — it is evidence, never an authorization, and its absence never blocks an order whose resolution is in order. The record is versioned by supersession and sealed per version in the same idiom as the other record layers; every operation first re-verifies the current version's seal (a mismatch is `409 EXECUTION_INTEGRITY_FAILURE` and nothing is written). Requesting is once per key (`409 EXECUTION_KEY_EXISTS`), and the caller-supplied idempotency key — the reserved execution identifier — is reserved once per institution (`409 EXECUTION_IDEMPOTENCY_KEY_USED`, enforced in the domain and by a version-1 partial unique index in both databases).

Authorization is a distinct recorded act by a **second person**: the authorizer's identity and role are taken from the session, never from caller-supplied fields, and the authorization seals the exact (version, intentHash) it authorizes. The requester can never authorize their own order (`409 EXECUTION_SELF_AUTHORIZATION`, with an RFC-080 refused-action record written at the point of refusal), and no role — including admin — bypasses the two-person rule. Amending the intent supersedes it, returns the order to `requested`, and voids any authorization: what was authorized is bit-for-bit what may execute. Withdrawal records its reason; terminal states (`executed`, `refused`, `failed`, `withdrawn`) admit no further operation (`409 EXECUTION_ORDER_TERMINAL`).

Dispatch runs the authorization gate in order, inside the operation, and any failure writes the **refused** version plus an RFC-080 refused-action record (actor class `human`, severity `authority`, sourceRef = the order key) and changes no institutional state: the order stands `authorized` (`409 EXECUTION_NOT_AUTHORIZED`); the authorization binds this version and intent hash (`409 EXECUTION_AUTHORIZATION_STALE`); the bound resolution still verifies and stands closed at the bound version (`409 EXECUTION_AUTHORIZATION_SOURCE_INVALID`); a bound evaluation still verifies (`409 EXECUTION_EVALUATION_SOURCE_INVALID`); the order's matter and the target's matter agree where both are recorded (`409 EXECUTION_SCOPE_MISMATCH`); the authorizer is not the requester, re-checked from the sealed fields (`409 EXECUTION_SELF_AUTHORIZATION`). Dispatching an already-executed order returns its recorded receipt with `idempotentReplay: true` and acts again on nothing.

The action kinds are a closed set of internal connectors acting only on the tenant's own Integrity Graph, through the graph's own domain functions — there is no external connector and no network call. `apply_node_version` performs the state change itself: the payload is a complete node record for the target; dispatch records the new node version (a standing node of another kind is a failed dispatch, `EXECUTION_TARGET_KIND_MISMATCH`), reads it back, and verifies its stored hash before issuing a receipt with confirmation **`confirmed`** (a read-back mismatch is a failed dispatch, never a receipt); if the standing version already carries the intent's payload hash, the receipt names that standing version. `record_execution_outcome` records the durable account of an action performed outside the platform: an Execution node (`execution:<orderKey>`) and an Outcome node (`outcome:<orderKey>`) — deterministic keys, so a re-dispatch after a partial failure converges on the same records — joined by a `resulted_in` edge citing the intent's proof nodes, with confirmation **`reported`**: the platform confirms only that the record was written and verifies. A connector failure after the gate writes the **`failed`** version with the error code and issues no receipt. Reconciliation is a read: it re-verifies every receipt node against standing graph state and returns `consistent` or per-item divergence, writing nothing.

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/executions/orders` | `executions.write` — request an order (`{orderKey, idempotencyKey, actionKind, targetKey, payload, resolutionKey}`, optional `evaluationKey`) (201 `{order}`) |
| GET | `/api/v1/executions/orders` | `executions.read` — latest version of every order (`{orders}`; `state`, `matterId`, `resolutionKey` filters) |
| GET | `/api/v1/executions/orders/:orderKey` | `executions.read` — the latest version (`{order}`; 404 when the tenant holds no such key) |
| GET | `/api/v1/executions/orders/:orderKey/versions` | `executions.read` — the full lineage (`{versions}`) |
| GET | `/api/v1/executions/orders/:orderKey/reconcile` | `executions.read` — re-verify the receipt against standing graph state (`{reconciliation}`; `409 EXECUTION_NOT_EXECUTED` when the order has not executed) |
| POST | `/api/v1/executions/orders/:orderKey/authorize` | `executions.write` — authorize the exact intent as a second person (201 `{order}`) |
| POST | `/api/v1/executions/orders/:orderKey/amend` | `executions.write` — supersede the intent in full (`actionKind`, `targetKey`, `payload`) with a recorded `note`; returns the order to `requested` and voids any authorization (201 `{order}`) |
| POST | `/api/v1/executions/orders/:orderKey/dispatch` | `executions.write` — run the authorization gate and, if it passes, the connector (201 `{order, receipt, idempotentReplay}`; a gate refusal is the refusal's `409` code, a connector failure a `failed` order with `receipt: null`) |
| POST | `/api/v1/executions/orders/:orderKey/withdraw` | `executions.write` — withdraw with a recorded `rationale` (201 `{order}`) |

### Financial workflow — Aletheia Compliance Intelligence (directive §10)

The first complete commercial workflow, over synthetic financial data only. A versioned, seeded dataset generator (schema `aletheia.financial-dataset/v1`, generator `1.0.0`) produces a fictional bank's transaction records in three splits (development, evaluation, outcome) under two policy versions; import materializes the full record set into tables and the policy-governed subset into the Integrity Graph, and AOCA detection (above) evaluates it across the approval-requirement, retention, approval-sequence, role-conflict, approver-authority, exception-classification, recurring-failure, and evidence-completeness classes. Ground truth is assigned by construction and stored in an isolated table the detector never reads; the import rejects any payload carrying label fields (`400 FINANCIAL_LABELS_REJECTED`), refuses a duplicate dataset identity (`409 FINANCIAL_DATASET_EXISTS`), and rejects unknown schema versions (`400 FINANCIAL_SCHEMA_UNSUPPORTED`). Evaluation is the only operation that joins labels to findings and sits behind `financial.evaluate` (admin, auditor) — a permission no analyst role holds; a dataset without ground truth cannot be evaluated (`400 FINANCIAL_NO_GROUND_TRUTH`). Analyst payloads never contain label data. The compliance report is a sealed record (schema `aletheia.compliance-report/v1`) generated from recorded data only, its hash bound to the evidence package it cites; measurement states violation rates before and after an outcome window with both counts shown and makes no causal claim.

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/financial/import` | `financial.import` — load a dataset: generator parameters (`{split, seed, recordCount?}`) or a full label-free payload (`{dataset}`); optional `outcomeForDatasetId` / `executionOrderId` link an outcome dataset to its intervention (201 `{dataset}`) |
| GET | `/api/v1/financial/datasets` | `matters.read` — loaded datasets with manifests (`{datasets}`; no label data) |
| GET | `/api/v1/financial/datasets/:datasetId` | `matters.read` — one dataset plus its finding summary computed from the graph (`{dataset, summary}`) |
| GET | `/api/v1/financial/datasets/:datasetId/transactions` | `matters.read` — transaction records, paged (`?limit&offset`; no label data) |
| POST | `/api/v1/financial/datasets/:datasetId/evaluate` | `financial.evaluate` — run the evaluation harness: per-class and overall precision / recall / false-positive rate, completeness and recurrence accounting (`{evaluation}`) |
| POST | `/api/v1/financial/datasets/:datasetId/measure` | `financial.evaluate` — measure recurrence and remediation against an outcome dataset (`{outcomeDatasetId}`) (`{measurement}`) |
| POST | `/api/v1/financial/reports` | `reports.generate` — generate and seal a compliance report (`{datasetId, evidencePackageHash?}`) (201 `{report, html}`) |
| GET | `/api/v1/financial/reports/:reportId` | `matters.read` — a sealed report (`{report}`; `?format=html` renders the HTML companion) |

## Auth

| Method | Path | Access |
|---|---|---|
| POST | `/api/auth/login` | public |
| POST | `/api/auth/logout` | session |
| GET | `/api/auth/session` | public (returns the current session, if any) |
| POST | `/api/auth/password` | session — change own password |
| POST | `/api/auth/password-reset/request` | public — generic response; 503 `MAIL_NOT_CONFIGURED` without SMTP |
| POST | `/api/auth/password-reset/reset` | public — token hashed (SHA-256), 60-minute expiry, single-use |
| POST | `/api/auth/step-up` | session — step-up confirmation (< 5 min, server-enforced) |
| POST | `/api/auth/totp/setup` | session |
| POST | `/api/auth/totp/verify` | session |
| GET | `/api/auth/totp/status` | session |
| POST | `/api/auth/totp/disable` | session |
| GET | `/api/auth/oidc/start` | public |
| GET | `/api/auth/oidc/callback` | public |
| POST | `/api/auth/webauthn/register/begin` | session |
| POST | `/api/auth/webauthn/register/finish` | session |
| GET | `/api/auth/webauthn/credentials` | session |
| POST | `/api/auth/webauthn/auth/begin` | public |
| POST | `/api/auth/webauthn/auth/finish` | public |

**Fixed in v22 (audit D5–D7 — were open gaps in v21, now closed in code
and executed):** step-up (< 5 min, server-enforced) is now required on
finalize, ACL grant, retention/legal-hold changes, and TOTP
verify/disable; login revokes prior sessions in the same transaction as
the new session insert; an OIDC token that omits `email_verified`
entirely is now rejected (`OIDC_EMAIL_UNVERIFIED`) — only an explicit
`true` verifies the email. Evidence: `docs/LIMITATIONS.md` §3,
`docs/V21_TO_V22_ENGINEERING_AUDIT.md` §4, and the full node suite on
Postgres (574 tests, 573 pass / 0 fail / 1 skipped, plus the skipped
roles test 3/3 — `BUILD_VALIDATION.json`), which includes the D5
finalize step-up test (`tests/adversarial/auth-adversarial-v21.test.ts`,
"FIXED-IN-v22 (D5)"). WebAuthn is software P-256 only, attestation
`none` / `packed`-self only, and the origin check is skipped when
`ALETHEIA_WEBAUTHN_ORIGIN` is unset.

## Matters

| Method | Path | Access |
|---|---|---|
| GET | `/api/matters` | `matters.read` |
| GET | `/api/portfolio` | `matters.read` |
| GET | `/api/matters/:matterId/readiness` | `matters.read` |
| POST | `/api/matters` | `matters.create` |
| GET | `/api/matters/:matterId` | `matters.read` |
| PATCH | `/api/matters/:matterId` | `matters.update` |
| POST | `/api/matters/:matterId/finalize` | `matters.finalize` |
| GET | `/api/matters/:matterId/acl` | `matters.read` |
| POST | `/api/matters/:matterId/acl` | `users.manage` |
| POST | `/api/matters/:matterId/acl/grant` | `users.manage` |
| POST | `/api/matters/:matterId/acl/revoke` | `users.manage` |
| GET | `/api/matters/:matterId/consents` | `matters.read` |
| POST | `/api/matters/:matterId/consents` | `consents.record` |
| GET | `/api/matters/:matterId/recommendations` | `matters.read` |
| POST | `/api/matters/:matterId/recommendations` | `recommendations.create` |
| POST | `/api/matters/:matterId/recommendations/generate` | `recommendations.create` |
| POST | `/api/matters/:matterId/deliberations` | `recommendations.create` |
| GET | `/api/matters/:matterId/deliberations` | `matters.read` |
| GET | `/api/matters/:matterId/deliberations/:deliberationId` | `matters.read` |
| POST | `/api/matters/:matterId/contradictions` | `contradictions.raise` |
| POST | `/api/contradictions/:contradictionId/dispose` | `contradictions.dispose` |
| POST | `/api/matters/:matterId/manual-path` | `matters.update` |
| POST | `/api/matters/:matterId/dissent-overrides` | `actions.approve` |
| GET | `/api/matters/:matterId/retention` | `evidence.read` |
| GET | `/api/matters/:matterId/analysis` | `matters.read` |
| PUT | `/api/matters/:matterId/analysis` | `matters.update` |
| GET | `/api/matters/:matterId/analysis/check` | `matters.read` |
| POST | `/api/matters/:matterId/analysis/elements/:elementId/adopt` | `actions.approve` |
| GET | `/api/refusals` | `refusals.read` — the tenant's refused action records (RFC-080), newest first; optional `severity`, `actorClass`, `matterId` filters (`{refusals}`) |
| GET | `/api/matters/:matterId/refusals` | `refusals.read` — one matter's refused action records (`{refusals}`) |
| POST | `/api/matters/:matterId/proposals` | `proposals.create` |
| GET | `/api/matters/:matterId/proposals` | `proposals.read` |
| GET | `/api/proposals/:proposalId` | `proposals.read` |
| POST | `/api/proposals/:proposalId/decide` | `proposals.decide` |

Note: `POST /api/matters/:matterId/recommendations/generate` is rate-limited per signed-in user and per client IP address, because advisor generation calls an AI model and costs money per call. Defaults are 10 generations per user and 30 per IP address per hour (environment variables `ALETHEIA_ADVISOR_RATE_LIMIT_PER_USER`, `ALETHEIA_ADVISOR_RATE_LIMIT_PER_IP`, `ALETHEIA_ADVISOR_RATE_LIMIT_WINDOW_MINUTES`). Over the limit, the endpoint returns `429` with error code `ADVISOR_RATE_LIMITED` and a `Retry-After` header. If the limit counters cannot be checked, it returns `429` with error code `ADVISOR_RATE_LIMIT_UNAVAILABLE` and generates nothing — generation is never allowed on an unverifiable budget. No other endpoint is rate-limited by this mechanism.

Typed Advisory Roles (RFC-073) are advisory records: the named advisor
substrate produces its candidate path for the matter, and the Advisory
Orchestrator runs six typed roles — Signal Review, Impact Simulation,
Rules and Authority Mapping, Legibility Review, Adversarial Review, and
Consequence Review — over the one RFC-067 retrieval snapshot recorded
for the run. Each role's analysis seals as a contribution record
(`aletheia.advisory-contribution/v1`) carrying the substrate's full
provenance ("Structured rationale and advisor provenance recorded" —
records are cited by hash; per-claim source citations are RFC-072 and
are not claimed here), and the run seals as a deliberation record
(`aletheia.deliberation/v1`) citing every contribution by hash, with
dissent preserved verbatim. Contributions, deliberations, and
syntheses are advisory only: none of them is an input to the release
gate or any authorization path, and no consensus among roles changes
what a release requires. `POST /api/matters/:matterId/deliberations`
takes `{advisor: "template" | "anthropic"}` and is rate-limited by the
same advisor budget as recommendation generation, counting against the
same per-user and per-IP limit; the list and single-record reads
return each deliberation with its contributions and integrity flags,
and a deliberation whose cited contributions do not verify fails the
read closed. A constitution proposal whose `advisoryOrigin` cites a
`debateRecordId` is validated against these records: the deliberation
must exist and belong to a matter of the proposer's institution, or
the proposal is refused with `DEBATE_RECORD_NOT_FOUND`. Citing a
deliberation changes nothing about the proposal's own human decision
path.
| GET | `/api/matters/:matterId/risk-mode` | `matters.read` — current Matter Risk Mode record, effects, gate condition, and full mode history (RFC-056) |
| POST | `/api/matters/:matterId/risk-mode/proposals` | `matters.read` — record a mode proposal citing measured signals; a proposal never changes the mode |
| POST | `/api/matters/:matterId/risk-mode/enter` | `matters.read` — enter heightened-scrutiny mode; the supervisor role (reviewer or admin) is enforced in the domain, and an adviser can never enter the mode |
| POST | `/api/matters/:matterId/risk-mode/stabilisation-reviews` | `matters.read` — record a stabilisation review (supervisor role enforced in the domain); the matter exits heightened mode only when the review judges it stable |

Minimum Sufficient Action Proposals (RFC-077) are advisory records: a
proposal names the smallest next action within authority, evidence, and
consent, and a human's decision on it is an append-only record with a
reason. Creation refuses any proposal that names a gate-governed send
as its action (`PROPOSAL_NAMES_GOVERNED_ACTION`) or an unknown action
type (`PROPOSAL_ACTION_TYPE_INVALID`). A proposal with an empty evidence
basis carries the derived label `unsupported`; accepting it requires a
recorded override (`PROPOSAL_UNSUPPORTED_OVERRIDE_REQUIRED` otherwise).
A decided proposal refuses every further decision
(`PROPOSAL_ALREADY_DECIDED`). Proposals are also returned inside
`GET /api/matters/:matterId` (`proposals`). Nothing in the proposal
record authorizes anything, and the release gate never reads it.

The four proof-object routes (contradictions, dispositions, manual-path
selections, dissent overrides) write sealed, hash-chained records; the
records themselves are returned inside `GET /api/matters/:matterId`
(`contradictions`, `manualPathSelections`, `dissentOverrides`). A material
contradiction blocks the release gate until a disposition is recorded; a
manual-path selection without source references is refused at write time
and fails the gate if one is ever found in the store.
Two of these are read models, not record stores. `GET /api/portfolio` is the
cross-matter operations board: for every matter the caller may see it returns
totals (open/closed matters, actions by status), work queues (awaiting
submission, approval, redaction review or consent; blocked by never-releasable
content; records complete) and a per-matter row of counts and ages. It
computes no composite score. `GET /api/matters/:matterId/readiness` is the
per-matter proof-readiness checklist: the release gate's record prerequisites
per action — satisfied or blocking, with who must act — derived from the
recorded state. Neither endpoint authorizes anything; the release gate
re-verifies everything at execution.
Note: `POST /api/matters/:matterId/recommendations/generate` is rate-limited per signed-in user and per client IP address, because advisor generation calls an AI model and costs money per call. Defaults are 10 generations per user and 30 per IP address per hour (environment variables `ALETHEIA_ADVISOR_RATE_LIMIT_PER_USER`, `ALETHEIA_ADVISOR_RATE_LIMIT_PER_IP`, `ALETHEIA_ADVISOR_RATE_LIMIT_WINDOW_MINUTES`). Over the limit, the endpoint returns `429` with error code `ADVISOR_RATE_LIMITED` and a `Retry-After` header. If the limit counters cannot be checked, it returns `429` with error code `ADVISOR_RATE_LIMIT_UNAVAILABLE` and generates nothing — generation is never allowed on an unverifiable budget. No other endpoint is rate-limited by this mechanism.

## Actions (the release workflow)

| Method | Path | Access |
|---|---|---|
| POST | `/api/matters/:matterId/actions` | `actions.create` |
| GET | `/api/actions/:actionId` | `matters.read` |
| PATCH | `/api/actions/:actionId` | `actions.update` |
| POST | `/api/actions/:actionId/submit` | `actions.update` |
| POST | `/api/actions/:actionId/withdraw` | `actions.update` |
| POST | `/api/actions/:actionId/cancel` | `matters.read` |
| POST | `/api/actions/:actionId/apply-redactions` | `actions.update` |
| POST | `/api/actions/:actionId/redaction-reviews` | `redaction.review` |
| POST | `/api/actions/:actionId/approvals` | `actions.approve` |
| POST | `/api/actions/:actionId/gate-preview` | `matters.read` — records nothing, authorizes nothing |
| POST | `/api/actions/:actionId/preflights` | `matters.read` — records a release preflight (RFC-079): a rehearsal, never an authorization |
| GET | `/api/actions/:actionId/preflights` | `matters.read` — the action's preflight records, each with its computed current/expired state |
| POST | `/api/actions/:actionId/execute` | `actions.execute` — the protected execution route; requires a PERMIT gate evaluation or it does not run |
| POST | `/api/actions/:actionId/schedule` | `jobs.schedule` |
| POST | `/api/admin/actions/:actionId/execute` | `admin.execute` — administrative execution route; still requires the gate |

Self-approval is refused server-side; approvals are bound to the
action revision, payload hash, policy version, and expiry. With no
gate attached, protected actions return 503
`POSTGRES_GATE_UNAVAILABLE`.

## Approvals, consents, evaluations, receipts

| Method | Path | Access |
|---|---|---|
| POST | `/api/approvals/:approvalId/revoke` | `actions.approve` (restricted to the deciding reviewer) |
| POST | `/api/consents/:consentId/revoke` | `consents.revoke` — **fixed in v22 (audit D8):** authorship check enforced; only the staff member who recorded the consent may revoke it (see `docs/LIMITATIONS.md` §3) |
| GET | `/api/matters/:matterId/evaluations` | `evidence.read` |
| GET | `/api/evaluations/:evaluationId` | `evidence.read` |
| POST | `/api/evaluations/:evaluationId/replay` | `replay.run` |
| GET | `/api/matters/:matterId/receipts` | `evidence.read` |
| GET | `/api/matters/:matterId/events` | `evidence.read` |
| GET | `/api/matters/:matterId/evidence-package` | `evidence.export` |
| GET | `/api/audit/chains` | `audit.read` |
| GET | `/api/audit/events` | `audit.read` |
| GET | `/api/source-manifest` | session |
| GET | `/api/source-manifest/:hash` | session |
| POST | `/api/source-manifest/verify` | session |
| GET | `/api/audit/security-log` | `audit.read` |

## Policies, jobs, keys

| Method | Path | Access |
|---|---|---|
| GET | `/api/policies` | session |
| GET | `/api/policies/:policyId/versions/:version` | session |
| POST | `/api/admin/policies/:policyId/versions` | `policies.manage` |
| POST | `/api/admin/policies/:policyId/versions/:version/activate` | `policies.manage` |
| GET | `/api/jobs` | `jobs.read` |
| POST | `/api/jobs/:jobId/cancel` | session |
| GET | `/api/keys/trusted` | session — a convenience, NOT a trust anchor; verifiers must use out-of-band trusted keys |
| GET | `/api/admin/keys` | `keys.read` |
| POST | `/api/admin/keys/rotate` | `keys.manage` |
| POST | `/api/admin/keys/:keyId/revoke` | `keys.manage` |

## Rule templates (RFC-062)

The Rule Template Registry: one register for every reusable rule template version, with the change lifecycle derived from each template's declared class, uniform template citations, and a per-matter citation set. The registry authorises nothing; the release gate decides and does not read it.

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/rule-templates` | `policies.manage` — register a new template version (enters as a draft) |
| GET | `/api/v1/rule-templates?kind=…&status=…` | `matters.read` |
| POST | `/api/v1/rule-templates/resolve` | `matters.read` — resolution report for a set of template citations |
| GET | `/api/v1/rule-templates/:templateId` | `matters.read` — all versions plus lifecycle and class history |
| POST | `/api/v1/rule-templates/:templateId/activate` | `policies.manage` — requires the adoption reference of the class's lifecycle |
| POST | `/api/v1/rule-templates/:templateId/retire` | `policies.manage` |
| POST | `/api/v1/rule-templates/:templateId/reclassify` | `policies.manage` — a class change requires an RFC-028 adoption reference |
| GET | `/api/v1/matters/:matterId/rule-citations` | `matters.read` — the matter's citation set, resolved |
| POST | `/api/v1/matters/:matterId/rule-citations` | `matters.update` — record citations; only citations to active registered versions are accepted |

## Constitution Engine (directive Step 4)

The recursive policy evaluator over the RFC-028 lifecycle. A policy document (`aletheia.policy-document/v1`) is proposed as a clause amendment through the constitution lifecycle routes — its text is the document JSON — and takes effect only when a different authorised human ratifies it. The engine resolves the version in effect at the evaluation instant from the constitution chain (a document has no effect before ratification, outside its declared effective window, or after rollback; overlapping effective versions evaluate to INDETERMINATE, never a pick) and evaluates it with a pure four-outcome evaluator: PERMIT, DENY, INDETERMINATE, NOT_APPLICABLE. Each evaluation is a sealed record (`aletheia.policy-evaluation/v1`) citing the document id, version and definition hash, the input context hash, the outcome, and a per-rule trace — conditions evaluated, requirements checked, exceptions and delegations applied, provenance cited (a rule without provenance still evaluates; the trace says so). INDETERMINATE is terminal: the request schemas are closed, no parameter coerces it, and a re-evaluation with more input is a new record. The engine authorises nothing — an engine PERMIT is evidence an execution order may cite, never authority — and the release gate remains the sole decider for the protected action types. Exceptions and delegations act only on the requirements a policy document itself declares; an exception applies only when live, in scope, recorded with its human authorization, and named by the rule it excepts; a delegation counts only when live and in scope, never beyond the delegator's recorded authority, and re-delegation counts only where the document declares it.

| Method | Path | Access |
|---|---|---|
| GET | `/api/constitution-engine/documents` | `constitution.read` — ratified policy documents with version lineage and the version in effect (`?at=` for a past instant) |
| POST | `/api/constitution-engine/evaluate` | `constitution.evaluate` — evaluate the version in effect at `atInstant` (default: now) against a case context; 404 `POLICY_DOCUMENT_NOT_IN_EFFECT` when no version is in effect |
| GET | `/api/constitution-engine/evaluations/:evaluationId` | `constitution.read` — one sealed evaluation record; a tampered stored row fails the read closed |
| POST | `/api/constitution-engine/exceptions` | `constitution.manage` — record an exception (client-named `exceptionId`, scope, excepted requirements, recorded authorization, mandatory expiry) |
| POST | `/api/constitution-engine/delegations` | `constitution.manage` — record a delegation (delegator, delegatee, scope, effective window); self-delegation is refused |

## Policy as Code — PC3, the seven-state face

The presentation layer over the Constitution Engine (build spec `docs/build-specs/policy-as-code-pc3-build-spec.md`). The seven outcome states — Permitted, Prohibited, Additional evidence required, Additional authorization required, Policy ambiguity, Independent review required, Unable to evaluate — are an evaluation-and-presentation layer over the gate's and the engine's own outcomes, not seven new outcomes: an engine PERMIT presents as Permitted, a DENY is decomposed into the named evidence, authorization, or prohibition deficits the evaluation record carries, an INDETERMINATE presents as Policy ambiguity (an unresolved conflict or an ambiguous interpretation), Independent review required (the only unresolved items are absent results for a review requirement the document itself names), or Unable to evaluate (a required context attribute or check result is absent), and an engine NOT_APPLICABLE is presented as itself. Exactly one state permits; every other state blocks, and no request field, flag, or setting coerces a blocking state to Permitted. Every presentation carries the explanation contract rendered from the record's own fields — which rule applied and why, which evidence was considered, which conditions are satisfied and which remain unresolved, who may approve an exception (or that no exception path exists for the requirement; for gate evaluations, that no exception is available against the gate's hard floors), and what review options exist — and the notice that policy enforcement by this system is an evaluation against the institution's encoded rules, not a definitive determination of legal compliance.

Simulation tests a **draft** policy document against synthetic scenarios; the draft never takes effect by being simulated, and simulation never runs against live institutional records. The sealed report cites the draft's hash and the scenario set's hash and names, against the version in effect as baseline: actions that would become prohibited, additional approval requirements imposed, conflicting obligations detected, missing authority assignments, potential operational bottlenecks (approval-count deltas and latency deltas replayed from the scenario's recorded timeline, labelled as replayed arithmetic, not prediction), and unintended consequences as a human-review checklist (rules whose scope widened, exceptions orphaned, delegations invalidated).

Translation takes an approved policy document's text as provisions and proposes a structured rule set through the translator interface; the bundled translator is a deterministic fixture translator (labelled `isAiModel: false`) that extracts machine-readable rule blocks, and no translation-quality claim is made for it. A proposal carries the source provisions and the proposed rules side by side, with the untranslated-provision and unsourced-rule lists computed from the proposal itself and ambiguity records for provisions whose rule could not be read unambiguously. A proposal is a draft: it takes effect only through a named administrator's recorded validation — which must disposition every ambiguity record — **and** the RFC-028 ratification lifecycle; neither step is skippable, and no setting activates a translation on its own.

| Method | Path | Access |
|---|---|---|
| GET | `/api/constitution-engine/evaluations/:evaluationId/presentation` | `constitution.read` — the recorded evaluation presented in the seven-state vocabulary with the full explanation contract |
| POST | `/api/constitution-engine/simulations` | `constitution.evaluate` — simulate a draft policy document (`draftDocument`, `scenarios`, optional `atInstant`) against synthetic scenarios; returns the sealed report |
| GET | `/api/constitution-engine/simulations/:reportId` | `constitution.read` — one sealed simulation report; a tampered stored row fails the read closed |
| POST | `/api/constitution-engine/translations` | `constitution.manage` — submit provisions (`policyId`, `version`, `provisions`) for a translation proposal |
| GET | `/api/constitution-engine/translations/:proposalId` | `constitution.read` — one proposal with its side-by-side coverage, ambiguity records, and any recorded validation |
| POST | `/api/constitution-engine/translations/:proposalId/validate` | `constitution.manage` — record the validating administrator's confirmation (`note`, `ambiguityDispositions`); refused while any ambiguity is undispositioned, and a proposal is validated at most once |
## Policy as Code — authoring and the conflict queue (PC1, backlog item 56)

The authoring layer over the lifecycle and the engine above (`docs/build-specs/policy-as-code-build-spec.md` §§2, 6, 7). An administrator authors a draft policy document version — the engine's `aletheia.policy-document/v1`, validated by the engine's own closed validator — with the authoring metadata the spec names (policy name, governing authority, jurisdiction, applicable departments, applicable decisions, review procedures, escalation conditions, the approval window, and the original policy text stored with the version). A draft has no effect. Saving a draft runs the seven static conflict checks — contradictory requirements, overlapping authority, conflicting effective dates, circular approvals, impossible conditions, undefined exceptions, incompatible deadlines — and every finding stands in the conflict queue as an append-only sealed entry naming the rules involved. The system never resolves a material conflict itself: a queue entry's standing is open, accepted (an authorized human's recorded acceptance with rationale, as a sealed disposition — never available for circular approvals or impossible conditions, which are refusals at validation and must be amended away), or superseded (an amendment removed the finding). An unresolved material conflict blocks activation: proposing a draft with one is refused `POLICY_CONFLICTS_UNRESOLVED`. Proposing creates an ordinary constitution clause amendment (`policy-documents.<policyId>`, text the document JSON) through the lifecycle routes above; the document takes effect only at ratification, when the engine materializes it. Drafts are mutable working copies while they are drafts (each row is hash-sealed and verified on read; a tampered row fails closed) and freeze once proposed. Every response carries the spec's notice: policy enforcement by this system is an evaluation against the institution's encoded rules; it is not a definitive determination of legal compliance.

| Method | Path | Access |
|---|---|---|
| GET | `/api/policy-authoring/drafts` | `constitution.read` — the institution's drafts, each with the findings of its latest check run |
| POST | `/api/policy-authoring/drafts` | `constitution.manage` — author a draft (`draftId`, `document`, `metadata`); the static checks run and their findings are queued |
| GET | `/api/policy-authoring/drafts/:draftId` | `constitution.read` — one draft and its findings |
| PUT | `/api/policy-authoring/drafts/:draftId` | `constitution.manage` — amend a draft that is still a draft; the checks re-run and superseded queue entries are marked at read |
| POST | `/api/policy-authoring/drafts/:draftId/propose` | `constitution.manage` — propose the draft into the RFC-028 lifecycle; 409 `POLICY_CONFLICTS_UNRESOLVED` while a material conflict stands unresolved |
| GET | `/api/policy-authoring/conflicts` | `constitution.read` — the conflict queue with each entry's standing and disposition |
| POST | `/api/policy-authoring/conflicts/:entryId/dispose` | `constitution.manage` — accept an open entry with a recorded rationale (sealed disposition); 409 `POLICY_CONFLICT_NOT_ACCEPTABLE` for circular approvals and impossible conditions |

## Decision Receipts (DR-1)

Decision Receipts are issued by the gate-decision recording path when a gate evaluation is recorded — never by a client request, so these routes are read-only. Each receipt is the `aletheia.decision-receipt/v1` record described in `docs/DECISION_RECEIPT.md`: append-only, Ed25519-signed, verified on every read.

| Method | Path | Access |
|---|---|---|
| GET | `/api/matters/:matterId/decision-receipts` | `evidence.read` — the matter's Decision Receipts, in issuance order |
| GET | `/api/decision-receipts/:receiptId` | `evidence.read` — one Decision Receipt by id |

## Admin

| Method | Path | Access |
|---|---|---|
| GET | `/api/admin/users` | `users.manage` |
| POST | `/api/admin/users` | `users.manage` |
| PATCH | `/api/admin/users/:userId` | `users.manage` |
| POST | `/api/admin/users/:userId/password` | `users.manage` — two-person pending change; a second administrator must approve it |
| POST | `/api/admin/oidc-links` | `users.manage` |
| GET | `/api/admin/pending-changes` | `users.manage` |
| GET | `/api/admin/pending-changes/:pendingChangeId` | `users.manage` |
| POST | `/api/admin/pending-changes/:pendingChangeId/approve` | `users.manage` |
| POST | `/api/admin/pending-changes/:pendingChangeId/reject` | `users.manage` |
| GET | `/api/admin/retention` | `audit.read` |
| POST | `/api/admin/retention/policy` | `users.manage` |
| POST | `/api/admin/matters/:matterId/legal-hold` | `users.manage` |
| POST | `/api/admin/matters/:matterId/legal-hold/release` | `users.manage` |

## Institutional role bundles (FI-6)

| Method | Path | Access |
|---|---|---|
| GET | `/api/role-bundles` | session — the nine institutional role bundles with their server-resolved permissions and home sections |
| GET | `/api/role-bundles/:bundleId` | session — one bundle by id; an unknown id is a 404 |

## What is NOT an API

There is no public API for third parties to authorize releases, and no
endpoint accepts a client-asserted approval, consent, or gate decision.
The web client (`web/src/api.ts`) calls the real server for every
operation. Evidence packages are verified offline with
`verifier/aletheia-verify.mjs` (Node) or `verifier/python/` (Python) —
verification needs no server and no trust in the server.
