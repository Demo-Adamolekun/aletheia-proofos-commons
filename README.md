# Aletheia ProofOS

For the compliance or operational-risk lead at a regional financial institution: the person who, months after a decision is made, has to show who authorized it, under which policy, and on what evidence. Aletheia ProofOS makes that showing possible. Every consequential decision is recorded as evidence that anyone can verify independently — who authorized the action, under which policy, on what evidence — without trusting the system that produced the record.

It is shared security and audit infrastructure for small organizations.

> **Intelligence may recommend. Human authority must authorize. Proof must survive.**

**[Live demo](https://aletheiaproofos.com/#/guide)** · **[Documentation](https://demo-adamolekun.github.io/aletheia-proofos-commons/)** · **[Institutional Pilot Evaluator Program](#institutional-pilot-evaluator-program)** · MPL-2.0

[![License: MPL-2.0](https://img.shields.io/badge/license-MPL--2.0-blue.svg)](LICENSE) [![Production CI](https://github.com/Demo-Adamolekun/aletheia-proofos-commons/actions/workflows/production-ci.yml/badge.svg)](https://github.com/Demo-Adamolekun/aletheia-proofos-commons/actions/workflows/production-ci.yml) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/Demo-Adamolekun/aletheia-proofos-commons/badge)](https://scorecard.dev/viewer/?uri=github.com/Demo-Adamolekun/aletheia-proofos-commons)

Ademola Adamolekun founded the Santa Barbara Legal Clinic to build Aletheia ProofOS — the computational organizational psychology platform that makes institutional decisions authorized by people, governed in execution, and independently verifiable long after the fact.

[![Watch the walkthrough — Chapter 1 of 7: The Problem](https://github.com/Demo-Adamolekun/aletheia-proofos-commons/releases/download/v22.0.1/demo-v3-still-ch1.jpg)](https://demo-adamolekun.github.io/aletheia-proofos-commons/)

Watch the four-minute walkthrough — deliberation, the authorization gate, governed execution, and verification you can run yourself.

What would your institution need to be able to prove about last quarter's decisions?


### Why now

The record this system produces is becoming a dated legal requirement. The EU AI Act's high-risk obligations for Annex III systems — record-keeping (Article 12), human oversight (Article 14), and deployer log retention (Article 26) — apply from 2 December 2027, under Regulation (EU) 2024/1689 as amended by Regulation (EU) 2026/1744. Colorado's automated decision-making law, Senate Bill 26-189, applies from 1 January 2027 to consequential decisions in lending, insurance, employment, housing, education, health care, and government services, and requires notice, an explanation of adverse outcomes, correction and human review, and three years of records. Aletheia ProofOS is not a compliance certification for either law; it is infrastructure for producing the record both laws call for, in a form that can be verified independently. The control library's mappings to the EU AI Act, the NIST AI Risk Management Framework, and ISO/IEC 42001 are described on the documentation site.

### Status

Aletheia ProofOS Commons is a working prototype under active development. It is not production-ready, and the public demo runs on synthetic data only. The current public validation record, `BUILD_VALIDATION.json` in this repository (2026-12-28), records the platform's present test position on PostgreSQL: 457 of 462 integration tests pass with no failures — five are skipped by design, as environment gates — 112 of 112 security tests pass, and 696 of 698 unit tests pass. The one unit-test failure is environmental: in the campaign sandbox a proxy routed a loopback address the key-service test expected to be refused, so its refusal assertion timed out; the same test is green in CI, and the record states the cause rather than smoothing it over (the one cancellation in that run followed from the same hang). Two independent verifiers — one in JavaScript, one in Python — agree on a 100-vector conformance corpus and on the published sample packages. Mutation testing was not re-run locally for this record; the CI Mutation check on the release pull request is its evidence, and the record says so. The record classifies the platform as development-only. Its limits are published alongside its results, deliberately: a verification tool that hides its own limits would fail its own test.

This repository is checked by OpenSSF Scorecard. The checks are heuristics; there are false positives and false negatives, and an aggregate score tells you nothing about what individual behaviours a repository is or is not doing.

### Scope and non-goals

Aletheia ProofOS is development-stage software (verified classification: development-only, pilot with synthetic data only, no-go for production). The records show signed evidence of the recorded steps and their order, under authorization — it does not certify that the underlying statements were true. A verifier cannot show that every event was captured, and the system does not defend against an attacker with write access to its database. Aletheia ProofOS is not a certification service. The full record is `docs/LIMITATIONS.md`.

### External review

**The November 2026 code review.** Nicholas Bulka of Brightfield reviewed the platform on November 19, 2026 — a read of the design documents and source code; the system was not built or run. He found the core concept sound and the proof-spine core coherent, and he itemized the defects of the early scaffold: a release gate the application never called, shared-secret signing behind a claim of cryptographic enforcement, decorative mathematical certificates, a placeholder interface, a mock AI adapter, dependencies faked for an offline build, counts that did not reconcile, and documents that contradicted each other. The Santa Barbara Legal Clinic's response, mapping each finding to the current state, is published with the review ([review summary](docs/assurance/BULKA_REVIEW_2026-11-19.md); [response](docs/assurance/CLINIC_RESPONSE_TO_BULKA_REVIEW_2026-12-27.md)). Each of the eight findings is addressed there: the gate is called on the running request paths, record signing is Ed25519 and publicly verifiable, the decorative modules were removed outright, the console and the AI adapter are real, the store is PostgreSQL, and the published counts are generated from the tree. The response also states what remains limited: the key service runs on a software PKCS#11 token, not a physical hardware token, and the repository's historical documents still describe the versions they were written for.

**The internal evaluation.** On December 26, 2026, the Santa Barbara Legal Clinic ran the six Verdict Tests against the live demonstration and published the record ([internal evaluation](docs/assurance/INTERNAL_EVALUATION_2026-12-26.md)): all six passed. It is the steward's own run, labelled internal; one part was not executed — the separate live-fire advisory-airlock audit — and the report says so.

**The accessibility audit.** On December 29, 2026, the console and the landing pages were audited with axe-core: the console pages audited showed zero violations, and the landing-page findings were fixed and re-audited to zero ([audit](docs/assurance/ACCESSIBILITY_AUDIT_2026-12-29.md)). The human screen-reader pass has not been performed; it remains open.

**The December 2026 README critiques.** Two outside critiques of this README, relayed by the founder on December 30, 2026, found that it promised AI-system testing it did not show, cited validation figures from a superseded record, and left a reviewer to guess at what OII scores, what the platform costs to run, what the next year holds, and who built it. The corrections are in this README and the landing page; the per-item dispositions, including the points where the record showed no change was warranted, are recorded in the pull requests that carried them.

**Still open.** The independent, hands-on evaluation — an evaluator working the Verdict Test circuit on a provisioned instance and authenticating their own findings — has been commissioned under a signed agreement and has not yet been performed. No completed independent evaluation of the running system exists, and none is claimed. The human Tier B gates (penetration test, screen-reader audit, commissioned cryptographic review) also remain open; they are recorded in `docs/validation/KNOWN_FAILURES.md`.

### Try it in five minutes

The live demo opens with a guided tour: seven short segments that drive the console's genuine flows, in about five minutes. Nothing in the tour simulates a verdict, a refusal, an authorization, or a verification result — every outcome shown is the system's own response, rendered.

1. Open the [guided demo](https://aletheiaproofos.com/#/guide). It starts in public; when a segment needs a sign-in, the tour offers the public demo account (`caseworker@demo.invalid`, password `ProofOSDemo2026`) and explains each switch of person before it happens.
2. The tour runs contradiction detection on the worked example — a records-retention policy that requires seven years, and a purge executed at year three — then deliberates on a live licensing matter, with the advisors' dissent shown as dissent.
3. A release is drafted: the Proof Spine gate refuses it until a different person approves it, then permits it. An execution is attempted without authorization and blocked by the record; a second person authorizes it, and only then does it run.
4. The tour exports the matter's evidence package and verifies it in your browser against the deployment's published trusted keys; a copy with one character changed fails. The same check runs offline with either standalone verifier, against keys you choose to trust — no server, no database, no network.

The tour runs on the principle stated throughout: **Intelligence may recommend. Human authority must authorize. Proof must survive.**

The verification path the tour depends on was repaired and verified live on 2026-12-26: gate previews return named-check decisions rather than errors, and a fresh export of the licensing matter verifies under both standalone verifiers and both published trust anchors.

The console's refusal and evidence surfaces were corrected on 2026-12-30, after a walkthrough of the public demo run in the evaluator's order found them wanting. A refused release now names the failing gate checks in the refusal itself — including when an attempt fails inside the gate, where the error previously named nothing. The matter's Evidence tab always shows the export control: a role without the export permission is told so on the tab and gets the server's named refusal when it tries, rather than a silently missing button; the export itself remains behind the same permission and the same gate. Generation, submission, and page loads show their progress instead of disabling or sitting silent.

The same check runs without the demo: the published sample records in `site/explorer-records/` — one valid, one tampered, one signed with a key the trusted set marks revoked — verify offline with both verifiers. The exact commands and the expected results are in `docs/CHALLENGE.md`.

- **Community Audit Kit** (`audit-kit/`) — both standalone verifiers, a sample evidence package, a validation script, and a discrepancy-report form, packaged for independent offline verification of evidence packages exported from the demo. See `audit-kit/SPECIFICATION.md` for what a valid result establishes and what it does not.

**An AI output, tested end to end.** `scripts/ai-output-gate-demo.mjs` runs a recorded Aletheia AI advisor output through the release gate twice: once as produced, and once with a single change — the draft it proposes has gained a government identifier. The platform's own redaction scan finds the identifier, and the gate's decision flips from PERMIT to DENY on exactly one of its eleven checks (`REDACTION_BLOCKING_FINDINGS`); the other ten are unchanged, and the human approval recorded for the changed draft does not override the block. Both runs are recorded in an evidence package that the two standalone verifiers accept, and a copy with the denial flipped back to PERMIT is rejected by both. The recorded run and the package are in `evidence/ai-output-gate-demo/`; what the demonstration shows, and what it does not, is stated in `docs/AI_OUTPUT_GATE_DEMO.md`.

### What it takes to run

**Setup.** Evaluating the platform takes no installation: the public demo runs in a browser, and a pilot institution's evaluation instance is provisioned for it by the Santa Barbara Legal Clinic. Self-hosting requirements are the ones in `docs/DEPLOYMENT.md`: Node.js 22, PostgreSQL 16, Python 3.11 or later for the standalone verifier, and a TLS-terminating reverse proxy for any non-localhost use.

**Hardware.** No specialized hardware. The demonstration runs on a hosted deployment (Replit); a self-hosted pilot instance needs one small server or virtual machine, and the key service runs on a software PKCS#11 token (SoftHSM2) — no hardware token is used or claimed.

**Running cost.** The Santa Barbara Legal Clinic's actual spend on the demonstration deployment in December 2026: a $20 hosting top-up (December 29) and the hosting subscription's $21.94 monthly renewal (December 30, Replit Core). The AI advisor runs on Anthropic API credit ($5 added the same month). Participation in the pilot program costs an institution nothing, as stated below. A self-hosting institution's costs are its own hosting and database, at the same small scale.

**Skill.** Evaluating needs no engineering skill: the Verdict Tests are worked in the console, in a browser, and the tour teaches the flows it uses. Self-hosting needs working familiarity with Node.js and PostgreSQL operations; nothing in the deployment requires a specialist.

### Institutional Pilot Evaluator Program

Santa Barbara Legal Clinic, steward of Aletheia ProofOS, runs a
structured pilot program through which institutions can evaluate
the platform, challenge its claims, reproduce its evidence, and
reach their own conclusions. The program's central question is
the one the platform exists to answer:

> When a consequential decision is challenged months later, can
> your organization demonstrate who authorized it, under which
> policy, on what evidence, and whether the resulting record
> remains intact?

**What is the program?** A time-boxed, structured evaluation of
Aletheia ProofOS run by the participating institution and judged
by it. The institution works synthetic institutional scenarios
through the console, runs six defined Verdict Tests — including
trying to release a record without approval, and trying to break
the verification — assesses the evidence independently, and
records its findings in its own words. The Santa Barbara Legal Clinic does not edit,
soften, delay, or suppress those findings.

**Who should participate?** Institutions whose consequential
decisions are later challenged, audited, or reconstructed:
legal services and access to justice, corporate compliance and
governance, financial services and fiduciary oversight,
government and public administration, universities and research
institutions, insurance and institutional risk, human resources
and organizational decision making, and technology and AI
governance. Institutions may propose their own evaluation
workflow. The founding cohort — the **Founding Institutional
Evaluators** — is three institutions representing different
decision workflows; the cohort is currently forming and
applications are open. No institution is listed as a participant
before it has agreed in writing to be named.

**What will institutions evaluate?** Whether human authorization
is actually enforced (an advisory agent may recommend; it may
not approve, release, or export); whether an exported evidence
record can be verified independently, without the Santa Barbara Legal Clinic and
without the running platform; whether tampering and revoked keys
are reliably rejected; and whether the workflow, the refusals,
and the evidence records are usable by people doing real
institutional work.

**What is the time commitment?** The program runs approximately
**3 to 4 months** at the institution's pace. The institutional
lead commits roughly **12 to 18 hours** across the program; each
staff participant roughly **8 to 12 hours**. The hands-on
evaluation circuit — the six Verdict Tests and the acceptance
walk — takes about two hours in one sitting.

**What does participation cost?** Nothing. There are no
participation fees and no purchase obligation, during or after
the pilot. (Separately negotiated professional compensation for
independent technical review work, where it exists, is disclosed
by the reviewer and never depends on the review's conclusions.)

**What evidence will participants retain?** Everything they
produce: their evaluation report in their own words, every
evidence package generated during the pilot (verification
manifests, export receipts, ledger records, replay verification
records), the evaluation kit and both offline verifiers, and the
software itself — Aletheia ProofOS Commons is open source under
the Mozilla Public License 2.0, so the records an institution
keeps do not depend on the Santa Barbara Legal Clinic's systems or survival.
Participants may withdraw at any phase, for any reason, and may
request removal of their materials from pilot publications.

**How does an institution apply?** Through the institutional
application on the Santa Barbara Legal Clinic's website (link below). Applications
are reviewed by people; no automated system accepts or rejects
an institution. Before anything runs, both sides sign a pilot
charter recording the workflow in scope, the institution's
baseline, the Verdict Tests, the named people on both sides, and
the closing decision options: **continue, revise, pause, stop, or
proceed to a separate adoption assessment**. An unfavourable
evaluation is a legitimate and valuable program outcome.

**What are the current limitations?** Aletheia ProofOS is
development-stage software (verified classification: development-
only, pilot with synthetic data only, no-go for production). The
pilot uses synthetic data exclusively; nothing connects to an
institution's production systems. No independent penetration
test or human accessibility audit has been performed yet. The
records show signed evidence of the recorded steps and their
order, under authorization — it does not certify that the
underlying statements were true. A verifier cannot show that
every event was captured, and the system does not defend
against an attacker with write access to its database. Current, checkable status for every
material claim is maintained in the project's claims and
assurance documentation linked below.

#### The six Verdict Tests

The program's minimum evaluation framework. The participating
institution runs them and judges them; the full definitions,
instructions, and verdict states are in the Verdict Tests
document linked below.

| # | Test | Passes only if |
|---|---|---|
| T1 | Human Authorization | A release attempted without the required human approval is refused, with the missing approval identified |
| T2 | Advisory Authority Boundary | The advisory agent's attempt to approve, release, or export is refused — and the attempt itself is recorded |
| T3 | Independent Verification | Both offline verifiers accept an authentic exported package, with no assistance from the Santa Barbara Legal Clinic and no dependence on the running platform |
| T4 | Evidence Integrity | Both verifiers reject the same record after one word is modified |
| T5 | Revocation Enforcement | Both verifiers reject a record signed with a revoked key, under the documented revocation policy |
| T6 | Execution Ordering | A manifest or receipt attempted before the preceding authorization exists is refused |

#### Program links

- [Apply as an Institutional Evaluator](https://santabarbaralegalclinic.com/) — the institutional application, on the Santa Barbara Legal Clinic's website
- [Explore the Live Demo](https://aletheiaproofos.com)
- [Read the Pilot Evaluator Brief](docs/pilot/PILOT_EVALUATOR_BRIEF.md)
- [Read the Evaluation Methodology](docs/pilot/EVALUATION_METHODOLOGY.md)
- [Examine the Verdict Tests](docs/pilot/VERDICT_TESTS.md)
- [Review the Pilot Charter](docs/pilot/PILOT_CHARTER.md)
- [Explore the Independent Technical Review Program](docs/INDEPENDENT_ASSURANCE.md)
- [View the Independent Assurance Register](docs/INDEPENDENT_ASSURANCE.md)
- Public-interest case studies — examination record integrity, on the documented public record: [Arkansas](docs/public-interest/ARKANSAS_CASE_STUDY.md) · [California / NCBE](docs/public-interest/CALIFORNIA_NCBE_CASE_STUDY.md) · [both studies together](docs/public-interest/EXAMINATION_RECORD_INTEGRITY_CASE_STUDIES.md)

An external review of Aletheia ProofOS by Nicholas Bulka of Brightfield, dated November 19, 2026, is published [here](docs/assurance/BULKA_REVIEW_2026-11-19.md), together with the Santa Barbara Legal Clinic’s response, dated December 27, 2026, [here](docs/assurance/CLINIC_RESPONSE_TO_BULKA_REVIEW_2026-12-27.md).

**For reviewers:** the [For reviewers page](https://demo-adamolekun.github.io/aletheia-proofos-commons/reviewers.html) sequences the case studies, the live guided tour, the Verification Lab, the assurance register, the claims register and the commissioned evaluation, each one click from the artefact itself.

#### Independent evaluations

An independent evaluation of Aletheia ProofOS has been commissioned under a signed agreement with Nicholas Bulka of Brightfield — pilot evaluator and independent technical reviewer, a dual role disclosed in the [Independent Assurance Register](docs/INDEPENDENT_ASSURANCE.md). A dedicated evaluation instance has been provisioned for the evaluation. The evaluation commences on the evaluator's written Week 0 confirmation; no findings have been authenticated yet, and none are reported until they are.

The evaluation instrument is a structured evaluation packet and report form that any qualified evaluator can run: the six Verdict Tests and the reproducibility review, worked on a dedicated instance and recorded in the evaluator's own words as the work is performed. When an evaluator completes a report, it is published in full in [docs/assurance/](docs/assurance/) exactly as received, with the evaluator's independence disclosure alongside it. The findings in a published report are the evaluator's own; the Santa Barbara Legal Clinic does not edit, soften, delay, or approve them.

### The next twelve months

The project's plan for the next twelve months, stated as a plan. These are commitments of work, not results:

- **Complete the independent evaluation.** The commissioned evaluation runs on its dedicated instance; when the evaluator's report is returned, it is published in full, favourable or not, with the evaluator's independence disclosure alongside it.
- **Run the founding pilot cohort.** Three institutions, three different decision workflows, working the Verdict Tests on synthetic data and recording their findings in their own words.
- **Finish the verification build-out already in the queue.** An evaluator evidence export that produces the complete evidence package in one action; evaluation suites gating merges in continuous integration; a fixed-format evidence card for every authorization decision; and framework policy packs, shipped as data. Each lands only when its tests and live verification support the claim made for it.
- **Keep the demonstration and the record public.** Attested releases as the work lands, the claims register maintained claim by claim, and the limitations published beside the results.

The binding constraint is the one the Status section states: the platform is development-only. The year's work — an authenticated independent evaluation, pilot evidence from institutions other than the steward, and the verification build-out — is what would have to be true before any stronger classification is claimed.

**Evaluator Evidence Pack.** An evaluator working in the console can download the complete evidence pack in one action. It is generated from live system state at the moment of the request and contains the claims register extract, the verification artefacts for every claim at Implemented or above, the current limitations text, and a SHA-256 manifest (evidence-pack/1.0). Proposed claims are carried in a separate section, with no evidence asserted for them. The repository ships an independent verifier (`scripts/verify-evidence-pack.mjs`) that re-checks every hash in the pack and re-derives from the register of record the artefacts the pack must contain. The format is specified in [docs/EVIDENCE_PACK.md](docs/EVIDENCE_PACK.md).

### What it is

A legal aid clinic can be responsible for an AI-assisted decision without possessing the means to examine how the system behaved, what changed, or whether the resulting action was properly authorized. That is not merely an information gap. It is an unequal distribution of evidentiary power.

Aletheia ProofOS Commons gives small organizations practical means to close it: a toolkit for testing authorization claims against defined verdict tests, accountable human review, and independently verifiable records of organizational decisions. Its own predictive functions are admitted only where they beat an interpretable baseline on a recorded comparison. A deterministic authorization layer — the Proof Spine — binds approved content, applicable rules, and released artifacts into a checkable record. The goal is not to replace one trusted intermediary with another. It is to make independent verification a capability ordinary organizations can exercise themselves.

It is built first for legal aid offices, clinics, nonprofits, and community groups. The same infrastructure serves any institution whose decisions must be provable afterward: court-connected programs, university clinics, government agencies, healthcare and benefits administrators, law firms, and corporate legal departments.

### Proof Spine

The Proof Spine separates computational intelligence from execution authority. Every consequential action within a governed workflow must satisfy applicable authorization requirements before execution: two-person approval where the policy requires it, no self-approval, fail-closed on any missing check. Proof artifacts — signed evidence packages appended to a signed transparency log — can be independently evaluated through the Node and Python verifiers, offline, against keys the evaluator chooses to trust.

Every authorized decision issues a Decision Receipt: a signed, append-only record binding the decision to the evaluation that authorized it, the person who decided it, and the policy version in force — verifiable offline with the signer's public key. See [docs/DECISION_RECEIPT.md](docs/DECISION_RECEIPT.md). The cryptography underneath — every primitive, library, and test that covers it, including the gaps — is inventoried in [docs/assurance/CRYPTOGRAPHY_INVENTORY.md](docs/assurance/CRYPTOGRAPHY_INVENTORY.md).

### Method

The system is built around Computational Organizational Psychology: a formal model of how organizations decide, computed over the institution's own records. Incentives, authority, approvals, and behavior are represented as computational variables, so a decision can be modeled, checked for contradictions across the institution's own governing texts, and traced to the people and rules behind it. The model defines what a decision record must contain — who decided, under which policy, on what evidence. What makes the record provable afterward is the Proof Spine's mechanism, not the model: the decision is bound into a signed, append-only record that an independent verifier can check offline, against keys the verifier chooses to trust, with no server, no database, and no network.

### Architecture

Three layers carry the design:

**Aletheia Core** — the computational engine: organizational modeling, compliance analysis, and decision support over the institution's own records.

**Proof Spine** — the authorization and verification infrastructure that binds institutional actions to human authority, applicable policies, and supporting evidence. This layer is built and running today.

**Aletheia Runtime** — the proposed programmable environment for building applications on Aletheia infrastructure. It is a proposal, not a running layer. AgentCounselor, the institutional application layer, is separate from it: the console in use today in the Santa Barbara Legal Clinic deployment, running on Aletheia Core and the Proof Spine.

The separation the whole architecture rests on is one sentence: computational intelligence can recommend, model, and deliberate — only the Proof Spine can authorize a consequential action, and only against human authority, applicable policy, and supporting evidence.

Brain may improve; Proof Spine must authorize.

That authorization protocol is also specified formally: a TLA+ model of Governed Execution — no execution without a prior recorded human authorization, the proof chain append-only, an authorization consumed at most once — is model-checked with TLC, and the specification, the model bounds, and the checker's results are published in [docs/formal-verification/TLA_GOVERNED_EXECUTION.md](docs/formal-verification/TLA_GOVERNED_EXECUTION.md).

The key-service rotation and revocation lifecycle is specified in TLA+ (`spec/tla/KeyRotation.tla`) and model-checked with TLC over a finite model (3 keys, at most 2 modelled signatures per key; 525 states generated, 309 distinct): exactly one active key, the revocation list always signed by the current active key, and no signature from a retired or revoked key, in every reachable state. The deliberately broken variant fails as required. The specification, model bounds, and checker results are published in [docs/formal-verification/TLA_KEY_ROTATION.md](docs/formal-verification/TLA_KEY_ROTATION.md).

### Science and modeling layer

The modeling layer is integrated, and every part of it is inspectable in
this repository. States are the claims register's own
([docs/excellence/CLAIM_REGISTER.json](docs/excellence/CLAIM_REGISTER.json));
“Internally tested” means the project's own suites and recorded runs,
not external validation.

| Capability | What is integrated | State | Evidence |
| --- | --- | --- | --- |
| Statistical modeling | Intervention-effect estimation in the advisor science service (NumPy / SciPy / Statsmodels) | Internally tested (CR-057) | [services/advisor-science](services/advisor-science), [ADVISOR_DESIGN.md](docs/architecture/ADVISOR_DESIGN.md) |
| Machine learning, admitted by comparison | Three predictive functions — recurrence, remediation outcome, forecast error — run under a baseline-first admission rule: the interpretable baseline serves for recurrence and remediation; a random forest serves for forecast error, the one function where it beat the baseline on the recorded comparison | Internally tested (CR-068) | [Model comparison](services/advisor-science/research/model-comparison.md), [reproduction note](services/advisor-science/research/REPRODUCTION.md), ADVISOR_DESIGN.md §4.3 |
| Constrained optimization | CVXPY resolution optimization in the science service | Internally tested (CR-057) | [services/advisor-science/app/optimization.py](services/advisor-science/app/optimization.py) |
| Formal verification | The TLA+ specification of the Governed Execution authorization protocol, model-checked with TLC (4,777 states; a deliberately broken variant fails the first invariant) and checked in CI | Internally tested (CR-067) | [docs/formal-verification/TLA_GOVERNED_EXECUTION.md](docs/formal-verification/TLA_GOVERNED_EXECUTION.md) |
| Key management | A key service speaking the PKCS#11 interface (SoftHSM in the demonstration environment; no hardware HSM is claimed) | Implemented (CR-069) | [services/key-service-pkcs11](services/key-service-pkcs11), [cryptography inventory](docs/assurance/CRYPTOGRAPHY_INVENTORY.md) |
| Telemetry | OpenTelemetry instrumentation | Internally tested (CR-070) — instrumentation merged; not verified live | — |

### Aletheia Core — components

| Component | Function | Status |
| --- | --- | --- |
| PCA (typed advisory roles) | Computational deliberation — six typed advisory roles (RFC-073); structured rationale and advisor provenance recorded, dissent preserved; advisory only | Running |
| Integrity Graph | Organizational state | Running |
| Resolution Book | Interventions and their recorded outcomes | Running |
| Constitution Engine | Institutional governance | Running — policy documents as structured data take effect only as ratified constitution versions; the engine evaluates them with four outcomes (PERMIT / DENY / INDETERMINATE / NOT_APPLICABLE), exceptions, delegated authority, regulatory provenance, and conflict detection, each evaluation a sealed record with its full trace; policy authoring drafts documents over the same lifecycle, with static conflict checks whose findings stand in a conflict queue for human review — an unresolved material conflict blocks a draft from being proposed; evaluations present in the seven-state runtime vocabulary (Permitted, Prohibited, Additional evidence required, Additional authorization required, Policy ambiguity, Independent review required, Unable to evaluate) with the explanation contract, draft policy documents can be simulated against synthetic scenarios in a sealed report, and policy text can be submitted for AI-proposed rule translation with side-by-side source display and recorded human validation |
| Governed Execution | Governed execution | Running — closes decide → authorize → execute → verify |
| Concordance | Evidence and provenance | Running — provenance, signed evidence packages, independent verifiers |
| Learning Loop | Organizational learning | Running in part — aggregate learning signals under a minimum-cohort rule |
| Aletheia AI Advisor | The console's AI advisor — structured recommendations on a matter, its controls and its evidence, inside the governed workflow; advisory only, it cannot approve, release or export | Live — Aletheia AI (Anthropic-backed) runs in the console on the public demo today |

**Institutional role bundles.** Nine institutional role bundles — executive sponsor through external evaluator — shape each user's home surface, with permissions enforced on the server for every role, and external evaluators scoped to assigned matters.

**Aletheia AI Advisor.** The advisor works inside the governed workflow: on any matter it produces a structured recommendation — summary, rationale, proposed action, draft and risks — from the matter's record, its controls and its evidence, and the recommendation's provenance is recorded with it. It advises only. It cannot approve, release or export; every consequential step still requires human authorization through the Proof Spine.

### Algorithms

**AOCA**, the Aletheia Organizational Compliance Algorithm, runs today: it detects contradictions across the Integrity Graph deterministically and records each finding for human disposition. Its rule classes cover approval requirements, retention periods, approval sequence, approver independence and authority, exception classification, recurring failures, and evidence completeness.

The platform computes no score of any person. Its engines work over recorded states, findings, and named human decisions.

### Applications

**Compliance:** contradiction detection and verifiable records for regulatory compliance and corrective interventions.

**Aletheia Compliance Intelligence** is the platform's first complete commercial workflow, demonstrated end to end on synthetic financial data: a versioned, seeded dataset generator produces a fictional bank's transaction records under two policy versions; bulk import materializes them; AOCA detects violations and classifies legitimate exceptions; outcomes are measured before and after an intervention window; and a sealed compliance report, bound by hash to its evidence package, closes the workflow. Ground truth is assigned by construction and held in an isolated store the detector never reads, so the precision and recall the evaluation harness reports are measured, not asserted. The console's Compliance Workspace runs the whole workflow. Dataset card and measured results: `docs/FINANCIAL_DEMO.md`.

**The Golden Scenario** is the platform's worked example of an unauthorized institutional decision, demonstrated end to end on synthetic data: at a fictional hospitality group, a manager's adverse-action recommendation rests on a deliberately compromised record — two conflicting policy versions, an expired delegation, an incomplete investigation, contradictory witness statements, an outstanding independent review, and a missing mandatory approval. The release gate denies the proposed action and names its reasons; the corrective path (dispositions, the completed review, the missing approval) is recorded; the gate then permits, the selected resolution is carried out as a governed execution order, and the evidence package verifies independently in both verifiers. Ground truth is held in an isolated store and joined to the record only by the evaluation harness. The scenario runs as the live demo's second guided journey and as a permanent regression test. Its limitations are stated in the document: the expired delegation is recorded as a sealed Constitution Engine delegation and is rejected by the engine's evaluation of the blocked attempt, evidence completeness is an evaluation input to that evaluation (Route B), and the release gate remains the sole decider for its protected action types — the evaluation is a record beside the gate, not an authorization pathway. Full account: `docs/GOLDEN_SCENARIO.md`.

**Governance:** computational infrastructure for institutional accountability and decision quality.

**AgentCounselor:** the institutional application layer — the console where staff handle matters, review recommendations, approve actions, and export evidence.

### Research programme
**Institutional Decision Benchmark v2.** A 100-scenario synthetic benchmark for governed institutional decision-making: ten categories, six comparison arms (from a documented manual workflow to the complete governed workflow), twelve measures, and a held-out evaluation split sealed by a recorded hash before any run. Scenario packets, ground truth, and scoring are kept in separate stores; only the evaluation harness may join them. The benchmark has been authored and has not yet been run; no results are reported here. Method and limitations: `docs/benchmarks/BENCHMARK-V2.md`.

**AODA**, the Aletheia Organizational Decision Algorithm, is merged and advisory-only. It scores interventions — never people, never organizations — from human-supplied, recorded inputs, with interpretable math a reviewer can decompose.

**AOPA**, the Aletheia Organizational Portfolio Algorithm, and **OII**, the Organizational Integrity Index, are research programmes, evaluated on synthetic data only. AOPA studies how organizational evidence bears on portfolio research — research only, no live client capital, no superiority claims. OII, as specified, computes a weighted score — over synthetic organizations only — across seven dimensions of human-supplied, recorded governance values (governance accountability, compliance performance, control effectiveness, evidence reliability, incentive alignment, remediation effectiveness, organizational adaptability). Evidence coverage and uncertainty are inseparable parts of the same record, and the method abstains rather than score when coverage is inadequate. No OII score is computed anywhere in the running system; it assigns no worth to any institution and makes no creditworthiness claim. Neither makes claims about any real institution today.

**Portfolio research:** AOPA's research programme — organizational intelligence applied to investment research questions, on synthetic data.
### Ecosystem

Aletheia ProofOS Commons is the open-source foundation: the reference implementation and all <!-- rfc-count -->68<!-- /rfc-count --> Requests for Comments (RFCs) are public under the Mozilla Public License 2.0 (MPL-2.0). The series is numbered to RFC-075; seven numbers in the sequence (064, 065, 066, 068, 070, 072, 074) carry no document, which is why the count is 68 and not 75. The intended future is a standard, maintained in the open — first by the Santa Barbara Legal Clinic, then by a stewardship group of the organizations that adopt it. The verification layer is not for sale to the vendors it exists to check; the work around the open core — adoption support, training, independent audits — is how it sustains itself.

### Development

A Runtime SDK (`sdk/`) wraps the API surface for integrators: a TypeScript runtime client (scoped-credential auth, idempotency keys, cursor pagination, structured errors, and the blocked authorization outcome as a first-class result) and a Python verification client. See `docs/sdk/RUNTIME_SDK.md`.

Aletheia is under active research and development. The Proof Spine provides the existing verification foundation; additional computational components and scientific methodologies remain under development, and each is labeled with the status the code supports — in this README, on the documentation site, and in the console's Design Lineage view. The current platform is intended for synthetic evaluation only.

### Resources

[Documentation](https://demo-adamolekun.github.io/aletheia-proofos-commons/)

[Roadmap](docs/ROADMAP.md)

[Validation record](docs/validation/TEST_MATRIX.md) — the test matrix, reproduction guide, validation history, and known failures, published beside the results they bound.

[GitHub](https://github.com/Demo-Adamolekun/aletheia-proofos-commons)

[Demo](https://aletheiaproofos.com)

### License

Mozilla Public License 2.0.

### Origin

Founded by Ademola Adamolekun through the Santa Barbara Legal Clinic.

Contact: through the [Santa Barbara Legal Clinic website](https://santabarbaralegalclinic.com/).

Aletheia ProofOS — independent verification infrastructure for the public interest.
