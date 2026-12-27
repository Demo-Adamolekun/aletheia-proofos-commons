# Pricing Hypotheses — Aletheia ProofOS

**Status: INTERNAL programme document — HYPOTHESES ONLY.**
Part of the internal commercial document set (EX-9 / CA-1).

> **These figures are commercial hypotheses. They are not
> established market prices, customer commitments, offers, or
> revenue forecasts. They must never be published as prices,
> quoted to a prospect as prices, or copied to any public surface.**
> A price *offered* in an individual proposal is a commercial act
> requiring Demo's authorization for that instance; it is not a
> published price, and nothing in this document authorises one.

**Figure labelling:** **Estimate** / **Observed** / **Hypothesis**,
as defined in `IDEAL_CUSTOMER.md`. **Observed willingness to pay:
none.** No institution has been quoted a price, offered a contract,
or asked the willingness-to-pay questions in
`CUSTOMER_DISCOVERY.md`.

**Date of this version:** 2026-12-27. **Inputs:** Master Directive
(2026-12-24) §15; commercial-architecture staging (2026-12-24)
§4.1; independent validation report (2026-12-24) §6.2.

---

## 1. The three anchor hypotheses

Taken verbatim in substance from Master Directive §15, where they
are stated as preliminary pricing hypotheses to be developed and
tested:

| Hypothesis | Range (hypothesis) | Stated scope of the hypothesis |
|---|---|---|
| Institutional evaluation | $5,000–$15,000 | A defined synthetic evaluation with limited integration requirements |
| Paid institutional pilot | $15,000–$40,000 | A bounded 60–90 day engagement with predefined success criteria |
| Annual institutional subscription | $30,000–$150,000 | Priced by deployment requirements, organizational scope, transaction (workflow) volume, support, and verified customer value |

## 2. Three commercial models to evaluate against the hypotheses

Recorded from Master Execution Directive §13 for evaluation, not
adopted:

1. **Managed deployment** — the vendor operates an instance for
   the institution. Cost structure in `UNIT_ECONOMICS.md` assumes
   this model (one hosted instance per institution).
2. **Enterprise support and implementation services** — fixed-fee,
   scoped implementation (policy encoding, authority
   configuration, scenario setup, training) plus a support tier.
   In the unit-economics model, implementation is the dominant
   cost and is priced separately from subscription for that
   reason.
3. **Hosted verification** — considered and constrained: the
   standalone verifiers are open, remain in the Commons, and are
   never a paid feature. A hosted convenience around verification
   may be evaluated; verification itself may not be encumbered.
   (Commercial-architecture staging §3, binding principle 1.)

## 3. Pricing dimensions to model (not a price list)

Institutional subscription (base) · annual platform access ·
active institutional users · matter volume · workflow volume ·
managed deployment (pass-through plus margin) · implementation
services (fixed-fee, scoped) · specialised support tier. Research
use (datasets, benchmark runs) is a separate dimension recorded in
the commercial-architecture staging; no research price hypothesis
is stated here, because none was stated in the source directive.

## 4. Assessment of the hypotheses against estimated costs

From the independent validation report §6.2; every cost referenced
is an **Estimate** from `UNIT_ECONOMICS.md`, and the conclusions
are arithmetic on assumptions, not market findings:

- **Evaluation ($5,000–$15,000, hypothesis):** a synthetic
  evaluation is mostly founder time (scenario setup, walkthrough,
  report). At the low end the range roughly covers that time at
  the report's labour assumption; at the high end it is a
  credibility price, not a cost price. Plausible as a hypothesis;
  wholly untested.
- **Pilot ($15,000–$40,000, hypothesis):** the first range that
  could cover implementation plus support plus a maintenance
  share for one institution, with margin — *if* implementation
  effort stays near the low end of its estimated range. If policy
  encoding for a real institution takes roughly 300 hours instead
  of roughly 100, the pilot loses money at every price in the
  range. Implementation effort is the model's weakest assumption.
- **Subscription ($30,000–$150,000, hypothesis):** the range spans
  5×, which means it is not yet a single price hypothesis. The low
  end covers estimated run-rate costs for one institution with a
  thin margin only if support stays at the low end and
  maintenance is shared across several customers; a
  single-customer world at the low end loses money on any
  realistic support load in the model. See `UNIT_ECONOMICS.md` §4
  for the estimated minimum sustainable contract value derived
  from those assumptions.

## 5. Commons / commercial-edition relationship

Stated accurately, and without pre-empting the open decision
recorded below:

- Aletheia ProofOS Commons is the open-source project under the
  Mozilla Public License, Version 2.0. Its covered files stay
  MPL-2.0 in any edition that ships them; edition boundaries, if
  any are ever adopted, must be drawn at file / module / service
  boundaries, never by relicensing existing MPL files.
- The standalone verification tools are in the Commons, are
  runnable offline without an account or a vendor, and stay
  unencumbered under any commercial structure. Verification is
  never a paid tier.
- A decision record issued during any future subscription must
  remain verifiable after that subscription ends; the evidence
  package, its embedded key material, and the Commons verifiers
  already make that technically true, and any future commercial
  terms must make it contractually true.
- **Open decision:** adoption of any edition structure (and the
  professional review of the intellectual-property inventory that
  must precede offering one) is Demo's decision, still open
  (approval-batch item 2(f)(i) class). This document describes the
  constraints any adopted structure must satisfy; it does not
  adopt one, and no commercial edition is offered today.

## 6. Testing and retirement of hypotheses

A hypothesis in §1 is tested only by evidence of the kinds in
`CUSTOMER_DISCOVERY.md`: a willingness-to-pay answer recorded in
discovery, an evaluation actually purchased at a stated price, or
a pilot actually contracted. When such evidence exists, this
document is re-issued with the hypothesis marked against the
observation — the observation does not silently become a
"price". A hypothesis contradicted by repeated recorded evidence
is retired here, with the evidence cited, not quietly edited out.
