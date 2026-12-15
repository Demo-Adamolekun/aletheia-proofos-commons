# Aletheia ProofOS Commons

**Decisions that carry their own proof — checkable by anyone, long after the fact.** An AI model or a template can recommend. Only a recorded human approval can authorize. Every decision is sealed into a signed evidence package that the person affected, a funder or a court can check offline, without trusting our servers.

Open source under the [Mozilla Public License 2.0](LICENSE) (MPL-2.0) · **v22.0.1** · built by the [Santa Barbara Legal Clinic](https://santa-barbara-legal-clinic.replit.app/)

> [!WARNING]
> **Early development build.** Use invented data only, never real client records. Automated checks pass, but no outside security, accessibility or cryptography review has been completed, and no organization uses it in production yet. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## In plain language

**Who this is for.** Regulated institutions of every kind — legal aid and public interest organisations, law firms, corporate legal departments, government agencies, court-connected programs, university clinics, healthcare and benefits administrators, and nonprofits — whose consequential decisions may later have to be proven: who approved this, on what evidence, under which policy.

**The live demo.** The AgentCounselor Console, the working web console built on this code, runs live at <https://aletheia-proofos-commons.replit.app>. Sign in as `caseworker@demo.invalid` with the shared public demo password `ProofOSDemo2026` and work the fictional matters end to end: advice, human approval, the release gate, export, and independent verification. The public demo always runs the deterministic template advisor, not an AI model.

**Its limits.** This is a development-stage build, not a finished product, and it is not production-ready. The demo runs on synthetic data only — every person, organisation and document in it is invented — and no real client data should ever be put into it. It is a reference implementation for study and pilot evaluation; it is not legal advice.

## How this was built

Aletheia ProofOS Commons is built by Santa Barbara Legal Clinic, under the direction of its founder, Ademola (Demo) Adamolekun. He set the specifications — the design documents (the RFCs): 110 specifications in the full design, 67 of them published in this repository today — and the acceptance tests that define what correct behaviour is — reviewed the work as it landed, and made the merge decisions. Much of the implementation code was written with AI coding assistance, working to those specifications and tests; where the code and the specifications disagreed, the specifications and tests governed. The public demo is the Clinic's own pilot instance — the Clinic is the first user of its own software — and the demo video shows the Clinic's AgentCounselor Console.

## Try it in two minutes

**In your browser, no sign-in:** the [verification lab](https://aletheia-proofos-commons.replit.app/#/lab) checks a sample package, lets you tamper with a copy, and shows which checks fail. Nothing is uploaded.

**The full console:** the [live demo](https://aletheia-proofos-commons.replit.app) runs the development build on synthetic data only. Sign in as `caseworker@demo.invalid` with the shared public demo password `ProofOSDemo2026`.

**Watch the walkthrough:** the [demo video](https://github.com/Demo-Adamolekun/aletheia-proofos-commons/releases/download/v22.0.1/demo-final-2026-11-29.mp4) (3 minutes 47 seconds) shows the console working a matter end to end. **The annual report:** the [Public Benefit Report 2026](docs/PUBLIC_BENEFIT_REPORT_2026.md) states the benefit metrics the project set out to measure, each at its measured status.

**On your own machine:** you need Node.js 22+ and Python 3.11+. The verifiers need nothing installed and no network.

```sh
git clone https://github.com/Demo-Adamolekun/aletheia-proofos-commons.git
cd aletheia-proofos-commons

# 1. Verify a sample evidence package with the JavaScript verifier
node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json
# exit 0; valid=true

# 2. Verify it again with the independent Python verifier
python3 -I verifier/python/aletheia_verify.py tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json
# exit 0; valid=true; identical claims

# 3. Change one signed fact in a copy, then verify the copy: it must fail
python3 examples/licensing-decision/tamper-evidence.py \
  tests/fixtures/tsa/v2-package-cms.json /tmp/tampered.json
node verifier/aletheia-verify.mjs /tmp/tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json
# exit 1; valid=false
```

Both verifiers exit with `0` when a package is valid and `1` when it is not. Add `--json` for machine-readable output. The sample package and everything in it are synthetic. The full walkthrough, with the results recorded when it was run, is in [docs/VERIFICATION_DEMO.md](docs/VERIFICATION_DEMO.md).

## How it works

Every release follows the same path, from the moment a matter is opened to the moment anyone can check what happened:

```mermaid
flowchart TD
    OPEN["A matter is opened<br/>a client's request is taken in;<br/>who they are, what they need<br/>and their consent are recorded"] --> RULES["The rules are already set<br/>decided in advance: how many<br/>reviewers must approve, what<br/>gets checked, who may<br/>receive what"]
    RULES --> EVID["The evidence is recorded<br/>the documents the decision<br/>rests on, added before<br/>anything is drafted"]
    EVID --> ADV["The Aletheia AI<br/>advisor suggests<br/>it can suggest;<br/>it can never approve"]
    ADV --> SEND["Something is prepared<br/>to send out<br/>a letter to the client, records<br/>to a third party, a filing to<br/>an agency — once sent, it<br/>cannot be taken back"]
    SEND --> DRAFT["Draft<br/>the caseworker writes it,<br/>often starting from the<br/>advisor's suggestion"]
    DRAFT --> EP["Waiting for<br/>its evidence"]
    EP --> EV["Waiting<br/>for review"]
    EV --> GATE["The release check<br/>(the Proof Spine): enough<br/>reviewers approved this exact<br/>version, none of them wrote it,<br/>consent is on record, private<br/>details are checked, and the<br/>rules allow this kind<br/>of sending"]
    GATE -- approved --> AUTH["Approved<br/>to send"]
    GATE -- refused --> DEN["Refused, with the<br/>reason named<br/>final for this version"]
    AUTH --> EXG["Sending"]
    EXG --> EXD["Sent"]
    EXD --> REL["Delivered, with<br/>a signed receipt"]
    REL --> VER["Checked and<br/>confirmed"]
    EV -.-> REV["Withdrawn"]
    AUTH -.-> REV
    EXG -.-> FAI["Sending failed<br/>recorded, never<br/>quietly retried"]
    REL --> PKG["The evidence package<br/>a signed bundle of the whole<br/>record; it carries the current<br/>list of revoked keys, so anything<br/>signed with a since-revoked<br/>key fails its check"]
    REC["Five signed records<br/>inside every package<br/>the decision record, the delivery<br/>receipt, the replay record, the<br/>ledger record, the contents list"] -.-> PKG
    PKG --> VJS["Independent checker<br/>JavaScript, offline"]
    PKG --> VPY["Independent checker<br/>Python, offline — the two<br/>must agree exactly"]
    VJS --> ANY["Anyone can check it<br/>offline — no server,<br/>no account, no<br/>private key"]
    VPY --> ANY
```

In the public demo, a built-in template advisor plays the advisor's role, under the same rule: it suggests, and only the release check can approve.

The diagram shows the implemented 11-state authorization state machine (`src/server/proofspine/authorization.ts`): the happy path runs draft → evidence_pending → evaluation_pending → authorized → executing → executed → released → verified, with denied, failed, revoked, and verified as terminal states and no edge from any unauthorized state to executing or beyond. The five signed Proof Spine records — **ReleaseGateEvaluation, ExportReceipt, ReplayVerification, MatterLedgerRecord, and VerificationManifest** — are described in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); supporting records (approvals, consents, revocations, redaction reviews) are canonical JSON bound into the signed records by hash. The gate itself is specified in [`docs/AUTHORIZATION.md`](docs/AUTHORIZATION.md). The data model (41 tables, PostgreSQL 16 as the system of record) is in [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md).

## Aletheia ProofOS

Aletheia ProofOS is an organizational intelligence operating system built around Computational Organizational Psychology.

The vision of Aletheia is to establish computational infrastructure for organizational decision making, compliance and capital allocation.

Aletheia combines specialized organizational algorithms, computational deliberation and independently verifiable execution within a unified architecture.

### Architecture

Aletheia is designed around three foundational layers:

Aletheia Core: The computational engine for organizational intelligence, compliance analysis, institutional risk and decision optimization.

Proof Spine: The authorization and verification infrastructure that binds institutional actions to human authority, applicable policies and supporting evidence.

Aletheia Runtime: The proposed programmable environment for building applications on Aletheia infrastructure.

### Aletheia Core

Aletheia Core integrates specialized computational components for modeling organizational behavior and evaluating institutional decisions.

| Component | Function |
| --- | --- |
| Parliamentary Cognitive Architecture | Computational deliberation |
| Integrity Graph | Organizational state |
| Resolution Book | Intervention optimization |
| Recursive Constitution Engine | Institutional governance |
| Phoenix Kernel | Governed execution |
| EdenBabel | Evidence and provenance |
| OuroborOS | Organizational learning |

### Algorithms

Aletheia's algorithmic architecture applies organizational psychology and mathematical optimization to institutional behavior.

AODA: Aletheia Organizational Decision Algorithm.

AOCA: Aletheia Organizational Compliance Algorithm.

AOPA: Aletheia Organizational Portfolio Algorithm.

OII: Organizational Integrity Index.

These algorithms are being developed to evaluate organizational risks, optimize institutional interventions and incorporate organizational intelligence into capital allocation.

### Proof Spine

The Proof Spine separates computational intelligence from execution authority.

Every consequential action within a governed workflow must satisfy applicable authorization requirements before execution.

Proof artifacts can be independently evaluated through Node and Python verifiers.

Brain may improve; Proof Spine must authorize.

### Applications

Compliance: Computational organizational psychology applied to regulatory compliance, institutional risk and corrective interventions.

Portfolio Management: Organizational intelligence combined with quantitative finance to support investment research, risk assessment and portfolio optimization.

Governance: Computational infrastructure for institutional accountability, decision quality and organizational effectiveness.

AgentCounselor: The institutional application layer of Aletheia ProofOS.

### Ecosystem

Aletheia Runtime is intended to enable developers to build institutional applications using shared organizational intelligence, authorization and verification infrastructure.

Aletheia ProofOS Commons provides the open source foundation for this ecosystem.

### Development

Aletheia is under active research and development. The Proof Spine provides the existing verification foundation, while additional computational components and scientific methodologies remain under development.

The current platform is intended for synthetic evaluation only.

### Resources

[Documentation](https://demo-adamolekun.github.io/aletheia-proofos-commons/)

[GitHub](https://github.com/Demo-Adamolekun/aletheia-proofos-commons)

[Demo](https://aletheia-proofos-commons.replit.app)

### License

Mozilla Public License 2.0.

### Origin

Founded by Ademola Adamolekun through the Santa Barbara Legal Clinic.

Aletheia ProofOS

Computational infrastructure for organizational intelligence.

## The full design — everything Aletheia ProofOS is designed to do

The feature showcase further down describes what runs today. This section presents the whole design that showcase is part of: **110 specifications** — Requests for Comments (RFCs) — that together describe a complete system for decisions an institution must later be able to prove: who decided, on what evidence, under which rules, and what the system refused along the way. The objective is the sentence at the top of this page, carried through the whole institution: every consequential decision can carry its own proof, checkable by anyone, offline, long after the fact, without trusting the system that made it.

The specifications are organised in **five families**, mapped in Annex A, the Family/RFC Linkage Map ([`docs/design-lineage/`](docs/design-lineage/)), which the console's Design Lineage view serves as a living map. Around the families sit the evidence core — the release gate, the ledger, the evidence packages and the two verifiers — and the platform substrate: identity, tenancy, retention, and the machinery an institution runs on.

**How to read the statuses.** Every specification below carries the status the code supports today, checked against the code itself:

- **Running** — implemented and reachable in the running system: the console, a server route, the command line, or a verifier.
- **Built — wiring in progress** — implemented and tested as a library; wiring it into the server and console is the remaining build step.
- **In flight** — built in an open pull request, on its way to the main branch.
- **Design specification** — a complete written specification; its build is on the programme and has not started.

At this writing: **26 running, 2 built with wiring in progress, 11 in flight, 71 design specifications.** The build programme works through the rest in a published order — the merge queue and the specification series first, then the remaining batches — and a status moves only when the code does. The published specification texts are indexed on the [specifications page](https://demo-adamolekun.github.io/aletheia-proofos-commons/rfcs.html).

### The five families

| Family | What it is for | Where it stands |
| --- | --- | --- |
| Clause Integrity Graph | Every clause of the governing texts as a node in a graph, so a change to one clause shows everything it touches before anyone commits to it | In flight: the graph and its source anchors are built in an open pull request, with change-impact simulation behind it; contradiction records already run |
| Constitutional Deliberation Engine | The institution's own rules change only by a governed lifecycle — proposal, review, human commitment with dissent recorded, verification, human ratification — never by a quiet edit, and never by software | Running in part: the rule template registry runs today; the amendment ledger's server wiring is in flight; the deliberation line is in the merge queue and the next batch |
| Lineage Packets | Every decision sealed into a signed evidence package that carries its own proof, checkable offline by two independent verifiers | Running: the shipped baseline — ledger, gate, export, replay, transparency log, both verifiers; the packet as a single bound object is a design specification in the batch behind the merge queue |
| Privacy-Preserving Learning Signals | An institution learns across its matters as aggregate patterns only — a minimum group size below which nothing is computed, no raw matter content, nothing that can single out a person | Running in its bounded form: learning signals run in the console today; three carrier specifications are design specifications in their bounded forms |
| Matter Risk Mode Controller | A matter that is going wrong enters a recorded heightened-scrutiny state: advisory work held, entry and exit by named humans with reasons, the full history on the record | Running: the mode runs today; policy-driven entry and the mode's consultation by the gate are recorded completions in a later batch |

### The complete specification inventory

#### RFC-001–062 — the Annex A corpus

| RFC | Design | Status |
| --- | --- | --- |
| RFC-001 | ResolutionPath Ledger | Running |
| RFC-002 | Release Mint Guard — the fail-closed gate | Running |
| RFC-003 | Dual-Verifier Divergence Gate | Design specification |
| RFC-004 | Stage-Scoped Agents | Design specification |
| RFC-005 | Forecast-vs-Realized Matrix | Design specification |
| RFC-006 | Risk Flag Half-Life (lifecycle-states form) | Design specification |
| RFC-007 | Contradiction Propagation — records and gate block | Running |
| RFC-008 | Integrity Score Snapshot (score-free form) | Design specification |
| RFC-009 | Pre-Analysis Plan Registry | Design specification |
| RFC-010 | Proof Pack Export Profile | Running |
| RFC-011 | Model & Prompt Provenance | Running |
| RFC-012 | Advisory Council Protocol | Design specification |
| RFC-013 | Counterfactual Replay | Running |
| RFC-014 | Integrity Graph Schema | In flight |
| RFC-015 | Determinism Boundary & Model/Tool Policy | Design specification |
| RFC-016 | Pre-Execution Shadow Review | Running |
| RFC-017 | Legal Draft Profile | Design specification |
| RFC-018 | Replayable Read Models & Verify-Before-Dependence | Running |
| RFC-019 | Pilot Deployment & Phase-Gate Protocol | Running |
| RFC-020 | Telemetry Ingestion (ingestion only) | Design specification |
| RFC-021 | Bounded Autonomy & Escalation Ladder | Design specification |
| RFC-022 | Cross-Institution Federation (evidence moves, scores never) | Design specification |
| RFC-023 | Kernel Loop State Machine & Event Contract | Design specification |
| RFC-024 | Behavioral Health Profile: Safety Boundaries | Design specification |
| RFC-025 | External Verification Interface (evidence-sharing form) | Design specification |
| RFC-026 | Measurement Validity & Claims Register | Design specification |
| RFC-027 | Canonical Event Unit Schema & Confidence Bands | Design specification |
| RFC-028 | Constitution Amendment Lifecycle | In flight |
| RFC-029 | Reference Scenarios & Conformance Walkthroughs | Design specification |
| RFC-030 | Graph-Level Aggregation (under the learning-signals discipline) | Design specification |
| RFC-031 | Abstraction Maturity Levels & Promotion Gates | Design specification |
| RFC-032 | ProofOS Binder: Working Packet & Completeness State | Design specification |
| RFC-033 | Consent Scope Records & Revocation | Running |
| RFC-034 | Witness Attestations | In flight |
| RFC-035 | Correction by Supersession | Built — wiring in progress |
| RFC-036 | External Proof Availability & Revocation Listings | In flight |
| RFC-037 | Regulatory Mapping & Citation Bundles | Design specification |
| RFC-038 | Workflow Definitions & Compiled Requirement Binding | Design specification |
| RFC-039 | Supervision Record | Design specification |
| RFC-040 | Supervision Quality Verdict | Design specification |
| RFC-041 | Proof Readiness — a checklist of states and counts | Running |
| RFC-042 | Rubber-Stamp Risk Signals & Added Friction | Design specification |
| RFC-043 | Reviewer Burden Control (process counts, never per-person) | Design specification |
| RFC-044 | Release Quality Verdict & Quality Extension | Design specification |
| RFC-045 | Supervision Quality Replay & Attestation | Design specification |
| RFC-046 | Institutional Learning Signals & Aggregate Benchmarks | Running |
| RFC-047 | Advisory Workspace Routing & Focus Snapshots | Design specification |
| RFC-048 | Proof Formation Signals & Phase Derivation | Design specification |
| RFC-049 | Workflow Pressure Field & Flow Checks (descriptive form) | Design specification |
| RFC-050 | Advisory Simulation Quality Governance | Design specification |
| RFC-051 | Advisory Synthesis Posture | Design specification |
| RFC-052 | Source Lineage Anchors | In flight |
| RFC-053 | Claim Burden of Support | Design specification |
| RFC-054 | Release Capabilities: Single-Use Authority Credentials | Design specification |
| RFC-055 | Clause Change Impact Simulation & Commit Gate | In flight |
| RFC-056 | Matter Risk Mode | Running |
| RFC-057 | Governed Institutional Memory Deltas | Built — wiring in progress |
| RFC-058 | Manual Path & Degraded-Mode Operation | Running |
| RFC-059 | Delivery, Custody & Dispute Records | Design specification |
| RFC-060 | Retention, Legal Hold & Deletion Governance | Running |
| RFC-061 | Advisory Memory Pages, Resolvers & Retrieval Snapshots | Design specification |
| RFC-062 | Rule Template System | Running |

#### RFC-063–075 — the second series

| RFC | Design | Status |
| --- | --- | --- |
| RFC-063 | Source Manifest and Code-Bound Evidence | Running |
| RFC-064 | Deliberation Trace | In flight |
| RFC-065 | Operational Readiness Mirror | In flight |
| RFC-066 | Correlation Identifiers Across the Custody Chain | In flight |
| RFC-067 | Retrieval Snapshot: The Recorded Inputs of an Advisory Run | Running |
| RFC-068 | Smallest Lawful Test: Candidate Paths in Advisory Output | In flight |
| RFC-069 | Verifier Finding Lifecycle | Running |
| RFC-070 | Redline Turn Objects | Design specification |
| RFC-071 | Selective Disclosure for Evidence Packages | Running |
| RFC-072 | Advisor Output Grounding Check | In flight |
| RFC-073 | Typed Advisory Roles | Design specification |
| RFC-074 | Lineage Packets as a Single Bound Object | Design specification |
| RFC-075 | Legal Analysis Structure | Running |

#### RFC-076–110 — the abstraction tranche

These 35 specifications extend the corpus across the full life of a matter — evidence gaps, review bundles, workflow recipes, governance changes, proof obligations, control libraries, closure and delivery records. Their registration as specifications in this repository is in flight; five are already built and running (RFC-076, RFC-077, RFC-079, RFC-080, RFC-098).

| RFC | Design | Status |
| --- | --- | --- |
| RFC-076 | External Reviewer Access Grants with Receipted Access | Running |
| RFC-077 | Minimum Sufficient Action Proposals | Running |
| RFC-078 | Contradiction Records: Lifecycle, Acceptance, and Release Blocking | Design specification |
| RFC-079 | Release Preflight | Running |
| RFC-080 | Refused Action Records | Running |
| RFC-081 | Evidence Gap Records and Collection Actions | Design specification |
| RFC-082 | Release Review Bundles as the Object of Human Approval | Design specification |
| RFC-083 | Matter Workflow Recipes | Design specification |
| RFC-084 | Recipient-Bound Release Profiles and Channels | Design specification |
| RFC-085 | External Custody Bindings for Hash-Only Artifacts | Design specification |
| RFC-086 | Source-Tethered Draft Spans | Design specification |
| RFC-087 | Claim Strength Calibration Checks | Design specification |
| RFC-088 | Snapshot Staleness Assessment and Materiality Classes | Design specification |
| RFC-089 | Governance Change Records with Human Ratification | Design specification |
| RFC-090 | Advisory Run Provenance, Context Assembly, and Input Screening | Design specification |
| RFC-091 | Governed Release Overrides with Non-Overridable Checks | Design specification |
| RFC-092 | Policy Evaluation Records as Uniform Decision Explanations | Design specification |
| RFC-093 | Approval Quorums and Sequenced Approval Workflows | Design specification |
| RFC-094 | Snapshot Change Assessments in States and Counts | Design specification |
| RFC-095 | Recommended Next Proof Actions with Stated Rationale | Design specification |
| RFC-096 | Outstanding Proof Obligations Register | Design specification |
| RFC-097 | Advisory Model Substitution Comparisons | Design specification |
| RFC-098 | Control Libraries and Evidence Coverage Mapping | Running |
| RFC-099 | Schema Migration Receipts and Replay Compatibility Classes | Design specification |
| RFC-100 | Proof Degradation Signals and Maintenance Tasks | Design specification |
| RFC-101 | Disclosure Scope Receipts for External Sharing | Design specification |
| RFC-102 | Matter Closure Records | Design specification |
| RFC-103 | Delivery Confirmation Records | Design specification |
| RFC-104 | Procedural Routes and Deadline Risk Records | Design specification |
| RFC-105 | Counterparty Response and Governed Non-Response Records | Design specification |
| RFC-106 | Proof Chain Explorer | Design specification |
| RFC-107 | Processing Pass Records as Explanation Projections | Design specification |
| RFC-108 | Audience Profiles and Disclosure Review Signals | Design specification |
| RFC-109 | Emergency Release Protocols (disabled by default; Enterprise configuration only) | Design specification |
| RFC-110 | Review Sufficiency Attestations | Design specification |

### Annexes, and the boundaries the design draws for itself

**Annex A** (the linkage map above) records which specifications carry each family, the hub designs the rest of the series leans on — the claims register (RFC-026), the gate (RFC-002), the determinism boundary (RFC-015), the graph schema (RFC-014), provenance (RFC-011), stage-scoped agents (RFC-004), the pre-analysis plan registry (RFC-009), the forecast matrix (RFC-005), learning signals (RFC-046) and the read models (RFC-018) — and the full cross-reference table between specifications. **Appendix C** holds the adversarial acceptance tests the mechanisms are held to; they run in the automated pipeline.

Two platform capabilities sit outside the specification series: the AgentCounselor mobile app — built in this repository with on-device verification; there is no installable build or store release yet — and guided console tours, a design specification. Four further capabilities are recorded build items, named here so their status is plain: multi-factor authentication as a check inside the gate itself, transparency-log consistency proofs carried inside exported packages, approvals bound to WebAuthn assertions, and RFC 4998 evidence-record renewal.

The design also states what it will not do, and the code holds those lines today: no computed scores of people or of matters — readiness, burden and risk are recorded as states, counts and named human judgements; no token, mint or exchange mechanics; no typing or diagnosis of persons; learning only as aggregate patterns under a minimum cohort; and emergency release protocols that exist in the design disabled by default, for provisioned Enterprise deployments only, and never in the public demo.

## What's open, what's not

The name **AgentCounselor** is used for two related things, and the Clinic's commercial edition stands alongside them:

| Name | What it is | Open or closed |
| --- | --- | --- |
| AgentCounselor Console | The web console in the public demo | Open — built from this repository, MPL-2.0 |
| AgentCounselor mobile app | The companion app in this repository's `mobile/` tree, for verifying evidence packages on-device | Open — in this repository, MPL-2.0; in development: the app shell and on-device verification are built, and there is no installable build or store release yet |
| Aletheia ProofOS Enterprise | The Clinic's commercial edition — institution-provisioned deployments with tailored content and support, built on proprietary ChessmanOS technology; the same feature set as the Commons console | Closed — not in this repository |

**Open, and staying open.** This repository is the open layer. The reference implementation and all <!-- rfc-count -->67<!-- /rfc-count --> Requests for Comments (RFCs) are public under the Mozilla Public License 2.0 (MPL-2.0): anyone may use, study, change and share them under the license's terms. The AgentCounselor Console in the public demo is built from this open code.

**Proprietary, by design.** Alongside the Commons, Santa Barbara Legal Clinic is developing a commercial edition, **Aletheia ProofOS Enterprise**, on proprietary technology called ChessmanOS. Enterprise is the institution-provisioned form of this work — a deployment provisioned for one institution, with tailored content and support, and the same feature set as the Commons console. That work is not part of this repository and is not open source; it continues privately, alongside the public RFC process.

**How the boundary works.** New designs are drafted privately first and published selectively. Invention disclosures for the proprietary work are kept in a dated internal register. We publish what should become a shared standard and keep product-specific work private. Revenue from the commercial product is meant to sustain the open work beyond grant funding.

Nothing in this repository requires the commercial product.

## Run the full stack

To run the server, database and web console locally, follow [START_HERE.md](START_HERE.md). You need Node.js 22.13+, PostgreSQL 16 and Python 3.11+. The key service is covered in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), section 4.

Checks for contributors:

```sh
npm ci --no-audit --no-fund   # frozen lockfile; never commit a lockfile change you did not execute
npm run validate              # lint + typecheck + build + full suite + Python verifier + security tests
npm run test:python           # independent Python verifier, standard library only
```

## The problem

Consequential decisions are usually recorded in the same system that made them — a database row, a log line, an email thread. That record is only as trustworthy as the system and the people running it. When the decision is challenged, the organisation can show *a* record, but it cannot show that the record is complete, that the approval was real, or that the evidence behind it has not changed since.

Aletheia ProofOS Commons separates the decision from the proof of the decision:

- **Approval is explicit and gated.** A release happens only when the gate finds the required approvals, the required evidence, and the applicable policy — all as database records, inside a single serializable transaction.
- **Advice cannot authorize.** An advisor — a template, or an AI model — may recommend. It cannot approve, authorize, or release anything. The governing principle is: **the advisor may improve; the Proof Spine must authorize.**
- **Reasoning is laid out, not hidden (RFC-075).** Each matter may carry a Legal Analysis Record: its issues, claims and elements, every element labelled as a fact, assumption, inference or disputed proposition, with its support state set by rule from its recorded source links — an element with no links reads as unsupported, however it was described. Counterarguments with no response are shown as unanswered, and adviser-contributed elements count for nothing until a named human reviewer adopts them. The record is advisory work product: it is never a gate input, never part of an evidence package, and never shown to a verifier, and a completeness check (`aletheia analysis check --matter <id>`) reports in words what is present, absent and unanswered — never as a percentage or grade.
- **Evidence is portable.** A release produces a signed evidence package that can be checked offline, by two independent verifiers, with no server, database, or network — and no private key.
- **Tampering is detectable.** Change one field in a signed package and both verifiers reject it. Revoking a key invalidates everything it ever signed.

## Feature showcase — what is running today

Everything in this section runs in the software on the main branch today; none of it is a roadmap item or a design document. The last entry is the exception: it describes how the pilot program measures results. Each entry says what the feature does and why it matters. New features are added here, in this format, as they are merged. In the full design inventory above, everything in this section carries the status Running.

### Proof and verification

**The Proof Spine: every consequential step is a signed record.** Most systems record a decision as a database row. Aletheia ProofOS issues a set of records for every matter: the ledger record, the gate's evaluation, the approval of the exact version released, the consent the release rests on, the redaction review, the verification manifest and the export receipt. The ledger record, the gate's evaluation, the verification manifest and the export receipt are signed; the approvals, consents and redaction reviews are hash-sealed records, bound into the signed records by hash. Each record is canonical and bound to the others by hash. Months later, "who approved this, on what evidence, under which policy?" is answered by records anyone can check one by one, each standing on its own evidence.

**A fail-closed human gate.** People approve; a fixed rule decides whether their approvals are enough. The gate checks that the policy is active and intact, that a rule permits this kind of action, that the matter is open, and that the action has not changed since approval or already run. It also checks that enough different people approved this exact version, none of them its proposer, and that consent and redaction review are in order. Any failure, including an internal error, returns DENY with the failed check named. The same inputs always produce the same decision.

**Signing keys the application cannot hold.** In production, the application refuses to start with a file signing key. Signing goes through a separate key service using PKCS#11, the standard interface to hardware security modules, so the application process never holds a private key; its own file keystore can only verify. Revoking a key invalidates everything it signed. So far the key service has run against SoftHSM2, a software token, not a hardware module. The console's admin view shows which signing backend the running instance is actually using, and its active key — the reported fact, not a configuration intention.

**A transparency log with signed tree heads.** Each exported package's manifest is appended to a Merkle transparency log, and each append produces a signed tree head. Both verifiers check that the manifest is in the log, and — when a consistency proof accompanies the tree heads — that the log has only grown. The project keeps a separate [checkpoints repository](https://github.com/Demo-Adamolekun/aletheia-proofos-checkpoints) for publishing the log's signed checkpoints; independent witness co-signing is the design goal, and witnesses are being recruited — no witness has co-signed a checkpoint yet. The log itself is a development-scale store: a single file on the server, not a production log service.

**Replay: decisions can be re-run, not just re-read.** Every gate decision is stored with the exact inputs it saw. The server and both verifiers can re-run the same decision function on those inputs, so a recorded decision that the rule would not reproduce is caught.

**Post-release learning: corrections and lessons that never rewrite history.** Matters do not stop mattering when they are released — new evidence arrives, mistakes are found, decisions are disputed. Nothing already issued is ever edited. Across matters, the system can surface recurring patterns — the same kind of correction landing in the same place, the same missing document — as learning signals counted over matters only, under a minimum group size below which nothing is computed at all, so a pattern can never become a way to single out a person (RFC-046). The correction machinery itself is implemented and tested in the core library: a finished record is corrected only by a new record that openly replaces it, stating what was wrong, who corrected it, and why, while the original stays exactly as issued and still verifies (Requests for Comments (RFCs) 035, Correction by Supersession); and when a lesson should change a template or checklist, that change is itself a governed, reversible record — proposed on cited evidence, approved by a different person, deployed for new matters while matters already under way keep the version they started with, and rolled back on the record if it does not work (RFC-057). Wiring those two record mechanisms into the running server is the recorded next build step. Learning advises and proposes; it never changes a release decision, a finished record, or another matter by itself.

**Reviewer access that leaves its own record.** When an outside reviewer is invited to examine an institution's matters — the pilot programme runs on exactly this — the invitation itself is a governed record. A named reviewer receives a grant that names the matters in scope, the widest class of material it covers (metadata only, a redacted bundle, or specific artifacts), and an expiry; a grant without an expiry, or covering every matter, cannot be issued at all. Every time the grant is used, the use is recorded: allowed access leaves a receipt, and refused access — after expiry, after revocation, outside the named matters, wider than the granted class, or by anyone other than the named reviewer — leaves a refusal record saying what was attempted and why it was refused. The grant is read-only by construction: it can never approve anything, stand in for consent, or satisfy the gate. Administrators issue and revoke grants from the console's Reviewer grants page, which also shows every receipt and refusal record (RFC-076).

**Evidence packages that prove inclusion without exposing content.** Each package carries a signed manifest listing the hash of every record it contains, so any single record can be proven to belong to the package by matching its hash against the manifest. Redacted material can be represented by a salted commitment: a hash that commits to the content without revealing it, which the verifiers check whenever a package carries one. A hashes-only export carries no document bodies at all.

**RFC 3161 timestamps.** Evidence packages can carry RFC 3161 time-stamp tokens, which the verifiers check against timestamp-authority roots you pin. So far only a local test timestamp authority has issued them; no production timestamp token has been fetched, and the running server does not yet request one — packages it exports today carry no token.

**Two independent verifiers that must agree.** A package can be checked offline by two verifiers written separately, one in JavaScript and one in Python (standard library only), which must agree exactly on what passes and what fails. Neither needs the server, the database or a private key. You choose which keys to trust, and a fail-closed mode turns any gap in the evidence into a failure.

**Verification that says exactly what it established.** Alongside the pass/fail verdict, both verifiers report five separate claims about a package: integrity (the records are authentic and unaltered), authorization (the release was approved as the rules require, by someone other than its proposer), execution correspondence (what was sent is what was authorized), and policy replay (the recorded decisions reproduce from their recorded inputs). The fifth claim — whether the released document's contents are actually correct — is always reported as not established: verification proves a release was authorized and carried out as recorded, and says plainly that it does not judge the document itself. When a check cannot be completed — the trusted keys were not supplied, or a package withholds document bodies — the affected claim reports "indeterminate" with the reason, rather than passing or failing on a guess. Both verifiers produce identical claim reports for the same package.

**The Proof Spine process as standalone code: a reference implementation.** The "How it works" process above also lives in this repository as a small, self-contained implementation at [`reference/proofspine/`](reference/proofspine/): the same 11-state authorization machine, a fail-closed release gate, signed evidence packages and two independent offline verifiers, with no runtime dependencies and its own test suite holding the two verifiers to exact agreement. It is a conformance reference — a second, minimal expression of the process that implementers can read, run and check their own work against. It is a supplement, not the production spine: it deliberately leaves out storage, key custody, timestamps, the transparency log and identity, all of which the shipped system in this repository provides.

### Supervised AI — the advisory layer

**Selective disclosure: prove one entry without handing over the package.** Proving a single record to a regulator, a court, or a partner used to mean disclosing the entire evidence package — every record in it — or proving nothing. A holder can now generate a reveal for one entry: the entry itself, its binding to the package’s signed manifest, and the manifest’s inclusion proof in the signed transparency log, all checkable offline by both independent verifiers, which must agree exactly. A redacted item can be revealed the same way, its original content checked against the salted commitment recorded in the package, using that item’s salt only — a reveal carrying any other entry’s salt is rejected as malformed before any checking begins. A reveal releases nothing and changes no record’s standing: it proves that this entry was in that sealed package, and nothing more.

**Every release names the exact code that produced it (Source Manifest).** The project keeps one list of every source file in the shipped code — the server, the core libraries, the web console, the verifiers, the migrations, the scripts and the tests — with the fingerprint (a SHA-256 hash) of its exact contents, and the test suite re-checks that list on every run, so the source that was reviewed is provably the source that was built. Every evidence package carries the fingerprint of that list, so when a defect is found in a past version, "which of our releases did that version touch?" is a lookup, not a reconstruction from deployment memory — and anyone checking a package years later can recompute the list's fingerprint from the list itself and match it against the package. The list decides nothing and approves nothing: it is a record of what the software *was*, kept to the same standard as the records of what the software *did*.

**Aletheia AI: advice that cannot authorize.** The advisory layer reads a matter and recommends. It cannot approve, release, sign or change any record that matters. That boundary is architectural, not a policy promise: advisory code has no path to the gate or to the code that carries out actions, and tests fail if it reaches for either. A recommendation affects the record only when a person adopts it through the same approval path as any other decision. This separation, between an advisory layer that may improve the work and a Proof Spine that alone authorizes its release, is the system's central design claim.

**The proof path works with no AI at all.** Without an AI advisor, the system runs end to end on a deterministic template advisor, with the same gate, records and exports; the public demo always uses it. An institution can switch the AI off without losing its ability to prove decisions.

**Pre-Execution Stress Testing (prototype, behind a feature flag).** A first build of RFC-016, Pre-Execution Shadow Review: the prototype defines three recorded passes that try to break a drafted plan before a person can approve it — one checks it against the law and promises already on record, one tests the worst misuse and who bears the cost, and one checks whether the data behind it has drifted. The passes are recorded and evaluated as records; the machinery that runs them against a live plan is part of what is not built yet. The passes are advice from the Advisory Layer, never authority: they cannot approve or reject anything. Their one hard effect is enforced by the Proof Spine gate itself — a plan with an unresolved escalation cannot be committed until a person lifts it with reasons on record. The prototype covers the records, the rules, and the gate check in both verifiers; the plan store and approval endpoints it will attach to are not built yet, and no path in the running server produces a shadow review today.

### Institutional readiness

**Tenant isolation by construction.** Every request runs inside one institution's boundary. Records are bound to their institution, database access is role-separated, and PostgreSQL row-level security on the authorization tables means a query that forgets its tenant filter can never return another institution's matters. Stored content can also be envelope-encrypted under a key-encryption key that the database does not hold.

**Learning signals that cannot name a person.** The console computes aggregate patterns across an institution's matters — the same kind of gate denial recurring, corrections clustering in one place, reviewers repeatedly rejecting one class of advisor suggestion — and shows them to the people who can fix the process. The computation is built so it cannot do otherwise: it counts matters and processes only, it carries no person's identity and no matter's identity into the report, and any pattern whose group is smaller than a minimum cohort (five matters, three contributors) is withheld and listed as withheld rather than partially shown. Benchmarks are distributions, never a single score. Each report is deterministic — the same records produce the identical report, stored under its own content hash — and it recommends actions while changing nothing itself.

**The smallest sufficient next step, proposed on the record.** On any matter, the console records minimum sufficient action proposals (RFC-077): the smallest next action within authority, evidence, and consent, with its purpose, the artifacts and approvals it needs, what blocks it, the benefit expected, and the risks it reduces and introduces. A proposal can never name a release as its action type — creation refuses one that tries — and a proposal with no evidence behind it carries an "unsupported" label that a reviewer can accept only by recording an explicit override. Every decision on a proposal is a named person's recorded decision with a reason, made at most once. Accepting a proposal authorizes nothing; it records that a human judged the step worth taking, and the release gate decides sends exactly as before.

**What the system refused, on the record.** The console can prove what it did; it now also proves what it *refused*. Every denied consequential action — a release the gate denied, a reviewer-grant exercise that was refused, a dispatch stopped because the recorded authorization no longer reproduced on replay — is written once, at the moment of refusal, into a single append-only record (RFC-080) carrying the actor, the attempted action, the refusing policy, and the reason codes, classed by severity: a refusal that turns on *who* acted is an authority refusal, the rest are policy refusals. The records hold identifiers and reason codes only, never document content; the database itself refuses to update or delete them; and if a refusal record cannot be written, the operation fails with it — a refusal is never lost because its record failed. An auditor asking "show me everything the system refused this quarter, and why" gets one answer, in the console's audit view and on the matter itself.

**A dress rehearsal of the release gate, kept on the record.** Before a release is attempted, staff can run a preflight (RFC-079): the gate's own checks against the action exactly as it stands, recorded with the blockers it predicts and the hash of the snapshot it evaluated. The team fixes what blocks, and rehearses again. A preflight is a distinct record type, never a gate evaluation: it signs nothing, satisfies no approval, and the evidence-package builder refuses it if it is ever offered as gate evidence. Once the action's state moves on, the old rehearsal reads as expired — never as a pass that still stands.

**Control coverage, computed from the record — never asserted.** An institution's governance controls (RFC-098) are kept in a control library: each control states a promise — a named human approved every release; consent is on record before anything is sent — and names the kinds of record that could evidence it. The library ships with twelve standard controls, each carrying mapping references to the European Union Artificial Intelligence Act (EU AI Act), the National Institute of Standards and Technology Artificial Intelligence Risk Management Framework (NIST AI RMF), and the International Organization for Standardization / International Electrotechnical Commission (ISO/IEC) 42001 standard, and administrators can add their own institution's controls. For any matter, the console computes coverage on the spot from that matter's own records: a control reads satisfied only when a matching record actually exists on the matter, with that record's own hash shown, and missing otherwise, naming the record kinds that would evidence it. Coverage is computed, never stored and never asserted — nothing anyone types can mark a control satisfied. A framework reference on a control is a mapping pointer, not a claim that the control satisfies that provision, and the coverage view says so in plain words: coverage is not certification.

**Strong sign-in for the people who approve.** Accounts support second factors: authenticator-app codes (TOTP) and, in an early form, WebAuthn passkeys. Sensitive operations require step-up authentication — confirming your identity again, with a second factor, at the moment you perform them — and adding a second factor, or removing an authenticator-app factor, is itself a protected change.

**A pilot instance per institution, provisioned in one command.** Each institution in the pilot program is provisioned in one command. The command creates the institution's own boundary and its accounts — issued only through single-use invitation links, with no shared passwords — seeds the same three synthetic matters every evaluation starts from, so evaluations are comparable, and records the instance plan naming the separate database, keys and key service for the deployment. Reviewer accounts carry a multi-factor authentication requirement in the plan.

**The AgentCounselor Console.** All of this sits behind a working web console, Santa Barbara Legal Clinic's AgentCounselor Console, where staff take in matters, work them, review, approve and check release readiness. The proof machinery is not an audit tool bolted on afterward; it is the path everyday work already takes.

**Worked cases across the disputes institutions actually handle.** The demonstration is seeded with worked cases, not empty shells: a housing habitability dispute, a public-benefits reduction, a professional-licensing accommodation decision, a credit-reporting dispute built on an identity-theft block request, a hotel folio and chargeback dispute, and a workers' compensation documentation dispute. Every party, document, and amount in them is fictional. Each case is ready to work end to end in the console: draft the protected action, generate the advisor's recommendation, submit it for review, and let the gate decide the release — including what is deliberately withheld, and why.

**Raw measurements, not scores.** In the pilot program, decision latency is recorded raw, in hours, and never blended into an index or score. A number a reviewer cannot recompute is a claim, and claims are what the evidence is for.

**A Verifier Finding Register: when the system is told it is wrong, it keeps the receipt.** Independent verifiers and outside reviewers produce findings — specific observations that someone must read, own, fix, or consciously accept. ProofOS keeps them in an operator-side register with a governed lifecycle: raised with what was observed and what was expected, acknowledged by a named person, then either resolved with a reference to the fix or the re-run that proves it gone, or accepted with a written rationale by a named actor; and the differential harness that compares the two independent verifiers can file a finding automatically when they diverge. The history is append-only and tamper-evident — an edited entry breaks the register’s own chain and it refuses to load. The register deliberately decides nothing: an open finding, at any severity, does not block a release, and a clean register does not enable one.

### Legal analysis

**Legal Analysis Structure: the reasoning, laid out and source-linked.** Legal work runs on structured reasoning that usually lives in people's heads and in prose memos, where a supervisor cannot check it quickly and an element resting on three documents reads exactly like an element resting on nothing. This feature gives each matter a versioned analysis record — its issues, claims and elements, the counterarguments, the remedy sought and the questions still open — in which every element is labelled for what it is (a fact, an assumption, an inference, or a disputed proposition) and carries a support state set by rule from its recorded source links: no links means unsupported, however confidently the element was written. Counterarguments with no response are shown as UNANSWERED — they never disappear — and anything an adviser contributed counts for nothing until a named human reviewer adopts it, on the record. A completeness check (`aletheia analysis check --matter <id>`) tells a reviewer, in words, what is present, what is absent and what is unanswered, so supervision starts from the reasoning itself rather than a re-derivation of it. The standing limit, stated plainly for buyers: this is structure for the humans responsible for the analysis — it is not legal advice, not a finding of law, and not a score — and as advisory work product it is never a gate input, never part of an evidence package, and never shown to a verifier. (Specification: [RFC-075](docs/rfcs/075-legal-analysis-structure.md).)

**Rule Template Registry: the exact rules behind every case, in one register.** An institution's working rules usually live in separate places: the steps for handling each kind of case in one, the limits its checking software must meet in another, the table saying what evidence each kind of statement needs in a third, and the standard wording for letters and the instructions given to its artificial intelligence (AI) tools somewhere else again. The Rule Template Registry (Request for Comments (RFC) 062) keeps every one of those reusable rule templates in a single register — hash-sealed, numbered, and versioned — and a case can record the exact template versions it was handled and judged under, in one uniform citation form. "Which rules governed this case?" becomes one lookup per template instead of a reconstruction from five places, and the same citation check runs in both offline verifiers, so a citation list can be checked offline against a copy of the register: every citation must resolve to a registered version that was actually in force. How a template may change follows its weight: a template that acts as a rule of decision changes only through the institution's full rule-change process, a lighter template changes by a recorded, reversible update, and the register refuses a change sent down the wrong path — the refusal is a property of the record, not of an editor's memory. The registry itself decides nothing and approves nothing: a template is what work is checked against, and the release gate is what decides. It is available now through the application programming interface (API); a console page for it is planned.

**A rule-book that changes only by ratification.** An institution's own rules — its constitution — now change through a governed lifecycle in the server, specified in Request for Comments 028 (RFC-028). A change starts as a Constitutional Patch Proposal carrying the new wording, the reason, and where the proposal came from; it has no effect at all while it is only proposed. It can take effect only after a pre-execution shadow review, a human commitment that records any dissent and the explicit conditions for undoing the change, and a recorded verification step — and then only when an authorised human ratifies it, in a Human Ratification Event kept with the supervision record. No automated process, advisory tool, or software stage can ratify. Ratification creates a new Constitution Version: the old wording is never edited in place, the full history stays readable and citable, and a change that fails can be rolled back under the conditions recorded when it was approved, with the rollback itself on the record. For an institution, this means the answer to "why did this rule change, who agreed, who disagreed, and what would undo it?" is a record, not a recollection — and the registry of rule templates (RFC-062) can cite the ratified amendment whenever a rule of decision changes. The lifecycle runs in the running system: proposals, versions, and ratification events are persisted records, worked from the console's Constitution page, and a clause's full history and the version in effect are read from the same records. Carrying constitution entries in evidence packages, offline-verifier replay of entry chains, and a trial-period mechanism are the recorded next steps.

**Portfolio operations board: the whole caseload by state, not by score.** A supervisor opening the console sees every matter they are allowed to see, organized the way work actually waits: what is waiting to be submitted, waiting for approval, waiting for redaction review, waiting for client consent, blocked by content that must never be released, and complete and ready for a release attempt — with the age of the oldest open item on each matter. The board shows states, counts, and ages only. It deliberately computes no composite score and no per-matter "health index": a blended number a supervisor cannot recompute from the records would be exactly the kind of unverifiable claim this product exists to replace.

**Proof-readiness checklist: what blocks a release, and who must act.** Inside each matter, a Readiness tab translates the release gate's requirements into a plain checklist: for every action, which conditions are satisfied, which are blocking, and who must act to clear each one — the proposer, a reviewer, a caseworker, or an administrator. Staff no longer discover a missing approval or an unrecorded consent by attempting a release and being refused. The checklist is a view over the records, never a shortcut around them: when a release is attempted, the gate re-verifies everything itself, including record integrity and the authority of the person releasing.

**Design Lineage — the design map, in the console.** A dedicated console view records the five design families behind the system — Clause Integrity Graph, Constitutional Deliberation Engine, Lineage Packets, Privacy-Preserving Learning Signals, and Matter Risk Mode Controller — which of the 62 Requests for Comments (RFCs) carries each family's substance and why, the most-referenced designs the rest of the series leans on, and the full cross-reference table between RFCs. Every RFC and every family carries a truthful implementation status — implemented in the shipped baseline, in build, design-only, or rejected or quarantined with its reason recorded — so the view is the build programme's public scoreboard, never a claim ahead of the code.

**Matter Risk Mode: heightened scrutiny, on the record.** Every institution knows the case that is quietly going wrong: contradictions pile up, a key source falls apart, a deadline collapses, the event chain itself shows an anomaly. In most systems nothing changes — the same routine process keeps running at the same speed, just with worse material, and the decision to slow down lives in corridor knowledge that leaves no trace. Matter Risk Mode (Request for Comments (RFC) 056) makes that posture a sealed record on the matter's signed event chain. A matter enters heightened scrutiny only for recorded reasons: measured signals — a contradiction surge, a deadline collapse, repeated failed tests, an event-chain anomaly — recorded against their thresholds, or by an authorised supervisor's recorded act. The Advisory Layer may recommend entry, and its recommendation is kept on the record, but an adviser can never enter the mode itself: that boundary is enforced in code and proven by test. While the mode lasts, advisory generation for the matter is held, and the mode's gate condition is reported with the matter's state, citing the mode record. The matter leaves the mode only when a named person records a stabilisation review — what became of each problem that triggered entry, what the signals show now, and any remaining risk they accept in writing. There is no computed risk score anywhere in the feature: entry rests on recorded events and human judgements, exit rests on a human judgement alone, and the full history — entries, proposals, reviews, exits — stays on the matter's record for anyone authorised to audit it. The mode is available today through the application programming interface (API); wiring it into the release gate's own evaluation and the console are the recorded next steps.

### Retrieval Snapshot — every recommendation carries its reading list

When the console's adviser — a built-in template, an artificial intelligence (AI) model, or a person entering a recommendation by hand — produces a recommendation, ProofOS now writes down exactly what that adviser was given to read: the material included, the other records on the matter that were considered and left out (each with its reason), and any duplicates that were folded together. The list is sealed with a fingerprint (a hash: a short code that changes if anything in the list changes), and the recommendation carries that fingerprint, so a reviewer can later answer the supervision question "did it even see the letter that contradicts this?" instead of guessing. The snapshot travels inside the signed evidence package, and both independent verifiers — the JavaScript one and the Python one — recompute the fingerprint and check that every item the list names is actually in the package. The snapshot decides nothing and approves nothing: it is evidence about the advice, never a substitute for the release gate.

## Validation results — what was actually measured

Everything below comes from BUILD_VALIDATION.json (29 November 2026) and docs/VERIFICATION.md. Where a result was first measured on an earlier version, that is stated.

- **Where it stands:** an early development version — for pilot use with made-up example data only. Not approved for production.
- **Automated test pipeline (GitHub):** fully green 33 times on the main branch, most recently run #252 (2 December 2026).
- **Outside reviews:** none completed yet. An independent penetration test, a screen-reader accessibility audit, and a cryptography review are all still pending. Brightfield, the first external pilot partner, will also conduct an independent technical review of its own; it has not yet been completed, and no findings exist yet. Until at least those are done, this stays a development build — see docs/VERIFICATION.md for what is verified and what is not.
- **The full test run:** 468 of 610 tests pass, none fail, 142 are skipped — the skipped tests are PostgreSQL-gated and did not run in that environment — run on 2 December 2026. The earlier baseline (27 November) was 573 of 574 passing, and the whole suite was also run 20 times in a row on 28 November and passed cleanly all 20 times.
- **Deliberate-error testing:** we plant small errors in the code on purpose, to check the tests catch them. Full result: 55 planted errors, all 55 caught. One run caught 54 of 55 — the survivor turned out to be a timing quirk in the test itself, fixed since; the next run passed, and the checking script fails any run that doesn't catch them all.
- **How much of the server code the tests exercise:** 95.15% of its lines and 85.11% of its decision points — above the 90% and 80% targets we set.
- **How much of the web app code the tests exercise:** 86.9% of its decision points (1,191 of 1,371), measured on our own machines. The automated pipeline confirms we are above the required 80%; its exact percentage was not read from the logs, so 86.9% is the figure we stand behind.
- **Vulnerability scan of the packaged app (Trivy):** passed in the automated pipeline five times — no fixable critical or serious known vulnerabilities in the freshly built package. An earlier local scan of an older package (27 November) listed 49 critical/serious findings; the exceptions we allow are listed in docs/TRIVY_EXCEPTIONS.md. No full scan table was read from the pipeline logs, so any unfixed findings, if they exist, are unconfirmed.
- **Automated security probe (ZAP):** run against the running app on 27 November 2026 — 0 failures, 1 informational warning, 61 checks passed.
- **Evidence-package test cases:** 100 standard test cases, checked by two independently written verification programs — both verify all 100 correctly. These cases date from version 19 and were carried forward through version 21 into version 22.
- **The second verifier's own tests:** 15 pass, 1 skipped. It uses only Python's standard library — no third-party code.
- **Code-safety checks:** automated checks across 99 files found no violations, and a scan of the third-party components included in the app found 0 known vulnerabilities (27 November 2026).

Release v22.0.1 is published at https://github.com/Demo-Adamolekun/aletheia-proofos-commons/releases/tag/v22.0.1.

## Current Limitations

- **Not production-ready.** An early development version. No real client data, ever, in this build.
- **`docker compose up` has not run on a normal host.** The base compose stack starts inside the CI Docker job; the demo-overlay stack and any run on a standard host remain unproven.
- **No independent human gates yet.** No independent penetration test, no human screen-reader audit, no separate human auth/crypto review. The review packs are ready in [`docs/human-gates/`](docs/human-gates/) and all three gates are pending.
- **The client coverage percentage is a local measurement.** The ≥80% branch gate passed in CI (runs #52 and #54), but the exact CI percentage was not read from the logs; 86.9% branch (1,191/1,371) is the locally measured figure.
- **Browser end-to-end tests run in CI on Chromium only.** The Playwright tests pass in the CI browser job but have not run in the local validation environment (no browsers there), or on Firefox or WebKit; the licensing demo page and its end-to-end test are written but unexecuted.
- **A first external pilot partner has joined; its evaluation has not yet run.** Brightfield is the first external founding pilot partner (see below). Nobody is using this in production, and no pilot evaluation has been completed yet. Any pilot runs on synthetic data only.
- **A hosted live demo exists, with strict limits.** The application is hosted on Replit as a Reserved VM at <https://aletheia-proofos-commons.replit.app>, using synthetic data only. It remains a development build and is not production-ready. The project website is a separate static site, and the local-checkout route above remains available.
- **Trust boundaries are explicit.** A verifier cannot prove recorded statements are factually true, or that every consequential event was captured. A compromised server operator, a dishonest administrator, or anyone with database write access is explicitly **not defended** against — see [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md).
- **Known residual gaps.** Pre-v22 TOTP envelopes stay unbound until re-enrolment; legacy v21 exports carry an unbound revocation list (verifiers warn); TOTP secrets are stored unencrypted at rest unless an operator configures a key-encryption key; rate limiting is per-process, not distributed; there is no retention delete/purge path yet. Full list: [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## Pilot programme and founding partners

**First founding partner: Brightfield.** Brightfield has joined Santa Barbara Legal Clinic as a founding institutional pilot partner for Aletheia ProofOS. Represented by Nicholas Bulka, Senior Software Engineer, Brightfield will evaluate the AgentCounselor console on synthetic data under the pilot programme's participant-judged Verdict Tests, and will conduct an independent technical review, published under the reviewer's own control. Brightfield's participation as a pilot partner is disclosed as prior involvement in that review, and the review's findings remain the reviewer's own. The clinic remains the first pilot user; Brightfield is the first external partner. Its pilot evaluation has not yet been run and its review has not yet been completed, so there are no results or findings to report.

The Clinic itself is the first pilot user (Pilot 001), running the programme on its own synthetic matters; Brightfield is the first external partner.

A pilot instance is provisioned for one institution at a time (`aletheia pilot-provision`): the command creates the institution's boundary and its named accounts — issued through single-use invite links, no shared passwords — and records the instance plan for its own database and keys. By default it runs the deterministic template advisor, offline and advisory only. An institution may instead elect the **Aletheia AI Pilot** configuration, in which the real-AI advisor (Anthropic-backed) drafts and recommends during the pilot under the same Verdict Tests and the same release gate — the election changes who drafts, never who authorizes. Pilot data is synthetic only, and advisor call costs fall to the institution's own key or, where the instance is hosted for it, the hosting account's credits. The public demo always uses the template advisor.


## Research and contribution pathways

- **Reviewers:** [`docs/REVIEWER_FAST_PATH.md`](docs/REVIEWER_FAST_PATH.md) — verify the claims yourself in about an hour.
- **Researchers:** [`docs/ROADMAP.md`](docs/ROADMAP.md) (12-month research plan, every item labelled Guaranteed or Aspirational — nothing here promises production-readiness by a date), [`docs/GAP_ANALYSIS.md`](docs/GAP_ANALYSIS.md), and the baseline audit [`docs/archive/V21_BASELINE_AUDIT.md`](docs/archive/V21_BASELINE_AUDIT.md).
- **Security reviewers:** [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md), [`docs/SECURITY_REVIEW_PACK.md`](docs/SECURITY_REVIEW_PACK.md), and the human-gate packs in [`docs/human-gates/`](docs/human-gates/).
- **Version history:** [`docs/archive/VERSION_HISTORY.md`](docs/archive/VERSION_HISTORY.md) — the lineage from V1 to v22, with the verified numbers and the limits each version's own report stated.
- **Specifications (RFCs):** [`docs/rfcs/`](docs/rfcs/) — 67 proposed extensions to the Proof Spine, every one at maturity **M1 — Specified, not implemented in v22** (the maturity system is [RFC-031](docs/rfcs/031-abstraction-maturity-levels.md)). The registry generated from the documents is at [`docs/rfcs/registry.json`](docs/rfcs/registry.json), served by the application at `GET /api/rfcs`, shown in the app's Specifications view, and published as a [site page](https://demo-adamolekun.github.io/aletheia-proofos-commons/rfcs.html). The RFCs are derived from ChessmanOS, Santa Barbara Legal Clinic's proprietary internal system, which is not open source and is not included in this repository; what this repository contains is Aletheia ProofOS Commons (MPL-2.0) and the design documents derived from ChessmanOS concepts.

Out of scope by design: zero-knowledge proofs, blockchain anchoring, formal verification of critical flows, and "trustless" operation. Propose them as research, not as shipped claims.

## Governance and stewardship

Aletheia ProofOS Commons is stewarded by the **Santa Barbara Legal Clinic**, which builds it for its own accountability problem first and publishes it openly so other small organisations can use and challenge it. The Clinic's official website is [santa-barbara-legal-clinic.replit.app](https://santa-barbara-legal-clinic.replit.app/) (being connected to the Clinic's own domain, santabarbaralegalclinic.com). Decisions are recorded as architecture decision records in [`docs/DECISIONS.md`](docs/DECISIONS.md) (history is annotated, not rewritten). The release decision is the verification gate in [`docs/VERIFICATION.md`](docs/VERIFICATION.md), not any single approval. The code of conduct is in [`docs/CODE_OF_CONDUCT.md`](docs/CODE_OF_CONDUCT.md). The Clinic publishes an annual Public Benefit Report — the benefit metrics the project set out to measure, each at its measured status — beginning with [`docs/PUBLIC_BENEFIT_REPORT_2026.md`](docs/PUBLIC_BENEFIT_REPORT_2026.md).

## License

Mozilla Public License 2.0 — see [`LICENSE`](LICENSE). In short: use it, modify it, and ship it, including in larger works; changes to the licensed files themselves must be shared under the same license.

## Security

**Do not open a public issue for a vulnerability.** See [`SECURITY.md`](SECURITY.md) for how to report one privately, what is in scope, and what this software explicitly does not claim to defend against.

## Learn more

| To… | Read |
|---|---|
| Check the claims yourself, in about an hour | [docs/REVIEWER_FAST_PATH.md](docs/REVIEWER_FAST_PATH.md) |
| See what has been verified, and how to re-run it | [docs/VERIFICATION.md](docs/VERIFICATION.md) |
| Know what it cannot do yet | [docs/LIMITATIONS.md](docs/LIMITATIONS.md) |
| Review the threat model | [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |
| Read the proposed extensions (RFCs) | [docs/rfcs/](docs/rfcs/) |

- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · Code of conduct: [docs/CODE_OF_CONDUCT.md](docs/CODE_OF_CONDUCT.md)
- Report vulnerabilities privately: [SECURITY.md](SECURITY.md)

Stewarded by the [Santa Barbara Legal Clinic](https://santa-barbara-legal-clinic.replit.app/) in Carpinteria, California.
