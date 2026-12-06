// scripts/generate-design-lineage.mjs
//
// Generates the Design Lineage data module (src/server/design-lineage.ts)
// served at GET /api/lineage and rendered by the console's Design Lineage
// view. Two kinds of content, kept separate:
//
//   MECHANICAL — the cross-reference table (every RFC and the RFCs its text
//   references) and the hub table (mention counts across the corpus) are
//   extracted from the current RFC texts in docs/rfcs/, the same way Annex A
//   §§6–7 were extracted on 2026-11-30, now extended to all 62 RFCs
//   (RFC-062 included). Never hand-edit these in the output.
//
//   RECORDED — the five design families, their placement (primary/supporting
//   RFCs with the placement reasons), the per-RFC and per-family
//   implementation statuses, and the exclusion record are encoded from
//   Annex A — Family/RFC Linkage Map (2026-11-30), brought current with
//   RFC-062 and the verified build-programme state of 2026-12-02.
//
// Authorization: Annex A's content was published into the console under the
// owner's override of 2026-12-02 (recorded in Annex B §6, decision log,
// Dec 2, 2026 entry: "Overide the fact that annex is a private record").
// Family names in the console are the professional equivalents directed by
// the owner on 2026-12-02; each family record keeps the annex's original
// name in `annexName` for traceability. No filing of any kind exists for
// any family (Schedule §7); nothing here states or implies one.
//
// Statuses are truthful or the module does not ship: "implemented in shipped
// baseline" only where the mechanism runs on main today (evidence cited);
// "in build" only where a real open pull request exists (named);
// "rejected or quarantined" always carries its reason.
//
//   node scripts/generate-design-lineage.mjs           regenerate the output
//   node scripts/generate-design-lineage.mjs --check   exit 1 on drift

import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RFC_DIR = join(ROOT, "docs", "rfcs");
const TS_OUT = join(ROOT, "src", "server", "design-lineage.ts");

// ---------------------------------------------------------------------------
// Recorded content: the five families (Annex A §§1–5, as written; professional
// display names per the owner's 2026-12-02 naming direction).
// ---------------------------------------------------------------------------

const FAMILIES = [
  {
    id: "family-1",
    name: "Clause Integrity Graph",
    annexName: "Clause Scene Graph",
    titleAsWritten: "System and Method for Semantic Representation of Legal Text as a Trajectory-Aware Object Graph",
    primitive: "ClauseIntegrityGraph",
    annexPrimitive: "ClauseSceneGraph",
    coreObjects: ["ClauseIntegrityGraph", "ClauseObject", "ClauseRelationEdge", "ClauseDependencyGraph", "ClauseVersionTrajectory", "ClauseImpactSimulation", "ClauseShudderReport", "ClauseLocalEmbedding", "ClauseIntentVector", "ClauseChangeForecast", "DownstreamClauseImpact", "SemanticDependencyMap"],
    annexCoreObjects: ["ClauseSceneGraph", "ClauseObject", "ClauseRelationEdge", "ClauseDependencyGraph", "ClauseVersionTrajectory", "ClauseImpactSimulation", "ClauseShudderReport", "ClauseLocalEmbedding", "ClauseIntentVector", "ClauseChangeForecast", "DownstreamClauseImpact", "SemanticDependencyMap"],
    purpose: "Treat legal text as a structured object graph rather than flat text; clauses carry dependency, version history, trajectory, risk, and downstream impact.",
    primaryRfc: "RFC-014",
    primaryNote: "RFC-014 — Integrity Graph Schema. The graph of clause nodes and typed relation edges is specified there (ClauseNode / ClauseRelationEdge were folded into RFC-014 as a recorded amendment in round 8).",
    supporting: [
      { rfc: "RFC-055", reason: "Clause Change Impact Simulation & Commit Gate — carries the source's ClauseImpactSimulation / DownstreamClauseImpact: simulate a clause change's downstream effect, then gate the commit." },
      { rfc: "RFC-017", reason: "Legal Draft Profile — drafting bound to the clause graph and source map." },
      { rfc: "RFC-037", reason: "Regulatory Mapping & Citation Bundles — citation bundles attach to clause nodes." },
      { rfc: "RFC-007", reason: "Contradiction Propagation — contradictions travel the graph's edges." },
      { rfc: "RFC-052", reason: "Source Lineage Anchors — the source hashes the graph's nodes rest on." },
    ],
    carriedBy: [],
    notCarried: [],
    familyLinks: ["family-2", "family-5"],
    familyLinkNotes: "Family 2 (the planner debates proposed clause changes before they are committed through RFC-055's gate); Family 5 (a contradiction surge on the graph is one of the triggers that can move a matter into RFC-056's heightened-scrutiny mode).",
    disclosure: "RFC-014 first published November 29, 2026 (round 3); RFC-055 November 29, 2026 (round 11). Status: named family only — no filing (Schedule §7).",
    status: "design-only",
    statusNote: "The graph engine is specified by RFC-014/055/007/052 and sequenced as Package 5 item 3.2; Package 1's contradiction records (PRs #2–#4) anticipate its persistence layer. The graph itself is not built yet.",
  },
  {
    id: "family-2",
    name: "Constitutional Deliberation Engine",
    annexName: "Parliamentary Planner",
    titleAsWritten: "Multi-Agent Debate Architecture for Determining Smallest Lawful Tests under Recursive Constitutional Constraints",
    primitive: "ConstitutionalDeliberationEngine",
    annexPrimitive: "ParliamentaryPlanner",
    coreObjects: ["ConstitutionalDeliberationEngine", "ProposerAgent", "CriticAgent", "WitnessAgent", "RecursiveConstitution", "ConstitutionalRule", "AgentDebateMove", "DebateTrace", "SmallestLawfulTest", "DebateConvergenceResult", "ConstitutionalPatchProposal", "HumanRatificationEvent", "ConstitutionVersion"],
    annexCoreObjects: ["ParliamentaryPlanner", "ProposerAgent", "CriticAgent", "WitnessAgent", "RecursiveConstitution", "ConstitutionalRule", "AgentDebateMove", "DebateTrace", "SmallestLawfulTest", "DebateConvergenceResult", "ConstitutionalPatchProposal", "HumanRatificationEvent", "ConstitutionVersion"],
    purpose: "Run structured advisory debate constrained by a ratifiable constitution and human authority gates. Boundary stated in the source itself: the planner is advisory — it may propose; it may not approve, release, file, certify, export, issue receipts, create manifests, finalize ledgers, validate replay, or override human review.",
    primaryRfc: "RFC-012",
    primaryNote: "RFC-012 — Advisory Council Protocol (the deliberation chambers: proposer/critic/witness roles producing an advisory record).",
    supporting: [
      { rfc: "RFC-001", reason: "ResolutionPath Ledger — carries the SmallestLawfulTest field, adopted as a recorded amendment in round 8." },
      { rfc: "RFC-028", reason: "Constitution Amendment Lifecycle — the RecursiveConstitution / ConstitutionVersion / ConstitutionalPatchProposal line: how the rule-book itself changes, by ratification." },
      { rfc: "RFC-062", reason: "Rule Template System — the constitution/rule line carried forward: the Parliamentary Planner's rule section, carried publicly by RFC-028's line and now RFC-062 (published 2026-11-30, after Annex A was written; placed here to bring the map current)." },
      { rfc: "RFC-039", reason: "Supervision Record — the source's HumanRatificationEvent was adopted in round 13 as the Human Ratification Record inside the supervision record: ratification preserves advisory origin and is not authority." },
      { rfc: "RFC-011", reason: "Model & Prompt Provenance — DebateTrace is a provenance record." },
      { rfc: "RFC-051", reason: "Advisory Synthesis Posture — how debate output becomes a review-ready synthesis without gaining authority." },
    ],
    carriedBy: [],
    notCarried: [],
    familyLinks: ["family-1", "family-3", "family-5"],
    familyLinkNotes: "Family 1 (debates clause changes); Family 3 (a debate trace is exactly the kind of reasoning chain the packet design encapsulates); Family 5 (the source's HigherOrderWitnessRequest is an escalation the risk-mode RFC also recognises).",
    disclosure: "RFC-012 first published November 29, 2026 (round 2). Status: named family only — no filing.",
    status: "in-build",
    statusNote: "RFC-073 Typed Advisory Roles (specification PRs #19–#21) adopts RFC-012's record as its output form; RFC-068 (PRs #29–#30) carries SmallestLawfulTest into advisory output; RFC-064 (PRs #11–#12) carries the deliberation trace. The family's rule-book line is running: RFC-062's registry is baseline, and RFC-028's amendment lifecycle is wired into the server (persistence, routes, and the console's Constitution page), so ratified amendments — and RFC-062's citations of them — resolve against live records.",
  },
  {
    id: "family-3",
    name: "Lineage Packets",
    annexName: "EdenBabel Packets",
    titleAsWritten: "Cryptographic Encapsulation of Generative Reasoning Chains for Governance Integrity Minting",
    primitive: "LineagePacket",
    annexPrimitive: "EdenBabelPacket",
    coreObjects: ["LineagePacket", "PacketInputPrompt", "OODATrace", "AgentReasoningTrace", "ReferencedSourceHash", "SourceBinding", "FinalOutputHash", "HumanDecisionBinding", "PacketHash", "PacketMerkleRoot", "PacketSignature", "PacketVerificationStatus", "VerificationEligibilityGate"],
    annexCoreObjects: ["EdenBabelPacket", "PacketInputPrompt", "OODATrace", "AgentReasoningTrace", "ReferencedSourceHash", "KanonSourceBinding", "FinalOutputHash", "HumanDecisionBinding", "PacketHash", "PacketMerkleRoot", "PacketSignature", "PacketVerificationStatus", "VerificationEligibilityGate"],
    purpose: "Bind input prompt, reasoning traces, referenced source hashes, final output, and human decision into a reviewable, hashable, replayable packet. The source's own buyer-safe translation renames \"MintGate\" to \"VerificationEligibilityGate\" and defers tokenisation.",
    primaryRfc: null,
    primaryNote: "None — not adopted as a separate mechanism. The packet's substance was already specified before the family was ever named in the series; its parts live in the implemented baseline and the RFCs listed as carriers.",
    supporting: [],
    carriedBy: [
      { rfc: "RFC-011", reason: "Model & Prompt Provenance — PacketInputPrompt, AgentReasoningTrace, FinalOutputHash as lineage." },
      { rfc: "RFC-052", reason: "Source Lineage Anchors — ReferencedSourceHash, SourceBinding." },
      { rfc: "RFC-013", reason: "Counterfactual Replay — the packet's replayability." },
      { rfc: "RFC-018", reason: "Replayable Read Models & Verify-Before-Dependence — the packet's replayability." },
      { rfc: "RFC-010", reason: "Proof Pack Export Profile — the form in which such a packet leaves the system." },
      { rfc: "RFC-034", reason: "Witness Attestations — HumanDecisionBinding, with the recorded separation that witnessing is not approving." },
    ],
    notCarried: ["The \"minting\" vocabulary and any VerificationToken — the series' gate (RFC-002) is a decision, not a mint."],
    familyLinks: ["family-2", "family-1"],
    familyLinkNotes: "Family 2 (debate traces as packet contents); Family 1 (clause-graph states are packet contents at export).",
    disclosure: "Component RFCs published November 29, 2026 (rounds 1–11). Status: named family only — no filing; no standalone specification existed when Annex A was written; the packet as a bound object is now specified by RFC-074.",
    status: "baseline",
    statusNote: "The packet's substance — signed chains, Merkle log, timestamps, provenance, replay, proof-pack export — is the shipped baseline (Annex A §3). The packet as a single bound object is specified by RFC-074 (specification PRs #17–#18) and builds after RFC-066.",
  },
  {
    id: "family-4",
    name: "Privacy-Preserving Learning Signals",
    annexName: "Noöspheric Coupling",
    titleAsWritten: "Distributed System for Modulating Local Autonomy Loops via Aggregated Collective Cognition Fields",
    primitive: "PrivacyPreservingLearningSignal",
    annexPrimitive: "PrivacyPreservingWisdomField",
    coreObjects: ["LocalPrivateLoop", "PublicPatternField", "MeaningGradient", "ShadowFlagPattern", "GlitchCrossReference", "IgnitionBloom", "ConstitutionalPatchBroadcast", "PatternWeightUpdate", "PrivacyPreservingLearningSignal", "SectorResolutionMap", "AnomalyCommonalityCheck", "WisdomFieldQuery"],
    annexCoreObjects: ["LocalPrivateLoop", "PublicPatternField", "MeaningGradient", "ShadowFlagPattern", "GlitchCrossReference", "IgnitionBloom", "ConstitutionalPatchBroadcast", "PatternWeightUpdate", "PrivacyPreservingLearningSignal", "SectorResolutionMap", "AnomalyCommonalityCheck", "WisdomFieldQuery"],
    purpose: "Allow legal workflow loops to learn from aggregated patterns without exposing private client text, privileged material, or matter-specific facts — \"share meaning gradients, not raw privileged text.\"",
    primaryRfc: null,
    primaryNote: "None — the family's original mechanism (a collective-cognition field) was rejected in round 11, and that rejection stands for the field mechanism: the proposed registry contained no measurable mechanism (no definition of a \"meaning gradient\" or a \"field\" that could be computed, tested, or replayed). The family's legitimate need is carried in bounded, measurable form by the RFCs listed as carriers — and on 2026-12-03 the owner directed that bounded form built (BUILD EVERYTHING), reversing the family's rejected status; RFC-046 shipped as the Learning Signals build (PR #66).",
    supporting: [],
    carriedBy: [
      { rfc: "RFC-046", reason: "Institutional Learning Signals & Aggregate Benchmarks — learning across matters in aggregate, minimum-cohort, non-attributed form: the measurable residue of this family." },
      { rfc: "RFC-030", reason: "Graph-Level Aggregation — combined figures with small groups hidden, never reversible to a person." },
      { rfc: "RFC-022", reason: "Cross-Institution Federation — what may move between institutions: evidence, not scores." },
      { rfc: "RFC-006", reason: "Risk Flag Half-Life — the ShadowFlagPattern idea in measurable form: flags that decay." },
    ],
    notCarried: ["PublicPatternField, MeaningGradient, WisdomFieldQuery, IgnitionBloom — names without definitions."],
    familyLinks: ["family-2", "family-5"],
    familyLinkNotes: "Family 2 (ConstitutionalPatchBroadcast presupposes the planner's constitution lifecycle, RFC-028); Family 5 (AnomalyCommonalityCheck is a cross-matter signal of the kind RFC-046 governs).",
    disclosure: "The partial carriers were published November 29, 2026 (rounds 1, 6, 9). The family name itself appears only in the source material and in Annex A. Status: named family only — no filing. The wisdom-field mechanism remains excluded on the record (see the exclusion record); the bounded learning-signals mechanism is built.",
    status: "console",
    statusNote: "Built in its bounded form under the owner's BUILD EVERYTHING direction of 2026-12-03: RFC-046's aggregate learning signals run in the console's Learning view today — minimum-cohort suppression, no raw matter content, no per-person anything (PR #66). The wisdom-field mechanism itself (PublicPatternField, MeaningGradient, WisdomFieldQuery, IgnitionBloom) remains excluded: no measurable mechanism was ever defined for it — see the exclusion record.",
  },
  {
    id: "family-5",
    name: "Matter Risk Mode Controller",
    annexName: "Chronos Kairos Controller",
    titleAsWritten: "Bi-Modal Control System for Switching Between Routine Optimization and Crisis Reconstitution in Generative Workflows",
    primitive: "MatterRiskModeController",
    annexPrimitive: "ChronosKairosController",
    coreObjects: ["MatterRiskModeController", "ChronosMode", "KairosMode", "CrisisWatchdog", "ContradictionSurge", "UncertaintySpike", "ModeSwitchEvent", "AutomationPause", "SearchSpaceExpansion", "HigherOrderWitnessRequest", "StabilizationCheck", "BaselineReconstitution", "ReturnToChronosDecision"],
    annexCoreObjects: ["ChronosKairosController", "ChronosMode", "KairosMode", "CrisisWatchdog", "ContradictionSurge", "UncertaintySpike", "ModeSwitchEvent", "AutomationPause", "SearchSpaceExpansion", "HigherOrderWitnessRequest", "StabilizationCheck", "BaselineReconstitution", "ReturnToChronosDecision"],
    purpose: "Switch between routine optimisation and crisis reconstitution when contradiction, uncertainty, redaction, source, or authority-risk thresholds are breached. Boundary stated in the source: crisis mode may pause, widen search, and escalate; it may not independently approve, release, file, certify, or finalize.",
    primaryRfc: "RFC-056",
    primaryNote: "RFC-056 — Matter Risk Mode: Heightened-Scrutiny State & Stabilisation. The source's Chronos/Kairos names were dropped in round 11; what was kept is the measured mechanism — a signed, matter-level mode state, entered on recorded triggers, exited only by human-judged stabilisation.",
    supporting: [
      { rfc: "RFC-042", reason: "Rubber-Stamp Risk Signals & Added Friction — signal classes that feed mode entry." },
      { rfc: "RFC-039", reason: "Supervision Record — supervision inside the heightened state." },
      { rfc: "RFC-040", reason: "Supervision Quality Verdict — supervision inside the heightened state." },
      { rfc: "RFC-021", reason: "Bounded Autonomy & Escalation Ladder — AutomationPause and escalation semantics." },
      { rfc: "RFC-058", reason: "Manual Path & Degraded-Mode Operation — the system-side analogue: when the system degrades, work goes manual; when the matter degrades, it enters risk mode; the gate is invariant in both." },
    ],
    carriedBy: [],
    notCarried: [],
    familyLinks: ["family-1", "family-2"],
    familyLinkNotes: "Family 1 (contradiction surges originate on the clause graph); Family 2 (HigherOrderWitnessRequest escalates into the chambers).",
    disclosure: "RFC-056 first published November 29, 2026 (round 11). Status: named family only — no filing.",
    status: "console",
    statusNote: "RFC-056 is built and runs in the console today (PR #166): matter risk mode is a signed, matter-level heightened-scrutiny state, entered on recorded triggers, exited only by human-judged stabilisation. An adviser may recommend entry; only policy and an authorised human record it.",
  },
];

// ---------------------------------------------------------------------------
// Recorded content: per-RFC implementation status (verified 2026-12-02;
// corrected 2026-12-05 for the builds merged since — PRs #66, #157,
// #163, #166 — and for the owner's BUILD EVERYTHING direction of
// 2026-12-03, under which no family or RFC remains recorded as
// rejected: the mechanisms that stay excluded (the wisdom-field
// mechanism, the computed scores) are carried in the exclusion record
// below, not as a rejected status on a family or an RFC).
// Default is "design-only". `vehicle` names the build-programme vehicle or
// records the gap. Baseline entries cite the code that runs today.
// ---------------------------------------------------------------------------

const STATUS = {
  "RFC-001": { status: "baseline", evidence: "src/server/proofspine/ledger.ts; src/server/proofspine/records.ts — the signed ledger chain every matter writes is the ResolutionPath ledger in running form." },
  "RFC-002": { status: "baseline", evidence: "core/gate-decision.js; src/server/proofspine/evaluate.ts — the deterministic release gate decides every release on main today." },
  "RFC-008": { status: "design-only", vehicle: "Build programme batch 10 — score-free snapshots of record state, under the owner's recorded decision of 2026-12-03 (BUILD EVERYTHING: RFC-008 enters the programme in score-free form). The computed integrity score itself remains M0-quarantined — never computed, shown, or exported, including under a new name (see the exclusion record)." },
  "RFC-010": { status: "baseline", evidence: "src/server/proofspine/export.ts; src/server/proofspine/export-v2.ts — proof-pack export (v1 and v2 packages) ships and is verified offline." },
  "RFC-013": { status: "baseline", evidence: "src/server/proofspine/replay.ts; POST /api/evaluations/:evaluationId/replay — event-chain replay runs in the console today." },
  "RFC-018": { status: "baseline", evidence: "src/server/proofspine/replay.ts; core/verify-core.js; verifier/python/aletheia_verify.py — replayable read models and verify-before-dependence are the shipped verification flow." },
  "RFC-033": { status: "baseline", evidence: "Consent records are read by the deterministic gate on main: a release with valid approval but invalid or revoked consent fails (core/gate-decision.js and its gate tests)." },
  "RFC-028": { status: "baseline", evidence: "src/server/domain/constitution.ts; src/server/domain/constitution-store.ts; migrations/027_constitution_lifecycle.sql; migrations/pg/033_constitution_lifecycle.sql — the amendment lifecycle runs in the server: persisted proposals, immutable versions and ratification events, worked through the console's Constitution page; a proposal is inert until a different authorised human ratifies it." },
  "RFC-041": { status: "console", evidence: "src/server/domain/readiness.ts — readiness as states and counts (never a composite score): the per-matter readiness checklist is served at GET /api/matters/:id/readiness and in the portfolio view. The Proof Readiness Index as a composite score remains M0-quarantined (see the exclusion record)." },
  "RFC-016": { status: "baseline", evidence: "src/server/domain/shadow-review.ts; core/gate-decision.js (the shadow.review gate check) — pre-execution shadow review runs inside the gate today (PR #157)." },
  "RFC-046": { status: "console", evidence: "src/server/learning/learning-signals.ts; migrations/018_learning_reports.sql — aggregate learning signals with minimum-cohort suppression run in the console's Learning view (PR #66)." },
  "RFC-056": { status: "console", evidence: "src/server/domain/matter-risk-mode.ts; migrations/013_v23_matter_risk_mode.sql — the signed matter-level risk mode state runs in the console today (PR #166)." },
  "RFC-062": { status: "baseline", evidence: "src/server/domain/rule-templates.ts; migrations/014_rule_template_registry.sql — the rule template registry runs on main today (PR #163)." },
};

const VEHICLES = {
  "RFC-007": "Package 5 item 3.3 (Authority and Contradiction Engine) over item 3.2's graph; Package 1 A1 contradiction records (PRs #2–#4) anticipate it.",
  "RFC-011": "Parts carried by RFC-064 (Package 4, PRs #11–#12) and RFC-067 (Package 3, PRs #27–#28); no standalone build vehicle.",
  "RFC-012": "Builds with RFC-073 Typed Advisory Roles (Package 5 item 3.12; specification PRs #19–#21) — RFC-073 adopts RFC-012's record as its output form.",
  "RFC-014": "Package 5 item 3.2 — Clause Integrity Graph engine; first in the state-3 build sequence.",
  "RFC-016": "Built: PR #157 merged pre-execution shadow review (src/server/domain/shadow-review.ts); governs Package 5 item 3.7's simulations with RFC-050.",
  "RFC-017": "Extended by RFC-070 Redline Turn Objects (Package 3, PR #25).",
  "RFC-019": "Operating protocol, not a software feature — Pilot 001 already runs under it in part.",
  "RFC-028": "Built: the domain ledger (src/server/domain/constitution.ts) is wired into the server — persistence (migrations 027 / pg 033), routes, and the console's Constitution page. Recorded rollout steps remain: Proof Pack export of entry chains, offline-verifier replay, and a trial-period mechanism.",
  "RFC-030": "Aggregation substance has no build vehicle yet; its Pattern Integrity Score element is quarantined (see the exclusion record).",
  "RFC-034": "Related mechanism in build: PR #32 (transparency-log checkpoint witness co-signing, Phase 2). The attestation record itself has no build vehicle yet.",
  "RFC-035": "Package 5 item 3.9 — post-release learning (with RFC-046 and RFC-057).",
  "RFC-036": "Related mechanism in build: PR #34 (revocation registry, Phase 3). No standalone build vehicle yet.",
  "RFC-039": "Builds with Package 5 item 3.12 (the RFC-012/028 line) — it carries Family 2's Human Ratification Record.",
  "RFC-042": "Feeds RFC-056 mode entry (Package 5 item 3.4); no standalone build vehicle.",
  "RFC-046": "Built: PR #66 merged the Learning Signals build (src/server/learning/); also the bounded carrier of Family 4's legitimate need.",
  "RFC-050": "Governs Package 5 item 3.7's simulations (with RFC-016); no standalone build vehicle.",
  "RFC-051": "Builds with Package 5 item 3.12 (the RFC-012/028 line).",
  "RFC-052": "Builds with Package 5 item 3.2 — the anchors the graph's nodes rest on.",
  "RFC-055": "Builds on RFC-014 in Package 5 item 3.2 — the simulation sits on the graph and stays advisory: it proposes impact, the gate decides.",
  "RFC-056": "Built: PR #166 merged the Matter Risk Mode build (src/server/domain/matter-risk-mode.ts).",
  "RFC-057": "Package 5 items 3.6/3.9 — governed memory deltas (with RFC-061).",
  "RFC-058": "The system-side analogue of RFC-056; no separate build vehicle.",
  "RFC-061": "Package 5 item 3.6 — governed advisory memory (with RFC-057); its snapshot reconciles with RFC-067's Retrieval Snapshot.",
  "RFC-062": "Built: PR #163 merged the Rule Template System (src/server/domain/rule-templates.ts).",
};

// ---------------------------------------------------------------------------
// Recorded content: the exclusion record. These mechanisms are recorded with
// their reasons and are NOT built. Presenting this record is the honest
// implementation of Annex A's own exclusions.
// ---------------------------------------------------------------------------

const EXCLUSIONS = [
  { name: "Family 4's wisdom-field mechanism (PublicPatternField, MeaningGradient, WisdomFieldQuery, IgnitionBloom)", reason: "Rejected on the record in round 11 (Annex A §4): the proposed registry contained no measurable mechanism — no definition of a meaning gradient or a field that could be computed, tested, or replayed. A computed collective-cognition field is a score without a measure.", source: "Annex A §4; implementation map item 4.10" },
  { name: "Pattern Integrity Score (RFC-030's title element)", reason: "M0 quarantine — never computed, shown, or exported, including under a new name.", source: "RFC-031; implementation map item 4.2" },
  { name: "Compliance Load Index", reason: "M0 quarantine — as a computed, shown, or exported quantity it is excluded; descriptive prose is not the index.", source: "RFC-031; implementation map item 4.3" },
  { name: "Fractal indexing", reason: "M0 quarantine. Anything built in this area is built on RFC-014's ordinary graph, not on a fractal schema.", source: "RFC-031; implementation map item 4.4" },
  { name: "Computed metric indices — DLI, PCI, EADR, CSS, flag half-life, Belief Shift Delta — as scores", reason: "M0 quarantine: none is computed, stored, or displayed. CSS (\"Cognitive Soul Score\") is excluded outright — a per-cognition score is the quarantined pattern in its purest form. What survives is decision latency recorded raw, in hours, never indexed.", source: "Implementation map item 4.5" },
  { name: "Per-person scores", reason: "Excluded: scoring people is not product content.", source: "Standing exclusion list, 2026-12-02" },
  { name: "Token, exchange, and market mechanics (Integrity Tokens, token minting, ChessmanDEX trading, proof markets, validator networks)", reason: "Deferred by the canon's own §29 and by the ChessmanDEX scope: not part of the current product's authority model; they return, if ever, only behind a verified proof standard and a regulatory posture that does not yet exist.", source: "Implementation map item 4.7" },
  { name: "Lineage-packet \"minting\" vocabulary and any VerificationToken", reason: "Token mechanics rule: Annex A §3 records the series' position — the gate is a decision, not a mint. The packet itself is specified by RFC-074.", source: "Annex A §3; implementation map item 4.8" },
  { name: "Cathedral Mirror™, MBTI model personas, Shadow Spiral / archetype mapping of persons, IFS-based modelling", reason: "Psyche diagnosis and typing exclusion (canon §29 CUT list): personality typing of people or models is not product content.", source: "Implementation map item 4.9" },
  { name: "Chain-repair records (reattach/repair hashes that would rewrite a broken chain into consistency)", reason: "Canon §22 doctrine: a broken event chain cannot be repaired by inventing a matching final record; a mismatch is itself evidence. The sanctioned continuity mechanism is RFC 4998 evidence-record renewal, which is built.", source: "Implementation map item 4.11" },
  { name: "\"Self-driving institution\" / autonomous-counsel framing", reason: "Canon §29 CUT list — excluded from the product story and from any build: the product's claim is the opposite (advisory cognition under human authority).", source: "Implementation map item 4.12" },
  { name: "The five named families as patent claims", reason: "No filings exist (Schedule §7: none on record). The families' mechanisms are mapped and built on their merits; nothing is stated anywhere as filed, pending, or granted.", source: "Implementation map item 4.1" },
];

const COMPLETENESS =
  "Every one of the 62 RFCs appears in the cross-reference table with its outbound links, regenerated from the current RFC texts; every named family appears with its placement, its partial coverage where no primary RFC exists, and its links to the other families. Two families (Lineage Packets and Privacy-Preserving Learning Signals) have no primary RFC — that is a recorded outcome of the review process, not a gap in this map: the Lineage Packets substance is distributed across the baseline and six named RFCs, and the learning-signals family's original field mechanism was rejected with reasons and stays excluded, while its legitimate need is carried in bounded form by RFC-046, RFC-030, RFC-022, and RFC-006 — the bounded form the owner directed built on 2026-12-03. RFC-062 (Rule Template System), published after Annex A was written, is placed under Family 2's constitution/rule line. No RFC in the series is an orphan in the source record, and each family touches at least two others through shared RFCs.";

// ---------------------------------------------------------------------------
// Mechanical extraction: links + mention counts from the current RFC texts.
// ---------------------------------------------------------------------------

const registry = JSON.parse(readFileSync(join(RFC_DIR, "registry.json"), "utf8"));
const titles = new Map(registry.rfcs.map((r) => [r.id, r.title]));
// The lineage map covers RFC-001–RFC-062 by design (its data module and
// tests assert exactly that set). RFC files numbered above 062 (RFC-069
// was published to the corpus on 2026-12-03) are out of scope for this
// map and are ignored here; the guard below still fails if any file in
// the covered 001–062 range is missing or duplicated.
const files = readdirSync(RFC_DIR)
  .filter((f) => /^\d{3}-.*\.md$/.test(f) && Number(f.slice(0, 3)) >= 1 && Number(f.slice(0, 3)) <= 62)
  .sort();
if (files.length !== 62) throw new Error(`expected 62 RFC files in the covered range 001-062, found ${files.length}`);

const mentions = new Map(); // target id -> total in-text references across the corpus (incl. self)
const rfcs = files.map((file) => {
  const num = file.slice(0, 3);
  const id = `RFC-${num}`;
  const text = readFileSync(join(RFC_DIR, file), "utf8");
  const found = text.match(/RFC-(\d{3})\b/g) ?? [];
  const counts = new Map();
  for (const m of found) counts.set(m, (counts.get(m) ?? 0) + 1);
  for (const [target, n] of counts) mentions.set(target, (mentions.get(target) ?? 0) + n);
  const links = [...counts.keys()].filter((t) => t !== id).sort();
  return { id, title: titles.get(id) ?? "", file: `docs/rfcs/${file}`, links };
});
for (const rfc of rfcs) rfc.mentions = mentions.get(rfc.id) ?? 0;

const hubs = [...rfcs]
  .sort((a, b) => b.mentions - a.mentions || a.id.localeCompare(b.id))
  .slice(0, 10)
  .map((r) => ({ id: r.id, title: r.title, mentions: r.mentions }));

// Family membership per RFC, derived from the recorded placements above.
const membership = new Map();
for (const fam of FAMILIES) {
  const add = (rfcId, role) => {
    if (!membership.has(rfcId)) membership.set(rfcId, []);
    membership.get(rfcId).push({ family: fam.id, role });
  };
  if (fam.primaryRfc) add(fam.primaryRfc, "primary");
  for (const s of fam.supporting) add(s.rfc, "supporting");
  for (const c of fam.carriedBy) add(c.rfc, "carried");
}
for (const rfc of rfcs) {
  const st = STATUS[rfc.id] ?? { status: "design-only" };
  rfc.status = st.status;
  if (st.evidence) rfc.evidence = st.evidence;
  if (st.reason) rfc.reason = st.reason;
  const vehicle = st.vehicle ?? VEHICLES[rfc.id];
  if (vehicle) rfc.vehicle = vehicle;
  rfc.families = membership.get(rfc.id) ?? [];
}

// ---------------------------------------------------------------------------
// Emit the typed module.
// ---------------------------------------------------------------------------

const header = `// GENERATED by scripts/generate-design-lineage.mjs — do not edit by hand.
// Regenerate: node scripts/generate-design-lineage.mjs   Drift gate: --check
// (also covered by tests/unit/design-lineage.test.ts).
//
// The Design Lineage record: the five design families of Annex A — Family/RFC
// Linkage Map (2026-11-30) — their placement across the 62 public Requests
// for Comments (RFCs), the hub and cross-reference tables regenerated from
// the current RFC texts, a truthful implementation status per RFC and per
// family, and the exclusion record (mechanisms recorded with reasons, never
// built). Published into the console under the owner's override of
// 2026-12-02 (Annex B §6 decision log, Dec 2, 2026 entry). Family names are
// the professional equivalents directed by the owner on 2026-12-02; each
// family's annexName keeps the original name for traceability. No filing of
// any kind exists for any family; nothing here states or implies one.

export type LineageStatus = "baseline" | "console" | "in-build" | "design-only" | "rejected";

export interface LineageSupportingRfc {
  rfc: string;
  reason: string;
}

export interface LineageFamily {
  id: string;
  name: string;
  annexName: string;
  titleAsWritten: string;
  primitive: string;
  annexPrimitive: string;
  coreObjects: string[];
  annexCoreObjects: string[];
  purpose: string;
  primaryRfc: string | null;
  primaryNote: string;
  supporting: LineageSupportingRfc[];
  carriedBy: LineageSupportingRfc[];
  notCarried: string[];
  familyLinks: string[];
  familyLinkNotes: string;
  disclosure: string;
  status: LineageStatus;
  statusNote: string;
}

export interface LineageRfcFamily {
  family: string;
  role: "primary" | "supporting" | "carried";
}

export interface LineageRfc {
  id: string;
  title: string;
  file: string;
  links: string[];
  mentions: number;
  status: LineageStatus;
  evidence?: string;
  reason?: string;
  vehicle?: string;
  families: LineageRfcFamily[];
}

export interface LineageHub {
  id: string;
  title: string;
  mentions: number;
}

export interface LineageExclusion {
  name: string;
  reason: string;
  source: string;
}

export interface DesignLineage {
  generatedBy: string;
  source: string;
  authorization: string;
  completeness: string;
  families: LineageFamily[];
  rfcs: LineageRfc[];
  hubs: LineageHub[];
  exclusions: LineageExclusion[];
}

`;

const data = {
  generatedBy: "scripts/generate-design-lineage.mjs",
  source: "Annex A — Family/RFC Linkage Map (2026-11-30), §§1–8; cross-references regenerated from docs/rfcs/ at generation time; statuses verified against the build programme on 2026-12-02 and corrected 2026-12-05.",
  authorization: "Owner override, 2026-12-02: Annex A's content is authorized for code and console display (Annex B §6 decision log, Dec 2, 2026 entry). Professional family names per the owner's naming direction of 2026-12-02.",
  completeness: COMPLETENESS,
  families: FAMILIES,
  rfcs,
  hubs,
  exclusions: EXCLUSIONS.map(({ name, reason, source }) => ({ name, reason, source })),
};

const out = header + `export const DESIGN_LINEAGE: DesignLineage = ${JSON.stringify(data, null, 2)};\n`;

if (process.argv.includes("--check")) {
  const current = existsSync(TS_OUT) ? readFileSync(TS_OUT, "utf8") : "";
  if (current !== out) {
    console.error("DRIFT: src/server/design-lineage.ts differs from a fresh regeneration. Run: node scripts/generate-design-lineage.mjs");
    process.exit(1);
  }
  console.log("OK: design lineage matches the recorded map and the RFC texts on disk.");
} else {
  writeFileSync(TS_OUT, out);
  console.log(`Wrote ${TS_OUT} (${rfcs.length} RFCs, ${FAMILIES.length} families, ${EXCLUSIONS.length} exclusions).`);
}
