# Independent Assurance — Aletheia ProofOS Commons

**Steward:** Santa Barbara Legal Clinic

This document is the project's Independent Assurance Register: the
single place where independent technical review of Aletheia
ProofOS Commons is recorded, at the status the evidence supports
and no higher.

## How the register works

- An independent technical review is recorded here at **PROPOSED**
  when it is agreed, and it stands at PROPOSED until the reviewer
  **authenticates their own findings**. Nothing in this register
  describes a review as done before that authentication exists.
- Pilot participation is not independent assurance. An
  institution that evaluates the platform as a pilot evaluator
  produces a pilot evaluation; a separate, separately scoped
  independent technical review is a different engagement, with
  its own record here. Where the same person performs both roles,
  the prior involvement is disclosed in writing, the scopes and
  reports are kept separate, and the disclosure travels with the
  findings — see `docs/pilot/INDEPENDENCE_DISCLOSURE.md` and
  `docs/pilot/ROLE_SEPARATION.md`.
- The Santa Barbara Legal Clinic does not edit, soften, delay, or approve a
  reviewer's conclusions. It may publish a separately attributed
  response or remediation status alongside the findings, never
  inside them.
- A review is not a certification, and it does not certify the
  absence of vulnerabilities. Findings cover the agreed scope and
  the recorded software version only.
- Reviewer compensation, where it exists under a separately
  negotiated engagement, is disclosed in the reviewer's
  independence disclosure and never depends on the conclusions
  reached.

## Maturity language

The project distinguishes, and this register uses, these
categories — no category automatically establishes another:

**Implemented · Internally tested · Deployed · Verified live ·
Externally evaluated · Independently reviewed · Independently
reproduced.**

Aletheia ProofOS Commons is development-stage software
(classification C in `BUILD_VALIDATION.json`: development-only,
pilot with synthetic data only, no-go for production). No
independent penetration test or human accessibility audit has
been performed yet.

## Register

| Review | Reviewer | Scope | Software version | Status |
|---|---|---|---|---|
| Brightfield pilot evaluation and independent technical review | Nicholas Bulka, Brightfield — Pilot Evaluator and Independent Technical Reviewer (dual role disclosed) | Pilot evaluation under the six Verdict Tests; independent technical review on the reproducibility scope | Recorded when the review starts | PROPOSED — the Scope and Disclosure Agreement has been signed by both parties (2026-12-27). The evaluation begins on the evaluator's written Week 0 confirmation; no findings have been authenticated. |

When a reviewer authenticates findings, the entry is completed
with the reviewer, the scope, the exact software version and
commit examined, the review period, and a link to the published
findings with the independence disclosure attached.

## Independent evaluations

An independent evaluation has been commissioned under a signed
agreement: Nicholas Bulka of Brightfield, pilot evaluator and
independent technical reviewer (dual role disclosed — see the
register entry above). A dedicated evaluation instance has been
provisioned for the evaluation. The evaluation commences on the
evaluator's written Week 0 confirmation; until the evaluator
authenticates findings, the register entry stands at PROPOSED,
and nothing in this register describes the evaluation as done.

The evaluation instrument is a structured evaluation packet and
report form that any qualified evaluator can run: the six
Verdict Tests and the reproducibility review, worked on a
dedicated instance and recorded by the evaluator, in the
evaluator's own words, as the work is performed. Completed
evaluator reports are published in full in `docs/assurance/`
exactly as received, with the evaluator's independence
disclosure attached. The findings in a published report are the
evaluator's own; the Clinic publishes them, it does not shape
them.

## External validation

| Item | Author | Basis | Status |
|---|---|---|---|
| [External validation of Aletheia ProofOS](assurance/BULKA_EXTERNAL_VALIDATION.md) | Nicholas Bulka, Brightfield — Pilot Evaluator and Independent Technical Reviewer (dual role disclosed) | The project's vision and design documents | External validation of Aletheia ProofOS, performed by Nicholas Bulka of Brightfield (2026-12-26). |
