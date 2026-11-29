# Version history — Aletheia ProofOS V1 to v22

Founding institution: **Santa Barbara Legal Clinic**.
Historical development period: **2026**.
Product category: Supervised Proof Infrastructure for Regulated
Institutional Work.

Foundational architectural doctrine:

> The Brain may improve the work.
> Humans may approve the work.
> Only the Proof Spine may authorize release.
> Everything released must be replayable.

This page records how Aletheia ProofOS got here, from the first proof
architecture (V1) to the current submission (v22). **v22 is the current
version and the one evaluators should run.** The earlier versions are the
history of the work, not the submission.

Two eras, kept distinct. **V1–V15 is documented design and architecture
lineage** — recovered records, specifications and codeseeds. Those versions
have no test scores, coverage figures or mutation numbers, and none are
invented here: each is presented by its documented contribution and its
source document. **v16 is a demo pilot; v17–v22 is working software with
measured verification** — every figure for those versions comes from that
version's own final report or README, cited per row. Where a figure comes
from a later document rather than the version's own report, that is stated.

A note on scores: the working-software versions were not all scored on
the same scale. v16–v20 were judged on an eight-dimension scale (each
dimension 0–10). v21's own report gives 8.5 on that same scale; the 7.53
figure for v21 is a retrospective rescoring on v22's weighted framework,
done when v22 was built. v22 scores 8.39 on that framework. The scores
are useful for showing direction, not for precise comparison across
versions.

## At a glance

| Version | Historical identity | Principal contribution |
|---|---|---|
| V1.0 | Aletheia ProofOS by SolomonAI | Foundational proof architecture |
| V2.0 | Cognitive Engine and Proof Primitives | Separation of advisory intelligence from authority |
| V3.0 | Aletheia ProofOS Enterprise | Deterministic production proof infrastructure |
| V4.0 | Infrastructure Strength | Enterprise infrastructure and cryptographic hardening |
| V5.0 | Supervision and Institutional Learning | Governed human supervision, learning and evidence custody |
| V6.0 | InfraR&D Operational Kernel | Mathematical and operational intelligence |
| V7.1 | InfraR&D LiquidIT L7 | Operational state intelligence and readiness assessment |
| V8.1 | EnBanc Integrated Codeseed | Constitutional integration |
| V8.2 | EnBanc AgentCounselor API | Human authority and legal category governance |
| V8.3 | EnBanc Selective Integration | Consolidation of compatible engineering modules |
| V8.4 | EnBanc Supervision Quality Apex | Verifiable quality of human supervision |
| V9.0 | EnBanc Apex Synthesis | Security hardening and architectural consolidation |
| v10 | Aletheia ProofOS v10 — Runtime Mechanics and Engineering Constitution | Runtime mechanics: system of record, deterministic release gates, replay from EventLog |
| V11.9 | ProofOS 11.9 | Integrated regulated decision infrastructure |
| V12.0 | Apex Integrated Architecture Canon | Constitutional and architectural unification |
| V12.9 | ProofOS v12.9 | Cryptographic proof and security architecture |
| V13.1 | ChessmanOS Grand Unified | Governed cognitive infrastructure |
| V13.2 | Grand Unified Codeseed | Comprehensive system integration |
| V13.3 | Grand Unified Full Codeseed | Reproducible source integrity and verification |
| V14.0 | Enterprise Authority Fabric | Enterprise security and deterministic authority baseline |
| V15.0 | Commercial Nexus | Commercial orchestration of five principal kernels |
| v16 | Unified AgentCounselor | Codespaces demo pilot; nine release gates; synthetic data only |
| v17 | — | First working software; 187 tests green; mutation 34/34 |
| v18 | — | In-progress rebuild; 189/190 tests; dimensions 1–4/10 |
| v19 | — | Evidence format v2; 100/100 conformance; mutation 45/47 |
| v20 | — | 8.0/10; 314 tests green; mutation 47/47 |
| v21 | — | 536 tests green; mutation 55/55; full Postgres cutover |
| v22 | — | 8.39/10; first fully green CI run (#31, 10/10) — current |

The descriptive names for some earlier releases are reconstructed from
their documented functions rather than confirmed official release
titles. LiquidIT L7 was an integrated development branch, not
necessarily a standalone ProofOS V7 release.

## V1–V15: documented design and architecture lineage

The recovered records establish several distinct development
generations, although some internal development branches used
independent version numbers. This section distinguishes documented
releases from partially recovered historical versions rather than
inventing missing milestones. No test counts, coverage figures or
scores exist for these versions, and none are claimed.

### V1.0 — Aletheia ProofOS by SolomonAI

Foundational architecture. The first recovered full-stack reference
implementation established the central proposition that institutional
decisions should produce reviewable and reproducible proof records
rather than merely AI-generated answers. Components: AgentCounselor
Console, ProofOS API, dual Spine architecture, structured matter
intake, evidence mapping, human approval workflow,
ReleaseGateEvaluation, VerificationManifest, ExportReceipt,
MatterLedgerRecord, ReplayResult, AuditPacket. The reference
implementation included shared TypeScript contracts, an in-memory
proof store, API scaffolding, a Prisma database schema scaffold and
demonstration workflows. Historical significance: proof infrastructure
as the product, rather than AI intelligence itself.

Source documents: `Aletheia ProofOS by SolomonAI.docx`;
`Aletheia ProofOS by SolomonAI AgentCounselor.docx`. The recovered
document identifies the reference implementation as version 1.0.0,
although it is itself a reconstruction of earlier work.

### V2.0 — Cognitive Engine and Proof Primitives

Separation of cognition and authority. An isolated Python cognitive
engine for evidence mapping, candidate drafting, analytical reasoning
and recommendations. The Version 3 architecture preserved selected
Version 2 primitives while restricting cognitive services to advisory
functions. Contributions: advisory cognitive engine, structured
recommendation contracts, evidence classification, candidate drafting,
decision support, separation of cognitive processing from proof
authority. Historical significance: the distinction between a system
capable of reasoning and a system authorized to produce institutional
consequences.

Recovered source: `Aletheia Repository 3.0 3(1).docx`. The Version 3
documentation identifies Version 2 as an isolated cognitive worker
rather than a competing institutional authority system.

### V3.0 — Aletheia ProofOS Enterprise

Production Proof Spine. A major architectural transition from
conceptual infrastructure to an enterprise-oriented software monorepo,
whose purpose was to make the proof process executable rather than
merely descriptive. Contributions: deterministic release gates,
canonical hashing, event chain validation, advisory boundary
enforcement, signed export receipts, replay validation, shared proof
contracts, AgentCounselor Console, ProofOS Binder, Public Verifier,
Prisma persistence architecture, institutional audit workflows.
Version 3 preserved compatible Version 2 primitives while establishing
the Proof Spine as the canonical institutional authority.

V3.1 through V3.5 added repository deployment preparation,
cryptographic refactoring, advisory mirror integration and stronger
monorepo organization. The V3.2 records explored Merkle structures,
WebAuthn and cryptographic anchoring as additional trust
infrastructure. Historical significance: the production authority
architecture inherited by later generations.

Source documents: `$aletheia-proofos-v3-enterprise.docx`;
`Aletheia Repository 3.0 3(1).docx`; `sblc-aletheia-proofos-cloud.pdf`.

### V4.0 — Infrastructure Strength

Enterprise infrastructure expansion around the existing Proof Spine.
It also developed the SolomonAI Enterprise Mirror, which reflected
institutional work without acquiring institutional authority.
Contributions: SolomonAI advisory mirror, Binder shadow architecture,
claim mapping, mathematical verification research, infrastructure
boundary enforcement, cryptographic architecture refinement,
enterprise API development, integration of advisory computation.
Version 4.1 proof corrections were subsequently identified as
mandatory hardening rules in the EnBanc integrated architecture.
Historical significance: expanded enterprise infrastructure while
preserving the authority established by Version 3.

Source document: `3.4 v4 infrastructure.docx`. Historical thread
title: Version 4 Infrastructure Strength.

### V5.0 — Supervision and Institutional Learning

Governed institutional operations beyond basic release verification.
Its recovered package manifest identifies the repository as
`aletheia-proofos-v5` and explicitly identifies version 5.0.0.
Contributions: advisory-only Brain, supervision quality backend,
institutional learning, tenant-scoped database package, evidence
vault, human release capabilities, API and web console, authority
verification audits, capability authentication tests, cryptographic
token validation. The architecture sought to ensure that institutional
learning could improve future work without modifying the authority
rules governing release. Historical significance: expanded ProofOS
from proof generation toward supervised institutional operations.

Recovered source document: `Document (1) (110).docx`.

### V6.0 — InfraR&D Operational Kernel

Mathematical and operational intelligence. Several parallel
repository concepts appeared during this generation
(`aletheia-proofos-operational-moat`,
`aletheia-proofos-infrard-math-enterprise`,
`aletheia-proofos-infrard-kernelliquidit`,
`aletheia-proofos-infrard-operational-kernel`). Contributions: an
Observe–Orient–Decide–Act–Verify operating loop, matter state
machines, mathematical evidence certificates, operational
intelligence, advisory readiness projections, appeal workflows,
hash-bound event records, proof capability architecture,
deterministic authority audits, simulation and decision support.
Historical significance: introduced operational intelligence without
granting operational intelligence permission to release institutional
work. The later EnBanc architecture explicitly recognizes InfraR&D
Kernel 6.0 as one of its five integrated engineering lines.

### V7.1 — InfraR&D LiquidIT L7

Operational state intelligence. LiquidIT L7 evaluated the operational
condition of institutional matters — how close a matter was to
satisfying the prerequisites for independent Proof Spine evaluation.
Contributions: operational readiness measurement, runtime
certificates, validation reports, export envelopes, engineering
reports, operational state projections, readiness blockers,
mathematical and supervisory evidence. The fundamental distinction was
that readiness did not constitute release authorization. Historical
significance: measurable operational readiness as an advisory
capability.

Source documents: `7.1.docx`; `7.1(1).docx`, which include runtime
certificate generation, validation reporting and export envelope
construction.

### V8.1 — EnBanc Integrated Codeseed (recovered document date: July 20, 2026)

Constitutional integration. EnBanc 8.1 consolidated five historical
engineering lines: (1) Aletheia ProofOS V3 Enterprise, (2) ChessmanOS
Governed Brain Spine, (3) InfraR&D Kernel 6.0, (4) LiquidIT L7,
(5) InfraR&D EnBanc Governed ML Runtime. It established a
comprehensive constitutional architecture governing cognition, human
review, release and replay. Contributions included governed retrieval,
append-only event records, signed constraint evidence, deterministic
authorization, regulated machine learning boundaries and public
verification. Historical significance: unified previously independent
engineering systems under a single constitutional authority model.

Canonical document:
`Aletheia_ProofOS_EnBanc_8_1_Integrated_Codeseed.md`.

### V8.2 — EnBanc AgentCounselor API

Human authority infrastructure. Version 8.2 integrated
AgentCounselor with the Santa Barbara Legal Clinic Legal Draft Agent.
Contributions: Human Authority API, legal category governance,
verified reviewer identity, review queue claims, human decision
attribution, citation validation, risk evaluation, dissent
preservation, redaction disposition, EdenBabel lineage. AgentCounselor
could facilitate human review and submit governed requests to the
Proof Spine, but could not independently authorize release.
Historical significance: converted human supervision from a general
architectural requirement into a structured governance interface.

Canonical document:
`Aletheia_ProofOS_EnBanc_v8.2.0_AgentCounselor_API_Apex_Codeseed.md`.

### V8.3 — EnBanc Selective Integration

Architectural consolidation. Version 8.3 selectively integrated
compatible historical engineering components rather than merging every
previous development branch. Contributions: governed outbox, shared
workspace packages, tenant-isolated append-only records, OpenAPI
contracts, operational runbooks, continuous integration authority
audits, consolidated Proof Spine extension. Historical significance:
established selective integration as the governing engineering
methodology — the objective was not maximum architectural complexity,
but maximum compatible functionality under one authority architecture.

Canonical document:
`Aletheia_ProofOS_EnBanc_v8.3.0_Apex_Selective_Integration_Codeseed.md`.

### V8.4 — EnBanc Supervision Quality Apex (recovered document date: July 21, 2026)

Supervision integrity. Version 8.4 addressed whether human
supervision was substantive rather than ceremonial. Contributions:
review quality evaluation, reviewer engagement, human edit tracking,
supervision integrity replay, normalized package boundaries, shared
canonical contracts, consolidated deliberation architecture,
supervision quality event records. The version retained one Proof
Spine while adding a dedicated supervision quality subsystem.
Historical significance: recognized that human approval alone does
not necessarily establish meaningful oversight.

Canonical document:
`Aletheia_ProofOS_EnBanc_v8.4.0_Supervision_Quality_Apex_Codeseed.md`.

### V9.0 — EnBanc Apex Synthesis (recovered document date: July 21, 2026)

Security and engineering synthesis. Version 9 consolidated the
strongest non-duplicative components of EnBanc 8.3, EnBanc 8.4,
SolomonAI, RGIS and Repository 3.0. Contributions: stronger HMAC
verification, minimum signing secret requirements, removal of
insecure demonstration fallbacks, stronger capability restrictions,
PostgreSQL row-level security, append-only evidence enforcement,
improved replay integrity, idempotency controls, isolated Python
cognitive services, deterministic source integrity verification. The
codeseed introduced exact source commitments using file paths, byte
counts and SHA-256 digests. Historical significance: shifted the
architecture toward stronger security enforcement and reproducible
software provenance.

Canonical document:
`Aletheia_ProofOS_EnBanc_v9.0.0_Apex_Synthesis_Codeseed.md`.

### v10 — Aletheia ProofOS v10, Runtime Mechanics and Engineering Constitution

**Source: author-supplied v10.7 text, attested by the author on November 29, 2026 as the original v10, and called v10 here at the author's direction.** No independent file, historical date, or cryptographic digest is on file for v10, and no implementation, test result, or source file count is claimed for it.

Runtime mechanics, not just doctrine. The system of record has four authoritative persistence layers: PostgreSQL for transactional matter state, approvals, manifests, receipts, retention rules, and policy configuration; object storage for raw artifacts, redacted derivatives, and export and replay bundles; an append-only EventLog for every material workflow action in sequence order per matter; and ChessmanOS for internal retrieval pages, entity pages, pattern pages, and retrieval snapshots — never the release authority. No release-relevant state is authoritative unless it is represented in PostgreSQL and linked to EventLog.

Matter creation is a single transaction: create the Matter, create a ConsentScope or placeholder consent record, append a matterCreated event, and return the matterId with status open. If consent is incomplete, the matter may exist as open, but export eligibility is false and the ConsoleCard must report missingConsent=true.

Artifact ingest streams the raw file to object storage first, computes SHA-256 over the exact uploaded bytes, persists the Artifact, ArtifactVersion, and ArtifactHash, and appends artifactIngested and artifactHashComputed. The request fails if the storage write, hash computation, database write, or EventLog append fails — there is no successful ingest without both database persistence and EventLog append.

Orientation is a bounded job, not open-ended AI action: it reads only current artifact versions, produces TimelineEvent, EvidenceNode, and Contradiction rows where detected, and appends the corresponding events. Moving from open to inOrientation requires artifact hashes present; moving from inOrientation to inDecision requires at least one TimelineEvent and one EvidenceNode.

The planner is hard-blocked unless a RetrievalSnapshot exists, in the order: POST /internal/chessman/query, store the retrievalSnapshotId, then POST /matters/{matterId}/plan with that id. Planner input is limited to matterId, retrievalSnapshotId, timelineSnapshotId if present, evidenceNodeIds, contradictionIds, and planningGoal; output is limited to candidatePaths, smallestLawfulTest, predictedDeltas, safetyFlags, requiredApprovalClass, and plannerAdvisory=true. The planner service may write only PlannerOutput and EventLog — it has no permission to mutate Matter status, Approval status, Manifest status, ExportReceipt, or MatterLedgerRecord.

A DraftRevision is invalid unless it carries provenance pointers: at least one evidenceNodeId or timelineEventId, plus contentHash, authorId, and createdAt. Approval requests against a DraftRevision with empty provenancePointers fail with missingProvenance.

Export is a deterministic reduction, not a discretionary action. Before export the server must verify required approvals exist, consent scope permits the destination and release class, no open contradictions above threshold exist unless a valid override exists, the latest manifest is validated, recomputed artifact hashes match the manifest entries, the event sequence for the matter contains no gaps, required provenance exists, and retention and residency rules do not block export. Only after all checks pass may the system create the ExportReceipt and MatterLedgerRecord, append exportReceiptCreated and matterLedgerRecordFinalized, and set the matter status to closed. Any failure returns a hard error and commits no partial export state.

The MatterLedgerRecord is assembled from references, not by trusting one generated narrative: matterId, manifestId, exportReceiptId, approvalRefs, consentScopeRef, artifactHashRefs, timelineSnapshotRef, evidenceNodeRefs, contradictionStateSummary, configurationRef, eventChainAnchorHash, and finalizedAt. It is valid only if replay can reconstruct the release state from EventLog and the linked canonical artifacts.

Independent verification loads the EventLog in sequence order, validates that no sequence numbers are missing, validates payload hashes, loads the manifest, recomputes artifact hashes, loads the receipt, recomputes the export package hash, rebuilds the derived release state, and compares it to the MatterLedgerRecord snapshot. If the reconstructed state does not match the persisted release state, verification fails.

The strongest patent framing in the v10 text is this machine sequence, not "AI for legal work": a supervised workflow system receives digital artifacts, computes content hashes, builds structured chronology and evidence relations, detects contradictions and blocks progression based on severity, requires retrieval-grounded advisory planning before candidate path generation, requires human approval before a release-relevant transition, generates a manifest and receipt bound to canonical release artifacts, assembles a cryptographically verifiable resolution record, and supports independent reconstruction from append-only events and canonical artifacts.


### V11.9 — ProofOS 11.9

Integrated regulated decision infrastructure. Version 11.9 expanded
the architecture surrounding regulated institutional decision
workflows; the recovered documentation identifies platform deactivation
and adverse action review as an initial product application.
Contributions: Merkle DAG construction and validation, canonical
graph commitments, simulation reports, Kanon Atlas Grid, SolomonAI
Mirror, Legal Draft Agent Suite, AI auditing architecture, engineering
review checklists, platform deactivation resolution workflows.
Historical significance: connected the general proof infrastructure
to a specific institutional problem involving consequential decisions
and adverse actions.

Source document: `ProofOS 11.9.docx`.

### V12.0 — Apex Integrated Architecture Canon

Constitutional master architecture. Version 12 established an
integrated master specification consolidating the historical
mathematical, architectural, product, security and operational
research. Contributions: constitutional laws, canonical eight-module
architecture, Proof Spine authority kernel, Brain Spine advisory
airlock, Brain-to-Proof promotion ladder, Smallest Lawful Test,
Clause Scene Graph, Kanon Atlas, Krypt Vault, Babel Syntax,
EdenBabel, OuroborOS. The governing architectural rule prohibited
integrated subsystems from creating additional release authority
stages. Historical significance: a comprehensive architectural canon
governing how historical research could be integrated without
compromising institutional authority.

Canonical document:
`Aletheia_ProofOS_v12_Apex_Integrated_Canon.docx`.

### V12.9 — ProofOS v12.9

Cryptographic and security integration. Version 12.9 contained a
more detailed engineering representation of the institutional proof
architecture. Contributions: canonical hashing tests, Merkle DAG
tests, identity and capability tests, release request validation,
redaction scope enforcement, export receipt verification, replay
binding, MatterLedgerRecord validation, source integration ledger,
public language boundary enforcement, threat modeling, zero-trust
architecture. Historical significance: translated the integrated
architectural canon into more explicit software security contracts
and verification requirements.

Source document: `ProofOS v12.9.docx`.

### V13.1 — ChessmanOS Grand Unified (recovered document date: July 21, 2026)

Governed cognition. Version 13.1 established a deeper integration
between the ChessmanOS Brain Spine and the Aletheia Proof Spine.
Contributions: governed institutional memory, tenant-scoped
retrieval, RetrievalSnapshot, SkillContract governance, source-anchored
reasoning, Brain-to-Proof promotion ladder, formal proof models,
deterministic release equilibrium, integrity overlays, governed
cognitive state. The formal specification described the combined
architecture as Verified Resolution Infrastructure. Historical
significance: a unified relationship between advanced cognition and
deterministic institutional proof.

Canonical documents:
`Aletheia_ProofOS_v13.1.0_ChessmanOS_Grand_Unified_Codeseed.md`;
`Aletheia_ProofOS_v13_1_Grand_Unified_Specification.pdf`.

### V13.2 — Grand Unified Codeseed (recovered document date: July 24, 2026)

Comprehensive system integration. Version 13.2 continued the
ChessmanOS Grand Unified architecture and selectively incorporated
eight historical engineering lines: (1) ChessmanOS Grand Unified
V13.1, (2) EnBanc V9.0 Apex Synthesis, (3) EnBanc V8.2 AgentCounselor
API, (4) SBLC Legal Category Governance, (5) SBLC Co-Pilot
engineering, (6) platform deactivation architecture, (7) Version 4
Infrastructure Strength, (8) InfraR&D and LiquidIT. Additional
development included SBLC drafting outboxes, model invocation records,
retrieval integration, authorization boundaries, routing and advisory
delivery mechanisms. Historical significance: consolidated the
strongest compatible historical engineering systems without
duplicating the Proof Spine.

Canonical document:
`Aletheia_ProofOS_v13.2.0_Grand_Unified_Codeseed.md`.

### V13.3 — Grand Unified Full Codeseed

Reproducible engineering provenance. Version 13.3 strengthened the
relationship between architectural specifications and reconstructable
source code. Contributions listed in the recovered record: canonical
source materialization, deterministic file ordering, exact byte count
commitments, SHA-256 file commitments, source integrity manifests,
repository verification commands, codeseed generation, codeseed
verification, production environment requirements. Note: the supplied
historical record ends mid-sentence during the V13.3 section, so the
remainder of V13.3 is not in the record; nothing further is claimed
for it here. The codeseed form itself — every file committed by exact
relative path, byte count and SHA-256 digest — is what the v14, v15
and v16 codeseeds below carry forward.

### V14.0 — Enterprise Authority Fabric (14.0.0)

Enterprise security and deterministic authority baseline. The v14
codeseed (`Aletheia_ProofOS_v14.0.0_Enterprise_Authority_Fabric_Codeseed.md`,
603 files, each committed by exact relative path, byte count and
SHA-256 digest) preserves the validated Enterprise Authority Fabric
lineage that v16 later unified. Its validation report
(`docs/VALIDATION_REPORT_V14.md`) records an offline source-tree
validation of `npm run verify:v14` as **PASSED**: "The repository is
runnable code, not a prose specification." Observed results: behavioral
tests 85 passed, 0 failed, 0 skipped; advisory authority boundary
violations 0; 53 advisory boundary call sites verified; Proof Spine
package count 1; Brain import graph violations 0 across 17 scanned
source files; source-integration ledger version 14.0.0 with 15
selective-integration entries; migration controls verified through
`034_enterprise_authority_fabric.sql`; ChessmanOS boundary audit 12
source files, 18 advisory-boundary assertions, 0 authority imports;
smoke release gate passed; export receipt public verification true;
replay valid; MatterLedgerRecord valid; supervision-quality verdict
`quality_passed`. The report states the boundary plainly: "This
validation is intentionally not equivalent to a production
certification. Enterprise promotion remains fail-closed until
target-environment evidence exists" — including PostgreSQL forced-RLS
integration tests, cross-tenant negative tests, live OIDC/JWKS
integration, KMS/HSM signing and rotation, WORM-equivalent retention,
dependency/SBOM review, penetration testing, signed build provenance
and production observability evidence.

### V15.0 — Commercial Nexus (15.0.0)

Commercial orchestration of five principal kernels. Commercial Nexus
integrates five protectable kernels into one Draft-to-Release Proof
Loop while preserving exactly one institutional authority plane
(source: `docs/COMMERCIAL_NEXUS.md`; codeseed
`Aletheia_ProofOS_Commercial_Nexus_v15.0.0_Codeseed.md`, 611 files).
The five kernels: (1) Clause Scene Graph — a consequence-aware
document graph; (2) Parliamentary Planner — a structured advisory
parliament with proposer, critic, witness, compliance and red-team
roles, dissent preserved; (3) LiquidIT — a supervisory readiness
engine (READY means ready to request independent Proof Spine
evaluation, never authorized to release); (4) EdenBabel — a lineage
packet hash-binding prompt, reasoning trace commitment, source
commitments, candidate output, policy version and attributable human
decision; (5) Aletheia Proof Spine — the sole authority kernel. The
integrated sequence runs from source capture through drafting,
simulation, planning, human review, lineage packet and readiness
snapshot to the Proof Spine's release gates, VerificationManifest,
ExportReceipt, replay and MatterLedgerRecord. The first sellable
workflow is the Draft-to-Release Proof Loop for regulated documents
and decisions. The non-negotiable invariant: the integration package
may assemble evidence and prepare a request candidate; it may not
import the Proof Spine, mint release capability, evaluate a release
gate, create a manifest, issue a receipt, finalize
MatterLedgerRecord, or claim institutional authorization.

## v16–v22: demo pilot and working software

## v16 — Unified AgentCounselor (16.0.0, 2026-11-10/11)

The predecessor. A local development pilot in GitHub Codespaces
(`npm run dev`, port 5173) with a real browser workflow calling the
existing Proof Spine's nine release gates. Synthetic data only, a
development password, and a self-asserted reviewer identity. The
SolomonAI button runs a clearly labeled deterministic advisory
inventory, not a connected AI model.

- Verification: `npm run verify:unified` passed, including a baseline
  of 98 tests; `npm run test:quickstart` passed 8 additional tests
  (source: `docs/V16_LOCAL_PILOT_VALIDATION_REPORT_2026_11_10.md`).
- No overall score was stated for v16.
- Status, in its own words: "a local development pilot with synthetic
  data only. It is not a production release" and "not appropriate for
  real client records, public hosting as a production application, or
  legally binding release decisions."
- Not run: no live PostgreSQL server, no database migrations against
  production data, no OIDC identity provider, no KMS/HSM keys, no
  third-party AI inference; the Codespaces remote build and deployment
  were not executed; data persisted in JSON, not Postgres.
- Earlier design lineage: the v16 package also carries codeseeds for
  v14 (Enterprise Authority Fabric) and v15 (Commercial Nexus). v17's
  README states that v17 "replaces v16's architectural prototype with
  working software."

## v17 (2026-11-20)

The first working software. Pilot-grade, single institution per
deployment (source: `docs/V17_README.md`).

- 187 tests against a real HTTP server, a real SQLite database and real
  keys, on Node.js 22.23.5 and 24.22.3, including 12 attack classes and
  18 kinds of evidence tampering; a browser test of the whole workflow
  in Chromium; a smoke test of the production file layout.
- Mutation check: the tests caught 34 of 34 deliberately planted
  defects.
- Independent review: a separate reviewer attacked the finished system
  and confirmed 14 findings, two of them serious (a crafted document
  could freeze the server; an administrator could release a document
  alone). All were fixed or are documented as limits, and each attack
  is now a regression test.
- No overall score was stated for v17.
- Not run: the Docker image, the systemd unit and the reverse-proxy
  example (no Docker or systemd in the build environment), and the
  Anthropic API adapter against the live API (no network; tested
  against a local stub).

## v18 (2026-11-21)

An in-progress rebuild, stated plainly. Its own final report
(`docs/V18_FINAL_REPORT.md`) classifies it as "Development increment
only, NOT a 10/10 rebuild, NOT production software."

- Tests: 189 pass / 1 fail / 190 total. The one failure was a static
  web-route test that expected status 400 and got 404, because the
  offline TypeScript-only build did not generate the React web bundle.
  Python verifier 10/10; model check 490 states / 1,665 transitions;
  differential testing on 10,000 seeded primitive cases.
- Dimension scores: Deployability 2, Identity 3, Evidence 4,
  Testing 4, Code quality 3, Interface 2, Production operations 1,
  Documentation 3. No single overall score was stated.
- What changed: an on-write Ed25519 signature boundary for new matter
  events; adversarial integration tests; a bounded state explorer;
  cross-language differential tests; v17 evidence format tested
  against v18 verifiers.
- Not run: `docker build`, full compose, PostgreSQL failover, external
  IdP, key service, TSA, browser E2E, load, mutation, accessibility
  and full CI. Mutation was not run. `npm install` failed
  (`ENOTCACHED` for `@types/node`); there was no lockfile.

## v19 (2026-11-22)

Evidence format v2 and the signed Merkle transparency log. Its own
final report (`docs/V19_FINAL_REPORT.md`) classifies it as
"Development increment only, NOT a 10/10 rebuild, NOT production
software." It states no overall score of its own; the 7.5/10 figure
sometimes quoted for v19 comes from the v20 report's comparison
sentence, not from the v19 report. Dimension scores in its own report:
Deployability 5, Identity 6, Evidence 6, Testing 7, Code quality 6,
Interface 5, Production operations 4, Documentation 5.

- Tests: final green suite re-run, 301 tests, 300 pass, 0 fail,
  1 skipped; Python 10 tests OK (1 skipped). (Coverage was measured
  on the pre-fix run: 295 tests, 293 pass, 1 fail, 1 skipped; the one
  failure was a CLI event-signing bug, fixed afterwards.)
- Mutation: 45/47 killed (95.7%), 0 not applied. The two survivors
  were a scanner non-string input and a checkpoint note.
- Coverage: 89.11% line / 76.81% branch / 88.99% functions, all files
  — measured on the pre-fix run and not re-measured on the final green
  suite, so the report calls the percentages "indicative, not final";
  client line coverage was unmeasured.
- Conformance: 100/100 by both the JavaScript and Python verifiers
  (100 signed vectors, 50 positive / 50 negative).
- What changed: generic OIDC + TOTP MFA + WebAuthn skeleton, step-up
  authentication, two-person approval for account/role/policy/key
  changes, per-matter ethical walls, evidence format v2 with a signed
  Merkle log, signed system events, a trusted migration checkpoint for
  legacy v17 matters, a committed lockfile with a reproducible
  `npm ci` build, a fully TypeScript React client, PostgreSQL adapter
  tooling proven against real PostgreSQL 16.15, live Mailpit delivery,
  envelope encryption, retention/holds, metrics and measured load SLOs.
- Not run / not done: Docker image / compose never run (no daemon);
  the production gate still ran on SQLite — full cutover not done;
  no real Keycloak run, no real HSM / SoftHSM2 / cloud KMS, TSA
  production tokens unsupported, pen test not run, no human
  screen-reader audit, PITR/restore not run, `npm audit` blocked
  (403), WebKit console gate red (16 CSP stylesheet refusals, root
  cause undetermined).

## v20 (2026-11-22/23)

Version 20.0.0. Its own final report (`docs/V20_FINAL_REPORT.md`)
states: "On the overall ranking scale used for v16–v19 (v19: 7.5/10),
v20 is 8.0/10 — the best build yet, and still not production
software." Production-scale average 6.75/10 (v19: 5.5/10). Dimension
scores: Deployability 6, Identity 7, Evidence 7, Testing 8, Code
quality 7, Interface 7, Production operations 5, Documentation 7.
Classification: "Development increment only, NOT a 10/10 rebuild,
NOT production software." The report opens: "Say this first: v20 is
not 10/10."

- Tests: 325 tests, 314 pass, 0 fail, 11 skipped (59.5 s); Python
  14 tests OK (1 skipped).
- Mutation: 47/47 killed (100%), 0 survived, 0 not applied, exit 0,
  baseline all 15 suites green.
- Coverage: server/core Node 88.52% line / 80.39% branch (c8 88.57% /
  78.60%); line misses the ≥90% target under both tools, branch
  borderline. Client (web/src) 60.5% line (2,900/4,791) vs the 80%
  target.
- Conformance: evidence format v2 100/100 by both verifiers;
  CMS/TSA conformance 13/13 JavaScript + 13/13 Python.
- What changed: full CMS/X.509 TSA verification; the WebKit CSP root
  cause found (Playwright's own screenshot path creating a transient
  inline `<style>`, not the app); Postgres gate cutover (gate only);
  mutation to 47/47; real Keycloak 26.4.7 login 25/25; SoftHSM2 9/9;
  TOTP envelope 15/15; full Spanish translation; axe 0 violations on
  every page.
- Not run / not done: Docker container end-to-end not run (exact
  blocker recorded); not a full cutover — 336 `app.db` call sites
  across 27 files remained, all other domain writes/reads still on
  SQLite; pen test, screen-reader audit and human auth/crypto review
  not run; PITR/restore not run; no live production-TSA token;
  envelope encryption alongside plaintext, not instead of it; WebKit
  console-gate flake (1 error in 1 of 3 runs).

## v21 (2026-11-24)

The Postgres cutover. Its own final report
(`docs/V21_FINAL_REPORT.md`) gives 8.5 overall on the v20 scale
(all eight dimensions 8, average 8.0). On v22's weighted framework
it was retrospectively scored 7.53 — that figure is from v22's
`BUILD_VALIDATION.json`, not from the v21 report. Classification:
"Verdict: NOT production-ready. NO-GO." README: "Status as of
24 November 2026: DEVELOPMENT BUILD, NOT PRODUCTION READY (NO-GO)."

- Tests: 536 tests, 536 pass / 0 fail / 0 skipped, on Postgres.
- Mutation: 55/55 killed (100%).
- Coverage: server Node 95.32% line / 85.45% branch (c8 95.58% /
  83.81%, both pass the 90%/80% targets); client 73.0% line /
  65.8% branch (80% target NOT met).
- What changed: full Postgres cutover of the v20 codebase — Postgres
  16 is the system of record and there is no SQLite runtime path;
  0 real `app.db` call sites in `src/server`. Gate invariant
  11,877 operations / 0 violations; live RFC 3161 token verified
  16/16 (local openssl TSA; production TSA NOT RUN); key service
  5/5 on SoftHSM2; migration of 41 tables hash-verified.
- Docker / Trivy: image built (240 MB); deployment test 55/55 via
  containerd; `docker compose up` NOT RUN. Trivy: 48 findings carried
  forward from v20, re-verified package by package (same base digest
  and lockfile, 0 mismatches); a fresh Trivy scan was NOT RUN.
- Not run: `docker compose up` (libnetwork setns blocked); 20-repeat
  run; ZAP baseline; admin e2e not green; human Tier B gates (pen
  test, screen-reader audit, auth/crypto review) not run.
- v21 is now the fallback only. v22 is the submission.

## v22 (2026-11-27/28) — current

The security-hardening rebuild of v21, and the current submission
(source: `BUILD_VALIDATION.json`, `V21_TO_V22_ENGINEERING_AUDIT.md`,
`README.md`). Weighted score **8.39/10** on the directive framework
(Architecture 12%, Code quality 10%, Authorization+security 15%,
Crypto+verification 10%, Functional completeness 10%, Deployment 12%,
Testing 12%, Database 6%, UX+accessibility 5%, Open-source
governance 5%, Public interest 3%). Classification **C** —
"Development-only / pilot with synthetic data only. NO-GO for
production."

- Tests: 574 tests, 573 pass, 0 fail, 1 skipped, exit 0 on Postgres
  (final run); the skipped roles test was executed separately, 3/3
  pass.
- Mutation: 55/55 killed. The 55/55 figure was confirmed in CI run
  #24; run #31 passed its mutation gate, but the exact counts were
  not read from that run's log, so 55/55 remains run #24's confirmed
  figure.
- Coverage: server Node 95.15% line / 85.11% branch (c8 95.4% /
  83.6%). Client coverage was 75.0% branch (973/1,297) at audit
  time and was closed locally to 87.0% branch (1,193/1,372; line
  87.2%) via the gap5 end-to-end test — local-only, NOT CI-verified.
- What changed: the blocker-fix round on v21 — audit defects fixed
  in code (revocation-list hash, verify-chains attestations,
  owner-bound TOTP envelopes, step-up gaps, login session revocation,
  OIDC `email_verified`, consent-revoke authorship, seed-demo
  production guard); a new authorization state machine, tenant
  binding + row-level security, dispatcher freshness recheck, a
  production startup gate, verifier claim reporting, and the
  `#/demo` licensing slice. ZAP closed (0 fail-new, 1 informational
  warning, 61 pass) and the 20-repeat run closed (20 clean data
  points, 573 pass / 0 fail each).
- CI: run #31 (29 November 2026, head `3a71ee45`, ~40m47s) was the
  first fully green CI run — 10 passed / 0 failed. The runtime smoke
  test passed in CI for the second time. The Trivy gate passed in CI
  (0 fixable CRITICAL/HIGH in the freshly built image); the local
  pre-pin scan had found 49 CRITICAL/HIGH, closed by the libpam/npm
  and libzstd1 pins. Caveat: the full scan table was not read from
  the CI log, so unfixed findings, if any, are unconfirmed.
- Remaining gaps: `docker compose up` has still never run anywhere;
  Playwright end-to-end tests never ran in the validation environment;
  client coverage 87.0% is local-only, not CI-verified; human Tier B
  gates (independent pen test, human screen-reader audit, separate
  human auth/crypto review) are pending.

## How to read this page

- The earlier versions are evidence of sustained work, not products
  to download. No release downloads are provided for them; the
  current version is v22, in this repository.
- A higher score in a later version does not mean the earlier version
  was bad: each version was judged against what it set out to do, and
  every version's own report states its limits in its own words.
- "Not run" is a finding, not a gap in this page. The reports
  recorded what was not executed, and this page keeps those
  statements instead of smoothing them over.
