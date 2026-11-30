# Pilot Brief — What a Pilot Actually Involves

**Aletheia ProofOS Commons v22. Draft — no pilot is running and no organization has agreed to one.**

## Honest limits

An early development version — development-only / pilot with synthetic (made-up example) data only. Not approved for production. No pilot partners exist. No hosted live demo app exists. The demo is verified locally only; `docker compose up` has never run anywhere. All pilot work uses synthetic data. No confidential client information. No production deployment. No endorsement before evaluation.

## What a pilot is — and is not

A pilot is a **time-boxed evaluation** of a verification mechanism, using made-up data, in a controlled setting. It is not a deployment, not a trial of the software on real cases, and not a commitment to adopt anything. At the end, the organization may continue, step back, or publish a critique. All three are acceptable outcomes.

## The seven phases

### Phase 1 — Introduction (weeks 1–2)

- 30-minute introductory call with a written agenda sent in advance.
- The organization receives the Executive Overview and the Technical Overview.
- No commitment is asked for. A short "no" ends the process, with no follow-up.

### Phase 2 — Demonstration (weeks 2–4)

- A guided demonstration using the local demo and the real verifiers (see `DEMO_SCRIPT.md`), run by the project team on the project team's machine or the organization's test machine.
- Synthetic data only: synthetic users, synthetic matters, synthetic documents, all labelled synthetic.
- The organization is shown the tamper demo: a valid package, then a tampered package, and the verifiers' rejection of it.
- The organization may ask for the demonstration to be repeated, or to run the verifier itself.

### Phase 3 — Requirements (weeks 4–6)

- The organization states, in writing, what proof it would need before it could rely on an AI-assisted release, and what would make it refuse.
- These requirements are recorded as test cases for the specification. The organization reviews the wording before it is included, and may withdraw any requirement.
- This phase produces the clearest value for both sides, even if the pilot stops here.

### Phase 4 — Controlled evaluation (weeks 6–10)

- The organization (or its technical evaluator) runs the local demo itself, on synthetic data, following a short written procedure.
- It tests the failure modes: no gate attached (expect 503), revoked key (expect rejection), consumed authorization reused (expect refusal), tampered package (expect rejection by both verifiers).
- It records what worked, what was confusing, and what was too burdensome, in a short written note. No formal report is required.

### Phase 5 — Review (week 10–11)

- A 60-minute review call. The organization gives its verdict: what holds up, what does not, and what would have to change.
- The project team records the verdict faithfully, including criticism, and shares the written record back to the organization for correction before it is used anywhere.

### Phase 6 — Decision (week 12)

- The organization decides: continue to a second quarter, step back, or publish a critique (alone or jointly).
- If it steps back, any material it shared for evaluation is returned or deleted at its request.
- If it continues, the second quarter is agreed in writing, with a new scope — still synthetic data only, still no production deployment.

### Phase 7 — Publication (if agreed, weeks 12+)

- Only with the organization's written permission: a short joint note describing what was evaluated, what was found, and what remains open. No name, logo, or quote is used without written permission.
- If the organization prefers, the findings are published anonymously ("a legal aid program found…") or not published at all. Silence is an acceptable outcome.

## Safeguards

- **Synthetic data only.** No real client names, cases, documents, or personal data at any phase. Synthetic data is labelled synthetic.
- **No production deployment.** Nothing is installed in a production environment. Nothing replaces existing AI infrastructure.
- **No fees.** Participation is free. The organization pays only its own staff time.
- **No endorsement.** Participation is evaluation, not endorsement, and will not be presented as endorsement by either side.
- **Withdrawal at any time.** The organization may withdraw at any point, for any reason, with no explanation required.
- **No public use of its name.** No logo, name, or quote is used publicly without written permission.
- **Responsible disclosure.** If the organization finds a security vulnerability, we ask for a chance to fix it before publication, as is standard. All other findings may be published without restriction.
- **Data handling.** Any material the organization shares for evaluation is handled as confidential, used only for the evaluation, and returned or deleted at its request.

## Resource ask

| Item | Ask |
|---|---|
| Staff time | 2–4 hours a month for one quarter (about 6–12 hours total) |
| People | One named evaluator (technical or practitioner), plus one senior sponsor who can approve the time |
| Equipment | A test machine or virtual machine able to run Node.js ≥ 22.13 and PostgreSQL 16, or willingness to watch the demonstration on the project team's machine |
| Money | None |
| Client data | None — synthetic data only |
| Production systems | None — no access to production systems is requested or needed |

## What success looks like

Success is **not** "the organization adopts the software." Success is a clear, written answer to the research question: can this organization verify, afterwards and without trusting the original system, that an AI-assisted action was authorized? A clear "no, and here is why" is a successful pilot. An unclear "maybe" is not — and if that is the result, we will say so.

## What happens after the pilot

Nothing automatic. A second quarter, a wider pilot, or a production conversation would each need a separate agreement, a separate safety review, and — for anything touching real data — the independent penetration test, human screen-reader audit, and separate human authorization/cryptography review that are still missing. None of those is promised by this pilot, and none should be assumed.

*Prepared 2026-11-29.*
