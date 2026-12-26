# Aletheia AI Advisor — Implementation Specification

**Document class:** Implementation specification. This document is the
specification the advisor build is implemented to. It is a member of the
EX-6 architecture document set (`docs/architecture/`), alongside
`SYSTEM_OVERVIEW.md`, `TRUST_BOUNDARIES.md`, `COMPONENT_MATRIX.md`,
`FAILURE_BEHAVIOR.md`, and `DECISION_RECORDS.md`, and it renders the
advisor's portion of the canonical architecture model (CN-ARCH) in
register names.

**Source integrated:** the second Hyperliquid product-development
document (Part IV technology stack, master engineering directive, and
intellectual-property analysis), supplied by Ademola Adamolekun
2026-12-26, reconciled against the governing directions in §8 before
anything in it was adopted. The stack table in Demo's direction of
2026-12-26 05:15 EST governs §3 verbatim.

**State discipline:** every element below is stated as *specified*
unless the EX-2 claims register supports a stronger state, in which
case the register entry is cited. The register governs. Nothing in
this specification asserts a capability as deployed or live on the
register's authority alone.

**Governing principle:** Intelligence may recommend. Human authority
must authorize. Proof must survive.

---

## 1. Purpose and position

The Aletheia AI Advisor is the advisory function of Aletheia ProofOS:
the component a user of AgentCounselor converses with about a matter.
It works from the matter's own record — the institution's controls,
evidence, and decisions as represented in the Integrity Graph — and
produces recommendations, each carrying its evidence references and
its uncertainty. It holds no execution authority, no signing
authority, and no release authority. Consequential action remains
with human authority acting through the Proof Spine, unchanged by
anything in this specification.

The advisor's current register state is twofold:

- The advisor running in the live demonstration is a deterministic
  template advisor, labelled in-product as not an AI model, advisory
  only (EX-2 register CR-037, state: Deployed, verified live).
- An Anthropic-backed advisor, Aletheia AI, is implemented for
  deployments that enable it (EX-2 register CR-038, state:
  Implemented). Live enablement proceeds under the 2026-12-26
  carte-blanche pass; it is claimed live only on verification, per
  the register discipline.

This specification defines the target implementation that both
advisor forms sit behind: one typed orchestration, one typed tool
surface, one scientific layer, provider-independent at the
language-model boundary.

## 2. Design principles

1. **Advisory only, enforced in the type system.** The advisor's tool
   surface (§5) contains no tool that executes an institutional
   action, creates a manifest, signs, releases, or approves. The
   boundary is not a prompt instruction; it is the absence of the
   capability. Register evidence: an advisory package attempting to
   create a manifest must fail (CR-009, Internally tested); a
   high-confidence advisory result remains `externalReleaseAllowed`
   false, and its adopted action is still denied at the gate without
   approval (CR-010, Internally tested).
2. **Grounded, never free-floating.** Every advisor statement about a
   matter is produced from records read through the tool surface
   from the Integrity Graph and the evidence store. The advisor does
   not answer matter questions from model memory.
3. **Computes belong to the algorithmic layer.** The language model
   does not perform arithmetic, statistics, or optimization. Every
   number the advisor reports is produced by the scientific layer
   (§4) from recorded inputs, and is reproducible from those inputs.
4. **Interpretable baselines first.** Statistical and optimization
   functions use interpretable methods (weighted multicriteria
   scoring, convex optimization, classical statistical models)
   before any machine-learning method is introduced, and a
   machine-learning method is introduced only where it is justified
   against the interpretable baseline (see §4.4).
5. **Provider independence.** The advisor is not bound to any single
   language-model provider. Providers sit behind adapters (§3, §6);
   the Anthropic adapter is the first live adapter. Replacing or
   adding a provider changes an adapter, not the orchestration, the
   tool surface, or the scientific layer.
6. **Dissent is preserved.** Deliberation through the typed advisory
   roles (PCA, RFC-073; CR-021, Internally tested) records competing
   hypotheses and dissent. A dissent may be overridden only through
   an attributable human record where policy permits (CR-012).

## 3. Technology stack (governing)

| Function | Technology |
|---|---|
| Frontend | React and TypeScript |
| Backend | TypeScript and existing Node infrastructure |
| Scientific algorithms | Python |
| Mathematical computing | NumPy and SciPy |
| Statistical modeling | Statsmodels |
| Machine learning | scikit-learn and PyTorch when justified |
| Optimization | CVXPY |
| Institutional database | PostgreSQL |
| Integrity Graph | PostgreSQL graph representation initially |
| Agent orchestration | Typed TypeScript orchestration |
| Language models | Provider-independent adapters |
| Cryptography | Established cryptographic libraries |
| Key management | Existing PKCS#11 infrastructure (see §7.3) |
| Independent verification | Node and Python |
| Formal verification | TLA+ (see §7.4) |
| Deployment | Docker |
| Observability | OpenTelemetry |
| API specification | OpenAPI |
| Version control | GitHub |

## 4. The scientific layer (Python)

The scientific layer is a Python service boundary called by the
TypeScript orchestration over the API contract in §7.1. It is
stateless with respect to institutional state: it receives recorded
inputs, computes, and returns results with the inputs' identifiers
attached, so every result is reproducible and auditable. Functions
are specified below with inputs, outputs, and the library each uses.
Functions marked **[measurement]** serve the measurement path;
functions marked **[resolution]** serve the Resolution Book
optimization path.

### 4.1 Measurement path

**`measurement.evidence_coverage(matter_id, control_set)`**
- Inputs: the matter's evidence artifacts and the control set they
  are assessed against, read from the Integrity Graph.
- Computation: coverage ratio per control and in aggregate; missing-
  evidence enumeration. NumPy.
- Outputs: coverage in [0, 1] per control and overall; the list of
  controls with no supporting evidence; the evidence identifiers
  counted. This is the coverage figure that must accompany any score
  the system reports.

**`measurement.contradiction_scan(matter_records, obligations, controls)`**
- Inputs: observed practice records for a matter, the applicable
  obligations, and the institution's controls.
- Computation: deterministic comparison of practice against
  obligation and control requirements (AOCA detection), with
  recurrence counting across the matter history. Deterministic
  rules; SciPy for the recurrence distribution summary.
- Outputs: contradiction records, each typed (obligation, control,
  observed practice, evidence references); a recurrence count and
  rate per control. Detection states what the records show; it does
  not assign cause. Causal explanation is a deliberation function
  (§6), recorded as hypothesis, never as finding.

**`measurement.recurrence_rate(failure_events, window)`**
- Inputs: timestamped control-failure events for a control or
  control family; the assessment window.
- Computation: count-model fit (Poisson; negative binomial where
  overdispersion is present) with a confidence interval on the rate.
  Statsmodels.
- Outputs: estimated rate, interval, model used, event count, and
  window. Reported with its uncertainty or not reported.

**`measurement.remediation_effect(pre_series, post_series, intervention_id)`**
- Inputs: the outcome series for a control before and after an
  authorized intervention; the intervention's recorded acceptance
  criteria.
- Computation: interrupted time-series / pre–post regression with
  the intervention point as the break. Statsmodels (OLS with
  heteroskedasticity-consistent errors).
- Outputs: estimated level and trend change, intervals, the
  acceptance-criteria comparison, and the series identifiers. This
  is the function behind the Learning Loop's intervention-
  effectiveness record: interventions are measured, never assumed
  effective.

**`measurement.forecast_error(predicted, observed)`**
- Inputs: a recorded prediction (from a prior recommendation or
  Resolution Path) and the observed outcome for the same quantity.
- Computation: signed and absolute error; rolling error summary
  across a matter family. NumPy, SciPy.
- Outputs: per-prediction error records and the rolling summary.
  These records are inputs to model evaluation and to no other
  surface; they modify no historical evidence.

### 4.2 Resolution Book optimization path

AODA evaluates competing interventions and the Resolution Book holds
them as Resolution Paths. AODA scores interventions only — never
people, never organizations — from human-supplied, recorded inputs,
with interpretable mathematics (CR-030, state: Deployed). The
functions below are the optimization path the advisor calls.

**`resolution.filter_mandatory(candidates, constitution_evaluations)`**
- Inputs: candidate interventions; the Constitution Engine's
  evaluation of each candidate (Permit / Deny / Indeterminate /
  Not Applicable).
- Computation: hard filter. Any candidate not evaluated Permit is
  excluded before scoring, regardless of estimated benefit.
  Deterministic; no library.
- Outputs: the permissible candidate set and, for every excluded
  candidate, the evaluation that excluded it. Unresolved mandatory
  constraints prevent the path from proceeding; they never silently
  become permission.

**`resolution.score_interventions(candidates, weights, recorded_inputs)`**
- Inputs: the permissible candidate set; the published weighting
  scheme; the recorded input values (benefit, operational
  effectiveness, procedural fairness, implementation cost, risk,
  uncertainty, reversibility, institutional learning).
- Computation: interpretable weighted multicriteria scoring.
  NumPy.
- Outputs: per-candidate scores with the full input vector, the
  weights used, and a per-criterion contribution breakdown, so any
  score can be recomputed and explained term by term.

**`resolution.optimize_combination(candidates, constraints, weights)`**
- Inputs: scored candidates; resource and dependency constraints
  (budget, sequencing, mutual exclusion, mandatory inclusions);
  objective weights.
- Computation: convex optimization selecting the combination of
  interventions that maximizes total weighted utility subject to
  the constraints. CVXPY.
- Outputs: the selected combination, the objective value, the
  binding constraints, and solver status. Where the problem is
  infeasible, the output is the infeasibility result and the
  conflicting constraints — never a relaxed answer presented as
  feasible.

**`resolution.pareto_front(scored_candidates, objectives)`**
- Inputs: scored candidates; the objectives to trade off (at
  minimum benefit against risk and against cost).
- Computation: non-dominated set extraction. NumPy.
- Outputs: the Pareto set with, for each member, the objectives on
  which it is non-dominated. The advisor presents the front; it does
  not collapse a genuine trade-off into a single ranking without
  showing the alternatives.

**`resolution.sensitivity(scores, weights, perturbation)`**
- Inputs: a scoring result; the weights; a perturbation range.
- Computation: rank stability of the leading candidates under
  weight perturbation. NumPy, SciPy.
- Outputs: for each leading candidate, the weight region in which
  it leads. A recommendation whose lead does not survive the stated
  perturbation is reported as weight-sensitive, with the region
  shown.

**`resolution.assess_abstention(coverage, input_completeness)`**
- Inputs: the evidence coverage from
  `measurement.evidence_coverage` and the completeness of the
  recorded inputs for scoring.
- Computation: threshold comparison against the published adequacy
  thresholds. Deterministic; no library.
- Outputs: proceed, or abstain with the specific inadequacy named.
  On abstention, the advisor's output is the abstention and what
  evidence would be required — not a recommendation.

### 4.3 Machine learning — where justified

scikit-learn and PyTorch are in the stack under an explicit
condition: *when justified*. A machine-learning method enters a
function only after (a) the interpretable baseline for that function
exists and is recorded, (b) an evaluation against that baseline on
recorded data shows material improvement, and (c) the comparison is
preserved in the research record. No function in §4.1 or §4.2 is
specified on a machine-learning method. Candidate future uses (for
example, classification support inside contradiction detection) are
research-layer work under the same condition, stated here as
specified only.

**Executed (2026-12-26).** The admission rule above has been run for
the three predictive functions in `services/advisor-science`:
recurrence, remediation outcome, and forecast error, evaluated on a
seeded synthetic dataset with a documented data-generating process
and known ground truth. The recorded comparison
(`services/advisor-science/research/model-comparison.json` and
`model-comparison.md`, seed 20261226) shows the interpretable
baseline serving recurrence and remediation outcome, and the random
forest serving forecast error; the PyTorch MLP was evaluated and
did not lead any function. The models predict organizational
outcomes only — never people. The prediction endpoints are live in
the service; deployment into the demonstration rides a republish.

### 4.4 Research layer

The Organizational Integrity Index (OII) and the Aletheia
Organizational Portfolio Algorithm (AOPA) are research-layer
programmes reinstated 2026-12-24 at Stage 4 under guardrails (OII:
evidence coverage and uncertainty reported with any score, no moral
or psychological worth assigned to any person or institution, no
creditworthiness claims without validation; AOPA: research only, no
live client capital, no superiority claims without demonstrated
research value). Their measurement functions, when built, are
scientific-layer functions under §4.1's discipline. Neither is in
the advisor's operating path, and neither appears in the
demonstration storefront during the Mozilla review window.

## 5. The advisor's typed tool surface

The orchestration exposes exactly the tools below to the advisor.
Each tool is a typed TypeScript function with a declared read set,
write set, and authorization boundary. **There is no execute tool.**
No tool signs, creates a manifest, releases, approves, or performs
an institutional action. Writes are confined to advisory records:
analyses, deliberations, recommendations, and Resolution Book
candidates in the proposed state.

| Tool | Reads | Writes | Boundary |
|---|---|---|---|
| `get_matter_context` | Integrity Graph: the matter subgraph (organizations, departments, roles, authority, obligations, policies, controls, evidence links, decisions, outcomes) | Nothing | Read-only. Tenant-scoped; the advisor sees only the matter it is advising on. |
| `list_evidence` | Concordance evidence artifacts for the matter, with provenance and digests | Nothing | Read-only. Returns artifact metadata and content references; integrity is stated as integrity, never as factual accuracy. |
| `get_control_evaluations` | Recorded AOCA evaluations and control results for the matter | Nothing | Read-only. Returns recorded results; does not itself evaluate. |
| `run_contradiction_scan` | Matter records, obligations, controls (via `measurement.contradiction_scan`) | An analysis record attached to the matter, marked advisory | Produces a recorded analysis. Changes no institutional state; detects and records, does not remediate. |
| `request_deliberation` | Matter context and any analysis records | A deliberation record: the typed advisory roles' positions, competing hypotheses, and dissent (PCA, RFC-073) | Advisory record only. Dissent is preserved in the record; overriding it is a human act recorded outside the advisor (§2.6). |
| `score_interventions` | Candidate interventions and recorded inputs (via `resolution.score_interventions`, after `resolution.filter_mandatory`) | A scoring record attached to the matter | Advisory record only. The mandatory filter runs first and cannot be bypassed by the advisor. Scores interventions only (CR-030). |
| `optimize_resolution_path` | Scored candidates and constraints (via `resolution.optimize_combination`, `resolution.pareto_front`, `resolution.sensitivity`) | A Resolution Book candidate set in the **proposed** state, with objective values, binding constraints, the Pareto front, and sensitivity results | Creates candidates for human selection. Cannot select, approve, or bind a candidate to an authorization. |
| `record_recommendation` | The deliberation, scoring, and optimization records for the matter | The advisor's recommendation record: recommendation, evidence references, uncertainty, abstention state | The recommendation is a record a human may adopt or reject. Adoption is recorded as a human decision, not an advisor act. |
| `draft_authorization_request` | A human-selected Resolution Path and its records | An **unsigned draft** authorization request, prepared for a named human role | Draft only. The tool cannot submit, sign, or satisfy the request. Submission and authorization are human acts in AgentCounselor, evaluated by the Proof Spine. |
| `verify_package` | A proof or evidence package identifier | A verification result record | Read-and-report only. Invokes the independent Node and Python verifiers (§7.2) and records their results; cannot alter the package or the result. |

Two enforcement properties hold across the surface, with register
evidence: an advisory package attempting to create a manifest fails
(CR-009), and no advisory result, at any confidence, carries release
permission (CR-010). The surface is specified so both properties are
structural: the capabilities those properties deny are absent from
the tool list.

## 6. Orchestration and the language-model boundary

Orchestration is typed TypeScript. A conversation turn runs a fixed
sequence:

1. **Ground.** `get_matter_context` and `list_evidence` load the
   matter record. No model call precedes grounding.
2. **Analyse.** Analysis tools (`run_contradiction_scan`,
   `get_control_evaluations`) produce recorded analyses from the
   scientific layer.
3. **Deliberate.** `request_deliberation` runs the typed advisory
   roles over the grounded record; competing hypotheses and dissent
   are recorded.
4. **Compute.** Where a recommendation requires numbers,
   `score_interventions` and `optimize_resolution_path` obtain them
   from the scientific layer. The model receives results; it does
   not produce them.
5. **Recommend.** `record_recommendation` writes the recommendation
   with its evidence references, its uncertainty, and its abstention
   state where §4.2's abstention function has fired.
6. **Hand to human authority.** Where the user elects to proceed,
   `draft_authorization_request` prepares the unsigned draft. The
   sequence ends there for the advisor. Authorization, Proof Spine
   evaluation, and Governed Execution are outside it.

Language models are reached only through provider-independent
adapters: a single typed adapter interface (request, structured
response, tool invocation, token accounting) with one implementation
per provider. The Anthropic adapter is the first live adapter
(CR-038). Adapter selection is deployment configuration. No
orchestration code, tool, or scientific function names a provider.

## 7. Operating envelope

### 7.1 Interfaces and deployment

All service boundaries are specified in OpenAPI: the orchestration's
API, the scientific layer's compute API (§4 functions are its
operations), and the verifier API (§7.2). Services deploy as Docker
containers. Observability is OpenTelemetry: traces span a full
advisor turn across orchestration, adapter, scientific layer, and
verifiers, so a recommendation can be traced to the exact computes
and records behind it. Version control is GitHub; this specification
and its implementation share the repository's change discipline.

### 7.2 Independent verification

Independent verification is implemented twice, in Node and in
Python, against the same artifact specifications. The verifiers
evaluate supported proof artifacts consistently and independently of
the producing system; a compromised intelligence layer cannot
authorize its own actions, and verification does not trust the
producer's account of itself. `verify_package` (§5) is the advisor's
only route to verification, and it is read-and-report.

### 7.3 Cryptography and key management

Cryptography uses established cryptographic libraries; the design
introduces no custom cryptography. Key management in the design is
the existing PKCS#11 infrastructure: production deployments hold
signing keys behind the PKCS#11 boundary. The public demonstration's
software key service is the demonstration's implementation of the
key-service role; this specification does not claim PKCS#11 is live
in the demonstration.

A PKCS#11 implementation of the key-service boundary now exists in
the repository (`services/key-service-pkcs11`, Python/PyKCS11),
round-trip tested against SoftHSMv2 including off-token parity — an
independent second implementation of the same boundary the
platform's TypeScript key service already serves through its CLI
provider. The production design above is unchanged, and the
specification still does not claim PKCS#11 is live in the
demonstration; wiring the demonstration to it is deployment-side.

### 7.4 Formal verification

Formal verification is TLA+, applied where justified to the
authorization boundary's state machines (authorization lifecycle,
execution scope, replay protection). TLA+ work is a Tier 6 item in
the implementation checklist (§I family) and is cross-referenced
here without re-tiering: this specification depends on no TLA+
result, and no claim in it rests on formal verification having been
performed.

The TLA+ specification of Governed Execution now exists in the
repository (`spec/tla/`), and its TLC results are recorded in-repo
(`spec/tla/TLC_RESULTS.md`), qualified to the finite model checked.
The key-rotation lifecycle is not modeled; the deferral and its
reasons are recorded in
`docs/formal-verification/TLA_GOVERNED_EXECUTION.md`.

## 8. Limitations

- This is an implementation specification. Except where an EX-2
  register entry is cited, its contents are specified, not deployed.
- The scientific models are experimental. Computational
  Organizational Psychology is the project's method layer;
  measurement functions report uncertainty and evidence coverage
  because their outputs are estimates, not findings of fact.
- The adapter set beyond the first (Anthropic) adapter is specified,
  not implemented. Provider independence is a property of the
  interface and the orchestration, demonstrated by the first
  adapter's isolation, not by a count of adapters.
- PKCS#11 key management is production design. The demonstration
  runs a software key service; a PKCS#11 implementation of the
  key-service boundary exists in the repository and is round-trip
  tested against SoftHSMv2, but is not wired into the demonstration
  (see §7.3).
- The advisor's recommendations are bounded by the evidence in the
  Integrity Graph. Where evidence is inadequate, the specified
  behaviour is abstention (§4.2), and an abstaining advisor is
  operating correctly.

## 9. Reconciliation record

The source document was reconciled against Demo's governing
directions before adoption, per the standing reconciliation rule.
Conflicts found, with both texts and the governing resolution:

| # | Source document | Governing direction | Resolution |
|---|---|---|---|
| R-1 | Component names as written in the source: "SolomonAI", "EdenBabel", "OuroborOS", "Phoenix Kernel", "Recursive Constitution Engine", and the ten named PCA roles (Apothecary, Apotheosis, Logos, Kanon, Atlas, Strategic Shadow, Pantheon, Parthenon, and others) | The rename register governs public surfaces (2026-12-17/25): SolomonAI → Aletheia AI; EdenBabel → Concordance; OuroborOS → Learning Loop; Phoenix Kernel → Governed Execution; Recursive Constitution Engine → Constitution Engine; PCA is six typed advisory roles (RFC-073) | Register names used throughout this specification. The source's names remain in the source only. Deliberation is specified as the RFC-073 typed advisory roles (CR-021), not the source's ten named roles. |
| R-2 | "Brain may improve; Proof Spine must authorize." | Adopted principle (E-1, settled): "Intelligence may recommend. Human authority must authorize. Proof must survive." The source line remains only as the README Architecture explanation | The adopted principle governs this specification (§1). The source line is not used. |
| R-3 | Portfolio and capital material: AOPA as a portfolio programme, "verifiable capital allocation", Portfolio Intelligence as a commercial application, comparison against Hyperliquid's trading infrastructure | Standing exclusions: no token/DEX mechanics; AOPA reinstated 2026-12-24 as research only — no live client capital, no superiority claims without demonstrated research value | None of the portfolio-execution material is adopted. AOPA appears only as a research-layer programme under its guardrails (§4.4). The Hyperliquid material is adopted as architectural discipline only, which is also the source's own stated limit ("Do not replicate Hyperliquid's blockchain"). |
| R-4 | The Organizational Integrity Index as a quantitative index of institutions | Dec 24 guardrails for OII; the standing rule that AODA scores interventions only, never people or organizations (CR-030) | OII is specified only in the research layer, under the guardrails (§4.4), and is not in the advisor's operating path. No function in this specification computes a per-person score. |
| R-5 | "Key management: Existing PKCS#11 infrastructure", stated as present infrastructure | Claims discipline (EX-2 register governs what may be stated as fact) | PKCS#11 is stated as the design's production key-management infrastructure. The demonstration's software key service is identified as the demonstration's implementation, and PKCS#11 is not claimed live in the demonstration (§7.3). |
| R-6 | Present-tense capability language in the source's prompts and success definitions (components described as operating, deployments as enabled) | Claims discipline: the EX-2 register states what is Deployed, Implemented, Internally tested, or Proposed; a design document states designed/specified | This specification states register states with citations (CR-037, CR-038, CR-021, CR-030, CR-009, CR-010) and specifies the rest. No capability is asserted as deployed or live beyond the register. |
| R-7 | The source's milestone sequence (Milestones 00–19) as the build order | The implementation checklist's §A3 Mozilla-impact tiers govern build order through the review window; Demo's six window priorities govern, including no architectural expansion beyond the approved queue | The source's sequence is not adopted as an order. This specification is filed with the EX-6 architecture family and built under the carte-blanche pass's order (see the checklist entry cross-referenced in the run record). TLA+ remains Tier 6 (§7.4). |
| R-8 | Aletheia Runtime and sandboxed third-party extensions as part of the integrated build | Window priority 6: no architectural expansion beyond the approved queue during the review window; the Runtime SDK sits in Tier 6 | The Runtime is out of scope for this specification. Nothing here specifies an extension surface. |
| R-9 | Computational Organizational Psychology presented as the platform's headline framing | Layered framing (2026-12-24): the LOI framing headlines; COP is the method layer underneath, never co-headline | COP is referenced as the method layer (§4, §8) and nowhere as the headline framing of the advisor or the platform. |

Items in the source found **consistent** with the governing
directions and adopted without conflict: the Part IV technology
stack (identical to the governing table in §3); the Integrity Graph
on PostgreSQL initially, with no separate graph database absent
demonstrated need; interpretable mathematical baselines before
advanced machine learning; AODA's mandatory-constraint filtering,
Pareto comparison, sensitivity analysis, uncertainty reporting, and
abstention; the prohibition on representing experimental
psychological models as scientifically validated; and the rule that
no score or optimization result overrides a mandatory legal
obligation.

---

*Filed with the EX-6 architecture document set. Implementation is
tracked in the implementation checklist entry "Advisor
implementation specification and build (ADVISOR_DESIGN)" and in the
run record for this integration
(`~/workspace/work/advisor-design-2026-12-26/RUN-RECORD.md`).*
