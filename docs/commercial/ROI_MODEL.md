# ROI Model — Aletheia ProofOS

**Status: INTERNAL programme document — an illustrative-estimate
model, not a savings claim.** Part of the internal commercial
document set (EX-9 / CA-1).

> **Illustrative estimate.** Every output of this model is an
> illustrative estimate under the assumptions the user of the
> model supplies. **No figure produced by this model is a
> guaranteed, promised, or implied saving, and no figure in this
> document is a realised customer outcome.** Modelled benefits and
> measured benefits are kept separate throughout, under Master
> Directive §16's rule: projected savings are never presented as
> realised outcomes.

**Figure labelling:** **Estimate** / **Observed** / **Hypothesis**,
as defined in `IDEAL_CUSTOMER.md`. Observed inputs to this model
from any customer: **none.** There is no baseline, improvement, or
saving measured at any institution.

**Date of this version:** 2026-12-27. **Inputs:** Master Directive
(2026-12-24) §16 (value-measurement metrics and the
measured/modelled separation); EX-3 / `CUSTOMER_DISCOVERY.md` §5
(measurable outcomes framework).

---

## 1. Condition F4 — the terms under which this model may be rendered

This document is the model. Any interactive or rendered form of it
(for example a calculator on a website) ships **only** under
condition F4 from the clinic redesign record, all four parts
together:

1. **Editable assumptions** — every input is visible and editable;
   no hidden defaults do the work.
2. **Visible formula** — the arithmetic in §3 is shown beside the
   inputs, in the same view as the output.
3. **Persistent "illustrative estimate" label** — the label in the
   banner above appears on the rendered form itself, not in a
   footnote, a tooltip, or a terms page.
4. **Output phrasing** — outputs are phrased as "your estimate
   under these assumptions", never as a saving the product
   delivers.

If any condition cannot be met in the stack a surface is built
in, that surface does not ship the calculator; it publishes the
metrics framework in §2 alone. No surface is authorised by this
document: a rendered form is a separate build decision under F4.

## 2. Metrics framework (what an evaluation would measure)

From Master Directive §16. A pilot's evaluation metrics are
defined *before* deployment, baselined by the procedure in §4, and
commercially meaningful improvement targets are established *with
the actual pilot partner* — not in this document.

- Average investigation time; analyst hours per investigation
- Time required to prepare audit evidence
- Control failures identified; false-positive review burden
- Time required for corrective-action approval
- Frequency of recurring control failures
- Evidence completeness
- Time required to demonstrate remediation
- Implementation effort
- Customer satisfaction (as reported by the customer, in the
  customer's own evaluation record — never summarised by the
  vendor into a claim)

## 3. The model

### Inputs (all editable; all supplied by the model's user)

| Symbol | Input | Unit | Source of the value |
|---|---|---|---|
| `N` | Investigations / findings handled per year | count/yr | Institution-supplied; no default is asserted as typical |
| `H0` | Analyst hours per investigation, current practice | hrs | Institution-measured baseline (§4) |
| `H1` | Analyst hours per investigation, with the platform | hrs | Measured in an evaluation; until measured, any value entered is a **Hypothesis** supplied by the user |
| `R` | Loaded analyst cost | $/hr | Institution-supplied; the programme asserts no rate |
| `E0` | Audit-evidence preparation hours per examination cycle, current | hrs/cycle | Institution-measured baseline |
| `E1` | The same, with the platform | hrs/cycle | Measured in an evaluation; until then a user-supplied **Hypothesis** |
| `C` | Annual cost of the platform to the institution | $/yr | The actual contracted figure if one ever exists; until then a point from `PRICING_HYPOTHESES.md`, labelled a hypothesis |
| `I` | One-time implementation cost | $ | Actual if contracted; until then an **Estimate** from `UNIT_ECONOMICS.md` §2 |

### Formula (visible, complete)

```
Annual analyst-time difference (hrs)   = N × (H0 − H1)
Annual evidence-preparation difference = E0 − E1            (per cycle; × cycles/yr if > 1)
Modelled gross annual value ($)        = R × [ N × (H0 − H1) + (E0 − E1) ]
Modelled net annual value ($)          = Modelled gross annual value − C
Modelled first-year net ($)            = Modelled net annual value − I
Modelled ROI                           = Modelled net annual value ÷ C   (only if C > 0)
```

Quantities the formula deliberately does **not** monetise:
recurring-failure reduction, unauthorized-attempt frequency, and
remediation-demonstration time. They are reported in their own
units in §2's framework. Assigning them dollar values would
require causal and valuation assumptions no evidence currently
supports, so the model leaves them unmonetised rather than
manufacturing a larger number.

### Worked arithmetic check (not an example outcome)

To verify the formula and nothing more: with `N = 10`,
`H0 − H1 = 1 hr`, `E0 − E1 = 0`, `R = $100/hr`, `C = $500`,
`I = $0`, the model returns a modelled gross annual value of
$1,000, a modelled net of $500, and a modelled ROI of 1.0. These
input values are round numbers chosen for arithmetic checking;
they describe no institution, no measurement, and no expected
result, and they must not be quoted as an illustration of likely
returns.

## 4. Baseline measurement procedure

1. Before any platform use in an evaluation, the institution
   measures `H0` and `E0` on its current practice for an agreed
   sample of its own (or, in a synthetic evaluation, simulated)
   cases, and records the method.
2. Success criteria and improvement targets are set in the
   evaluation charter *before* execution, by the institution and
   the programme together (Master Directive §16).
3. During the evaluation, `H1` and `E1` are measured by the same
   method on comparable cases.
4. The evaluation report states demonstrated / measured /
   uncertain / required-for-production separately. Only the
   *measured* section may ever feed a value statement, and then
   only as that institution's measured result, in that
   institution's own record.

## 5. Limitations of this model

- With zero customers, the model has never been run on observed
  inputs. Its current function is to make assumptions explicit
  and checkable, not to estimate any real institution's return.
- Time differences are not automatically cost savings: analyst
  hours only become money if the institution redeploys or avoids
  them, which is the institution's fact to state, not the model's
  to assume. The formula's dollar outputs are therefore labelled
  "modelled value", never "savings", in any rendered form.
- The model omits procurement, training, and change costs on the
  institution's side beyond `I`; a user who does not add them
  understates cost. A rendered form under F4 should carry this
  sentence beside the inputs.
- No output of this model may appear in public copy, a proposal,
  or an application as an expected or typical result.
