# Aletheia ProofOS Institutional Pilot Evaluator Program

**Steward:** Santa Barbara Legal Clinic
**Product:** Aletheia · **Platform:** Aletheia ProofOS ·
**Open source implementation:** Aletheia ProofOS Commons (MPL-2.0)
**Founding cohort:** Founding Institutional Evaluators


## 1. Purpose

Institutions make consequential decisions, and software —
including AI tools — increasingly helps draft, summarize,
recommend, and triage that work. The problem this program tests
is what happens afterwards: months later, when someone asks
**who approved this, on what evidence, and under which policy?**,
most institutions can only answer from an email thread, a chat
log, or a staff member's memory. None of those can be checked
independently.

This program is a structured pathway through which an
institution can evaluate Aletheia ProofOS, challenge its claims,
reproduce its evidence, and independently determine its
usefulness — and reach an honest conclusion, favourable or not,
without depending on Santa Barbara Legal Clinic's interpretation.

The platform's governing principle, as the program presents it:

> Intelligence may recommend. Human authority must authorize.
> Proof must survive.

An advisory agent may recommend, draft, and compare. It may not
approve, release, or export. Release requires consent, evidence,
a named human's approval, and a redaction review, all on record,
checked by a deterministic gate — and the resulting record can
be re-verified later by anyone, without the system, the vendor,
or the Santa Barbara Legal Clinic.

## 2. Who the program is for

Institutions representing different consequential decision
workflows: legal services and access to justice · corporate
compliance and governance · financial services and fiduciary
oversight · government and public administration · universities
and research institutions · insurance and institutional risk ·
human resources and organizational decision making · technology
and AI governance. An institution may propose its own evaluation
workflow; each institution evaluates a problem relevant to its
operations using synthetic scenarios.

The founding cohort is **three institutions**. Cohort
availability reflects actual program records: until an
institution has agreed in writing to participate and to be
named, no surface of this program names it. The program displays
no fabricated partner names, logos, endorsements, acceptance
rates, testimonials, or completed evaluations.

## 3. Terms (summary — the terms document governs)

Approximately 3–4 months, flexibly scheduled · institutional
lead ≈12–18 hours · staff participants ≈8–12 hours each · **no
participation fees** · **no purchase obligation** · **synthetic
data exclusively** · **no production integration** · withdrawal
at any phase without explanation, with removal of the
institution's materials from pilot publications on request ·
publication of findings under the participant's control (named,
anonymous, or unpublished). Closing outcomes: **Continue ·
Revise · Pause · Stop · Proceed to a separate adoption
assessment**. An unfavourable evaluation is a legitimate and
valuable program outcome.

"No participation fees" is separate from any individually
negotiated professional reviewer compensation; such compensation
is disclosed and never depends on conclusions.

## 4. Phases

| Phase | What happens |
|---|---|
| **0 — Readiness and Charter** | Scope, named participants, software version and commit, baseline, test methodology, and institutional objectives confirmed; the pilot charter is signed; the readiness checklist passes |
| **1 — Institutional Discovery** | The institution's existing approval practices, evidence requirements, workflow problems, and priorities are documented (the baseline questionnaire) |
| **2 — Guided Synthetic Demonstration** | The product is introduced through a relevant synthetic scenario and the acceptance walkthrough |
| **3 — Controlled Evaluation** | The six Verdict Tests are executed, plus any institution-selected supplementary tests |
| **4 — Independent Evidence Assessment** | The institution examines retained evidence and reproduces verification without assistance from the Santa Barbara Legal Clinic |
| **5 — Institutional Feedback** | Findings, usability observations, implementation barriers, and prioritized recommendations are collected |
| **6 — Evaluation Report** | The institution produces its own evaluation report recording outcomes and unresolved issues |
| **7 — Optional Adoption Assessment** | The institution decides whether a separate adoption assessment is worthwhile. No automatic transition to production or commercial adoption is permitted |

A four-week compressed schedule (discovery/baseline → guided
execution → independent testing/feedback → evaluation and
reporting) is available as a scheduling default inside these
phases for institutions that want one.

## 5. What the institution evaluates

The six **Verdict Tests** are the program's minimum evaluation
framework: Human Authorization · Advisory Authority Boundary ·
Independent Verification · Evidence Integrity · Revocation
Enforcement · Execution Ordering. Full definitions, instructions,
and verdict states are in `VERDICT_TESTS.md`. The institution may
add supplementary tests without replacing the six.

## 6. Independence — two distinct programs

**A. Institutional Pilot Evaluation** — the participant evaluates
product behaviour, workflow suitability, usability, and observed
outcomes.

**B. Independent Technical Review** — a qualified external
reviewer examines the technical implementation within an agreed
scope under a documented methodology (see
`INDEPENDENCE_DISCLOSURE.md`, `ROLE_SEPARATION.md`, and the
repository's Reviewer Independence Standard).

Pilot participation alone never establishes independent
technical assurance. A review stands at **PROPOSED** in the
Independent Assurance Register until the reviewer authenticates
their own findings. Where the same person performs both roles,
written disclosure, separate scopes, separate reports, cross-
referencing, recorded financial relationships, and the exact
software version examined are all required.

## 7. What the institution keeps

The pilot charter · the baseline questionnaire · the evaluation
methodology · the synthetic scenario workbook · the Verdict Test
workbook · evidence packages · verification manifests · export
receipts · ledger records · replay verification records · audit
evidence · both offline verifiers · the institutional evaluation
report · the prioritized feedback record · the optional adoption
assessment · and the open source software under its existing
license (MPL-2.0). Institutions retain their evaluation materials
regardless of their closing decision.

## 8. Limitations

Aletheia ProofOS is development-stage software (verified
classification: development-only, pilot with synthetic data only,
no-go for production). No independent penetration test, human
accessibility audit, or separate human review of the
authorization and cryptography code has been performed yet. The
pilot does not certify the truth of anything: the records show
signed evidence of the recorded steps and their order, under
authorization — not that the underlying statements were true.
A verifier cannot show that every event was captured, and the
system does not defend against an attacker with write access
to its database. The pilot is an
evaluation, not an adoption and not a commitment of any kind.
