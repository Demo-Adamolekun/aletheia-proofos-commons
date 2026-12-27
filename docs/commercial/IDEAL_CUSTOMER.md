# Ideal Customer Profile — Aletheia ProofOS

**Status: INTERNAL programme document — hypothesis, not a market finding.**
This document is part of the internal commercial document set
(EX-9 / CA-1). It is not published as a price, an offer, or a
commercial claim, and no figure or profile in it may be copied to a
public surface as a commercial fact.

**Figure labelling convention (applies to the whole
`docs/commercial/` set):** every quantity is labelled
**Estimate** (arithmetic on stated assumptions or on a cited
source), **Observed** (a record in the programme's own evidence), or
**Hypothesis** (a proposition stated so it can be tested). Observed
commercial data for Aletheia ProofOS is currently: **none** — no
customer, no pilot customer, no revenue, and no adoption are
recorded. Nothing in this set changes that.

**Date of this version:** 2026-12-27. **Inputs:** Master
Engineering & Commercialization Directive (2026-12-24) §3;
commercial-architecture staging
(`COMMERCIAL-ARCHITECTURE.md`, 2026-12-24); independent validation
report (2026-12-24) §§1.3–1.4 and 6.

---

## 1. The segment hypothesis

**Hypothesis.** The initial segment is compliance and operational
risk departments within regional financial institutions and
regulated financial service companies.

This selection is a testable commercial hypothesis, not an observed
market. It was fixed in the Master Directive §3 and is not expanded
here: no additional industry is added until discovery evidence
supports expansion.

Why this segment is hypothesised to fit (each point is an inference
from the product's verified shape, not segment research):

- Dual-approval and authorization controls are native to banking
  operations, so the platform's fail-closed authorization model
  maps onto controls the institution already runs in procedural
  form. *(Inference.)*
- Examination cycles create, on a recurring schedule, the need to
  reconstruct what was decided, by whom, under which policy
  version — the reconstruction problem the platform's evidence
  packages are built to answer. *(Inference.)*
- Institutions in this segment are large enough that the pricing
  hypothesis range in `PRICING_HYPOTHESES.md` is not implausible on
  its face, and small enough that a founder-led evaluation is not
  absurd. *(Hypothesis; no willingness-to-pay observation exists.)*

## 2. Narrowing: the hypothesised beachhead

**Hypothesis (narrowing, from the independent validation report
§1.4).** Within the segment, the strongest hypothesised beachhead
is narrower: institutions with a recent or anticipated examination
finding about control evidence or authorization — including
remediation work adjacent to a consent order. That is the only
sub-segment in which urgency plausibly exists today, because the
underlying problems (recurring control failures, procedurally-only
authorization, records that fail reconstruction) are otherwise
important-and-chronic rather than urgent-and-budgeted. No buyer on
record loses money this quarter for lack of this platform; that
absence is stated here so the profile is not read as stronger than
it is.

## 3. Ideal customer profile (descriptive, to be tested)

An institution matching the hypothesis would have:

| Attribute | Hypothesised profile | Label |
|---|---|---|
| Type | Regional financial institution or regulated financial service company | Hypothesis |
| Function in scope | Compliance / operational risk; internal audit as a user function | Hypothesis |
| Trigger | Recent or anticipated examination finding on control evidence, authorization, or remediation documentation; or an active remediation programme that must demonstrate effectiveness | Hypothesis |
| Control environment | Written policies with dual-approval or equivalent authorization requirements that are enforced procedurally rather than technically | Inference from the product's design target |
| Data posture for first engagement | Able to run a defined evaluation on synthetic data only, with no production data and no production integration | Observed as a programme constraint: the platform's current classification is development-only (classification C), synthetic data only |
| Decision structure | A named economic buyer (see `BUYER_ANALYSIS.md`) and a procurement route that can accept a synthetic-data evaluation before any production question arises | Hypothesis |

## 4. Disqualifiers and non-fits (as currently understood)

- An institution that requires production data, production
  integration, or a production deployment at first engagement:
  not a fit today, because the platform's classification does not
  support it. This is a limitation of the platform's current
  state, stated plainly, not a judgement of the institution.
- An institution whose procurement requires completed third-party
  assurance artefacts the programme does not hold (see
  `PROCUREMENT_READINESS.md`): not a fit for a paid engagement
  until those gaps close or the engagement is scoped as a
  synthetic-data evaluation that its procurement can accept.
- Any use that would require a computed score about an individual
  person: out of scope for the platform, and not part of any
  commercial hypothesis in this set.

## 5. What would change this document

Discovery evidence, gathered only under the gated programme in
`CUSTOMER_DISCOVERY.md`: recorded interviews in which institutions
in the segment confirm or refute the trigger, the decision
structure, and the data posture above. Until such evidence exists,
every line of §§1–3 remains a hypothesis to be tested, and the
honest summary of this profile is: **a coherent, narrow,
unvalidated segment hypothesis, with no observed customer behind
it.**
