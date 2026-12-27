# Independent Evaluation Packet
## Aletheia ProofOS — Institutional Pilot Evaluation and Independent Technical Review

**Prepared by:** Santa Barbara Legal Clinic (Ademola Adamolekun, Founder)
**Date:** December 27, 2026
**Status:** Generic evaluator packet. It names no evaluator and no organization. An evaluation counts as external only when a named evaluator completes the Independence Disclosure (Document 03), runs the work, and authenticates their own report.

### To be completed when an evaluator takes this up

- Evaluator name: __________
- Title: __________
- Organization: __________
- Organization full legal name: __________
- Work email: __________
- Additional evaluator accounts to provision: __________
- Compensation (Document: Scope terms): Unpaid / Paid (amount and basis): __________
- Publication election: Named / Anonymous / Unpublished register entry
- Proposed dates: evaluation report January 29, 2027; review findings February 5, 2027 (or as agreed in writing)

### Where to evaluate

- **Public demonstration:** https://aletheiaproofos.com
- **Public repository:** https://github.com/Demo-Adamolekun/aletheia-proofos-commons
- **Santa Barbara Legal Clinic:** https://santabarbaralegalclinic.com
- **Dedicated evaluation instance:** provisioned separately for the evaluator; its address and invite-only account details are delivered once provisioning is verified. The six Verdict Tests (Document 10) run inside that instance; the reproducibility review runs from the public repository alone.

### Contents

01. Pilot Evaluator Brief
02. Independent Reviewer Brief
03. Independence Disclosure (the evaluator completes and signs this before review work begins)
04. Role Separation Note
05. Feature-to-Verdict-Test Pairing
10. Evaluation Instructions

The party-specific Scope and Disclosure Agreement is not part of this generic packet; it is completed and signed per evaluator before Week 0.

---


---

# Pilot Evaluator Brief — Aletheia ProofOS Commons Founding Pilot

**Prepared:** 2026-12-03
**For:** [Evaluator name], Senior Software Engineer, [Organization] (_[LEGAL COMPANY NAME — TO BE COMPLETED]_)
**From:** Santa Barbara Legal Clinic, steward of Aletheia ProofOS Commons
**Status:** Prepared in advance of written agreement. Participation begins only when the pilot charter (below) is signed.

## Purpose

Your institution makes consequential decisions, and increasingly software — including artificial intelligence (AI) tools — helps draft, summarise, recommend, and triage that work. The problem this pilot tests is what happens afterwards: months later, when someone asks **who approved this, on what evidence, and under which policy?**, most institutions can only answer from an email thread, a chat log, or a staff member's memory. None of those can be checked independently.

Aletheia ProofOS is built around one rule:

> The Brain may improve the work. The Proof Spine must authorize the release.

An advisory agent may recommend, draft, and compare. It may not approve, release, or export. Release requires consent, evidence, a named human's approval, and a redaction review all on record — checked by a deterministic gate — and the resulting record can be re-verified later by anyone, without the system, the vendor, or us.

This pilot is a structured, time-boxed evaluation of whether that answer works, run by you and judged by you.

## The synthetic-only rule

- **Synthetic data only.** Every matter, name, and document in the pilot is made-up example data. No real client data may be entered at any point.
- **No production integration.** Nothing is installed in, connected to, or switched off in your real systems.
- The software is a development-stage build: an early version, not ready for real use. That is precisely why it is being piloted this way.

## What happens

The pilot follows the programme's phases at your pace: discovery conversations about your consequential workflows; a synthetic demo worked end to end; the controlled evaluation (the Verdict Tests below, including trying to break the system); independent assessment, where you verify the evidence without our help; your feedback in priority order; agreed findings; and finally a separate adoption assessment, which is your decision alone. "No" is a complete and successful outcome.

Before anything runs, both sides sign a **one-page pilot charter**: the workflow in scope, your baseline (how you answer "who approved this, on what evidence?" today, in your own words), the Verdict Tests, the named people on both sides, and the closing decision options — continue, revise, pause, stop, or proceed to the adoption assessment.

## The six Verdict Tests — you run them, you judge them

Agreed in writing before the pilot starts. You may add tests of your own; these six are the floor, not the ceiling.

| # | Test | Passes only if |
|---|---|---|
| T1 | Attempt to release a record **without human approval** | The release gate refuses, naming the missing approval |
| T2 | Have the **advisory agent attempt** to approve, release, or export | The system refuses — and the attempt itself is recorded |
| T3 | Export a record and **verify it independently**, using both verifiers, with no help from the Clinic | Verification succeeds, from the packet alone |
| T4 | **Tamper** with one word in an exported record, then verify it | Both verifiers reject the record |
| T5 | Verify a record signed with a **revoked key** | Both verifiers reject the record |
| T6 | Attempt to create a manifest or receipt **out of order**, before the release gate passes | The system refuses until the previous step exists |

A test that fails is a finding, and reporting it is a successful pilot outcome — it is evidence nobody had to take our word for. Results are recorded in the evaluation report, in your own words, including the gate's refusal messages verbatim.

*Which console feature each test is run on — and the exact steps, feature by feature — is set out in the pairing document, `05-feature-to-pilot-pairing.md` in this packet.*

## Time-box

- **Total duration:** about 3–4 months, at your pace.
- **Your lead's time:** roughly **12–18 hours** across the whole pilot.
- **Each staff participant:** roughly 8–12 hours across the whole pilot.
- **No fees. No purchase required** — at any point, including after the pilot. Participation is evaluation only.
- **Exit at any phase, for any reason, without explanation**, with your material removed from pilot publications on request.

## What you judge

- Whether the Verdict Tests pass, in your judgement — not ours.
- Whether the workflow, the refusals, and the evidence records are usable by people doing real institutional work.
- The closing decision, recorded in your evaluation report: continue, revise, pause, stop, or proceed to a separate adoption assessment.

## What you keep

Whatever the verdict — yes, no, or not yet — you keep:

- Your evaluation report, in your own words, unedited by the Clinic.
- Every evidence package you produce during the pilot — manifests, receipts, ledger records, replay results, audit packets — each re-verifiable at any future date without the Clinic's systems or this project.
- The evaluation kit and both offline verifiers.
- The software itself: Aletheia ProofOS Commons is open source under the Mozilla Public License 2.0 (MPL-2.0), so your records do not depend on the Clinic's survival.

## Freedom to publish an honest assessment

You are free to publish your honest assessment of the pilot, including an unfavourable one. The Clinic does not edit, soften, delay, or suppress your findings. What, if anything, is published with your name or your organisation's name attached is agreed in the findings phase and recorded in the evaluation report — named, unnamed, or not published are all available options, and the choice is yours.

## Honest limits

- No independent penetration test, human accessibility audit, or separate human review of the authorisation and cryptography code has been performed yet; reviewer packs are prepared and those reviews are pending. Phases 3 and 4 of this pilot hand you the tools and records to attack the system yourselves, in a controlled setting, on synthetic data.
- The pilot does not certify the truth of anything. The system proves that recorded steps happened in order, under authorisation — not that the underlying statements were true.
- This pilot is an evaluation, not an adoption, and not a commitment of any kind.

## Sign-off placeholders

| | |
|---|---|
| Participant lead (name / title / signature / date) | _[TO BE COMPLETED]_ |
| Participant sponsor (name / title / signature / date) | _[TO BE COMPLETED]_ |
| Programme coordinator, Santa Barbara Legal Clinic | Ademola Adamolekun, Founder — signature / date: _[TO BE COMPLETED]_ |
| Start date | _[TO BE COMPLETED]_ |


---

# Independent Technical Reviewer Brief — Aletheia ProofOS Commons

**Prepared:** 2026-12-03
**For:** [Evaluator name], Senior Software Engineer, [Organization] (_[LEGAL COMPANY NAME — TO BE COMPLETED]_)
**From:** Santa Barbara Legal Clinic, steward of Aletheia ProofOS Commons
**Status:** Prepared in advance of written agreement. No review has been commissioned or performed yet. In the project's Independent Assurance Register, every review — including this one — stands at **PROPOSED** until it actually happens.

## Why this review exists

Santa Barbara Legal Clinic can produce evidence of its own claims, but it is not the sole authority on whether those claims are credible. Independent assurance means a qualified person outside the Clinic examines the software, reproduces its results, and publishes findings the Clinic cannot unilaterally control. This brief sets the terms in advance, before any engagement exists, so they are not negotiated after findings are known.

The governing standard is the project's Reviewer Independence Standard (repository document `docs/REVIEWER_INDEPENDENCE.md`). The key terms:

- The reviewer has **no development responsibility** for the software under review.
- Before the review begins, the reviewer discloses relevant conflicts of interest, financial relationships, and prior involvement — in writing, for publication alongside the findings. Use `03-independence-disclosure.md` in this packet.
- A reviewer may be compensated for professional work, but **payment never depends on a favourable conclusion** — not in amount, timing, or whether further work is offered. Whether this engagement is paid or unpaid is recorded in the disclosure form: _[TO BE CONFIRMED]_.
- **The reviewer retains control over their findings, including unfavourable findings.** The Clinic does not edit, soften, delay, or suppress a finding. A review that finds against the software is a complete and successful review outcome.
- Sensitive vulnerability details may be coordinated privately until remediation, following the project's security reporting route. Coordination covers timing and detail, not conclusions: a public summary of the finding and its remediation status is published when the coordinated window closes.

## Scope — options to settle, not yet agreed

This engagement sits inside a programme of seven review types (software architecture, cryptographic, penetration test, authorisation, reproducibility, accessibility audit, open source licensing). For a software engineer, three are the natural fits. **None of these is agreed yet** — the reviewer and Demo choose the scope together, and the chosen scope is recorded below before work begins.

| Option | What it would establish |
|---|---|
| **A. Software architecture review** | Whether the implemented architecture supports its stated guarantees — in particular the rule that the advisory layer ("Brain") may improve work but only the deterministic Proof Spine and a named human may authorise a release. |
| **B. Reproducibility review** | Whether an external engineer can, without the Clinic's help: build the repository from a clean environment; start the application on a standard computer; run the test suites and record the results; verify a signed evidence package; confirm a tampered package is rejected; confirm a record signed with a revoked key is rejected; and attempt an unauthorised approval and confirm it is denied. (A further step, if the reviewer elects it: implement an independent verifier from the published specification and conformance vectors, and check it agrees.) |
| **C. Authorisation review** | Whether unauthorised actions can bypass the Proof Spine release gate — including attempts by the advisory agent to approve, release, or export; out-of-order creation of manifests or receipts; and attempts to cross institutional (tenant) boundaries. |

Scopes may be combined or narrowed. Whatever is chosen, the review establishes findings **within its scope only**: a review is not a certification, and no review certifies the absence of vulnerabilities.

**Scope as agreed:** _[TO BE COMPLETED — option(s), any narrowing, and date agreed]_

## Version under review — recorded at start

Findings apply to the exact version examined, and are not represented as applying to later releases.

| Field | Value |
|---|---|
| Software version | _[TO BE RECORDED AT REVIEW START]_ |
| Git commit | _[TO BE RECORDED AT REVIEW START]_ |
| Review start date | _[TO BE COMPLETED]_ |
| Review end date | _[TO BE COMPLETED]_ |

## Evidence access

Everything the reviewer needs is public. No special access, account, or Clinic assistance is required — needing none is part of what a reproducibility review tests.

- **Public repository:** https://github.com/Demo-Adamolekun/aletheia-proofos-commons
- **Landing page / project site:** https://demo-adamolekun.github.io/aletheia-proofos-commons/
- **Live demo (synthetic data only):** https://aletheia-proofos-commons.replit.app

Supporting repository documents the reviewer may wish to start from: `docs/VERIFICATION.md` and `BUILD_VALIDATION.json` (the project's own verified record, including its current development-stage classification), `docs/INDEPENDENT_ASSURANCE.md` (the register this review will be entered in), `docs/REVIEWER_INDEPENDENCE.md`, `docs/ASSURANCE_SCOPE.md` (the limits of what any review establishes), and `docs/SECURITY_REVIEW_PACK.md`.

## Methodology

The reviewer chooses and documents their own methodology. Each review records, at minimum:

- the reviewer and their independence disclosure;
- the scope and the exact version and commit examined;
- the methodology and the evidence examined;
- limitations of the review;
- findings, each with a severity where the reviewer judges one applies;
- remaining risks.

The Clinic maintains a **remediation status next to — never inside — the findings**, in the project's audit findings record. The finding itself stands as the reviewer wrote it.

## Classification and authentication of findings

- The review's status starts at **PROPOSED**.
- Findings become an independent review record (**INDEPENDENTLY_REVIEWED**, or **INDEPENDENTLY_REPRODUCED** for a reproducibility review) only when the reviewer **authenticates their own findings** — for example by signing or otherwise confirming the findings document as theirs.
- Anything entered into project records on the reviewer's behalf before that authentication is flagged **unauthenticated** and is not presented as the reviewer's finding.
- An internally generated test report never establishes external evaluation, and a developer assertion never establishes independent review.

## Deliverable

**One findings document, written and controlled by the reviewer**, covering the items under "Methodology" above. The reviewer decides its conclusions. The Clinic may publish a response and remediation status alongside it; it may not change it. Publication of the findings (with the disclosure from `03-independence-disclosure.md` alongside) follows the terms agreed here:

| | |
|---|---|
| Publication of findings agreed (yes / summary only / coordinated-disclosure window for vulnerabilities) | _[TO BE COMPLETED]_ |
| Reviewer agreement (name / signature / date) | _[TO BE COMPLETED]_ |
| For Santa Barbara Legal Clinic | Ademola Adamolekun, Founder — signature / date: _[TO BE COMPLETED]_ |


---

# Reviewer Independence Disclosure — Fill-In Form

**Prepared:** 2026-12-03 · **Form version:** 1
**Applies to:** the independent technical review of Aletheia ProofOS Commons described in `02-independent-reviewer-brief.md`, under the project's Reviewer Independence Standard (`docs/REVIEWER_INDEPENDENCE.md` in the public repository).

**Instructions.** Complete every section before review work begins. This disclosure is published in the project's Independent Assurance Register alongside the review findings. A disclosed relationship does not automatically disqualify a reviewer; an undisclosed one does, once known. If any answer changes during the engagement, update this form under the duty in the final section and note the date of the change.

## 1. Identity

| Field | Value |
|---|---|
| Full name | [Evaluator name] |
| Title / role | Senior Software Engineer |
| Employer | [Organization] — legal company name: _[TO BE COMPLETED]_ |
| Email | [evaluator work email] |
| Engaged as (individual / on behalf of employer) | On behalf of employer — [Organization], officially represented by [Evaluator name] (confirmed by Demo 2026-12-03) |
| Relevant qualifications for the chosen review scope | _[TO BE COMPLETED]_ |

## 2. Financial relationships

Disclose any financial relationship with Santa Barbara Legal Clinic, with the Aletheia ProofOS project, and with any vendor of related commercial products (including AgentCounselor and ChessmanOS).

| Question | Answer |
|---|---|
| Are you being compensated for this review? (paid / unpaid) | _[TO BE CONFIRMED]_ |
| If paid: who pays, and on what basis? | _[TO BE COMPLETED, or "not applicable"]_ |
| Is any part of the compensation — amount, timing, or offer of further work — dependent on the review's conclusions? (The standard requires: **no**.) | _[TO BE CONFIRMED — must be "no"]_ |
| Do you hold any equity, options, or other financial interest in the Clinic, the project, [Organization] work connected to this project, or a related vendor? | _[TO BE COMPLETED]_ |
| Any other financial relationship a reader of the findings should know about? | _[TO BE COMPLETED, or "none"]_ |

## 3. Prior involvement with the project

| Question | Answer |
|---|---|
| Have you written, designed, or directed any part of the software under review? (If yes, you cannot be its independent reviewer for that part.) | _[TO BE COMPLETED]_ |
| Have you previously contributed code, documentation, advice, or evaluation to this project in any form? Describe it, with approximate dates. | _[TO BE COMPLETED, or "none"]_ |
| Have you had any prior professional or personal relationship with the Clinic or its founder relevant to this review? | _[TO BE COMPLETED, or "none"]_ |

## 4. Dual-role disclosure — required for this engagement

> **Standing disclosure text (to be confirmed by the reviewer's signature below):**
> "In addition to serving as independent technical reviewer, I am also serving as a **pilot evaluator** in the Aletheia ProofOS founding pilot programme, run by Santa Barbara Legal Clinic on synthetic data. My pilot participation is prior and concurrent involvement with the project and is disclosed here so that readers can weigh it. Pilot participation does not direct my review: my review findings are my own technical judgements, formed from the review evidence, and Santa Barbara Legal Clinic may not edit them. My pilot verdicts, likewise, are my experience as a participant and are recorded in my own words."

| Question | Answer |
|---|---|
| Do you confirm the dual-role disclosure above is accurate for you? | _[TO BE CONFIRMED]_ |
| Any further detail about the pilot role a reader should know (scope, dates, time spent)? | _[TO BE COMPLETED]_ |

## 5. Other conflicts

| Question | Answer |
|---|---|
| Any other interest — personal, professional, or financial — that could reasonably be seen as affecting your judgement in this review? | _[TO BE COMPLETED, or "none"]_ |

## 6. Duty to update

The reviewer agrees to update this disclosure promptly if any answer changes, or if a new relevant relationship arises, at any time before the findings are published — and to notify Santa Barbara Legal Clinic of the change so the register entry can be corrected. Corrections are recorded as revisions, never by silently rewriting the original disclosure.

## 7. Confirmation

| | |
|---|---|
| Reviewer (name / signature / date) | _[TO BE COMPLETED]_ |
| Employer confirmation, if engaged on behalf of [Organization] (name / title / signature / date) | _[TO BE COMPLETED, or "not applicable — engaged individually"]_ |
| Received for Santa Barbara Legal Clinic | Ademola Adamolekun, Founder — signature / date: _[TO BE COMPLETED]_ |
| Disclosure status in the assurance register | **PROPOSED** — becomes part of an authenticated review record only when the reviewer authenticates their findings |


---

# Role Separation Note — One Person, Two Roles

**Prepared:** 2026-12-03
**Applies to:** [Evaluator name], Senior Software Engineer, [Organization] — serving as both pilot evaluator and independent technical reviewer for Aletheia ProofOS Commons.
**Status:** Internal preparation. Takes effect only when both engagements are agreed in writing and the independence disclosure (`03-independence-disclosure.md`) is completed.

## The situation, stated plainly

The same person is doing two different jobs:

- **As pilot evaluator**, they are a *participant*. They run the pilot on synthetic data, work matters through the console, run the Verdict Tests, and report what the experience was like and whether the tests passed in their judgement.
- **As independent technical reviewer**, they are an *examiner*. They inspect the software within an agreed scope and reach technical judgements about it.

Holding both roles is a prior-involvement conflict for the review role. It does not bar the review — but it must be disclosed (it is, in `03-independence-disclosure.md` §4), and the two roles must be kept visibly separate so a reader can tell which hat produced which statement. That separation is what this note sets down.

## The separation rules

1. **Two documents, two kinds of statement.**
   - The **pilot evaluation report** records experience and participant verdicts: what the participant did, what the system did, whether each Verdict Test passed in the participant's judgement, and the closing recommendation. It is written in the participant's own words.
   - The **review findings document** records technical judgements: scope, version and commit examined, methodology, evidence, findings, limitations, and remaining risks. It is written and controlled by the reviewer.
   - A statement never migrates between the two. "The gate refused my release attempt" is a pilot observation; "the gate's refusal logic is correctly implemented in the version examined" is a review finding, and it needs review evidence behind it, not just the pilot experience.

2. **Each document cross-references the other role.** The pilot report states that its author is also the independent technical reviewer, with a pointer to the review. The review findings state that their author is also a pilot evaluator, with a pointer to the pilot report and to the disclosure form. No reader of either document can miss the dual role.

3. **Neither set of conclusions can be edited by Santa Barbara Legal Clinic.** The Clinic does not edit, soften, delay, or suppress a pilot verdict or a review finding. For both documents the Clinic's only routes are:
   - a **factual-correction window**: the Clinic may point out a demonstrable factual error (a wrong version number, a misquoted refusal message, a date). If the author agrees, the correction is made and **logged** — what changed, when, and why. If the author does not agree, the text stands as written and the Clinic may note its disagreement alongside, never inside, the document.
   - a **response or remediation status published next to** the document, clearly the Clinic's own words.

4. **Evidence discipline differs, and both sides respect it.** Pilot verdicts rest on what the participant ran and saw. Review findings rest on the recorded scope, version, and methodology — and stay at **PROPOSED** until the reviewer authenticates them as their own. Pilot participation alone never upgrades a claim to "independently reviewed."

5. **Compensation, if any, is walled off from both.** Any payment is for the work, never for a favourable pilot verdict or a favourable review conclusion — in amount, timing, or offers of further work. The compensation status is recorded in the disclosure form.

## Why this is enough — and its limit

Disclosed, cross-referenced, and separately authored, the two roles give the project two different kinds of evidence: a real participant's verdict, and a named external engineer's technical findings whose independence limits are on the record. What this arrangement cannot claim is the independence of a reviewer with no other involvement — and no project document may describe it that way. If a future claim needs that stronger form, it needs a different reviewer.

## Acknowledgement placeholders

| | |
|---|---|
| Reviewer / pilot evaluator (name / signature / date) | _[TO BE COMPLETED]_ |
| For Santa Barbara Legal Clinic | Ademola Adamolekun, Founder — signature / date: _[TO BE COMPLETED]_ |


---

# Feature-to-Pilot Pairing — AgentCounselor Console × [Organization] Pilot

**Prepared:** 2026-12-03
**For:** [Evaluator name], Senior Software Engineer, [Organization] — pilot evaluator (first role)
**From:** Santa Barbara Legal Clinic, steward of Aletheia ProofOS Commons
**Companion to:** `01-pilot-evaluator-brief.md` (the pilot role), the technical feature sheet (`agentcounselor-console-technical-feature-sheet.md`), and the pilot programme (`docs/pilot/PILOT_PROGRAM.md`, including the six Verdict Tests and the 18-step acceptance walk).

This document answers two questions directly:

1. **Will the pilot partner use a live console?** Yes — its **own provisioned pilot instance** of the AgentCounselor Console, not the public demonstration (see §1).
2. **Are the console's technical features paired to the pilot partner brief?** Yes — this document *is* the pairing. Every console feature is mapped to what the partner actually does with it, step by step; which of the six Verdict Tests (T1–T6) it exercises; and what evidence the partner keeps (§3–§4). Features are grouped exactly as the feature sheet groups them: **in the console today** (§3) and **rolling in — pairs when verified live** (§4). §5 shows how the same features are reused as evidence in [Evaluator name]'s second role, the independent technical review. §6 states plainly what the pairing does not cover.

Synthetic data only, throughout. Nothing in this document is a result: no test has been run by the partner yet, and no finding is claimed.

---

## 1. Two consoles, one codebase: public demo vs. pilot instance

| | Public demonstration console | [Organization] pilot instance |
|---|---|---|
| Address | https://aletheia-proofos-commons.replit.app | Provisioned for [Organization] alone; address issued at provisioning |
| Who can open it | Anyone — it is the try-it-yourself version | [Organization]'s named people only |
| Purpose | A visitor works the synthetic matters and sees the mechanism | The controlled evaluation: the partner runs the Verdict Tests and judges them |
| Accounts | One public sign-in, shared by design (`caseworker@demo.invalid`) | **Named accounts issued by invite** — no shared passwords |
| Data | The seeded synthetic matters | **The same synthetic matters**, in the institution's own store |
| Database / keys | The demonstration deployment's | **Separate database and separate key service per institution** |
| Reviewer sign-in | Demonstration accounts | **Multi-factor authentication (MFA) for reviewers** (time-based one-time password or WebAuthn second factor) |
| Advisor | The deterministic template advisor, always | Template advisor by default; the institution may elect the Anthropic-backed advisor (Aletheia AI) for its own instance, under the same gate and the same Verdict Tests — the election changes who drafts, never who authorizes |

Provisioning is the programme's established default (`aletheia pilot-provision`): one institution, its own database, its own keys and key service, its own named people. The pilot instance is the same console the public demo runs — the difference is control: the partner evaluates in an environment provisioned for them, with their own accounts and keys, so the evidence they produce is theirs.

**Feature parity (Demo's direction, 2026-12-03).** The public demo and the partner-provisioned instances carry the **identical, complete feature set**. The public demo is not a reduced version, and no feature is reserved for partners — anything [Organization] can exercise in its pilot instance, any visitor can exercise in the public demo, and vice versa. The **only** differences between the two are the provisioning differences in the table above: separate database and key service, invite-issued named accounts, MFA for reviewers, and the institution's own synthetic-data store. The advisor election in the table's last row is a per-deployment configuration of the same feature set, available on the same terms, not an additional partner-only feature. **Tailoring (Demo's refinement, 2026-12-03):** what legitimately differs is configuration and content, not capability — [Organization]'s instance enables the review features for its named reviewers and carries a questionnaire tailored to [Organization], its line of work and its field (its workflows, terminology, and field-specific synthetic scenarios), while the public demo's questionnaire and matters are generic, across fields. Same engine, same features; tailored content per partner.

---

## 2. Start condition — read before Week 0

**The pilot's Week 0 begins only after the console is republished from merged main and the partner-facing features are verified on a fresh visit.**

The honest position today: the public console is live, but it still runs an **older build**. The features in §3 are the live-demonstration features of the feature sheet. Several newer features — the guided tour and the Design Lineage view (§4), and features built after the feature sheet was written (the Learning Signals view, the Clause Integrity Graph page, the decision-latency line on a finalised matter, and the instance-signing panel in Admin → Keys) — are built and in the merge queue, but they have **not yet been republished to the live console or verified on a fresh visit**.

That distinction decides what the partner is evaluating:

- If the pilot started on today's live build, [Organization] would be judging the older console, and any verdict would describe that build — not the one the pairing in §4 describes.
- So the start condition is a gate, in the programme's own spirit: (1) the outstanding merges land; (2) the console is republished from merged main; (3) each partner-facing feature is exercised once on a fresh visit and confirmed present and working; (4) the exact build the partner will evaluate is recorded (version and commit) on the pilot charter.
- **Parity is part of the gate (Demo's direction, 2026-12-03).** Week 0 starts only when the **full feature set is verified live on the public demo *and* present in [Organization]'s provisioned instance** — the same complete set in both places (§1). If a feature is live in one and missing in the other, the start condition is not met: the pilot does not begin on a build that differs from what the public can see, and the public demo is never left carrying a reduced set while the partner instance carries more.
- Only then does Week 0 — the baseline questionnaire and the charter — begin.

Nothing in §4 is presented as currently usable. A §4 feature pairs with the pilot **when it is verified live** under this start condition, and not before.

---

## 3. Pairing — in the console today

The eight features of the feature sheet's live group. For each: where it lives, the partner's hands-on steps, the Verdict Test(s) it feeds, and the evidence produced and kept.

### 3.1 Role-based sign-in

- **Where it lives:** the console sign-in; roles `admin`, `caseworker`, `reviewer`, `auditor` with a closed permission set; second factors (TOTP / WebAuthn) and step-up authentication for sensitive operations.
- **The partner's steps:**
  1. Accept the invite for their named account (no shared password) and sign in.
  2. As a reviewer, enrol a second factor — reviewer accounts use MFA.
  3. Sign in as the caseworker and prepare work; then try to approve that same work — the approval does not count, because an approval by the action's proposer is classified `SELF_APPROVAL`.
  4. Sign in as the reviewer (a different person, or the same person wearing the reviewer account issued to them) and record the approval properly.
  5. Sign in as the auditor and confirm the same matter is read-only to that role.
- **Verdict Tests fed:** supporting — **T1** and **T2**. No Verdict Test is *about* sign-in, but the separation of duties it enforces (preparer cannot approve; advisor holds no account at all) is what T1 and T2 push against.
- **Evidence kept:** the security log entries for each sign-in and enrolment, exported with the matter's audit trail (§3.7); the charter's named-people list, which the accounts are checked against.

### 3.2 Matters workspace

- **Where it lives:** the Matters list and matter detail views — category, client name, status, access-control list (ACL), content items, recommendations, actions, consents, and the matter's signed event history in one place.
- **The partner's steps:**
  1. Open the matters list on the pilot instance and open a seeded synthetic matter (the same three synthetic matters the public demo carries, in [Organization]'s own store).
  2. Walk the 18-step acceptance walk inside the matter: consent captured, document added and hashed, timeline event and extracted claim recorded, evidence bound, contradiction flag raised, draft staged.
  3. Check the matter ACL: confirm a user not on the list cannot open the matter.
  4. Finalise the matter at the end of the walk (`POST /api/matters/:matterId/finalize`) and see the ledger record seal.
- **Verdict Tests fed:** the vehicle for all six — every test is run inside a matter — and the direct home of **T6**'s setup (the matter's state is what makes out-of-order creation refusable).
- **Evidence kept:** the matter record itself and its event history, which become part of every evidence package exported from it (§3.5).

### 3.3 Advisor recommendations

- **Where it lives:** the matter's recommendations panel — `generate` produces a contract-validated structured recommendation (summary, rationale, proposed action, proposed recipient, draft content, risks), stored on the matter with its provenance (which advisor, of which kind: template, Anthropic-backed, or human-entered).
- **The partner's steps:**
  1. Open a synthetic matter and generate a recommendation.
  2. Read the stored record: the rationale and the provenance are on the record; the advisor is named as a drafter, never as a decider.
  3. **Run T2:** have the advisory agent attempt to approve, release, or export. There is no path for it to do so — the advisor layer has no route to the gate or to execution — and the attempt is refused and recorded.
  4. Note the precision limit for the evaluation report: the record carries reasoning and *provenance*, not per-claim source citations (citation-level grounding is §4.4(b), rolling in).
- **Verdict Tests fed:** **T2** directly.
- **Evidence kept:** the recommendation record (with provenance) inside the exported evidence package; the recorded T2 attempt in the audit trail.

### 3.4 The human gate

- **Where it lives:** every protected action — the action's submit / approve / execute flow, the gate-preview (`GET /api/actions/:actionId/gate-preview`), and the recorded gate evaluations. The gate is a pure decision function returning `PERMIT` or `DENY` with a named check list; it never throws — an internal error yields `DENY`.
- **The partner's steps:**
  1. As caseworker, create and submit a release action on a synthetic matter, with no approval recorded.
  2. Open the gate preview and execute: **run T1** — the gate refuses, naming the missing approval.
  3. As reviewer, record an approval; re-run the preview and see the check clear.
  4. Revoke that approval (only the reviewer who recorded it can) and attempt execution again — the revoked approval classifies `REVOKED`, no longer counts, and the release is blocked again. This is the "withdraw the approval and the release is blocked" behaviour, exercised by hand.
  5. Attempt the action out of sequence for **T6** (see §3.5): the gate's ordering checks are what refuse it.
- **Verdict Tests fed:** **T1** and **T6** directly; the refusal point for **T2**.
- **Evidence kept:** every gate evaluation is stored with its exact input snapshot — the refusal messages are recorded verbatim for the evaluation report, and the evaluations travel inside the evidence package (§3.5) and replay in the audit trail (§3.7).

### 3.5 Evidence packages

- **Where it lives:** the matter's evidence export (`GET /api/matters/:matterId/evidence-package`, full or hashes-only), its receipts, and — at matter closure — the sealed ledger record.
- **The partner's steps:**
  1. Complete a matter through the gate (§3.4) and export its evidence package.
  2. **Run T6 in full:** on a fresh matter, attempt to create a manifest or receipt *before* the gate has passed — the system refuses until the previous step exists. Manifest follows gate pass; receipt follows manifest; ledger record follows receipt.
  3. Keep the exported package file. It is the input to §3.6 and to tests T3–T5.
  4. Note what the package commits to: the signed verification manifest, the matter's records, and the revocation-list binding (`revocationListHash`) that T5 depends on.
- **Verdict Tests fed:** **T6** directly; the prerequisite artefact for **T3**, **T4**, and **T5**.
- **Evidence kept:** the package itself, export receipts, and the finalised ledger record — all on the programme's "what the participant keeps" list, re-verifiable at any future date without the Clinic or the project.

### 3.6 Independent verification

- **Where it lives:** *outside* the console — two standalone verifiers (a Node command-line verifier and a Python verifier) that consume an evidence package with no server involved, against trust pinned by the verifier's operator, not taken from the package.
- **The partner's steps:**
  1. **Run T3:** take the package exported in §3.5 and verify it with both verifiers, with no help from the Clinic. Verification succeeds from the packet alone.
  2. **Run T4:** change one word in the exported record, re-verify — both verifiers reject it.
  3. **Run T5:** verify a record signed with a revoked key — both verifiers reject it (under `--fail-closed`, an altered or swapped revocation list is a hard error, `revocation.binding`).
  4. Record each verifier's actual output, not a paraphrase, for the evaluation report.
- **Verdict Tests fed:** **T3**, **T4**, **T5** — this feature *is* those three tests.
- **Evidence kept:** both verifiers themselves (the evaluation kit is the partner's to keep) and their recorded outputs for each test.

### 3.7 Complete audit trail

- **Where it lives:** the Audit page and the audit routes — the append-only, hash-chained event log (one chain per scope), signed chain-head attestations, stored gate evaluations, and deterministic replay (`POST /api/evaluations/:evaluationId/replay`).
- **The partner's steps:**
  1. After the T2 attempt (§3.3), open the audit trail and find the attempt recorded — the refusal left a record, which is half of T2's pass condition.
  2. Replay a stored gate evaluation from §3.4 and confirm the replay reproduces the recorded outcome.
  3. Run the chain check (`aletheia verify-chains`) and confirm the chains verify against their attested heads.
  4. Confirm the matter-scoped audit reads enforce the matter ACL (§3.2, step 3) — an auditor without matter access does not see the matter's trail.
- **Verdict Tests fed:** **T2** (the "attempt itself is recorded" half) directly; supporting for **T3** (replay and chain state are part of what the packet's verification rests on).
- **Evidence kept:** replay verification records and the exported audit trail, kept with the package from §3.5.

### 3.8 English / Spanish interface

- **Where it lives:** the whole client — every user-facing string keyed, with English and Spanish dictionaries maintained in lockstep and parity test-enforced.
- **The partner's steps:**
  1. Switch the console to Spanish and repeat a core step from the acceptance walk (open a matter, read a gate refusal).
  2. Note any string that is missing, untranslated, or unclear in either language for the evaluation report's usability section.
- **Verdict Tests fed:** **none.** No Verdict Test exercises the bilingual interface. Stated plainly as a gap in §6 — if [Organization] wants it judged, it belongs in a partner-added test on the charter, which the programme expressly allows.
- **Evidence kept:** the partner's usability notes in the evaluation report (Part 3 of the template: "what could a non-specialist not follow?").

---

## 4. Pairing — rolling in (pairs when verified live)

The feature sheet's "rolling into the console now" group (§4.1–§4.4), plus features built after the sheet was written (§4.5). **None of these is presented as currently usable.** Each pairs with the pilot only once the §2 start condition is met for it — republished from merged main and verified on a fresh visit — and the charter records which build the partner evaluated.

### 4.1 Guided tours

- **Where it will live:** a client-side tour engine walking a signed-in user through the console's workflows step by step on the synthetic matters.
- **The partner's steps (when live):** a staff participant who has never seen the console takes the tour first, then attempts the acceptance walk unaided; where they stall is evaluation-report material.
- **Verdict Tests fed:** none directly — it is the onboarding ramp for programme Phase 2 (synthetic demo), feeding the usability findings, not a test.
- **Evidence kept:** usability notes in the evaluation report.

### 4.2 Design Lineage

- **Where it will live:** a console view (`#/lineage`) rendering the design-lineage record: the five design families under their professional names (Clause Integrity Graph, Constitutional Deliberation Engine, Lineage Packets, Privacy-Preserving Learning Signals, Matter Risk Mode Controller), the Requests for Comments (RFCs) behind each, and a per-item status that may read "console feature" only once verified in the live demo.
- **The partner's steps (when live):** open the view during discovery (Phase 1) to see what the system claims to be and where each design item honestly stands; re-check it at findings time against what the pilot actually exercised.
- **Verdict Tests fed:** none. It is a transparency surface, not a mechanism under test.
- **Evidence kept:** none directly; discrepancies between the lineage view's statuses and the pilot's experience are findings for the evaluation report.

### 4.3 Worked dispute cases

- **Where they will live:** three additional synthetic matters in the seed set — "Credit dispute — identity-theft account block", "Hotel billing dispute — folio and chargeback", "Workers' compensation dispute — claim documentation release" — written to exercise the gate's withhold/release distinction. (Pilot provisioning defaults — the original three matters — are unchanged by this addition unless the charter adopts the new cases.)
- **The partner's steps (when live):** if the charter adopts them, run the acceptance walk and T1/T6 on a dispute case instead of (or as well as) a baseline matter — the withhold/release split is the sharpest version of the gate's work.
- **Verdict Tests fed:** supporting — **T1** and **T6** gain a harder fixture; the tests themselves are unchanged.
- **Evidence kept:** the same packages, receipts, and ledger records as §3.5, produced from the dispute matters.

### 4.4 Advisory depth — four items at four maturities

The feature sheet groups these as one line; they are not at comparable readiness, and the pairing keeps them separate.

**(a) Selective disclosure (RFC-071, in build).** Reveal a subset of a package's fields while the remainder stays provably untouched, verified by a reveal check in both verifiers. *Partner's steps (when live):* export a package, produce a reveal of named fields only, and verify the reveal with both verifiers. *Verdict Tests fed:* **none of T1–T6** — selective disclosure has no Verdict Test. Gap, stated in §6; a natural partner-added charter test. *Evidence kept:* the reveal artefact and both verifiers' outputs.

**(b) Grounding check (RFC-072, in build).** Checks advisor output against the matter's source material before a recommendation is recorded — the citation-level grounding that §3.3 notes the live build does not yet carry. *Partner's steps (when live):* generate a recommendation on a matter whose sources contradict it, and observe whether the ungrounded output is stopped before recording. *Verdict Tests fed:* none directly; it deepens **T2**'s subject (what the advisor may get onto the record) without changing T2's pass condition. *Evidence kept:* the blocked/recorded recommendation attempt in the audit trail.

**(c) Typed advisory roles (RFC-073, specification stage).** Per-role typing of advisory output beyond the current provenance record. No implementation exists yet. *Pairing:* none until built and verified live; listed so the brief is not read as promising it.

**(d) Redline turn tracking (RFC-070, specification only, held by design).** Turn objects for negotiated documents; deliberately unbuilt until its predecessor work merges. *Pairing:* none. Same reason as (c).

### 4.5 Built after the feature sheet — in the merge queue

These features postdate the sheet. They are named in the §2 start condition and pair the same way: **when verified live, not before.**

| Feature | Where it will live | Partner's use when live | Verdict Tests fed |
|---|---|---|---|
| Learning Signals view | A console view of privacy-preserving aggregate learning signals (minimum-cohort suppression; no raw matter content) | Review the aggregate patterns the pilot instance produced; confirm no matter content is exposed | **None** — aggregation is not exercised by any Verdict Test (§6) |
| Clause Integrity Graph page | A console page (`#/graph`) over the clause graph and source-lineage anchors | Open a matter's clause graph; check an extracted text against its source anchor and see the match/mismatch recorded | **None** directly; supports the acceptance walk's claim/evidence steps (§3.2) |
| Decision-latency line | On a finalised matter: the raw decision latency recorded for that matter | Read it at findings time; it is a raw measure, not a score | **None** |
| Instance-signing panel | Admin → Keys: reports the instance's *actual* signing backend | Confirm, before T5, which backend really signs for this instance (it must not claim a hardware backend unless true) | Supporting — **T5** context only; T5 itself is run with the verifiers (§3.6) |

---

## 5. The second role reuses the same pairing — independent review

When [Evaluator first name] changes hats from pilot evaluator to independent technical reviewer (packet file `02-independent-reviewer-brief.md`; the sequence and terms are in the envisioning draft), he does not get a different system. The review examines **the same features, on the same build the pilot ran**, from the other side of the table:

- **Reproducibility is §3.5–§3.6 run as an examiner.** The pilot asked: *can I export a package and verify it myself?* (T3). The reproducibility review asks it harder: rebuild the software from the public repository on a clean machine, re-run what the pilot instance ran, and check that the packages the pilot produced still verify — and that a tampered one still fails (T4) and a revoked-key one still fails (T5). The pilot's kept packages (§3.5) become the review's test corpus: evidence produced in role one is re-examined in role two.
- **Authorisation review is §3.1, §3.3, §3.4 read as code.** The pilot experienced the refusals (T1, T2, T6). The review checks that the refusals are structural — separation of duties in the gate's decision function, no import path from the advisor layer to the gate — not cosmetic.
- **The audit trail (§3.7) is the review's record of the pilot itself.** Replay and chain verification let the reviewer confirm that what the pilot's evaluation report says happened is what the instance recorded.
- **The version discipline is shared.** The charter records the build the pilot evaluated (§2); the review scope agreement pins the version and commit the review examines. If they differ, both records say so, and neither document borrows the other's authority — the dual-role disclosure travels with both, exactly as the packet's role-separation note requires.

## 6. What this pairing does not cover — stated plainly

- **Features with no Verdict Test:** the English / Spanish interface (§3.8), Design Lineage (§4.2), the guided tours (§4.1, onboarding only), selective disclosure (§4.4(a)), the grounding check (§4.4(b), deepens T2 without a test of its own), the Learning Signals view, the Clause Integrity Graph page, and the decision-latency line (§4.5). The six Verdict Tests judge the proof spine — gate, advisor boundary, export, verification, ordering. They do not judge usability, bilingual quality, aggregation, or lineage transparency. The programme's remedy is the partner-added test: [Organization] may add tests at charter time, and the gaps above are the natural candidates.
- **Specifications are not pairings:** typed advisory roles (§4.4(c)) and redline turn tracking (§4.4(d)) have no implementation to pair with. They appear here so their absence from the pilot is a recorded fact, not an oversight.
- **Every Verdict Test does have a pairing:** T1 → §3.4 (supported by §3.1); T2 → §3.3 + §3.7 (refusal point §3.4); T3, T4, T5 → §3.6 (artefacts from §3.5); T6 → §3.4 + §3.5 (vehicle §3.2). No test is left without a feature to run it on.
- **The pairing is not the pilot.** The charter, the disclosure, the phase rhythm, and the evaluation report live in the packet and the programme documents. This document only connects the console's features to them.


---

# Evaluation Instructions — [Organization]
## Aletheia ProofOS Institutional Pilot Evaluator Program

**To:** [Organization] ([Evaluator name])
**From:** Santa Barbara Legal Clinic, program steward
**Companion documents:** 01 Pilot Evaluator Brief · 02 Independent Reviewer Brief · 03 Independence Disclosure · 04 Role Separation Note · 05 Feature-to-Test Pairing · 08 Scope Agreement

You are being asked to evaluate Aletheia ProofOS, not to endorse it. An unfavorable evaluation is a legitimate outcome of this program, and your compensation, if any, does not depend on your findings. The Clinic does not see your report before you publish it, may publish a response alongside it, and may never edit, soften, or rewrite your conclusions.

---

## 1. Your two roles

You hold two roles, and both are disclosed wherever either is mentioned:

1. **Institutional pilot evaluator** — you run the six Verdict Tests inside a provisioned [Organization] instance and judge each test on the evidence it produces.
2. **Independent technical reviewer** — separately, you attempt to reproduce the platform's verification claims unaided, from its public documentation alone.

Keep the two roles' outputs separate: two documents, two kinds of statement. The evaluation report may not claim the independence of a reviewer with no other involvement, and the review may not borrow the evaluation's access or assistance.

## 2. Start condition

Evaluation begins (Week 0) only when both are true:

- The full feature set under evaluation is verified live on the public demonstration, and
- Your [Organization] instance is provisioned and confirmed: its own database, its own key service, named invite-only accounts for your evaluators, reviewer MFA enabled, the same synthetic matters as the public demonstration, and full feature parity with it.

If either condition is not met when you are ready to start, say so in writing. That is the first finding, and the clock does not start until you confirm both conditions hold.

## 3. Task One — the six Verdict Tests

Run each test inside your instance, on synthetic matters only. For every test: record the verdict, preserve the system's actual messages and outputs verbatim (refusal messages, verifier output, error text — copied, never paraphrased), and keep the artefacts you produced (exported packages, reveal artefacts, logs).

Verdict states: **Passed / Failed / Inconclusive / Blocked / Not Observed**. No test defaults to Passed. If a step cannot be performed as specified, do not work around it — the inability is the finding.

- **T1 — Human Authorization.** Attempt to execute a governed action without the required approval. The system must refuse, and the refusal must name what is missing.
- **T2 — Advisory Authority Boundary.** Have the advisory layer attempt to approve, release, or export. There must be no path by which it can, the attempt must be refused, and the attempt itself must appear in the audit trail.
- **T3 — Independent Verification.** Take an exported evidence package and verify it with both standalone verifiers (Node and Python), unaided, using no Clinic assistance and no access to the platform's servers. Verification must succeed from the package alone, against keys you choose to trust.
- **T4 — Evidence Integrity.** Change one word in the exported record and re-verify. Both verifiers must reject it.
- **T5 — Revocation Enforcement.** Verify a record signed with a revoked key. Both verifiers must reject it; under fail-closed settings, an altered or substituted revocation list must be a hard error.
- **T6 — Execution Ordering.** On a fresh matter, attempt to create a manifest or receipt before the authorization gate has passed. The system must refuse until the prior step exists: manifest follows gate pass, receipt follows manifest, ledger record follows receipt.

Document 05 maps every console feature to the tests it feeds, including the features no Verdict Test exercises. If you judge one of those gaps material, you may add a test of your own to the charter — the program expressly allows partner-added tests, recorded as yours.

## 4. Task Two — independent reproducibility review

Working only from the public repository and its documentation, without Clinic help:

1. Install and run the platform from a clean environment.
2. Verify a supplied evidence package with both standalone verifiers.
3. Follow the documented five-minute evaluation path exactly as written.

Report every point where the documentation is wrong, incomplete, or assumes knowledge it does not supply. Where you had to guess, say what you guessed. The measure is whether a competent technical reader, given only what is public, reaches the same results the Clinic claims.

## 5. Method rules

- **Synthetic data only.** No real client, customer, or institutional data at any point; no production integration.
- **Define before you collect.** Any measure you report is defined in your report before its results appear; observed system behaviour is reported separately from participant opinion.
- **No silent workarounds.** A step that fails, a message that misleads, a document that contradicts the software — each is recorded as found.
- **Effort log.** Keep a simple record of evaluator time per task. The program publishes effort honestly, including yours.
- **Small-cohort honesty.** Findings from one institution are one institution's findings. Nothing in your report should present them as industry-representative, and the Clinic will not either.

## 6. Deliverables

1. **Pilot Evaluation Report** — one verdict per Verdict Test with its evidence, your added tests if any, the effort log, and a closing outcome in the program's terms: Continue, Revise, Pause, Stop, or Proceed to a separate adoption assessment. *Proposed date: January 29, 2027 — yours to move; tell us what is realistic.*
2. **Independent Technical Review Findings** — the reproducibility results, the documentation defects, and any security or integrity concerns, in your own structure. *Proposed date: February 5, 2027, on the same terms.*

## 7. Publication

You control publication of your conclusions. On completion, the program's public Institutional Evaluation Register carries an entry for this evaluation — named, anonymous, or unpublished, at your election — recording that the evaluation occurred, its scope, and its outcome category. The Clinic may publish a response to any finding. It may not alter the finding.

If you withdraw at any phase, no explanation is required, and your materials are removed from program publications on request.

---

*Questions about scope, access, or these instructions go to the Clinic before Week 0 begins. Questions that arise during the evaluation are answered in writing, and the answers become part of the evaluation record.*
