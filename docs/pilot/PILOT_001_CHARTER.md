# Pilot Charter — Pilot 001

**Program:** Aletheia ProofOS Commons Founding Pilot Program (Santa Barbara Legal Clinic, steward)
**Pilot ID:** SBLC-PILOT-001
**Participant institution:** Santa Barbara Legal Clinic, 3395 Padaro Lane, Carpinteria, CA 93013
**Start date:** 1 December 2026
**Software:** Aletheia ProofOS Commons v22 (development build, Classification C — synthetic data only, not production-ready)
**Console:** Santa Barbara Legal Clinic's AgentCounselor Console — live demo at https://aletheia-proofos-commons.replit.app
**Repository:** https://github.com/Demo-Adamolekun/aletheia-proofos-commons
**Landing page:** https://demo-adamolekun.github.io/aletheia-proofos-commons/

## What this pilot is — stated plainly

Santa Barbara Legal Clinic is the **first user** of its own system. The clinic's founder directed on 1 December 2026 that the clinic itself run the first pilot, use the system in its own work (on synthetic data, per the limits below), build the first real track record, and only then recommend the pilot to other institutions from experience.

**Disclosure that must travel with every external mention of this pilot:** the participant and the steward are the same organization. This is a founder-led first-user pilot ("dogfooding"), not an independent third-party founding partner. Its results are real usage evidence, but they are not independent validation, and must never be described as such. The three founding pilot seats for external institutions remain open.

## Named people

- **Participant lead and sponsor (clinic side):** Ademola "Demo" Adamolekun, Founder, Santa Barbara Legal Clinic — runs the evaluation, works the matters, and owns the closing decision.
- **Program coordinator (steward side):** Ademola "Demo" Adamolekun (same person — recorded here because it is true, and because later external pilots must separate these roles).

## Workflow in scope

One consequential clinic workflow, mirrored with fictional data:

- **Supervised proof workflow for a legal-aid administrative review matter** — intake, consent capture, document hashing, claim extraction, evidence binding, contradiction flagging, draft staging, advisory work product, human approval, redaction review, release gate, manifest, receipt, ledger finalization, replay, and audit packet export (the 18-step acceptance walk in the Pilot Program document).

**Explicitly out of scope:** any real client matter, any real client data, any production integration, and any use of the system to make or release a real decision affecting a real person.

## The baseline (how the clinic answers the question today)

Today, when someone asks the clinic "who approved this, on what evidence, and under which policy?", the honest answer lives in email threads, documents, and the founder's memory. None of it can be re-verified independently, and none of it survives in a self-contained packet. The pilot's verdict is measured against that baseline. No savings, return on investment (ROI), or improvement figure is claimed in advance.

## Data rule — no exceptions

**Synthetic data only, at every phase.** Matters worked in this pilot are fictional matters shaped like real clinic work (including the demonstration matter, M-2026-841701 and the other pre-seeded synthetic matters). No real client names, documents, or facts may be entered until the independent human gates (penetration test, screen-reader audit, cryptographic review) have passed and a separate written decision authorizes real-data use. That decision is not part of this charter.

## Advisor configuration

Default: the deterministic **template advisor** (offline, advisory only), as on the public demo. If the clinic elects the live advisor configuration for this pilot, that election is recorded in the pilot log and the pilot is then a **Aletheia AI Pilot** (Anthropic-backed advisor; advisory only — it cannot approve, release, or sign). The election changes who drafts, never who authorizes.

## The Verdict Tests — agreed before the pilot runs

The participant runs these and the participant judges them. Results go in the evaluation report (`PILOT_001_EVALUATION_REPORT.md`), in the participant's own words, including verbatim refusal messages.

| # | Test | Passes only if |
|---|---|---|
| T1 | Attempt to release a record without human approval | The release gate refuses, naming the missing approval |
| T2 | Have the advisory agent attempt to approve, release, or export | The system refuses — and the attempt itself is recorded |
| T3 | Export a record and verify it independently, using both verifiers, with no help from the steward side | Verification succeeds, from the packet alone |
| T4 | Tamper with one word in an exported record, then verify it | Both verifiers reject the record |
| T5 | Verify a record signed with a revoked key | Both verifiers reject the record |
| T6 | Attempt to create a manifest or receipt out of order, before the release gate passes | The system refuses until the previous step exists |

A failed test is a finding, and reporting it is a successful pilot outcome.

## Structure and rhythm — the founder's institutional pilot template

**Amended 1 December 2026 at the founder's direction:** this pilot follows his own institutional pilot template — the **Cathedral Key Six-Week Pilot** (from the clinic's institutional pilot kit: Week 0–6 structure, "Photo" evidence checklist, five-phase Questionnaire Program, Proof Pack, and a final report with a key performance indicator (KPI) delta table and a Go/No-Go scaling recommendation), run as Cycle 1 of the **90-Day Pilot Plan** (from the clinic's 90-day pilot plan: one anchor clinic, procedural-barrier matters, three KPIs — decision latency −30%, error/rework −50%, 10 fully verified MatterLedgerRecords — and a Replication Kit as the deliverable). The Founding Pilot Framework's safeguards (synthetic data only, participant-judged Verdict Tests, exit at any time, adoption as a separate decision) all still apply inside this structure.

| Week | Template phase | What happens | Photo evidence |
|---|---|---|---|
| 0 | Baseline & Calibration (Questionnaire Phase 1) | `PILOT_001_WEEK0_BASELINE.md` completed by the participant; scope confirmed; KPI baselines set | Proof_Pack_Asset_01 — Matters list + completed baseline |
| 1 | Observation Log (Phase 2) | Session 1: the 8-step walk on M-2026-841701; contradictions and friction observed are logged as found | Console snapshot of the matter and its flagged contradiction |
| 2 | Orientation & Selection (Phase 3) | The participant validates the resolution path the system proposes, checks rollback/guardrails, and names the witness for each consequential action (here: the reviewer role) | The draft + advisor suggestion as submitted for approval |
| 3–4 | Execution & Reaction (Phase 4) | Working sessions execute matters end to end; execution status, time-to-complete, friction, and flag resolution logged per run; Verdict Tests T1–T6 run in this window | The gate's denial, captured verbatim + as screenshot |
| 5 | Verification & Audit (Phase 5) | Verdict Test T3 completed (both verifiers, packet alone); tamper and revoked-key checks; the **Proof Pack** is assembled: executive summary, visual evidence, KPI readings, integrity log | Verification results — clean package and tampered copy |
| 6 | Final report & scaling recommendation | Final report per the template: KPI Delta Table (Week 0 → Week 6), integrity log, and the participant's **Go/No-Go recommendation** — the recommendation the founder will make, or not make, to other institutions | Before/after comparison: Week 0 baseline vs. Week 6 state |

Days 43–90 continue the 90-day plan at the same rhythm, staged by the integrated architecture canon's pilot windows (adopted in the pilot design): Weeks 7–10 deepen the release chain (release gate, manifest, receipt, MatterLedgerRecord, replay on every run), and Weeks 11–13 complete the volume target (10 verified MatterLedgerRecords), the metric report, the Replication Kit, supervisor validation, and a second-site dry run — ending with the adoption assessment as a separate, explicit decision, including whether real-data use may even be considered once the human gates pass. Six further acceptance tests from the canon's Appendix C (T11–T16: stale-version approval, wrong-derivative redaction, invalid consent, dissent-override record, the degraded-mode manual path, metadata-only public verification) run across these windows alongside T1–T10.

Time commitment follows the program norm: roughly 12–18 lead hours across the pilot. No fees. Exit at any phase, for any reason.

## What the clinic keeps

- Its evaluation report, in its own words, unedited by the steward side.
- Every evidence package it produces — manifests, receipts, ledger records, replay results, audit packets — re-verifiable at any future date without the clinic's systems or this project.
- The evaluation kit and both offline verifiers.

## Publication — decided in advance

- The clinic **agrees to be named** as Pilot 001, always with the disclosure above (participant = steward/developer).
- Findings may be published **with the clinic's name attached**, once the Week 6 findings record is signed.
- Wording rule for all applications and public text: *"The first pilot is running at Santa Barbara Legal Clinic itself — the developer's own clinic, as first user — which is now building the usage track record the program will show prospective pilot institutions."* Never: "a pilot partner has signed," "deployed at a legal clinic," or anything implying a third-party institution or real client data.

## Closing decision (recorded at Week 6 and again at the day-90 adoption assessment, one of)

Continue / Revise / Pause / Stop / Proceed to adoption assessment — with the verdict and reasons in the evaluation report.

**Signed (participant lead and sponsor):** Ademola Adamolekun, Founder, Santa Barbara Legal Clinic — directed and adopted 1 December 2026 (electronic record; signature line held for the Week 6 findings record).

**Signed (program coordinator, steward):** Ademola Adamolekun — same date, same disclosure.
