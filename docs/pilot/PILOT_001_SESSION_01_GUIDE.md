# Pilot 001 — Session 1 Guide (first use)

**Date:** 1 December 2026 · **Pilot:** SBLC-PILOT-001 · **Time:** ~45 minutes
**Where:** https://aletheia-proofos-commons.replit.app — health verified live at session start (status ok, database ok, signing ok, policy ok).
**Data:** synthetic only. The matter is fictional — "SYNTHETIC: Professional licensing — accommodation decision," reference **M-2026-841701**, applicant Alexandra Fictional.
**In-app guide:** the console's own Demonstration page ("Demonstration: a licensing decision, end to end") carries these same 8 steps. Follow it on screen; this sheet is your capture list.

## Accounts (public demo sign-ins, shown in the box on the sign-in page)

Use "Fill these in for me," or type them. Same password for all three: **ProofOSDemo2026**

- **Caseworker** — caseworker@demo.invalid (opens the matter, records evidence, drafts)
- **Reviewer** — reviewer account shown in the demo box (approves, clears redaction review)
- **Auditor** — auditor account shown in the demo box (verifies the evidence afterwards)

You will sign in three times, once per role. That is deliberate: the role boundary is the product.

## The 8 steps

1. **Open the matter.** Sign in as caseworker. From the Matters list, open M-2026-841701.
2. **Select the governance policy.** Open Release policy and read the rules: one reviewer approval + a redaction review before any client notice can be released.
3. **Record the evidence.** The matter description summarizes the applicant's written accommodation request and the evaluation summary — record both as evidence references before drafting anything.
4. **Get the advisory recommendation.** Ask the template advisor for a suggestion. Note on screen: advisory only, clearly labelled, cannot approve or release. *(This is the step a Aletheia AI Pilot replaces with the live advisor — same boundary.)*
5. **Draft the decision letter.** Use the suggestion as a draft, address it to the applicant, submit for approval. The scanner flags phone number 555-014-2287 — in this fiction it is the office intake line; that flag gets handled at redaction review in step 6, not by you now.
6. **Watch the gate decide.** Sign in as **reviewer**. First, try the release **before** approving — capture the denial and its reasons word for word (this is Verdict Test T1 in embryo). Then clear the redaction review (acknowledge the phone number as the intended intake line — the acknowledgment is recorded) and approve the letter. The gate now authorizes the release.
7. **Execute and export.** Execute the authorized release, then from the matter's Evidence tab download the evidence package: signed receipt, replay record, ledger record, signed manifest.
8. **Verify independently.** Sign in as **auditor**. On "Verify a package," check the package against the public keys and replay the authorizing decision. Then tamper with a copy — change one word — and verify again: it must fail (Verdict Test T4 in embryo).

## Capture list — what Session 1 must produce for the track record

- [ ] Start and finish times
- [ ] The gate's denial message from step 6, **verbatim**
- [ ] Confirmation the release succeeded after approval + redaction review
- [ ] The exported evidence package (file kept; note its name/size)
- [ ] Verification result for the clean package (each line: signature, signer, integrity, replay, anchoring)
- [ ] Verification result for the tampered copy (must fail — note which line failed)
- [ ] Anything that confused you, stalled you, or looked wrong — in your words, however small. This feeds Phase 5 feedback and is the most valuable output of the session.

## After the session

Report back in chat with the capture list (paste the denial text and verification lines, or send screenshots). Muse logs it as Pilot 001 Log entry #2, updates the usage counters (1 matter worked, acceptance walk count, T1/T4 marked as first-run observations — formal Verdict Test verdicts are recorded in Phase 3), and notes any findings.

**Reminder:** if a step behaves differently from this guide, that is a finding, not a mistake by you. Stop, screenshot it, and bring it back.
