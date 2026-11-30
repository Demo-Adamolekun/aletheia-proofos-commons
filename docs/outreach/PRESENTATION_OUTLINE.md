# Partnership Presentation Outline — Aletheia ProofOS Commons v22

**Outline only, for a 30-minute presentation plus 15 minutes of questions. Every slide carries the honest limits; do not remove them for a partner audience.**

## Slide 1 — Title

- Aletheia ProofOS Commons v22: Verifiable authorization for AI-assisted work.
- Steward: Santa Barbara Legal Clinic. License: MPL-2.0.
- Footer on every slide: "Early development version — development-only, synthetic (made-up example) data only. Not production-ready."

## Slide 2 — The problem

- AI now drafts, summarizes, and recommends in consequential work.
- When something goes wrong, the question is: who authorized this, on what evidence, under which policy?
- In most organizations today, the honest answer is: trust the system.

## Slide 3 — The principle

- "The brain may improve; the Proof Spine must authorize."
- AI may recommend. People decide. The Proof Spine enforces the authorization and preserves the evidence.

## Slide 4 — How it works (diagram)

- Three layers: SolomonAI (advisor, `advisoryOnly`), AgentCounselor (application), Aletheia ProofOS (gate, evidence, verifiers).
- The boundary: the advisor has no path to the execution functions; the frontend makes no authorization decisions.

## Slide 5 — The five records

- ReleaseGateEvaluation, ExportReceipt, ReplayVerification, MatterLedgerRecord, VerificationManifest.
- Each signed, each bound to the others by hash, each verifiable afterwards.

## Slide 6 — Independent verification

- Two verifiers (Node and Python), one evidence format, 100 conformance vectors verified 100/100 by both.
- Verification needs neither the original system nor trust in us.
- Live tamper demo (or a short recorded clip from the local demo — labelled as local, synthetic data).

## Slide 7 — The honest numbers

- Weighted score 8.39. Tests 573/574. Mutation 55/55.
- Server coverage 95.15% line / 85.11% branch. Client coverage 86.9% branch locally — not CI-verified.
- CI fully green twice (runs #31 and #37, 10/10, Trivy gate passed).

## Slide 8 — The honest limits

- Early development version. Synthetic data only. Not approved for production.
- No independent penetration test, no human screen-reader audit, no separate human authorization/cryptography review.
- No hosted live demo. `docker compose up` has never run anywhere.
- A verifier cannot prove a decision was right, or that every event was captured.
- An attacker who controls the host or the keys can create apparently valid evidence.

## Slide 9 — Why small organizations

- Built for organizations that cannot afford their own auditors: legal aid programs, nonprofits, clinics, civic organizations.
- No fee. No replacement of existing AI infrastructure. No confidential client information.

## Slide 10 — What a pilot involves

- Seven phases over one quarter (see `PILOT_BRIEF.md`): introduction, demonstration, requirements, controlled evaluation, review, decision, publication (only if agreed).
- Resource ask: 2–4 hours a month. Withdrawal at any time.

## Slide 11 — The founding-partner invitation

- Three places. Different parts of the field, chosen for disagreement, not agreement.
- What a partner does: review, meet monthly, set requirements, help write the specification, decide at the end.
- What a partner does not do: pay, deploy, share client data, or endorse.

## Slide 12 — What we are asking today

- Not a decision. A 30-minute conversation about whether this problem is one you recognize.
- If yes: what proof would you need? If no: tell us why — that is useful too.

## Slide 13 — Questions

- Invite the hardest question first.
- Contact: [sender name and email — to be filled in by the owner].
- Links: landing site, repository, release v22.0.0.

## Speaker notes

- Do not claim a hosted demo, a partner, a funder, or a production readiness that does not exist.
- Do not describe the Mozilla Fellowship Letter of Intent as an award. It is in progress, due December 17, 2026.
- If asked a question you cannot answer, say so and offer to find out. Do not improvise a number.
- End on time. Offer the written documents (Executive Overview, Technical Overview, Pilot Brief, FAQ) to everyone present.

*Prepared 2026-11-29.*
