# CN-ARCH (16A) — Canonical Architecture, Domain Model, and Single-Source-of-Truth Register

The programme's definitional documents, published from the
consolidation staging plan against the inventory rows in
INVENTORY.md. Register names govern throughout. **No service is
created to match a name.** Where a layer is a responsibility inside
an existing component, this document says exactly that. This is a
documentation increment: it proposes no data migration. Any
representation change the domain model implies is a separate,
reviewed, reversible item with its own impact analysis and its own
approval.

## 1. The eight layers, against existing executable capability

| Layer | What it is in the running product | Form |
|---|---|---|
| Aletheia Core | The institutional-intelligence integration: AOCA's organizational analysis, AODA's intervention evaluation, and the COP constructs operationalized inside those algorithms. No standalone framework layer exists. Core formalization is a named integration milestone (backlog item 29), not a module that exists | A responsibility distributed across the domain layer today |
| Integrity Graph | Implemented (`src/server/domain/integrity-graph.ts`; temporal versioning, hash seals). The institutional-relationship substrate every other layer reads | One component |
| Parliamentary Cognitive Architecture | Implemented: six typed advisory roles over the single advisor substrate, sealed contributions and deliberations, dissent preserved verbatim, closed validators | One deliberative layer over the advisor substrate — not six services, not six agents |
| Resolution Book | Implemented: candidate registration, AODA-backed comparison, dissent records, human selection, approval binding, expiration, historical reconstruction | One component |
| Constitution Engine | In two states: the RFC-028 amendment lifecycle is implemented (inert-until-ratified, human ratifier only, append-only lineage); the completion (policy-as-data, exceptions, delegated authority, conflict detection, evaluator) is built through the Policy as Code items PC1–PC3 | One component in two states |
| Governed Execution | Implemented and verified live: Execution Orders, second-person authorization bound to exact (version, intentHash), six-check dispatch gate, two internal connectors, exactly-once never claimed. It does not route through or modify the Proof Spine dispatcher — a deliberate boundary (Governed Execution has no independent authorization authority; it consumes Proof Spine discipline), not an inconsistency to fix | One component |
| Proof Spine | Implemented and preserved unchanged by every slice: ReleaseGateEvaluation, VerificationManifest, ExportReceipt, ReplayVerification, MatterLedgerRecord; authorization, preflight, dispatcher, transparency log; Node + Python standalone verifiers with CI parity | One component — the sole authorization decider for protected actions |
| Aletheia Runtime | The running HTTP API, session auth + CSRF, strict schema validation, role model, RFC registry endpoint, downloadable verifiers, mobile app. Not built: an SDK/client library, an API-key or developer-account model, a third-party extension sandbox. The Runtime is documented as the API surface as it exists; the API/SDK items define its justified extent | A surface, not a platform-within-the-platform |

**Multiple responsibilities in one component — stated, not
hidden:** the Proof Spine carries authorization enforcement,
evidence integrity, release control, and verification-artefact
issuance, because those are one trust boundary; the Integrity
Graph carries relationships and historical state, because history
is a property of the records, not a second store; the
Parliamentary Cognitive Architecture carries deliberation and the
advisor substrate's provenance discipline. Splitting any of these
to match a diagram would weaken the boundary that makes them
verifiable.

## 2. Canonical domain model — twenty entities

For each entity: the authoritative owner. Representations and
conflicts are recorded in the consolidation staging plan; the
owner column is the ruling this document publishes. Migration
posture is uniform unless a row says otherwise: existing data is
preserved; any representation change is a reviewed, reversible
migration proposed per-entity, never executed as part of an
unrelated build.

| Entity | Authoritative owner |
|---|---|
| Institution | Platform: Integrity Graph organization constructs. Intake and sandbox records are *about* institutions; they never become platform institutions except through FI-1 onboarding |
| Workspace | The platform tenant model owns the word inside ProofOS. Portal, sandbox, and evaluator workspaces must carry their qualifier in every surface ("pilot workspace", "sandbox session", "evaluation workspace") — their isolation is application-layer where the platform's is row-level, and unqualified copy must not promise the platform's isolation for them |
| Department | Integrity Graph node taxonomy |
| User | Each stack's own authentication. Console accounts, intake admin users, and portal participants are distinct account classes under one entity definition; no unified identity exists and none is implied |
| Role | Server-side permission map for product roles; Integrity Graph for institutional roles. The two are different things sharing a word; their rows are never merged |
| Authority | The gate's evaluation is authoritative at decision time; the graph is the authoritative record of what authority was modeled |
| Delegation | The Constitution Engine evaluator owns enforcement semantics. Until enforcement lands in a given surface, surfaces state expiry as recorded fact, not enforced state |
| Policy | Graph policy nodes for operational policy; the RFC-028 lifecycle for constitutional policy; Policy as Code authoring unifies authoring without replacing either store |
| Matter | The matter record in the platform store. Intake challenges are not matters; scenario matters are matters in a demonstration tenant |
| Evidence | The sealed evidence record. Graph nodes and typology fields are views/attributes over it, never copies that can drift |
| Assertion | The II-5 evidence typology owns the record field; the uncertainty register is a presentation over it (mapping in §4 below) |
| Decision | Resolution Book closure is *the* Decision. Gate output is an Authorization; recorded outcome is an Outcome. Surfaces must not call a gate verdict a decision |
| Intervention | The Resolution Book record. Improvement-engine proposals enter as candidates through it, never around it |
| Authorization | The Proof Spine gate for protected-action authorization; Governed Execution for execution-order authorization. The Decision Receipt's five-state model (recommended / authorized / initiated / completed / independently verified) is the canonical *presentation* of authorization state |
| Execution | Governed Execution for order-bound execution; the dispatcher for gate-protected release actions. Neither substitutes for the other |
| Obligation | The `aletheia.obligation/v1` object (obligation-management specification) owns the lifecycle. AOCA findings and gate outcomes are its *sources*, never the obligation itself. **This is the model's worst conflict, named plainly:** obligations exist in the platform today as attributes and findings, never as objects — nothing has identity, state, deadline, or a completion lifecycle. Every other use of the word points at this gap |
| Appeal | II-6 contestability owns the one challenge mechanism. Remediation items build around it; no second challenge mechanism may be specified |
| Remediation | Remediation records own their lifecycle; Governed Execution owns their execution. Remediation is a *use* of execution, not an execution path |
| Verification | The artefacts themselves. A verification status that cannot be traced to a VerificationManifest, ReplayVerification, or standalone-verifier record does not exist |
| Outcome | The Governed Execution outcome record for execution result; the Section 10 measurement module for measured effect. The two are never confused — the forecast-error loop depends on it |

## 3. Single-source-of-truth register

The invariant, stated once and binding on every row: **backend
enforcement is authoritative; frontend state never establishes
authorization or verification.** A user interface may *display* a
state only as a rendering of a backend record; any place a frontend
derives, caches, or implies one of these states without a backend
record behind it is a consolidation defect.

| # | Definition domain | Authoritative backend definition | Known conflict / derivation risk |
|---|---|---|---|
| 1 | Institutional identity | Intake organization record → FI-1 provisioning act → platform tenant | Website copy must not promote a named institution beyond its recorded state; sandbox institution names resembling real ones |
| 2 | User permissions | Server-side role permission map + row-level isolation (platform); intake admin auth (clinic stack) | Role-shaped *display* filtering is never the enforcement; any client-side route guard read as permission |
| 3 | Decision status | Resolution Book record state (open/closed, versioned) | AODA evaluations or PCA synthesis read as "the decision" in any summary surface |
| 4 | Authorization state | ReleaseGateEvaluation for protected actions; the Governed Execution authorization act for orders | Gate *preview* vs gate *evaluation* — the preview is advisory UI over the same machinery and must never render as an authorization |
| 5 | Policy applicability | Governing-version resolution over graph policy versions + the Constitution Engine evaluator's seven-state face | Controlling-version resolution is partial today — surfaces present applicability as resolved-by-rule with the rule shown, and state uncertainty where the machinery cannot resolve it |
| 6 | Evidence sufficiency | Gate evidence checks at evaluation time; AOCA evidence-completeness assessment | Completeness *metrics* read as sufficiency verdicts — a metric is an observation, the gate's check is the verdict; the two never share a display element without labels |
| 7 | Execution status | Governed Execution order state + connector receipts (confirmed vs reported) | Any surface rendering "Executed" from order state alone without the receipt distinction; exactly-once is never claimed |
| 8 | Verification status | The five Proof Spine artefacts + standalone verifier verdicts | The hosted application's own "valid" display read as independent verification — independent means the standalone tools, outside the platform |
| 9 | Outcome measurement | Section 10 measurement module records; structured evaluation dimensions; benchmark records for benchmark claims | Website value copy (editable assumptions, visible formula, illustrative label); dashboard value tiles (measured outputs or labelled synthetic measurements only) |

## 4. Assertion-scheme mapping (II-5 typology ↔ uncertainty knowledge states)

Two staged classification schemes overlap on the same record
property: the II-5 evidence typology (direct observation /
documentary / reported / allegation / verified fact / disputed /
inference / AI interpretation / missing) and the uncertainty
specification's eight knowledge states. Per §2, the II-5 typology
owns the record field. The mapping the domain model publishes:

| II-5 typology (record field) | Uncertainty knowledge state (presentation) |
|---|---|
| Verified fact | Known — established |
| Direct observation | Known — observed |
| Documentary | Known — documented |
| Reported | Asserted — unattributed weight |
| Allegation | Asserted — contested entry point |
| Disputed | Contested |
| Inference | Derived — inference |
| AI interpretation | Derived — model interpretation (advisory only; establishes neither truth nor authority) |
| Missing | Absent — recorded as missing, never silently omitted |

Where a knowledge state has no typology counterpart, the
presentation layer must say so rather than forcing a mapping; the
record field is never rewritten to fit a presentation.

## 5. Terminology table (customer-facing words)

| Entity / concept | Customer-facing word | Never used for it |
|---|---|---|
| Resolution Book closure | Decision | Gate verdict, evaluation score |
| ReleaseGateEvaluation | Authorization evaluation | Decision |
| Governed Execution order result | Execution outcome (confirmed / reported, as the receipt states) | "Executed" without the receipt distinction |
| Completeness metric | Completeness observation | Sufficiency verdict |
| Platform tenant | Workspace | Pilot / sandbox / evaluation workspaces without their qualifier |
| Advisory output (advisor, PCA) | Recommendation | Decision, authorization, finding of fact |

Register names govern product surfaces: Constitution Engine,
Governed Execution, Concordance, Learning Loop. Source vocabulary
in private records and historical documents is a record, not a
surface, and is not rewritten by this document.

## 6. The sixteen-stage workflow, in one place

Institutional registration → organizational assessment → pilot
configuration → synthetic matter creation → evidence registration
→ policy identification → organizational analysis → structured
deliberation → intervention comparison → authorization evaluation
→ controlled execution → independent verification → obligation
management → outcome evaluation → institutional learning →
executive reporting.

Twelve of the sixteen stages have real capability. The genuinely
open transitions, stated in one place: the onboarding arc (stages
1–3, FI family), obligation management (stage 13, the obligation
object), and executive reporting (stage 16, the dashboard and
evaluation-report items). Each transition must produce a
persistent, inspectable record; where no record exists to produce,
the stage's gap is the finding.
