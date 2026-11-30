# Frequently Asked Questions — Aletheia ProofOS Commons v22

**Answered honestly. Where the answer is "we don't know" or "not yet," that is the answer.**

## Honest limits (applies to every answer below)

An early development version — development-only / pilot with synthetic (made-up example) data only. Not approved for production. Weighted score 8.39. CI green twice (runs #31 and #37, 10/10). 573/574 tests, mutation 55/55, server coverage 95.15%/85.11%, client coverage 86.9% branch locally (not CI-verified). No pilot partners exist. No hosted live demo app exists.

## Security

**Has the system had an independent penetration test?**
No. None has been commissioned. A security review pack exists (`docs/SECURITY_REVIEW_PACK.md`) for a future tester, but no independent tester has run it. This is one of the human gates that must pass before any production claim.

**Has the cryptography been independently reviewed?**
No. No separate human authorization or cryptography code review has been done. The code is open for review, and we invite it — but we will not claim it has been reviewed when it has not.

**What happens if a signing key is compromised?**
Revoking a key invalidates every signature it ever made, because `signedAt` can be backdated by a compromised key. That is deliberate and documented, and it is covered by tests — but it means a compromise is costly, and key management matters. File keystores remain the default production signing backend; HSM/KMS adapters are interfaces with test backends (SoftHSM2 re-verified, no cloud KMS).

**Can an attacker who controls the application host create apparently valid evidence?**
Yes. The event-signature feature protects matter events only against attackers who cannot access the private keys. An attacker who controls the host or the keys can create apparently valid evidence. We state this plainly because it is the most important security limit.

**Is the system safe to run?**
For a pilot with synthetic data, on a test machine, yes — with the understanding above. For production or real client data, no. Not yet.

## Cost

**What does it cost?**
Nothing. The software is open source under MPL-2.0. Participation in a pilot is free. The only cost is your staff time (about 2–4 hours a month for a quarter).

**Are there hidden fees — support, hosting, licences?**
No fees from us. If you run the demo yourself, you need a machine that can run Node.js ≥ 22.13 and PostgreSQL 16. That is your own infrastructure cost, and it is small for a test machine. There is no hosted service to pay for, because there is no hosted service.

**Will it cost money later?**
We do not know yet. The project is open source; any future paid services (for example, audits or adoption support) are ideas, not prices, and would be agreed separately. Nothing in a pilot commits you to paying anything.

## Complexity

**How hard is it to run?**
For a technical evaluator: `npm ci`, `npm run build`, set a Postgres URL, run migrations, seed synthetic demo data, start the server. The quickstart is in the README. For a non-technical evaluator: watch the guided demonstration; you do not need to run anything yourself.

**How hard is it to understand?**
The core idea fits in one sentence: AI recommends, people decide, the Proof Spine enforces and records. The implementation is substantial (a full web application with a Postgres system of record), and we will not pretend it is simple. The Technical Overview and the demonstration are designed to make the *verification* understandable without understanding every line of code.

**What if our staff have no technical background?**
That is the intended audience. The pilot is designed so a practitioner can evaluate the *proof* — what it says, whether it is understandable, whether it would satisfy them — without running the code. A technical evaluator is welcome but not required.

**Does it replace our existing AI tools?**
No. It does not replace any existing AI infrastructure, and a pilot does not ask you to change what you already use. The project is a verification layer, not a replacement system.

## Legal responsibility

**Who is legally responsible if something goes wrong?**
You remain responsible for your own decisions and your own client work. This software does not take legal responsibility for anything, and it does not provide legal advice. A pilot uses synthetic data only, precisely so that no real legal responsibility is at stake.

**Does using it create an attorney-client relationship?**
No. The project is software, not a law firm. The Santa Barbara Legal Clinic stewards the project; that does not make it your lawyer.

**Does the proof trail satisfy a court, a regulator, or a funder?**
We do not know, and we will not claim it does. That is one of the questions a pilot and a research collaboration are meant to answer. A verification record is evidence; whether a particular court, regulator, or funder accepts it is for them to decide.

**Is the evidence package legally admissible?**
Unknown. Admissibility depends on jurisdiction, on the facts, and on the court. Do not rely on it for litigation without independent legal advice.

## Data protection

**What data do you collect from us?**
None, unless you choose to share something for evaluation — and we ask you not to share confidential client information at any point. All pilot work uses synthetic data.

**Where is our data stored?**
Nowhere on our side, because you do not send us your data. If you run the local demo, the synthetic data lives on your own test machine.

**What about privacy law (GDPR, CCPA, and similar)?**
A pilot with synthetic data does not involve personal data, so those laws are not triggered by the pilot itself. If the project ever moved toward real data, a full privacy review would be required first. That is not part of this pilot.

**Can we get our material back?**
Yes. Any material you share for evaluation is returned or deleted at your request, at any time.

## Independence

**Are you independent of AI vendors?**
Yes. The project is open source, stewarded by a legal clinic, and not funded by an AI vendor. The advisor in the demo is a template plus an Anthropic adapter tested against a stub only — no live vendor dependency is required to run the verification.

**Can we verify a package without trusting you?**
That is the design goal. The verifiers are independent implementations (Node and Python), the evidence format is public, and the verification does not need the original system running. Whether the design achieves that goal is exactly what we invite you to test.

**Will you use our name or logo?**
No — not without your written permission. Participation is evaluation, not endorsement, and we will not present it as endorsement.

**What if we find a flaw?**
Tell us. A published finding that the mechanism fails is a successful outcome for us. The only exception is a live security vulnerability, where we ask for a chance to fix it before publication, as is standard (responsible disclosure).

## The project itself

**Who is behind it?**
The Santa Barbara Legal Clinic stewards the project. License: MPL-2.0.

**Is the Mozilla Fellowship awarded?**
No. A Letter of Intent is in progress, due December 17, 2026. It has not been awarded, and no funding is promised.

**Are there pilot partners?**
No. None exist yet. The invitation is for three founding partners, and no organization has been invited yet without authorization.

**Is there a live demo I can try online?**
No. There is no hosted live demo app. The demo runs locally on synthetic data. The landing site (https://demo-adamolekun.github.io/aletheia-proofos-commons/) describes the project; it is not the app.

**What happens if we say no?**
Nothing. A short "no" is welcome and will be respected. We will not follow up.

*Prepared 2026-11-29.*
