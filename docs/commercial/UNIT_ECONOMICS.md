# Unit Economics — Aletheia ProofOS

**Status: INTERNAL programme document — a model built entirely of
estimates and assumptions.** Part of the internal commercial
document set (EX-9 / CA-1). Not published as a price, an offer, or
a commercial claim.

**Figure labelling:** **Estimate** / **Observed** / **Hypothesis**,
as defined in `IDEAL_CUSTOMER.md`. **Observed commercial data is:
none.** There has never been a customer, so there is no observed
cost of serving one, no observed revenue, and no observed margin.
Every figure below is an **Estimate** carried from the independent
validation report (2026-12-24) §6, with its basis and date, or an
arithmetic consequence of those estimates, labelled as such.

**Date of this version:** 2026-12-27. **Source of the model:**
independent validation report §6 (method and honesty rules in its
§6 preamble; vendor list prices fetched 2026-12-25). Prices and
rates from that date are a historical basis for the model, not a
statement of current vendor prices; the model is re-issued when
any input is replaced by a measurement or a refreshed source, with
the change logged.

---

## 1. Model shape and discipline

- **Deployment model assumed:** one hosted, vendor-operated
  instance per institution (the platform's current shape), at
  synthetic / pilot data volumes. A production multi-tenant
  deployment would change every line and is not costed, because
  it does not exist.
- **Inputs are named, dated assumptions.** Labour is costed
  honestly: at this stage customer acquisition and support are
  mostly the founder's hours, and the model prices founder labour
  rather than treating it as free. Pricing the founder at $0 makes
  every row look better and the model dishonest.
- **Three assumption sets, never three forecasts:** conservative /
  expected / optimistic are sets of inputs. The tables below use
  the source report's ranges and midpoints and say so.
- **Outputs:** gross margin per institution; contribution margin
  after implementation and support; minimum sustainable contract
  value; break-even customer count. Each output traces to the
  named inputs in §2.

## 2. Cost inputs — per institution, per year (all Estimates)

| Cost line | Estimate / yr | Basis (from validation report §6.1) |
|---|---|---|
| Hosting | $240–$1,560 | Vendor list prices at 2026-12-25, from a small hosted plan to a reserved-instance size with headroom. Pilot-scale traffic is small; the top of the range is headroom, not a measurement. |
| Database | $25–$800 | Vendor list pricing at 2026-12-25 (compute-hour and storage rates). A mostly-idle pilot database sits at the bottom; an always-on instance of the modelled size accounts for most of the top figure. |
| AI inference | $0 today; $120–$1,800 if the AI advisor (Aletheia AI) is enabled | $0 because inference is not a per-institution observed cost today. If enabled, at the model-provider list prices used in the source report and an estimated deliberation volume of 2–10M tokens/yr. Inference is not the cost problem in this model. |
| Storage | Included above; under $50 | Evidence packages and records are small at pilot scale. |
| Verification compute | Approximately $0 marginal | Verification is local computation (the standalone Node and Python verifiers); included in hosting. |
| **Infrastructure subtotal** | **≈ $300–$3,200 / institution / yr** | List-price arithmetic, not observed spend. |
| Customer support | $3,000–$12,000 | **Assumption:** 2–8 hrs/month of support time at a loaded $125/hr. At pilot scale support is a person, not a system. |
| Implementation | $5,000–$20,000 one-time (amortised separately, not in the run-rate subtotal) | **Assumption:** 40–160 hrs for policy encoding, authority configuration, scenario setup, and training. The real cost driver, and the least examined input. |
| Maintenance (platform share) | $6,000–$18,000 | **Assumption:** a per-customer share of ongoing platform engineering at pilot counts (1–5 customers); it falls per customer only with volume the programme does not have. |
| Security operations | $2,000–$10,000 | **Assumption:** monitoring, patching, key management, incident readiness at a minimal viable level. Excludes the one-time programme costs of procurement-grade assurance (penetration test, SOC 2 audit) — five-to-six-figure programme costs, not per-institution lines, none of which has been spent (Observed: no such spend is recorded). |

Labour basis note (from the source report): no official
fully-loaded cost for a compliance / GRC analyst in US regional
banking was found; the closest official statistic the report cites
is the US Bureau of Labor Statistics median wage for Compliance
Officers ($80,730/yr national; $82,310 in finance & insurance;
May 2025) — a wage, not a fully-loaded cost. The $125/hr loaded
rate above is an **assumption**, not that statistic.

**Per-matter economics (Estimate, qualitative):** at pilot volumes
(tens of matters per institution per year), infrastructure per
matter is single-digit dollars and support / implementation per
matter is hundreds to thousands. Per-matter economics are
dominated entirely by human time — the customer's analysts and the
vendor's support — and neither has ever been measured (Observed:
no measurement exists).

## 3. Margin model at a stated volume (all Estimates)

Assumptions, from validation report §6.3: subscription at $40,000
(a low-middle point inside the hypothesis range in
`PRICING_HYPOTHESES.md` — a modelling choice, not a price);
per-institution run-rate at §2 midpoints (infrastructure $1,500;
support $6,000); maintenance as a fixed $60,000/yr pool and
security operations as a fixed $20,000/yr pool, shared across
customers.

| Customers (hypothetical count) | Revenue (model) | Infrastructure | Support | Maintenance pool | Security-operations pool | Gross margin (model) |
|---|---|---|---|---|---|---|
| 1 | $40,000 | $1,500 | $6,000 | $60,000 | $20,000 | −119% |
| 3 | $120,000 | $4,500 | $18,000 | $60,000 | $20,000 | +15% |
| 5 | $200,000 | $7,500 | $30,000 | $60,000 | $20,000 | +41% |
| 10 | $400,000 | $15,000 | $60,000 | $60,000 | $20,000 | +61% |

Read correctly: under these assumptions the model needs roughly
three or more paying institutions at about $40,000 before gross
margin turns positive. It does **not** say any institution will
pay $40,000, that any customer count will be reached, or that the
revenue column is a forecast. The customer counts are hypothetical
model inputs; observed customer count is zero.

## 4. Minimum sustainable contract value (Estimate)

Under §§2–3's assumptions: **approximately $35,000–$45,000 per
institution per year** at steady state — covering infrastructure,
realistic support, and a maintenance / security share at 3–5
customers — with pilots priced to cover their implementation load
separately. Below that floor, on these assumptions, each customer
is subsidised by the founder's unpaid margin. This is an
arithmetic conclusion from stated assumptions, not a market
finding, and it is the model's most useful current output: a
floor-finding exercise is what a model with zero customers can
honestly produce. It cannot rank editions or offers by revenue,
and this document does not.

## 5. Cost, margin, contract, and retention — what is not known

| Quantity | State |
|---|---|
| Cost of acquiring a customer (CAC) | **Unknown / not observed.** At this stage acquisition is founder time in discovery and evaluation conversations; no campaign has run, so no CAC estimate is stated rather than a fabricated one. The model's §3 pools do not include CAC, which makes its margins optimistic in that one stated respect. |
| Contract terms (length, payment, renewal) | **Not observed.** No contract has been offered or signed. Any term used in a future proposal is set in that proposal, under Demo's per-instance authorization. |
| Retention / churn | **Not observed.** No customer exists to retain. No retention rate is estimated; a rate invented from no cohort would be a fabricated figure, and none appears here. |
| Expansion revenue | **Not observed; not modelled.** |

## 6. Sensitivity and re-issue rule

The output most sensitive to a single input is the pilot margin,
through implementation hours (§2): roughly doubling the high-end
implementation assumption moves the pilot hypothesis range from
covering its costs to losing money at every point in it (see
`PRICING_HYPOTHESES.md` §4). The second sensitivity is support
hours per institution. Both are measurable by the first real
onboarding, which is why the onboarding build's design estimates
are this model's interim inputs and a real onboarding's measured
hours replace them on re-issue. Every re-issue logs: which input
changed, what replaced it (measurement or refreshed source), and
the date.
