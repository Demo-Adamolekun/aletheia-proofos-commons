# Guided Demonstration Script — Aletheia ProofOS Commons v22

**For the person giving the demonstration. Do not claim a hosted demo — there is none. The demo runs locally, on synthetic data only.**

## Honest limits — say these out loud at the start

- "This is an early development version — development-only, synthetic (made-up example) data only. It is not production-ready."
- "There is no hosted live demo app. What you are about to see runs on this machine, on made-up data."
- "The client coverage figure, 86.9% branch, was measured locally. It has not been verified in CI."
- "Docker compose up has never run anywhere. Do not take the container route as verified."
- "Nothing you see today is an endorsement, and your participation is evaluation, not endorsement."

## Before the session

- [ ] Fresh checkout of release v22.0.0 (or the live head, stating the commit).
- [ ] `npm ci`, `npm run build` completed; `curl -fsS http://127.0.0.1:8080/api/health` returns 200.
- [ ] Demo seeded with synthetic data only: `npm run db:seed` (synthetic demo users and matters, labelled synthetic). Confirm no real data is present.
- [ ] Two verifier commands ready: the Node CLI verifier and the Python verifier.
- [ ] A tampered copy of an evidence package prepared in advance (one byte changed in a payload), so the tamper step does not waste the audience's time.
- [ ] Screen sharing set up; font size large enough to read. No recording without consent.

## The script (about 45 minutes)

### 1. The problem (5 minutes)

- "An AI drafts a letter. A human approves it. A month later, someone asks: who approved this, on what evidence, and under which policy? Today, in most organizations, the answer is 'trust the system.'"
- Show the landing site: https://demo-adamolekun.github.io/aletheia-proofos-commons/ — point out that the site describes the project; it is not the app itself.

### 2. The principle (3 minutes)

- "The brain may improve; the Proof Spine must authorize. The AI may recommend; people decide; the Proof Spine enforces the authorization and preserves the evidence."
- Show the three layers: SolomonAI (advisor), AgentCounselor (application), Aletheia ProofOS (gate and evidence). Stress the boundary: the advisor has no import path to the execution functions.

### 3. A normal release, end to end (12 minutes)

- Sign in to the local demo as a caseworker (synthetic user).
- Open a synthetic matter. Show the AI's draft recommendation, labelled `advisoryOnly`.
- Show the gate preview: "records nothing and authorizes nothing."
- Approve as a human, with a second person approving where two-person approval applies (account/policy/key changes).
- Release the document. Show the ReleaseGateEvaluation (PERMIT), the ExportReceipt, and the VerificationManifest.
- Say: "Every step left a signed record. Nothing was released without a human authorization."

### 4. Independent verification (10 minutes)

- Export the evidence package.
- Verify it with the Node verifier. Show the verdict.
- Verify the same package with the independent Python verifier. Show that it agrees.
- Say: "These are two separate implementations. Neither one needs the original system running, and neither one needs to trust us."

### 5. The tamper demo (8 minutes) — the most important part

- Take the tampered copy (one byte changed). Run both verifiers on it. Show both rejecting it.
- Revoke a key (on the synthetic data) and show that signatures made with it now fail.
- Attempt a release with no gate attached and show the 503 `POSTGRES_GATE_UNAVAILABLE`.
- Say: "A verifier that never says no is useless. These say no, and we want you to try to make them say yes to something false."

### 6. What the verifier cannot do (3 minutes)

- Say plainly: "The verifier cannot tell you whether the decision was right. It cannot tell you whether every consequential event was captured. It can tell you whether the recorded decision follows from the recorded inputs, and whether the package has been tampered with. That is the limit, and we will not overstate it."

### 7. Questions and next step (4 minutes)

- Invite the hardest question first: "What would make you refuse to rely on this?"
- Offer the Technical Overview and the Pilot Brief. Do not ask for a decision on the call.
- Close by repeating the limits and the withdrawal right.

## If something goes wrong live

- Say so immediately. Do not improvise a workaround on screen and present it as the product working.
- If the demo fails to start, show the landing site and the repository, walk through the evidence format on paper (the five Proof Spine records), and offer to reschedule the live demo.
- Record the failure honestly in the session notes.

## After the session

- Send a short written note within two working days: what was shown, what failed (if anything), and the links (repository, landing site, Technical Overview, Pilot Brief).
- Ask for written feedback: what was clear, what was confusing, what would have to change.
- Do not use the organization's name or any quote publicly without written permission.

*Prepared 2026-11-29. Demo verified locally only; no hosted demo app exists.*
