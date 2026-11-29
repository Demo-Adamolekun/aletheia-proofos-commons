# Aletheia ProofOS Commons — ChessmanOS-Derived RFCs 001–031

Built by Santa Barbara Legal Clinic

- **Baseline:** Aletheia ProofOS Commons v22
- **License:** MPL-2.0
- **Classification:** C — development-only / pilot, not production-ready
- **Baseline score:** 8.39 (unchanged by this document)
- **Baseline verification state:** GitHub CI runs #54 and #56 green, 11/11 jobs
- **Governing principle:** *Brain may improve; Proof Spine must authorize.*
- **Governing standard (seventh ChessmanOS review):** *Abstract rigorously. Formalize precisely. Implement faithfully. Validate empirically. Verify independently.* — the closing line of the seventh review's Final Directive, adopted as this series' standard alongside the governing principle and operationalised by RFC-031.

## Introduction

### Purpose

This document proposes thirty-one additions to Aletheia ProofOS Commons, numbered RFC-001 through RFC-031. RFC-001 through RFC-008 came from the first review of the ChessmanOS material; RFC-009 through RFC-013, and the amendments recorded below, came from a second review of further ChessmanOS material (the global metrics stack, the validation playbook, and the Cathedral Key pilot plan); RFC-014 through RFC-018, and the amendments and resolutions recorded below, came from a third review (the Agent Counselor architecture for the clinic, the Phoenix Kernel and AI tech stack, and the Integrity Graph node specification); RFC-019 through RFC-022, and the amendments and resolutions recorded below, came from a fourth review (the SBLC Co-Pilot Deployment document: a thirteen-phase institutional pilot program covering baselining, telemetry, controlled deployment, bounded autonomy, and multi-institution federation); RFC-023 through RFC-026, and the amendments and resolutions recorded below, came from a fifth review (the "Self Driving Psyche" slide deck, the layered technical architecture with its five layers and per-layer event lists, the Parliamentary Cognitive Agents matrix, and the Chessman Behavioral Health Services material); RFC-027 through RFC-030, and the amendments and resolutions recorded below, came from a sixth review (largely the fourth and fifth bodies of material repeated, with new material in the psyche-to-stack mapping and its named Aletheia chamber services, the core data objects — the Cognitive Pattern Unit, the Constitution Entry, and the metric definitions — two complete worked flows, the integrity rails, the completed agents matrix, the Cathedral Mirror synthesis, and a final systems blueprint naming specific vendor technologies); RFC-031, and the amendments and resolutions recorded below, came from a seventh review (whose document body duplicates the sixth review's material, with one new element: an appended Final Directive on rigour in abstraction, which RFC-031 operationalises as the series' maturity system). Each RFC specifies a problem, a proposal, a concrete data model, its integration with the existing Proof Spine, an API sketch, security considerations, tests, a rollout path, non-goals, and open questions. The RFCs are written so that an implementer can build from them and a reviewer can reject them on technical grounds; they are design documents, not announcements.

### Source of these proposals

The proposals derive from the ChessmanOS brainstorm material — a body of conceptual work covering a self-driving organisational "psyche OS", an OODA/PDSA decision loop (Observe–Orient–Decide–Act–Verify), an integrity-weighted proof ledger and graph, stage-specific co-pilot functions, forecast-versus-realised performance tracking, dual-AI safety with a human tiebreaker, and integrity-weighted organisational and market mechanisms. The second body of material added a global metrics stack (DLI, PCI, CSS, Belief Shift Delta), a validation playbook built on pre-analysis plans, and the Cathedral Key pilot plan with its Commit/Execute decision flow.

That material is conceptual, psychological, technological, and operational in roughly equal measure. Not all of it belongs in a legal proof system. These RFCs therefore do two things at once:

1. They translate the concepts that map onto existing ProofOS primitives — signed chains, the server-decides release gate, the RFC 9162 Merkle log, RFC 3161 timestamps verified as CMS/X.509 tokens, and the independent offline JavaScript and Python verifiers — into buildable specifications.
2. They explicitly bound or exclude the concepts that do not map, in the Non-goals section of each RFC.

Psychological constructs in the source material (personality typings, archetypes, internal-parts models) are **not** carried into any RFC as profiling of clients, users, or staff. Where a psychological idea has an operational analogue — for example, an unresolved "shadow flag" becoming an unresolved risk flag with a measurable half-life (RFC-006) — only the operational analogue is specified.

### Tiering

- **Tier 1 — Build next (RFC-001 to RFC-004; RFC-009 to RFC-011; RFC-014, RFC-015, RFC-017; RFC-019, RFC-021; RFC-023, RFC-024, RFC-026; RFC-027, RFC-028; RFC-031).** Each maps directly onto an existing Proof Spine primitive, needs no new external dependency, and strengthens authorisation, audit, or least-privilege properties the system already claims.
- **Tier 2 — Prototype behind a feature flag (RFC-005 to RFC-007; RFC-012, RFC-013; RFC-016, RFC-018; RFC-020, RFC-022; RFC-025; RFC-029, RFC-030).** Each is implementable on current primitives but introduces new metrics, surfaces, or graph behaviour whose semantics need pilot evidence before they become defaults.
- **Tier 3 — Specification only, do not build in core (RFC-008).** The useful part is specified; the remainder is placed outside the core repository by design.

### Status of this document — read first

**All thirty-one RFCs are proposals. None of them is implemented in v22.** No code, schema, API, test, or metric described here exists in the baseline unless a section explicitly says it already exists (for example, the two offline verifiers referenced by RFC-003, or the key-service separation extended by RFC-004).

This document does **not** change:

- the v22 classification (Classification C, development-only / pilot),
- the v22 score (8.39),
- any production-readiness claim — there is none, and these RFCs do not create one.

Implementation of any RFC changes the classification or score only through the normal route: code merged, tests and conformance evidence produced, CI green, and the validation record updated on the strength of that evidence.

### The authorisation rule that binds every RFC

Every feature proposed here is part of the "Brain" side of the governing principle. Accordingly, for all thirty-one RFCs:

- The **server-side gate decides** release, export, and closure. A client, an agent, a score, a forecast, or a model output never authorises anything.
- Decisions and state changes are recorded as **Ed25519-signed events in the signed chain**, with canonical JSON serialisation, so the existing offline verifiers can check them without trusting the server.
- Where a timestamp matters, it is anchored with an **RFC 3161 timestamp token, verified as a CMS/X.509 object**, using the verification path already in the baseline.
- Where a set of records must be tamper-evident as a whole, it is committed to the **RFC 9162 Merkle log**.
- New event and object types are added to the **evidence v2 conformance suite** so that the JavaScript and Python verifiers are exercised against identical vectors.

---


## The RFCs

- [RFC-001 — ResolutionPath Ledger](001-resolution-path-ledger.md)
- [RFC-002 — Release Mint Guard](002-release-mint-guard.md)
- [RFC-003 — Dual-Verifier Divergence Gate](003-dual-verifier-divergence-gate.md)
- [RFC-004 — Stage-Scoped Agents (SCLF)](004-stage-scoped-agents-sclf.md)
- [RFC-005 — Forecast-vs-Realized Matrix](005-forecast-vs-realized-matrix.md)
- [RFC-006 — Risk Flag Half-Life](006-risk-flag-half-life.md)
- [RFC-007 — Contradiction Propagation](007-contradiction-propagation.md)
- [RFC-008 — Integrity Score Snapshot](008-integrity-score-snapshot.md)
- [RFC-009 — Pre-Analysis Plan Registry](009-pre-analysis-plan-registry.md)
- [RFC-010 — Proof Pack Export Profile](010-proof-pack-export-profile.md)
- [RFC-011 — Model & Prompt Provenance](011-model-prompt-provenance.md)
- [RFC-012 — Advisory Council Protocol](012-advisory-council-protocol.md)
- [RFC-013 — Counterfactual Replay & Compliance Drift](013-counterfactual-replay.md)
- [RFC-014 — Integrity Graph Schema](014-integrity-graph-schema.md)
- [RFC-015 — Determinism Boundary & Model/Tool Policy](015-determinism-boundary.md)
- [RFC-016 — Pre-Execution Shadow Review](016-pre-execution-shadow-review.md)
- [RFC-017 — Legal Draft Profile: Citation & Source-Map Binding](017-legal-draft-profile.md)
- [RFC-018 — Replayable Read Models & Verify-Before-Dependence](018-replayable-read-models.md)
- [RFC-019 — Pilot Deployment & Phase-Gate Protocol](019-pilot-deployment-protocol.md)
- [RFC-020 — Telemetry Ingestion & Risk Entropy Scoring](020-telemetry-ingestion-risk-entropy.md)
- [RFC-021 — Bounded Autonomy & Escalation Ladder](021-bounded-autonomy-escalation.md)
- [RFC-022 — Cross-Institution Federation & Intervention Propagation](022-cross-institution-federation.md)
- [RFC-023 — Kernel Loop State Machine & Event Contract](023-kernel-loop-state-machine.md)
- [RFC-024 — Behavioral Health Profile: PHI & Clinical Safety Boundaries](024-behavioral-health-profile.md)
- [RFC-025 — External Verification & Score-Sharing Interface](025-external-verification-score-sharing.md)
- [RFC-026 — Measurement Validity & Claims Register](026-measurement-validity-claims-register.md)
- [RFC-027 — Canonical Event Unit Schema & Confidence Bands](027-canonical-event-unit.md)
- [RFC-028 — Constitution Amendment Lifecycle](028-constitution-amendment-lifecycle.md)
- [RFC-029 — Reference Scenarios & Conformance Walkthroughs](029-reference-scenarios.md)
- [RFC-030 — Graph-Level Aggregation & Pattern Integrity Score](030-graph-aggregation-pattern-integrity.md)
- [RFC-031 — Abstraction Maturity Levels & Promotion Gates](031-abstraction-maturity-levels.md)
## Summary

| RFC | Title | Tier | Depends on | Maturity |
|---|---|---|---|---|
| RFC-001 | ResolutionPath Ledger | Tier 1 — build next | Baseline ProofPacket, signed chain | M1 |
| RFC-002 | Release Mint Guard | Tier 1 — build next | Baseline gate; 20-repeat validation discipline | M1 |
| RFC-003 | Dual-Verifier Divergence Gate | Tier 1 — build next | Existing offline JS and Python verifiers | M1 |
| RFC-004 | Stage-Scoped Agents (SCLF) | Tier 1 — build next | Baseline key-service separation | M1 |
| RFC-005 | Forecast-vs-Realized Matrix | Tier 2 — prototype behind a feature flag | RFC-001, RFC-004 | M1 |
| RFC-006 | Risk Flag Half-Life | Tier 2 — prototype behind a feature flag | RFC-001 (resolution by closure) | M1 |
| RFC-007 | Contradiction Propagation | Tier 2 — prototype behind a feature flag | RFC-006; baseline Merkle log and TSA verification | M1 |
| RFC-008 | Integrity Score Snapshot | Tier 3 — specification only, do not build in core | Inputs from RFC-002, RFC-003, RFC-005, RFC-006 where enabled | M1 |
| RFC-009 | Pre-Analysis Plan Registry | Tier 1 — build next | RFC-005, RFC-006 (metric definitions); baseline Merkle log and TSA anchoring | M1 |
| RFC-010 | Proof Pack Export Profile | Tier 1 — build next | Baseline ProofPacket; RFC-002 (EADR certificate) | M1 |
| RFC-011 | Model & Prompt Provenance | Tier 1 — build next | RFC-004 (stage identities); baseline signed chain | M1 |
| RFC-012 | Advisory Council Protocol | Tier 2 — prototype behind a feature flag | RFC-001, RFC-003, RFC-004, RFC-011 | M1 |
| RFC-013 | Counterfactual Replay & Compliance Drift | Tier 2 — prototype behind a feature flag | Baseline signed chain and gate decision function; RFC-001 (drift resolution) | M1 |
| RFC-014 | Integrity Graph Schema | Tier 1 — build next | Baseline signed chain and Proof Packets; data-model foundation under RFC-007 | M1 |
| RFC-015 | Determinism Boundary & Model/Tool Policy | Tier 1 — build next | Baseline gate; RFC-002, RFC-005, RFC-006, RFC-011, RFC-012 | M1 |
| RFC-016 | Pre-Execution Shadow Review | Tier 2 — prototype behind a feature flag | RFC-001, RFC-003, RFC-004, RFC-012 | M1 |
| RFC-017 | Legal Draft Profile: Citation & Source-Map Binding | Tier 1 — build next | RFC-011 (provenance); RFC-015 (deterministic verification); baseline gate and RFC-002 | M1 |
| RFC-018 | Replayable Read Models & Verify-Before-Dependence | Tier 2 — prototype behind a feature flag | RFC-014 (graph schema); baseline Proof Packets and offline verifiers | M1 |
| RFC-019 | Pilot Deployment & Phase-Gate Protocol | Tier 1 — build next | RFC-001, RFC-005, RFC-009, RFC-012, RFC-014, RFC-020, RFC-021 | M1 |
| RFC-020 | Telemetry Ingestion & Risk Entropy Scoring | Tier 2 — prototype behind a feature flag | RFC-004, RFC-006, RFC-007, RFC-011, RFC-014, RFC-015 | M1 |
| RFC-021 | Bounded Autonomy & Escalation Ladder | Tier 1 — build next | RFC-003, RFC-012, RFC-015, RFC-016, RFC-020; baseline gate | M1 |
| RFC-022 | Cross-Institution Federation & Intervention Propagation | Tier 2 — prototype behind a feature flag | RFC-001, RFC-005, RFC-009, RFC-012, RFC-014, RFC-016, RFC-018 | M1 |
| RFC-023 | Kernel Loop State Machine & Event Contract | Tier 1 — build next | RFC-001, RFC-005, RFC-012, RFC-014, RFC-016, RFC-021 | M1 |
| RFC-024 | Behavioral Health Profile: PHI & Clinical Safety Boundaries | Tier 1 — build next | RFC-011, RFC-014, RFC-020, RFC-021, RFC-023, RFC-026 | M1 |
| RFC-025 | External Verification & Score-Sharing Interface | Tier 2 — prototype behind a feature flag | RFC-008, RFC-009, RFC-010, RFC-015, RFC-018, RFC-023, RFC-024, RFC-026 | M1 |
| RFC-026 | Measurement Validity & Claims Register | Tier 1 — build next | RFC-002, RFC-004, RFC-005, RFC-008, RFC-009, RFC-010, RFC-015, RFC-025 | M1 |
| RFC-027 | Canonical Event Unit Schema & Confidence Bands | Tier 1 — build next | RFC-004, RFC-011, RFC-014, RFC-015, RFC-020, RFC-023, RFC-026 | M1 |
| RFC-028 | Constitution Amendment Lifecycle | Tier 1 — build next | RFC-001, RFC-005, RFC-010, RFC-012, RFC-014, RFC-016, RFC-023 | M1 |
| RFC-029 | Reference Scenarios & Conformance Walkthroughs | Tier 2 — prototype behind a feature flag | RFC-005, RFC-009, RFC-012, RFC-016, RFC-021, RFC-023, RFC-024, RFC-026, RFC-027, RFC-028 | M1 |
| RFC-030 | Graph-Level Aggregation & Pattern Integrity Score | Tier 2 — prototype behind a feature flag | RFC-005, RFC-006, RFC-009, RFC-010, RFC-014, RFC-015, RFC-018, RFC-022, RFC-025, RFC-026 | M1 |
| RFC-031 | Abstraction Maturity Levels & Promotion Gates | Tier 1 — build next | RFC-009, RFC-015, RFC-019, RFC-025, RFC-026, RFC-030 | M1 |

## Amendments from the second ChessmanOS review

The second review of the ChessmanOS material produced RFC-009 through RFC-013 above, and three amendments to the existing RFCs, recorded here rather than by editing those RFCs' text:

1. **RFC-007 is extended by Belief Shift Delta and claim half-life.** RFC-007's claim weights gain two measurements from the source material: Belief Shift Delta (the mean absolute change in claim weights across a window) and claim half-life (how quickly a weakly-supported claim's weight decays as evidence accumulates). The mechanism is Bayesian downweighting on disconfirming evidence: a claim contradicted by newly verified evidence loses weight by rule, not by editorial decision, and both measurements are computed over the weights RFC-007 already maintains.
2. **The DLI / PCI / CSS formulas are the metric definitions for RFC-005 and RFC-006.** The second review's global metrics stack — Decision Latency Index, Pattern Contrast Index, Cognitive Soul Score, each computed with confidence bands — is adopted as the shared definition set that RFC-005 forecasts and RFC-006 flag measurements reference (and that RFC-009 plans must reference by version, not redefine). One binding constraint: **CSS is a loop-quality metric over ResolutionPaths only** — resolved loops, severity, recency, witness and rollback signals on *paths*. It is never a score of a person.
3. **Explicitly rejected for the core, again.** The second review's personality-derived scoring of individuals — the Master Vector Index (MVI) and Institutional Telos Signal (ITS) computed over named leaders — is rejected, as are consumer companion apps and token minting in any form. This is consistent with RFC-004's exclusion of personality profiling and RFC-008's hard non-goals, and it is not reopened by the new material.

## Amendments and resolutions from the third ChessmanOS review

The third review produced RFC-014 through RFC-018 above, and the following amendments and terminology resolutions, recorded here rather than by editing the earlier RFCs' text:

1. **EADR terminology resolution.** The source material uses "EADR" for several different concepts. This repo has exactly one normative definition: **RFC-002's — Evidence Adequacy Ratio, verified claims divided by total claims** — and that is the only sense in which EADR appears as a gate definition anywhere in this series. "Evidence Adjusted Decision Reliability" and "Early Anomaly Detection Rate" appear in the source as aliases for different concepts; they are **not** used as gate definitions in this repo, and any future adoption of either concept requires its own RFC under a non-colliding name.
2. **SCLF resolution.** RFC-004's SCLF — **Stage Critical Lead Function** — stands as the term's only meaning in this repo. The source's "Systemic Compliance Load Factor" is renamed **Compliance Load Index (CLI)** wherever it is referenced, to avoid collision. CLI is not currently defined by any RFC; the rename records the term so a future definition does not silently reuse SCLF.
3. **Redaction receipts strengthen RFC-011.** Before any model call, the redaction layer now writes a **receipt record** — fields redacted, redaction rule-set version, and payload hashes before and after redaction — as a signed chain event referenced by the call's RFC-011 provenance record. Provenance therefore covers not only what the model was given, but what was withheld from it, and by which rules.
4. **RFC-008's integrity score gains a formal definition.** The snapshot's score is defined as **I(v,t) = clip_[0,1](α·PC + β·HSR − γ·MD)**, where PC is policy consistency, HSR is human signoff rate, and MD is model drift, with the weights α, β, γ held as **signed, versioned configuration** — a weight change is a recorded configuration event, not a silent retune. This changes nothing about RFC-008's status: the score remains snapshot and advisory only, Tier 3, with no token, collateral, or market use.
5. **Confidence intervals for portfolio-level reporting.** Portfolio-level metric reporting under RFC-009 (aggregating results across scopes or pilots) must report **intervals, not point claims**: a portfolio figure presented as a single number, without its interval and the plan versions it rests on, is not a permitted export under RFC-010.
6. **Explicitly excluded from this review.** All ChessmanDEX, INTG token, Integrity-Collateral Multiplier (ICM), Integrity-Backed Liquidity (IBL), and slashing material (already rejected in RFC-008, and not reopened); unverified partner outcome figures and fundraising or revenue projections appearing in the source decks; Civic DreamForge (a separate future product, not part of this repository); and narrative or origin-story material asserting unverified misconduct by third parties, which has no place in an engineering RFC series regardless of its role elsewhere.

## Amendments and resolutions from the fourth ChessmanOS review

The fourth review produced RFC-019 through RFC-022 above, and the following amendments and resolutions, recorded here rather than by editing the earlier RFCs' text:

1. **Recursive Option Ranking is adopted as an advisory ranking function over ResolutionPaths**, as an amendment to RFC-001 and RFC-005. The source uses it throughout the deployment phases to order candidate interventions. As adopted here: the ranking's inputs and weights are recorded with the path set it ordered, forecast bands are mandatory on every ranked path (per RFC-005), and **ranking never selects or commits** — selection remains a signed human Commit under RFC-012, and a top-ranked path has no procedural advantage over any other path at the gate.
2. **"Fractal indexing" is recorded as unresolved terminology and is not adopted.** The source uses the term for its telemetry indexing schema without defining it. This is the same treatment Compliance Load Index received in the third review: the term is recorded so it is not silently reused, and if it is defined later it enters as its own proposal, not as an interpretation layered over RFC-014 or RFC-020.
3. **Shadow Spiral and archetype labels may tag patterns, loops, and processes — never persons.** The source's archetype overlay maps institutional behaviours to archetypes. As bounded here: such labels may annotate patterns, loops, and processes where an implementer finds them useful shorthand, and they may **never** tag, score, or profile an individual person. This reaffirms RFC-004's bar on personality profiling and the second review's rejection of individual scoring; it is not reopened by the deployment material.
4. **"Tokenized proof" is adopted only in the sense of packet anchoring.** Where the source speaks of tokenized proof, milestone verification, and tokenized audit layers, the adopted meaning is the one this system already has: hash-chained, Merkle-anchored, signed records (Proof Packets). **Milestone-token allocation, incentive tokenisation, and equity allocation remain excluded** under RFC-008's non-goals, and RFC-021 states explicitly that no token mechanism participates in autonomy. The word "token" in a deployment phase does not import a token into the core.
5. **The source deployment document was truncated, and the gap is recorded, not reconstructed.** As received, Phases 3–6 of the thirteen-phase program are largely missing (the paste jumps from Phase 2 to fragments of the transition into Phase 7). RFC-019 is drafted from the phases present; its five-phase compression is a design decision taken on the available material, not a summary of the full thirteen. If the missing phases surface, anything in them that belongs in the protocol enters as an amendment with its own review.

## Amendments and resolutions from the fifth ChessmanOS review

The fifth review produced RFC-023 through RFC-026 above, and the following amendments and resolutions, recorded here rather than by editing the earlier RFCs' text:

1. **The source's five-layer architecture (§2) is adopted as the reference layering** for implementations of RFC-014 and RFC-018: (1) Console / presentation, (2) Kernel & PCA orchestration, (3) Data & proof, (4) Integration, (5) Integrity rails. The adoption is of the layering and its communication constraint — layers communicate via the RFC-023 event contract and through packets, not shared mutable state — not of every service name or responsibility the source assigns within a layer.
2. **"Data Braid" is adopted as the name for the logical ingestion view defined in RFC-020.** The source's Data Braid is the logical view of events arriving from systems of record; that is exactly the view RFC-020's ingestion envelope defines, and it now carries that name. The adoption is terminological: it changes no behaviour in RFC-020, and the unresolved-terminology treatment of "fractal indexing" (fourth review) is unaffected.
3. **Token-related events and rails in the source are rejected, and the "market interface" is replaced.** The §2 event lists include TokenCandidate, TokenMinted, and TokenEligibility, and §2.5 proposes an Integrity Market API with token, pricing, and collateral functions. All of it is rejected, consistent with RFC-008's non-goals: RFC-023's event contract makes a stream containing token events non-conformant, and RFC-025 replaces the market interface with a **verification-and-disclosure interface only** — external parties may verify packets and, under a signed Sharing Policy, receive aggregate snapshots; nothing is priced, collateralised, or traded.
4. **The slide deck's outcome ranges and commercial figures are not adopted as results or facts.** The deck presents outcome ranges for the core metrics over fourteen-day windows, and pilot, subscription, conversion, and revenue-path figures for the commercial program. None of these is adopted: outcome ranges exist in this series only as **targets** under RFC-005 and RFC-009, commercial figures are not engineering content, and all outcome numbers in project documents are governed from this review onward by RFC-026's claims discipline — cited to packets, or labelled TARGET or FORECAST.
5. **The MBTI dyad / archetype table is narrative material; it creates no architecture.** The source's table mapping modules to function axes, archetypes, and literary and religious figures is branding and narrative framing. Agent roles in this series are stage-scoped functions under RFC-004, whose labels are informal design shorthand with no psychometric standing (recorded formally in RFC-026's register), and no dyad, archetype, or figure from the table appears in any schema, event, or profile.
6. **The source paste truncated mid-§3.1, and the gap is recorded, not reconstructed.** The agents matrix cuts off inside the Bamba Protocol entry; any material after that point — further copilot definitions, appendices, or revisions to §2 — was not reviewed. RFC-023 is drafted from §2, which arrived complete. If the remainder surfaces, it enters as an amendment with its own review, in line with the treatment of the fourth review's missing phases.

## Amendments and resolutions from the sixth ChessmanOS review

The sixth review produced RFC-027 through RFC-030 above, and the following amendments and resolutions, recorded here rather than by editing the earlier RFCs' text:

1. **CSS per-person computation in the source is rejected.** Section 5.2 of the source defines the Cognitive Soul Score as "computed per person and per team." The per-person form is **rejected**: CSS remains a loop/scope-level composite only, as fixed in the second review's amendment and reaffirmed in RFC-005, RFC-024, and RFC-026. Any implementation computing CSS for an identified person is non-conformant, and RFC-030's rollup rules restate the prohibition at the aggregation layer, where the pressure to produce person-level numbers is strongest.
2. **A fourth EADR expansion appears, and is recorded as an alias.** The source's §5.2 expands EADR as "Evidence Adjusted Decision Ratio." This is the fourth distinct expansion in the material, after the three resolved in the third review. It changes nothing: **RFC-002's Evidence Adequacy Ratio remains the sole normative definition**, and the new expansion joins the others as a recorded alias that is not used as a gate definition in this repo.
3. **The blueprint's ledger substitution is not adopted.** The final systems blueprint places the proof ledger on Hyperledger/Solana ("the Akashic Ledger"). That is a substitution for, not an extension of, this system's ledger, and it is **not adopted**: the ledger remains the Ed25519 signed chain, the RFC 9162 Merkle log, and RFC 3161 CMS/X.509 timestamps, with external anchoring optional exactly as RFC-014 and RFC-018 already provide. No RFC in this series requires, or is improved by, a public blockchain.
4. **Vendor and product selections are non-normative implementation examples.** The blueprint names specific technologies — message queues, agent orchestration frameworks, vector stores, fine-tuned classifier models, guardrail toolkits, speech transcription, 3D visualisation, graph neural network libraries. These are recorded as examples of the *kind* of component an implementer might choose; the RFCs specify contracts, schemas, event semantics, and invariants, not products. An implementation that swaps any named product for another satisfying the same contracts is conformant, and one that adopts a named product while violating a contract is not.
5. **The Younger Function Trinity's causal claims, and routing by "natural advantage," are not adopted.** The source asserts that specific function-pair alternations *cause* DLI, PCI, and flag half-life movement, and that its Atlas layer routes work to the copilot pair with the "greatest natural advantage" at each stage. Neither is adopted: routing in this series is by stage, risk, and domain under deterministic rules (RFC-004, RFC-015, RFC-023), and claims that a practice causes metric movement are governed by RFC-026 — they require pre-registered evaluation (RFC-009), not assertion by construction. The Trinity material is design narrative, in the same standing as the dyad table resolved in the fifth review.
6. **The completed copilot grid creates no new agents and no new authority.** The grid entries that arrived complete only in this review — Bamba Protocol (ritual and consent orchestration), Strategic Shadow Duel (conflict governance at Decide), Paragon Arena (performance lab), Anastasis Protocol (meaning/narrative engine), EdenBabel Protocol (value trace) — map onto existing RFC-004 stage roles (consent artefacts are RFC-024/RFC-012 material; the Shadow Duel is an RFC-016 shadow pass with a name) and grant no agent any power the series has not already allocated. **"Shadow Contracts,"** which recur in the grid's Decide-layer outputs, remain a non-goal, as resolved in RFC-021.
7. **Token fields and minting rules remain excluded.** The source's §5.1 gives the Proof Packet a `mintedTokens` relation and an Integrity Token object, its §2.3 layer writes "token mint and burn records," and its §7 states minting rules keyed to EADR and metric thresholds. All of it remains excluded under RFC-002 and RFC-008: packet schemas in this series carry **no token fields**, no layer writes mint or burn records, and no metric threshold mints anything. RFC-028's canonization — the event §7's minting rules attach to — confers a rule change and nothing else.

## Amendments and resolutions from the seventh ChessmanOS review

The seventh review produced RFC-031 above, and the following amendments and resolutions, recorded here rather than by editing the earlier RFCs' text:

1. **The seventh document's body duplicates the sixth review's material; no new architecture was abstracted from it, and this is recorded deliberately.** The document repeats the sixth review's slides, layered architecture, agents matrix, worked flows, integrity rails, Cathedral Mirror synthesis, Grand OODA Merge, deployment phases, and systems blueprint. The only new content is the appended Final Directive on rigour in abstraction. Manufacturing additional RFCs from repeated material would violate RFC-031's novelty test — complexity without a named target — so this review yields exactly one RFC, and the duplication is stated here rather than smoothed over.
2. **The module anchors' evaluation designs are adopted as the named evaluation catalogue under RFC-009.** The source's module anchors pair each module with an evaluation design; those designs are adopted as the catalogue a pre-registered plan under RFC-009 chooses from: **randomised encouragement, difference-in-differences, within-subject crossover (A/B), stepped-wedge rollout, cluster randomised trials, interrupted time series / segmented regression, matched-control pre/post, backtesting with prospective tracking, observer-blind audit.** A pre-registered plan must name one design from the catalogue or state why none fits; results claimed without a named design cannot support an M3 promotion under RFC-031.
3. **The Final Directive is adopted as a series-level standard and is operationalised by RFC-031.** Its closing line — "Abstract rigorously. Formalize precisely. Implement faithfully. Validate empirically. Verify independently." — is recorded in this index's preamble as the series' governing standard, alongside "Brain may improve; Proof Spine must authorize." Its distinction between concept, specification, implementation, and empirically validated performance is the same distinction the series footers have carried since RFC-001 ("Proposal — not implemented in v22"); RFC-031 makes that distinction named, levelled, evidence-gated, and checkable rather than a courtesy line.

## Recommended implementation order

1. **RFC-001 — ResolutionPath Ledger.** It creates the decision record that RFC-005 forecasts attach to and that RFC-006 flags resolve through. Building it first gives every later RFC its anchor object.
2. **RFC-002 — Release Mint Guard.** It hardens the release path the project already depends on, converts the existing 20-repeat validation discipline into an enforced gate condition, and adds the human consent quorum while release volumes are small and habits are still forming.
3. **RFC-003 — Dual-Verifier Divergence Gate.** The two verifiers already exist; formalising their divergence handling is mostly procedure plus gate integration, and it makes every subsequent feature safer to ship because disagreements halt instead of passing silently.
4. **RFC-004 — Stage-Scoped Agents.** Next, because RFC-003's verdict identities and RFC-005's stage attribution both build on stage identities, and least-privilege decomposition is easier before Tier 2 features add more service behaviour.
5. **RFC-005, RFC-006, RFC-007** in that order, each behind its feature flag, each evaluated on pilot evidence before becoming a default.
6. **RFC-008** remains a specification. It is reconsidered only after the Tier 2 inputs it depends on have produced real pilot data — and its hard non-goals are not reconsidered at all within the core repository.
7. **RFC-009, RFC-010, RFC-011** (Tier 1, second review) follow: RFC-009 before pilot results are reported under RFC-005, so the pre-registration discipline is in place before it is needed; RFC-011 before AI-derived inputs become load-bearing in pilot scopes; RFC-010 once packets are being handed to people outside the project.
8. **RFC-012, RFC-013** (Tier 2, second review) are prototyped behind their feature flags after their dependencies (RFC-001, RFC-003, RFC-004, RFC-011) are in place, and evaluated on pilot evidence like the other Tier 2 RFCs.
9. **RFC-014, RFC-015, RFC-017** (Tier 1, third review) follow: RFC-015 early, because its registry test protects every feature merged after it; RFC-014 before RFC-007 leaves its feature flag, since propagation needs the canonical schema; RFC-017 once RFC-011 provenance and the redaction-receipt amendment are in place, as it is the first profile that makes drafting load-bearing.
10. **RFC-016, RFC-018** (Tier 2, third review) are prototyped behind their feature flags after their dependencies (RFC-001, RFC-003, RFC-012 for RFC-016; RFC-014 for RFC-018) are in place, and evaluated on pilot evidence like the other Tier 2 RFCs.
11. **RFC-019, RFC-021** (Tier 1, fourth review) follow, before any founding pilot begins: RFC-019 because the pilots need their operating protocol before baselines can be taken under it (a baseline recorded before the protocol exists is not a Phase A baseline), and RFC-021 because the ladder and the never-autonomous list should be settled, signed configuration before any pilot pressure to automate arrives — its first real envelope, if any, is granted inside a pilot's Phase D and reviewed at that pilot's Phase E.
12. **RFC-020, RFC-022** (Tier 2, fourth review) are prototyped behind their feature flags: RFC-020 once RFC-019 Phase B needs real connectors (human-reported sources last, per its rollout), and RFC-022 only after at least two tenants have completed pilots whose Phase E packets are worth exchanging — federation before there is verified evidence to federate is plumbing without a purpose.
13. **RFC-023, RFC-026** (Tier 1, fifth review) follow, and should land before pilot evidence starts accumulating at scale: RFC-023 because the loop lifecycle and event contract are what pilot loops will actually run on — retrofitting a state machine under recorded history is far harder than starting with one — and RFC-026 because the register is cheapest to adopt before the project has a large body of its own documents to correct, and its first scheduled application is to those documents. **RFC-024** (Tier 1, fifth review) gates any behavioural-health work whatsoever: no connector, adapter, or pilot activity under that profile begins before the profile's classification, masking, consent, and crisis-escalation rules are in force.
14. **RFC-025** (Tier 2, fifth review) is prototyped behind its feature flag after RFC-023's event contract and RFC-026's register exist (its disclosures cite both), starting with the verification function only; the first Sharing Policy is granted only when a named external party has a stated purpose that aggregate snapshots actually serve.
15. **RFC-027, RFC-028** (Tier 1, sixth review) follow: RFC-027 before RFC-020's connectors produce pilot data at volume, because retrofitting a canonical unit — and confidence bands — under recorded inputs is the same trap RFC-023 avoided for loop state; RFC-028 before any pilot's first real clause change reaches canonization, because a rule change that canonizes outside the lifecycle cannot be repaired by recording it better afterwards.
16. **RFC-029, RFC-030** (Tier 2, sixth review) are prototyped behind their feature flags: RFC-029's scenarios become the standard pre-pilot exercise once RFC-023, RFC-027, and RFC-028 exist to be walked through (Scenario B additionally waits on RFC-024's masking and consent machinery), and RFC-030's aggregates after RFC-005/006 metrics are running at INSTITUTION scope — with cross-tenant CAPITAL aggregation last, on RFC-022's sequencing, and the Pattern Integrity Score having no implementation step at any point unless a future amendment adopts it.
17. **RFC-031** (Tier 1, seventh review) requires no implementation step: it takes effect as an editorial and labelling standard for the series immediately upon adoption — the Maturity column in this index and the maturity fields in each RFC's Status section are its first application. Its corpus language scan is a proposed check, not a running one, and is recorded as such wherever the discipline is described.

## What this does not change

- **v22 status.** Aletheia ProofOS Commons v22 remains exactly as validated: Classification C, development-only / pilot, score 8.39, CI runs #54 and #56 green at 11/11. This document adds no code, no tests, and no evidence to the baseline.
- **No production claim.** Nothing here makes the system production-ready, and no RFC may be cited as evidence of production readiness. Several RFCs (notably RFC-002) exist precisely to make unearned confidence harder, not to license it.
- **No implementation is implied.** All thirty-one RFCs are proposals. Tier 1 means "build next, if accepted" — it does not mean built, started, or scheduled.
- **No institution has been contacted.** The references to three founding institutional pilot partners describe the intended primary use of RFC-005 and the pilot context for the Tier 2 RFCs. No partner has been approached, committed, or promised anything by this document, and no pilot exists by virtue of being described here.
- **No external commitment.** This document creates no obligation to Mozilla, to any fellowship or grant programme, to any challenge or competition, or to any third party. Deadlines, submissions, and partner outreach are separate decisions made elsewhere.
- **Attribution and licence unchanged.** The project remains an MPL-2.0 work built by Santa Barbara Legal Clinic. If any RFC is implemented, its code and documentation carry the same licence and attribution.

---

*End of RFCs 001–031. Comments and dissent are welcome — and, per RFC-001, will be recorded rather than deleted.*
