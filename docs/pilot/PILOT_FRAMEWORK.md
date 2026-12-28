# Founding Pilot Framework — Aletheia ProofOS Commons v22

**Steward:** Santa Barbara Legal Clinic
**Status:** 29 November 2026 — framework for the founding-partner invitation (three institutional pilot partners). This is an evaluation framework, not an adoption plan.
**Software status:** Development build — an early development version, pilot with synthetic data only, not approved for production. Weighted score 8.39. See `docs/VERIFICATION.md` and the evidence dashboard (`site/dashboard.html`).

## Purpose

This framework governs how an institution evaluates Aletheia ProofOS Commons v22: whether authorization-bound proof — "the brain may improve; the Proof Spine must authorize" — fits the way the institution makes and defends consequential decisions.

The framework exists so that:

- both sides know what each phase requires before it starts;
- stopping is a legitimate outcome at every phase;
- participation is never presented as adoption until phase 7 assesses adoption explicitly;
- no real client data is ever involved.

## The seven phases at a glance

| Phase | Name | Core question | Typical duration |
|---|---|---|---|
| 1 | Discovery | What consequential decisions do you make, and where does authorization live today? | 2–3 weeks |
| 2 | Synthetic demo | Can your staff run the demo and describe what the system does and does not do? | 2–3 weeks |
| 3 | Controlled evaluation | What happens when you try to break it — tamper, revoke, act without authorization? | 3–4 weeks |
| 4 | Independent assessment | Can you (or an assessor you choose) verify the evidence without our help? | 2–3 weeks |
| 5 | Feedback | What would have to change before this could fit your organization? | 2 weeks |
| 6 | Findings | What did we learn together, and what may be published? | 2–3 weeks |
| 7 | Adoption assessment | Would you consider using a future version for real work — and under what conditions? | 2 weeks |

Total typical span: about 3–4 months. Timings are indicative; a partner's pace governs. A phase does not begin until the previous phase's exit criteria are met.

## Roles

| Role | Who | Responsibilities |
|---|---|---|
| Partner lead | One named person at the partner institution | Owns the evaluation inside the institution; decides whether each phase's exit criteria are met from the partner's side; approves any publication about the partner. |
| Partner staff participants | 2–4 people who do the consequential work being evaluated | Run the demo, work the sandbox scenarios, give feedback. At least one should be non-technical — the people who make decisions, not only the people who run systems. |
| Partner technical contact | One person (may be the same as the lead) | Runs the local demo and the verifiers; reports setup problems honestly, including time spent. |
| Clinic coordinator | Santa Barbara Legal Clinic | Provides the guide, the walkthrough, and answers; does not evaluate the partner. |
| Independent assessor (phase 4) | Chosen by the partner | Verifies evidence using the two verifiers without assistance from the Santa Barbara Legal Clinic. May be internal staff not involved in phases 2–3, or an external assessor the partner appoints. |

No role carries any authority over the other side's decisions. The Santa Barbara Legal Clinic cannot declare a phase complete for the partner, and the partner cannot declare the software production-ready.

## Phase 1 — Discovery

**Purpose:** Understand the partner's consequential workflows and where authorization currently lives, before anyone touches the software.

**Entry criteria:**
- Partner has completed the expression-of-interest questionnaire (`docs/pilot/EXPRESSION_OF_INTEREST.md`).
- A partner lead is named.
- Both sides agree the pilot uses synthetic data only.

**Activities:**
- Two or three conversations (about an hour each) between the partner lead, partner staff participants, and the clinic coordinator.
- The partner describes 2–3 consequential workflows: what decision is made, who approves it, what evidence exists afterwards, and what happens when someone challenges the decision later.
- The Santa Barbara Legal Clinic describes what the system does and does not do, including the limits on the landing page (client coverage local-only, `docker compose up` never run, human gates pending).

**Expected participation:** Partner lead plus 2–3 staff, about 4–6 hours total across the phase. Clinic coordinator, about 4–6 hours.

**Exit criteria (all required):**
- A written scope of 1–2 workflows to evaluate, agreed by both sides.
- A written list of the partner's evaluation questions (what they want to find out).
- Explicit agreement on safeguards: synthetic data only, no fees, no endorsement, withdrawal at any time.
- OR a written decision not to proceed, with reasons. That is a complete outcome, not a failure.

**What "success" means:** Both sides can state, in writing, what is being evaluated and what is not. Nothing has been adopted; nothing has been promised.

## Phase 2 — Synthetic demo

**Purpose:** The partner runs the software themselves and forms their own understanding of it.

**Entry criteria:** Phase 1 exit criteria met.

**Activities:**
- Partner technical contact follows `docs/DEMO_DEPLOYMENT.md` to run the local demo (Node.js 22.13+, PostgreSQL 16; the demo creates three fictional matters with fictional people and `.invalid` demo emails).
- Staff participants walk through the licensing-decision scenario and the Proof Explorer (`site/explorer.html`): one valid record, one tampered record, one revoked record, with the verbatim verifier outputs.
- Clinic coordinator is available for questions but does not operate the demo for the partner.

**Expected participation:** Technical contact, about 4–8 hours including setup. Staff participants, about 2–3 hours each. Clinic coordinator, about 2–3 hours.

**Resource requirements:** A machine (or test environment) the partner controls, with Node.js 22.13+, PostgreSQL 16, and Python 3.11+ for the independent verifier. No production system, no network service, no data migration.

**Exit criteria (all required):**
- The demo runs on the partner's machine, or the setup failure is documented in writing with the steps taken (a documented failure is a valid exit — it is evidence, not a reason to hide the problem).
- Each staff participant can describe, in their own words, what the system does, what it does not do, and what a verifier can and cannot establish.
- A written list of first impressions and questions.

**What "success" means:** The partner understands the system well enough to evaluate it. Understanding is the outcome; liking it is not required.

## Phase 3 — Controlled evaluation

**Purpose:** The partner tries to break the system in a controlled setting, using their own fictional scenarios.

**Entry criteria:** Phase 2 exit criteria met.

**Activities:**
- The partner works the four Accountability Sandbox scenarios (`docs/sandbox/SANDBOX.md`) and adapts at least one to their own workflow, with fictional data.
- The partner attempts, at minimum: tampering with a signed record (using `examples/licensing-decision/tamper-evidence.py`); verifying with a revoked key (using the explorer's revoked trusted-keys file); and attempting a consequential action without authorization in the local demo.
- The partner records what held, what failed, what was confusing, and how long each check took.

**Expected participation:** Technical contact, about 6–10 hours. Staff participants, about 3–5 hours each. Clinic coordinator, about 3–4 hours.

**Exit criteria (all required):**
- A written evaluation record: for each attempted check, what was tried, what happened, and what it means.
- A written list of usability problems (anything a non-specialist could not follow).
- A written list of gaps: what the partner needed that the system does not provide.

**What "success" means:** The partner has evidence — their own, not the Santa Barbara Legal Clinic's — about how the system behaves under attack and under confusion. A list of failures is a successful phase 3.

## Phase 4 — Independent assessment

**Purpose:** Verification without the Santa Barbara Legal Clinic's help, by the partner or an assessor the partner chooses.

**Entry criteria:** Phase 3 exit criteria met.

**Activities:**
- The partner (or their assessor) verifies the explorer records and their own phase-3 evidence packages using both verifiers, following `docs/EXPLORER.md` and `docs/CHALLENGE.md`.
- The assessor may also attempt the Verification Challenge: additional tampered or revoked variants, with expected outcomes recorded in advance.
- The Santa Barbara Legal Clinic provides no assistance during the assessment itself, except to answer questions about where documents live.

**Expected participation:** Assessor, about 6–10 hours. Partner lead, about 2 hours. Clinic coordinator, about 1–2 hours (logistics only).

**Exit criteria (all required):**
- An independent verification report owned by the partner: verdicts, commands run, outputs observed, and any disagreement with the project's published claims.
- Any disagreement is recorded verbatim — it is not negotiated away.

**What "success" means:** The partner can verify claims about the system without trusting the Santa Barbara Legal Clinic. If the assessor finds a published claim that does not reproduce, that finding is the most valuable output of the phase.

## Phase 5 — Feedback

**Purpose:** Structured feedback on design, documentation, and fit.

**Entry criteria:** Phase 4 exit criteria met.

**Activities:**
- The partner delivers prioritized feedback: what would have to change before their organization could use a future version for real work; what documentation was missing or misleading; what the evaluation process itself got wrong.
- The Santa Barbara Legal Clinic responds to each item: accepted, accepted with changes, or declined with reasons. The response is written, not verbal.

**Expected participation:** Partner lead and staff, about 3–4 hours. Clinic coordinator, about 4–6 hours to respond in writing.

**Exit criteria (all required):**
- A prioritized feedback record delivered to the Santa Barbara Legal Clinic.
- A written Santa Barbara Legal Clinic response to each item.

**What "success" means:** The Santa Barbara Legal Clinic knows what to build next and why, grounded in a real institution's needs. Feedback that says "this does not fit us, and here is why" is a successful phase 5.

## Phase 6 — Findings

**Purpose:** Agree what was learned and what, if anything, may be published.

**Entry criteria:** Phase 5 exit criteria met.

**Activities:**
- Both sides draft joint findings: what was learned, what changed as a result, what remains open, and what the pilot did not establish.
- The partner approves, in writing, any text that names them or describes their participation. The partner may choose to be unnamed, to be named without detail, or to be named with findings attached.
- If the partner does not agree to publication, the findings remain private between the two sides. That is a complete outcome.

**Expected participation:** Partner lead, about 2–3 hours. Clinic coordinator, about 4–6 hours drafting.

**Exit criteria (all required):**
- Agreed findings text (published or private, as the partner decides).
- Written publication consent, or written withholding of consent — either is a valid exit.

**What "success" means:** There is an honest, agreed record of the pilot. No finding is published that the partner has not approved, and no participation is implied by silence.

## Phase 7 — Adoption assessment

**Purpose:** A separate, explicit decision about the future — made only after the evidence is in.

**Entry criteria:** Phase 6 exit criteria met.

**Activities:**
- The partner assesses, in writing: would they consider using a future version for real work? Under what conditions (status, verification, support, governance)? What would have to be true first?
- The Santa Barbara Legal Clinic states, in writing, what it can and cannot commit to (it cannot commit to production readiness, timelines, or support terms for a development build).

**Expected participation:** Partner lead, about 2–3 hours. Clinic coordinator, about 2 hours.

**Exit criteria (all required):**
- A written adoption assessment from the partner: yes, no, or not yet — with conditions and reasons.
- A written statement from the Santa Barbara Legal Clinic about what it can and cannot commit to.

**What "success" means:** A clear, evidence-based answer. "No" and "not yet" are complete and successful outcomes of the pilot. Adoption is assessed here and only here; no earlier phase implies it, and no earlier document may describe the partner as adopting, deploying, or using the system for real work.

## Safeguards (apply to all phases)

- **Synthetic data only.** No confidential client information is entered into the system, shared with the Santa Barbara Legal Clinic, or used in any demonstration, at any phase. Breach of this rule ends the pilot.
- **No fees.** Participation is free. The software is open source under MPL-2.0.
- **No replacement of existing systems.** The pilot evaluates alongside the partner's current tools. Nothing is migrated, integrated, or switched off.
- **No production deployment required.** The pilot runs locally or in the partner's own test environment. There is no hosted service to connect to.
- **No endorsement before evaluation.** Partners are not asked to endorse the project, the Santa Barbara Legal Clinic, or the software at any point. Any public statement is made only after the evaluation, only with explicit agreement, and only in wording the partner approves.
- **The partner owns their evaluation.** The partner's verification report and findings are theirs.
- **Withdrawal at any time.** A partner may leave the pilot at any phase, for any reason, without explanation. On request, their material is removed from pilot publications.
- **Honest stage gates.** A phase does not begin until the previous phase's exit criteria are met. Skipping a gate requires written agreement from both sides stating why.

## What this framework does not do

- It does not certify the software, the Santa Barbara Legal Clinic, or the partner.
- It does not determine legal compliance for any organization.
- It does not guarantee that a future version will be production-ready, or that the Santa Barbara Legal Clinic will build what a partner asks for.
- It does not transfer responsibility for any decision from the partner to the Santa Barbara Legal Clinic, the software, or an AI advisor.

## Documents

- Invitation and FAQ: `site/partners.html`
- Expression of interest: `docs/pilot/EXPRESSION_OF_INTEREST.md`
- Readiness self-assessment (a useful phase-1 input): `docs/READINESS_ASSESSMENT.md`
- Sandbox scenarios (phase 3): `docs/sandbox/SANDBOX.md`
- Proof Explorer (phases 2–4): `docs/EXPLORER.md`, `site/explorer.html`
- Verification Challenge (phase 4): `docs/CHALLENGE.md`
- Evidence dashboard: `docs/DASHBOARD.md`, `site/dashboard.html`
- Demo instructions: `docs/DEMO_DEPLOYMENT.md`
- Verification gate: `docs/VERIFICATION.md`
