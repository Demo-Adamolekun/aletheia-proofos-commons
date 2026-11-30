# Pilot Program — Aletheia ProofOS Commons

**Steward:** Santa Barbara Legal Clinic
**Status:** 30 November 2026 — the pilot program that the Founding Pilot Framework (`docs/pilot/PILOT_FRAMEWORK.md`) governs, described end to end: what a pilot participant runs, in what order, and what it proves.
**Software status:** Development build — an early version, not ready for real use. Pilot with synthetic (made-up example) data only. Weighted score 8.39. See `docs/VERIFICATION.md` and the evidence dashboard (`site/dashboard.html`).

## The doctrine

> The Brain may improve the work. The Proof Spine must authorize the release.

Everything in this program is arranged around that sentence. An advisory agent — the "Brain" — may recommend, draft, compare, and reconstruct. It may not approve, release, export, issue receipts, or finalize records. Release authority lives in a deterministic proof layer — the "Proof Spine" — and in named human beings, in that order of checking: the Spine verifies that every required step happened, and a human authorized it.

## What this pilot is

This pilot is a **supervised proof workflow**, run as a structured evaluation. A participant institution works one fictional matter through the AgentCounselor Console from intake to a replayable audit packet, while the system enforces — mechanically, not by policy memo — that nothing is released until consent, evidence, human approval, and redaction review are all on record.

The pilot follows the **Aletheia ProofOS pilot model**: the reference blueprint that specifies the console panels, the required proof sequence, the two actor roles, and the demonstration matter used throughout this document and in the walkthrough on the project site (`site/pilot.html`). The blueprint is a design scaffold (its own version 0.1.0). The Commons v22 software is the implementation under evaluation. Where the blueprint and the Commons build differ, the Commons verification record governs — the differences are listed near the end of this document, not hidden.

A pilot participant gets three things:

1. **A working demonstration** of authorization-bound proof: one matter, carried through the full proof sequence, including a release gate that refuses — on screen, for stated reasons — until its conditions are met.
2. **A repeatable acceptance walk**: the 18-step demo flow below. If a step cannot be performed, or a refusal does not happen where the flow says a refusal must happen, that is a finding, and it is recorded as one.
3. **Evidence they can check themselves**: a verification manifest, an export receipt, a finalized ledger record, a replay result, and an audit packet — artefacts designed to be re-verified later, without trusting the system that produced them.

## What this pilot is not

Following the model, plainly:

- It is **not autonomous legal judgment**, and it is not a chatbot.
- It is **not a production system**. It is not hardened for sensitive customer data, and no real client data may be entered at any point.
- It is **not a generic case-management system**. It manages proof about decisions, not caseloads.
- It is **not an adoption**. Participation is evaluation only; adoption is assessed separately, at the end of the Founding Pilot Framework's phase 7, and "no" is a complete outcome.
- It does **not certify the truth** of anything. It proves that recorded steps happened in order, under authorization — not that the underlying statements were true.

## Who it is for

The pilot is for **regulated institutions generally**: organizations whose consequential decisions must later be shown — to a reviewer, a funder, a court, a board, or the people affected — to have been made by an authorized person, on identified evidence, under a stated policy. That includes legal clinics, nonprofits, public-interest organizations, research institutions, and other regulated teams of any sector. It is deliberately not limited to one kind of institution, because the problem it addresses — *who authorized this, on what evidence, and can we still prove it?* — is not limited to one kind either.

The Founding Pilot Framework invites **three founding institutional pilot partners**. No institution is a partner until it has agreed in writing; none is named here, and none should be described as one.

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

## How this program maps onto the Founding Pilot Framework

The framework (`docs/pilot/PILOT_FRAMEWORK.md`) runs seven phases. This program is the *content* two of them run on:

- **Phase 2 — Synthetic demo.** The participant runs the software and works a scenario end to end. The acceptance walk above, and the workflow-by-workflow console walkthrough on the project site (`site/pilot.html`), are that phase's material: after it, the participant can describe in their own words what the system does and does not do — the framework's exit criterion for the phase.
- **Phase 3 — Controlled evaluation.** The participant tries to break it: tamper with a record, verify with a revoked key, act without authorization. The expected failure order above is the checklist for that phase — each required refusal is something the participant attempts to bypass and records.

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

- **Licence.** The blueprint carries a proprietary reference licence. Aletheia ProofOS Commons is open source under the Mozilla Public License 2.0. The pilot runs on the Commons terms.
- **Signing and receipts.** The blueprint specifies its own receipt-signing mechanism and demonstration-token authentication for its two actors. The Commons build instead issues signed evidence packages (format version 2) checked by two independent verifiers — one in JavaScript, one in Python — and uses real session accounts with two-person approval for protected changes. Nothing about the blueprint's demonstration authentication should be read as a fact about the Commons build.
- **Test counts and internals.** The blueprint's internal checklists and counts describe the scaffold, not the Commons software. Every number stated about Commons v22 comes from its own record: `BUILD_VALIDATION.json` and `docs/VERIFICATION.md`.
- **What carries over unchanged** is the part the pilot is *about*: the doctrine, the two-role boundary, the proof sequence, the fourteen console panels, the demonstration matter, the contradiction, and the expected failure order.

## Honest limits

- This is a **development build, not production ready**. Do not put real client data in it. The pilot is synthetic-data only, at every phase, without exception.
- **No independent human gates have been passed**: no independent penetration test, no human screen-reader audit, and no separate human review of the authorization and cryptography code has been performed. Review packs are prepared; the reviews have not happened.
- The demonstration stack has been run **in the project's continuous integration (CI)** — including the demo stack in run #71 — but `docker compose up` has **never been run on an ordinary host** outside CI, and the application is **not hosted at a public address**. A pilot participant runs it locally, on a machine they control, following `docs/DEMO_DEPLOYMENT.md`.
- Client-side test coverage is verified locally at 86.9% branch and gate-checked in CI at 80% or better; the exact CI percentage has not been read from a CI log.
- The weighted score is **8.39**, and no category scores 10 out of 10. The pilot evaluates a promising, honestly limited build — that is precisely why it is a pilot.

## Documents

- Founding Pilot Framework (phases, roles, safeguards): `docs/pilot/PILOT_FRAMEWORK.md`
- Expression of interest questionnaire: `docs/pilot/EXPRESSION_OF_INTEREST.md`
- Console walkthrough (mockup, synthetic data): `site/pilot.html`
- Founding partners invitation: `site/partners.html`
- Demo instructions: `docs/DEMO_DEPLOYMENT.md`
- Verification gate: `docs/VERIFICATION.md`
