# Aletheia ProofOS Commons — Executive Overview

**One page, in plain language. For an executive director or senior leader.**

## The problem in one sentence

When AI helps make a consequential decision — approving a document, drafting a filing, recommending an action — the people affected usually have to take the system's word for it, and the organization using it often cannot prove afterwards what was decided, by whom, or on what evidence.

## What this project does

Aletheia ProofOS Commons is free, open-source software (MPL-2.0), built by Santa Barbara Legal Clinic, that adds a checkable proof trail to AI-assisted work.

In plain terms: the AI can suggest and draft, but it cannot approve or release anything. A human must approve. That approval, the evidence it was based on, and the policy it followed are recorded in a signed package. Later, anyone — including someone who does not trust the original system — can verify that package independently, using a separate verifier, without the original software running.

The principle is: the brain (the AI) may improve; the Proof Spine (the authorization and evidence layer) must authorize.

## What it is for

Small organizations that use AI-assisted tools for consequential work and cannot afford their own auditors: legal aid programs, nonprofits, clinics, and civic organizations. The project is designed for organizations that cannot afford to simply trust.

## What it is not

- It is not a finished product. It is a development build — an early development version — for pilot use with synthetic (made-up) data only. **It must not be used for real client work or in production.**
- It is not a replacement for your existing systems. Nothing is installed in place of what you already use.
- It does not prove that a decision was right. It proves that a decision was authorized, by whom, on what recorded evidence. Whether the decision itself was correct is still a human judgment.
- It is not a guarantee of security. It has not had an independent penetration test, a human screen-reader audit, or a separate human review of its authorization and cryptography code. Those are still missing.

## The honest numbers

- Weighted score: 8.39 out of 10 (independent audit framework).
- Tests: 573 of 574 pass. Mutation testing: 55 of 55 faults caught.
- Server coverage: 95.15% line / 85.11% branch. Client coverage: 86.9% branch, measured locally — **not yet verified in CI**.
- Continuous integration: fully green twice (runs #31 and #37, both 10/10, including the security scan gate).
- Landing site: https://demo-adamolekun.github.io/aletheia-proofos-commons/
- Release v22.0.0 is public on GitHub.

## What taking part involves

- No fee. No confidential client information. No production deployment. No endorsement.
- About 2–4 hours a month for one quarter: a monthly call and written feedback.
- Evaluation uses synthetic data only, in a local demonstration. There is no hosted live demo app.
- You may withdraw at any time, for any reason.

## What we are asking

Not for a partnership decision today. We are asking for a 30-minute conversation, to find out whether this problem is one your organization recognizes, and what proof you would need before you could rely on an AI-assisted release. If the answer is "this does not solve our problem," that is a useful answer, and we will accept it.

## Who is behind it

Steward: Santa Barbara Legal Clinic. License: MPL-2.0 (open source). A Mozilla Fellowship Letter of Intent is in progress, due December 17, 2026; it has not been awarded. No pilot partners exist yet. We are inviting three founding partners to evaluate the work.

## Next step

Reply to the introductory email, or contact [sender name and email — to be filled in by the owner]. We will send the Technical Overview and arrange a call with an agenda sent in advance.

*Prepared 2026-11-29. This is a draft for evaluation. Nothing here is an endorsement, a partnership, or a promise of funding.*
