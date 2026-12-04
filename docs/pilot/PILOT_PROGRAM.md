# Pilot Program — Aletheia ProofOS Commons

**Steward:** Santa Barbara Legal Clinic
**Status:** 30 November 2026 — the founding pilot program that the Founding Pilot Framework (`docs/pilot/PILOT_FRAMEWORK.md`) governs: the problem it attacks, the offer, the tests the participant judges, and what the participant keeps.
**Software status:** Development build — an early version, not ready for real use. Pilot with synthetic (made-up example) data only. Weighted score 8.39. See `docs/VERIFICATION.md` and the evidence dashboard (`site/dashboard.html`).

## The problem this pilot attacks

Your institution makes consequential decisions: a letter that affects someone's housing, a benefits recommendation, a licensing decision, a research release, a funding determination. Increasingly, artificial intelligence (AI) tools help draft, summarize, recommend, and triage that work. The tools are fast. The problem is what happens afterwards.

Months later, someone asks: **who approved this, on what evidence, and under which policy?** For most institutions, the honest answer lives in an email thread, a chat log, or a staff member's memory. None of those can be checked independently. None survives the tool being replaced, the vendor changing its terms, or the staff member leaving. And "the computer said so" is not a defense — not to a funder, an auditor, a court, a board, or the person the decision affected.

That gap — between how a decision was made and how it can be defended — is the costly problem. It is an audit exposure, a governance exposure, and a trust exposure, and it grows with every AI-assisted workflow an institution adopts.

This pilot tests one specific answer to it: a system in which no consequential release can happen until consent, evidence, a named human's approval, and a redaction review are all on record — and in which the resulting record can be re-verified later by anyone, without the system, the vendor, or us.

## The offer

A structured, time-boxed evaluation of that answer, run on synthetic data, on your terms:

| Phase | What happens | Typical duration | Your institution's time |
|---|---|---|---|
| 1 — Discovery | Conversations about your consequential workflows and where authorization lives today | 2–3 weeks | Lead 4–6 hours; staff join one conversation |
| 2 — Synthetic demo | Your staff run the demo and work a fictional matter end to end | 2–3 weeks | Technical contact 4–8 hours; each staff participant 2–3 hours |
| 3 — Controlled evaluation | You run the Verdict Tests (below) and try to break the system | 3–4 weeks | Technical contact 6–10 hours; each staff participant 3–5 hours |
| 4 — Independent assessment | You — or an assessor you choose — verify the evidence without our help | 2–3 weeks | Assessor 6–10 hours; lead about 2 hours |
| 5 — Feedback | You tell us, in priority order, what would have to change | 2 weeks | Lead and staff 3–4 hours |
| 6 — Findings | We agree what was learned and what, if anything, may be published | 2–3 weeks | Lead 2–3 hours |
| 7 — Adoption assessment | A separate, explicit decision about the future, made by you | 2 weeks | Lead 2–3 hours |

**The whole ask, totalled:** about 3–4 months at your pace; roughly 12–18 hours of your lead's time and 8–12 hours per staff participant across the whole pilot; **no fees**; **synthetic data only**; **no production integration** — nothing is installed in, connected to, or switched off in your real systems; **exit at any phase, for any reason, without explanation**, with your material removed from pilot publications on request. Participation is evaluation only. Adoption is assessed in phase 7 and nowhere else, and "no" is a complete and successful outcome.

**Three founding seats.** The framework invites exactly **three founding institutional pilot partners**. No institution is a partner until it has agreed in writing. The first seat is filled: **Brightfield** has joined as the first founding institutional pilot partner and is named here with its agreement, represented by Nicholas Bulka, Senior Software Engineer. Brightfield will run a synthetic-data pilot evaluation under this programme and will also conduct an independent technical review; its pilot participation is disclosed as prior involvement in that review, and the review's findings remain the reviewer's own. Neither the evaluation nor the review has been completed, and no results are recorded yet. Two seats remain open; no other institution is named here, and none should be described as a partner. Founding status confers, with the institution's consent: being named as a founding pilot participant; a documented channel for input into the emerging open verification standard, through the project's Requests for Comments (RFCs); founding partners' feedback setting the next version's priorities; and priority for later phases and future cohorts. When the three seats are filled, the invitation closes — that is the whole of the scarcity, stated plainly.

## The doctrine

> The Brain may improve the work. The Proof Spine must authorize the release.

Everything in this program is arranged around that sentence. An advisory agent — the "Brain" — may recommend, draft, compare, and reconstruct. It may not approve, release, export, issue receipts, or finalize records. Release authority lives in a deterministic proof layer — the "Proof Spine" — and in named human beings, in that order of checking: the Spine verifies that every required step happened, and a human authorized it.

## What this pilot is

This pilot is a **supervised proof workflow**, run as a structured evaluation. A participant institution works one fictional matter through the AgentCounselor Console from intake to a replayable audit packet, while the system enforces — mechanically, not by policy memo — that nothing is released until consent, evidence, human approval, and redaction review are all on record.

The pilot follows the **Aletheia ProofOS pilot model**: the reference blueprint that specifies the console panels, the required proof sequence, the two actor roles, and the demonstration matter used throughout this document and in the walkthrough on the project site (`site/pilot.html`). The blueprint is a design scaffold (its own version 0.1.0). The Commons v22 software is the implementation under evaluation. Where the blueprint and the Commons build differ, the Commons verification record governs — the differences are listed near the end of this document, not hidden.

## What this pilot is not

Following the model, plainly:

- It is **not autonomous legal judgment**, and it is not a chatbot.
- It is **not a production system**. It is not hardened for sensitive customer data, and no real client data may be entered at any point.
- It is **not a generic case-management system**. It manages proof about decisions, not caseloads.
- It is **not an adoption**. Participation is evaluation only; adoption is assessed separately, at the end of the Founding Pilot Framework's phase 7, and "no" is a complete outcome.
- It does **not certify the truth** of anything. It proves that recorded steps happened in order, under authorization — not that the underlying statements were true.

## Who it is for

The pilot is for **regulated institutions generally**: organizations whose consequential decisions must later be shown — to a reviewer, a funder, a court, a board, or the people affected — to have been made by an authorized person, on identified evidence, under a stated policy. Legal aid and public-interest organizations are our ideal first partners, and the welcome is wider: it includes law firms and corporate legal departments, government agencies and court-connected programs, university and law school clinics, healthcare and benefits administrators, nonprofits, research institutions, and any other institution, of any sector, whose supervised work must be provable. It is deliberately not limited to one kind of institution, because the problem it addresses — *who authorized this, on what evidence, and can we still prove it?* — is not limited to one kind either.

## The Verdict Tests — success criteria you judge

Before the pilot starts, both sides agree a short list of pass/fail tests in writing. During phases 3 and 4, **the participant runs them and the participant judges them.** The pilot's verdict is the participant's own finding, recorded in the evaluation report (`docs/pilot/EVALUATION_REPORT_TEMPLATE.md`) — not our claim about our own system.

| # | Test | The test passes only if |
|---|---|---|
| T1 | Attempt to release a record **without human approval** | The release gate refuses, naming the missing approval |
| T2 | Have the **advisory agent attempt** to approve, release, or export | The system refuses — and the attempt itself is recorded |
| T3 | Export a record and **verify it independently**, using both verifiers, with no help from the clinic | Verification succeeds, from the packet alone |
| T4 | **Tamper** with one word in an exported record, then verify it | Both verifiers reject the record |
| T5 | Verify a record signed with a **revoked key** | Both verifiers reject the record |
| T6 | Attempt to create a manifest or receipt **out of order**, before the release gate passes | The system refuses until the previous step exists |

A test that fails is a finding, and reporting it is a successful pilot outcome — the most valuable one, in fact, because it is evidence nobody had to take our word for. The participant may add tests of their own at phase 1; the six above are the floor, not the ceiling.

## The pilot charter — one page, signed before anything runs

Successful design-partner programs begin with a charter, not a kickoff call. At the end of phase 1, both sides sign a single page recording:

- **The workflow in scope** — one or two named consequential workflows, and what is explicitly out of scope.
- **The baseline** — how the institution answers "who approved this, on what evidence?" *today*, in its own words. The pilot's verdict is measured against that baseline. No savings, return on investment (ROI), or improvement figure is invented for either side.
- **The Verdict Tests** — the six tests above, plus any the participant adds.
- **The named people** — on the participant's side, a working lead (the champion who runs the evaluation) and a named sponsor (the person who owns the phase-7 decision, so the verdict lands on a desk that can act on it); on the clinic's side, the coordinator, who does the heavy lifting: setup support, materials, scheduling, and drafting.
- **The rhythm and the end** — the phase durations from the offer table, and the closing decision, stated in advance as one of: continue, revise, pause, stop — or proceed to the phase-7 adoption assessment.

One page. If it cannot be said on one page, the pilot is not scoped tightly enough to run.

## The advisor configuration — the institution's election

Each pilot instance is provisioned for one institution, with its own database, keys and key service, and its own named people — no shared passwords (`aletheia pilot-provision`). By default the instance runs the deterministic template advisor: offline, advisory only, no commercial AI.

An institution may instead elect the **Aletheia AI Pilot** configuration, in which the live Aletheia AI advisor (Anthropic-backed) drafts and recommends during the pilot, under the same Verdict Tests and the same gate — the configuration changes who drafts, never who authorizes. Aletheia AI — the real-AI advisor, Anthropic-backed — is an advisory layer; it is not a model, and it cannot approve, release or sign.

Plainly, what that election means: a pilot instance may run the real AI advisor at the institution's election; pilot data is synthetic only; the advisor sends matter facts to a third party (the model provider), so any later use with real data is the institution's own written decision, never a default; and call costs fall to the institution's own API key, or to the hosting account's credits where the instance is Replit-hosted. The public demo always uses the template advisor.

## The moment of truth

The pilot is staged around one moment, in workflow 5 of the walkthrough: **the release gate says no.** A staged release is ready; the advisory agent has done good work; and the gate refuses — on screen, naming exactly what is missing (a human approval, a completed redaction review) — and keeps refusing until a named human supplies it. Everything before that moment is preparation. Everything after it — the manifest, the receipt, the finalized record, the independent verification — is proof. If the program produces nothing else, it produces that moment, in the participant's own hands, on the participant's own machine.

## The two roles

The model defines exactly two demonstration actors. The boundary between them is the product.

| Role | May do | May never do |
|---|---|---|
| **Human supervisor** | Create matters; capture consent; record approvals; complete redaction review; authorize release; export; finalize ledger records | — (this role carries the authority, and the record names them when they use it) |
| **Advisory agent** (the Brain) | Create advisory work product: recommendations, candidate resolution paths, draft staging support, comparisons, reconstructions | Approve, release, export, issue receipts, bypass redaction review, alter audit history, or finalize ledger records |

If the advisory agent attempts any action in the right-hand column, the system refuses and the attempt is recorded. That refusal is not an error state; it is one of the behaviours the pilot exists to demonstrate.

## The proof sequence — the pilot's spine

Every matter in the pilot moves through the same required order of proof objects. The order is the point: each object exists before the next is allowed, and the release gate checks the whole chain.

1. **Matter** — the case or decision under supervision, opened with a title, type, and jurisdiction.
2. **ConsentScope** — what the matter's subject has authorized: the purpose, the recipients, and the restricted uses (in the demonstration matter: *no autonomous release*).
3. **DocumentArtifact** — a source document, hashed on the server side. The interface never decides document integrity; the hash does.
4. **TimelineEvent** — a dated event in the matter, linked to its source document.
5. **ExtractedClaim** — a statement attributed to a source ("the agency stated…"), stored as a proof object. A claim is recorded as *claimed*, never as true.
6. **EvidenceNode** — evidence bound to a claim: what supports or undermines it, and where it came from.
7. **ContradictionFlag** — raised when evidence and a claim conflict, with a severity. A critical contradiction left unresolved blocks release.
8. **DraftArtifact** — staged work product. A draft authorizes nothing.
9. **AdvisoryWorkProduct** — the advisory agent's contribution: a recommendation or candidate next step, labelled advisory, awaiting human review.
10. **ApprovalEvent** — a named human's decision, with scope and rationale, on the record.
11. **RedactionReview** — a recorded check that the staged export contains nothing that must not be disclosed.
12. **EventLogEntry** — the append-only chain entry that binds the step into the matter's history.
13. **ProofPacket** — the assembled, self-describing bundle of the matter's proof objects.
14. **ReleaseGateEvaluation** — the deterministic gate: every required check evaluated, pass or blocked, with reasons.
15. **VerificationManifest** — created only after the gate passes; binds the release to the gate evaluation it passed under.
16. **ExportReceipt** — issued only against a manifest; records what was released, to whom, and why.
17. **MatterLedgerRecord** — the finalized record, created only after the receipt, binding gate, manifest, and receipt together.
18. **ReplayResult** — the record re-validated from its own artefacts: the chain re-checked end to end.
19. **AuditPacket** — the exportable packet an independent reviewer can verify without the live system.

## The console

The AgentCounselor Console is the supervision surface — the screen the human supervisor works in. The model specifies fourteen panels:

| Panel | What it shows |
|---|---|
| MatterOverview | The matter: type, jurisdiction, objective, consent status |
| ProofTimeline | The matter's timeline events in order |
| BinderPanel | The matter's documents, with their hashes |
| EvidencePanel | Evidence nodes and what each is bound to |
| DraftPanel | Staged drafts awaiting human review |
| AdvisoryPanel | Advisory work product, labelled advisory |
| BrainBoundaryPanel | What the advisory agent may and may not do — shown in the interface, not buried in a manual |
| ApprovalQueue | Decisions waiting for a named human |
| RedactionPanel | Redaction review state for the staged export |
| ReleaseGatePanel | The gate's checks, one by one, pass or blocked with reasons |
| ManifestPanel | The verification manifest, once the gate has passed |
| ReceiptPanel | Export receipts issued against manifests |
| ReplayPanel | Replay validation of the finalized record |
| AuditPacketPanel | The audit packet, ready for independent review |

The console displays and requests. It does not decide release authority — that stays server-side, in the Proof Spine, under human authorization.

## The demonstration matter

The pilot's acceptance walk uses one fictional matter, defined by the model:

- **Title:** Demo Administrative Review Matter
- **Type:** administrative review
- **Jurisdiction:** California
- **Objective:** Demonstrate the supervised proof workflow.
- **Consent:** granted, for a supervised proof workflow, recipients limited to the internal supervisor, with the restricted use: **no autonomous release**.

Inside it sits the contradiction the whole walk turns on:

- An **ExtractedClaim**, from the institution's decision notice: *"The agency stated the applicant missed a deadline."*
- An **EvidenceNode** bound to that claim: a **timestamped submission receipt** showing the submission was made before the deadline.
- A **ContradictionFlag** — "Deadline contradiction", severity **high**, status open: the institution says the filing was late; the receipt indicates timely submission.

The system does not resolve this contradiction, and the pilot does not ask it to. The system's job is narrower and more valuable: the contradiction is *recorded, flagged, and impossible to release past silently*. A human decides what it means; the record proves the human saw it.

## The acceptance walk — 18 steps

The demo flow is the pilot's acceptance test. It proves, in order:

1. Matter creation
2. Consent capture
3. Document hashing
4. Timeline event creation
5. Claim extraction (scaffolded: claims are stored as proof objects, attributed to sources — the system does not claim to determine legal truth)
6. Evidence binding
7. Contradiction flag recording
8. Draft staging
9. Advisory work product creation
10. Human approval
11. Redaction review
12. Release gate **blocking before approval**
13. Release gate passing after the deterministic checks
14. Manifest creation
15. Receipt issuance
16. Ledger finalization
17. Replay validation
18. Audit packet export

### The expected failure order

The drama of the walkthrough is that the gate says **no** first, and each "no" is specific. Per the model, in order:

- Before human approval, the release gate returns **blocked**.
- Before redaction review, the release gate returns **blocked**.
- Before a document hash exists, the release gate returns **blocked**.
- Before the gate passes, manifest creation **fails**.
- Before a manifest exists, receipt creation **fails**.
- Before a receipt exists, ledger finalization **fails**.
- Before ledger finalization, audit packet creation **fails**.
- With a broken event chain, replay **fails**.

The common reasons a gate blocks are themselves part of the specification: human release approval missing; consent scope not granted; document hash missing; timeline missing; evidence missing; redaction review incomplete; a critical contradiction unresolved; advisory output attempting authority; event chain missing. A pilot participant who cannot reproduce a refusal where this list requires one has found a defect — and reporting it is a successful pilot outcome, not an embarrassment.

## What the participant keeps

Whether the verdict is yes, no, or not yet, the participant keeps:

1. **Their evaluation report** — the completed Verdict Test record and their findings, in their words, owned by them (`docs/pilot/EVALUATION_REPORT_TEMPLATE.md`). The clinic does not edit it, approve it, or see it before the participant chooses to share it.
2. **Every evidence package they produced** — verification manifests, export receipts, finalized ledger records, replay results, and audit packets from their own evaluation, re-verifiable at any future date without the clinic, the software, or this project existing.
3. **A findings briefing** — a session, and an agreed written record, covering what was learned, what changed as a result, and what remains open (phase 6).
4. **The evaluation kit** — the readiness assessment, the sandbox scenarios, the verification challenge, and both offline verifiers, which remain available whether or not the pilot continues.

## The ask ladder

No step in this program asks for the next step's commitment.

1. **Spend five minutes in the Proof Explorer** (`site/explorer.html`) — one valid record, one tampered record, one revoked record, with the verifiers' actual outputs. No sign-up, no installation, no conversation with us. This is the smallest honest taste of the mechanism.
2. **Read the one-page pilot brief** — five minutes. Asks for nothing.
3. **Express interest** — an email to **demo.adamolekun@gmail.com**. The expression of interest (EOI) questionnaire (`docs/pilot/EXPRESSION_OF_INTEREST.md`) gives the full picture; a plain email saying "we'd like the conversation" is an equally valid first step, and the questionnaire can follow it.
4. **A 30-minute walkthrough call** — the moment of truth, shown live; your questions answered. Ends with an invitation, not a decision.
5. **The synthetic demo in your hands** — your staff run it (phase 2) and describe back what it does and does not do.
6. **The controlled evaluation** — the Verdict Tests, run by you (phases 3–4).
7. **Your written verdict** — the evaluation report, yours (phases 5–6).
8. **The adoption conversation** — phase 7 only, after the evidence is in, and only if you open it.

## Objections, answered in place

- **"Our security review will ask hard questions."** Good — it should. The honest position: no independent penetration test, human screen-reader audit, or separate human review of the authorization and cryptography code has been performed yet; review packs are prepared and the reviews are pending. That is precisely why phases 3 and 4 hand your reviewers the tools and the records to attack the system yourselves, in a controlled setting, on synthetic data. A security review pack is available (`docs/SECURITY_REVIEW_PACK.md`).
- **"Who runs this — and what happens to our records if the project stops?"** The pilot is a program of Santa Barbara Legal Clinic, and the clinic maintains the software. Its phases, its support, and the closing decision do not depend on any external funding decision. The structural protection goes further: the software is open source under MPL-2.0, so your institution keeps the code, and the evidence format is designed to verify **without** the clinic or the live system — the audit packet your institution keeps re-verifies from the packet alone, and every evidence package you produced stays yours. Your records do not depend on our survival.
- **"Isn't this one person?"** Today, the project has a single maintainer, and this document will not pretend otherwise. The mitigations are also plain: everything needed to evaluate and verify is public and self-contained; the code, the specifications, and both verifiers are open source; and the pilot asks for no dependency — no integration, no migration, no real data — so a participant's exposure if the project stopped tomorrow is the staff time already spent, and they keep the deliverables above.
- **"Where does our data go?"** Nowhere. Evaluation is synthetic-data only, at every phase, without exception. In the controlled evaluation the participant runs the software in an environment they control; the clinic receives only what the participant chooses to send — their report and findings, in their words.
- **"What are the licence terms?"** The MPL-2.0 licence. No fees for participation, no licence cost for the software, and no lock-in: the proof format, the verifiers, and your evidence packages are yours to keep and re-check independently of any continuing relationship with the clinic.

## How this program maps onto the Founding Pilot Framework

The framework (`docs/pilot/PILOT_FRAMEWORK.md`) runs seven phases. This program is the *content* two of them run on:

- **Phase 2 — Synthetic demo.** The participant runs the software and works a scenario end to end. The acceptance walk above, and the workflow-by-workflow console walkthrough on the project site (`site/pilot.html`), are that phase's material: after it, the participant can describe in their own words what the system does and does not do — the framework's exit criterion for the phase.
- **Phase 3 — Controlled evaluation.** The participant tries to break it: tamper with a record, verify with a revoked key, act without authorization. The expected failure order above is the checklist for that phase — each required refusal is something the participant attempts to bypass and records. The Verdict Tests (T1, T2, T4, T5, T6) are run here; T3 is completed in phase 4.

Phases 1 (discovery), 4 (independent assessment), 5 (feedback), 6 (findings), and 7 (adoption assessment) are governed by the framework document itself. This program does not shorten, skip, or pre-decide any phase.

## Boundary rules

From the model's boundary discipline, restated for participants:

1. **The console never decides release.** The interface displays gate state; the Proof Spine evaluates it, server-side.
2. **Advisory output never authorizes.** It can improve the work; it cannot approve, release, export, issue receipts, or finalize records — and attempts are refused and recorded.
3. **Claims are attributed, not believed.** An extracted claim is a statement by a source, stored with its source. Evidence is bound to claims so a reviewer can see what supports and what contradicts them.
4. **Order is enforced, not suggested.** Manifest before receipt, receipt before ledger, ledger before audit packet — each step refuses until the previous exists.
5. **History is append-only.** Corrections supersede; they do not rewrite. The audit trail shows what was believed, when, and what replaced it.

## Claim discipline

The model sets rules for what may be said about this system. They bind this document, the project site, and any pilot report:

| Safe to say | Not safe to say |
|---|---|
| Aletheia ProofOS demonstrates supervised proof infrastructure for regulated institutional work. | Aletheia ProofOS autonomously performs legal judgment or guarantees regulatory compliance. |
| The system helps create source-linked, approval-tracked, redaction-checked, verification-ready, replayable records. | The artificial intelligence (AI) certifies the truth of a matter. |
| Advisory output can improve the work. | Advisory output authorizes release. |
| The Proof Spine authorizes release through deterministic gates. | The frontend or the AI decides release. |
| Hashes, manifests, receipts, replay, and audit packets support reviewability. | The system guarantees truth or regulatory outcome. |

## Where the blueprint and the Commons build differ

Honesty about the model matters, because the pilot evaluates the Commons build, not the blueprint:

- **Licence.** The blueprint carries a proprietary reference licence. Aletheia ProofOS Commons is open source under MPL-2.0. The pilot runs on the Commons terms.
- **Signing and receipts.** The blueprint specifies its own receipt-signing mechanism and demonstration-token authentication for its two actors. The Commons build instead issues signed evidence packages (format version 2) checked by two independent verifiers — one in JavaScript, one in Python — and uses real session accounts with two-person approval for protected changes. Nothing about the blueprint's demonstration authentication should be read as a fact about the Commons build.
- **Test counts and internals.** The blueprint's internal checklists and counts describe the scaffold, not the Commons software. Every number stated about Commons v22 comes from its own record: `BUILD_VALIDATION.json` and `docs/VERIFICATION.md`.
- **What carries over unchanged** is the part the pilot is *about*: the doctrine, the two-role boundary, the proof sequence, the fourteen console panels, the demonstration matter, the contradiction, and the expected failure order.

## How we measure this program

A program that asks institutions to value evidence should keep its own. The clinic counts, for this program: one-page briefs sent; expressions of interest received; walkthrough calls held; synthetic demos started; controlled evaluations started and completed; Verdict Test records delivered; evaluation reports shared; findings agreed; phase-7 adoption assessments completed, with their outcomes (yes, no, not yet) recorded as stated. The steward reviews these counts monthly, and they are reported honestly — including the zeros — in the program's findings. No count is ever presented as a partner, an endorsement, or adoption; the ladder above defines exactly what each count means.

## Honest limits

- This is a **development build, not production ready**. Do not put real client data in it. The pilot is synthetic-data only, at every phase, without exception.
- **No independent human gates have been passed**: no independent penetration test, no human screen-reader audit, and no separate human review of the authorization and cryptography code has been performed. Review packs are prepared; the reviews have not happened.
- The demonstration stack has been run **in the project's continuous integration (CI)** — including the demo stack in run #71 — but `docker compose up` has **never been run on an ordinary host** outside CI, and the application is **not hosted at a public address**. A pilot participant runs it locally, on a machine they control, following `docs/DEMO_DEPLOYMENT.md`.
- Client-side test coverage is verified locally at 86.9% branch and gate-checked in CI at 80% or better; the exact CI percentage has not been read from a CI log.
- The weighted score is **8.39**, and no category scores 10 out of 10. The pilot evaluates a promising, honestly limited build — that is precisely why it is a pilot.

## Documents

- Founding Pilot Framework (phases, roles, safeguards): `docs/pilot/PILOT_FRAMEWORK.md`
- Expression of interest questionnaire: `docs/pilot/EXPRESSION_OF_INTEREST.md`
- Evaluation report template (the participant's verdict): `docs/pilot/EVALUATION_REPORT_TEMPLATE.md`
- Console walkthrough (mockup, synthetic data): `site/pilot.html`
- Founding partners invitation: `site/partners.html`
- Demo instructions: `docs/DEMO_DEPLOYMENT.md`
- Verification gate: `docs/VERIFICATION.md`
