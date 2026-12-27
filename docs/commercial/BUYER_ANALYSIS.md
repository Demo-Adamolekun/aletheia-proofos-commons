# Buyer Analysis — Aletheia ProofOS

**Status: INTERNAL programme document — hypothesis, not a market finding.**
Part of the internal commercial document set (EX-9 / CA-1). Not
published as a price, an offer, or a commercial claim, and no part
of it may be copied to a public surface as a commercial fact.

**Figure labelling:** **Estimate** / **Observed** / **Hypothesis**,
as defined in `IDEAL_CUSTOMER.md`. Observed commercial data is
currently: **none** — no institution has been quoted a price,
offered a contract, or asked the willingness-to-pay questions in
the discovery instrument.

**Date of this version:** 2026-12-27. **Inputs:** Master Directive
(2026-12-24) §3; independent validation report (2026-12-24)
§§1.2–1.4, 6; commercial-architecture staging (2026-12-24).

---

## 1. Roles in the hypothesised purchase

| Role | Hypothesised holder | Basis and label |
|---|---|---|
| Economic buyer | Chief Compliance Officer (CCO) | Master Directive §3 hypothesis. Plausible because the CCO owns control failures, examination responses, and remediation evidence — the pains closest to the product. **Unvalidated by any conversation on record.** |
| Secondary buyers / executive sponsors | Chief Risk Officer; Director of Internal Audit; General Counsel | Master Directive §3. The validation report notes, as inference, that General Counsel may be the stronger sponsor for the verification half (records that survive scrutiny are a legal asset) and the Chief Risk Officer for the control half. Inference, untested. |
| Primary users | Compliance analysts; internal auditors; risk investigators; authorized institutional decision makers | Master Directive §3. The console's surfaces are analyst-shaped (matters, findings, evidence, approvals) — observed in the product. Whether analysts find them usable is unknown: no usability evidence exists. |
| Procurement authority | Vendor management / IT procurement, with information-security review | Inference from the segment's ordinary practice. See §4: this is currently the binding constraint, not the buyer. |

No named institution, and no person at any institution, is recorded
in any of these roles. This table describes roles to look for in
discovery, not contacts that exist.

## 2. The buyer's problem, as hypothesised

Institutions in the segment struggle to reconcile written policies
with actual operational behaviour, investigate recurring control
failures, document corrective decisions, and demonstrate
remediation effectiveness (Master Directive §3). The hypothesised
commercial promise is correspondingly narrow: help compliance
teams detect recurring control failures, evaluate corrective
actions, and produce independently verifiable evidence of
remediation.

Urgency assessment (validation report §1.2, inference throughout):
the problems are real but, on present evidence,
important-and-chronic rather than urgent-and-budgeted. Urgency
plausibly appears only after an incident, a regulator's finding, or
in examination preparation. A sales motion built on cost savings
would be built on numbers that do not exist; the hypothesised
motion is examination-readiness, audit-response, and governance.

## 3. Budget

**Observed: none.** No budget figure, budget cycle, or funding
source at any institution has been observed, quoted, or discussed
on record. Any statement about what a CCO could pay is a hypothesis
to be tested by the questions in `CUSTOMER_DISCOVERY.md`, using
only the ranges in `PRICING_HYPOTHESES.md` — themselves hypotheses,
not prices.

## 4. Procurement reality

The validation report's finding stands and is carried here without
softening: at a regulated institution, procurement — vendor
management with information-security review — is where this
product currently stops by default, regardless of buyer enthusiasm.
The recorded reasons are the platform's development-only
classification (classification C), the absence of a penetration
test, the absence of SOC 2, and the absence of a production
deployment. `PROCUREMENT_READINESS.md` lists the gaps in checklist
form. The realistic hypothesised entry is therefore not a
production sale but a defined synthetic-data evaluation that never
touches production systems or real data — the instrument the pilot
programme already specifies.

## 5. Alternatives the buyer already has (categories to test)

Listed as categories for discovery to test, not as verified claims
about any named vendor's capabilities (the sourced comparison set
is a separate research item, EX-4):

- **Do nothing / manual procedures.** Spreadsheets, shared drives,
  and procedural dual-approval. Zero licence cost; the
  reconstruction and enforcement gaps remain. Hypothesised to be
  the most common actual alternative.
- **Extend an incumbent governance, risk and compliance platform**
  the institution already licenses. Hypothesised advantage:
  already procured. Hypothesised gap to test: whether it makes
  authorization a system property and produces records verifiable
  by a standalone tool without the vendor.
- **Internal build.** Hypothesised to be considered for the
  evidence problem in isolation; carries the institution's own
  maintenance and assurance burden.
- **Consulting / remediation services.** Bought after findings;
  produces reports, not a running control system.

## 6. Switching costs (hypothesised)

- Policy encoding: translating the institution's written policies
  into the platform's policy shapes is services work until tooling
  exists; the validation report identifies implementation effort
  as the unit-economics model's weakest assumption (see
  `UNIT_ECONOMICS.md`).
- Workflow change for analysts and approvers, and training.
- Procurement and security-review effort itself, which at this
  segment is substantial relative to a first contract's size.
- Exit cost is designed to be low, and the design is part of the
  offer's substance: evidence packages verify offline with the
  open standalone verifiers after any engagement ends, and no
  verification path depends on a continuing subscription. That is
  an observed property of the Commons verifiers, stated here as a
  design fact, not as a customer's experienced outcome.

## 7. Objections expected, with the honest answer to each

| Objection (hypothesised) | Honest answer on the current record |
|---|---|
| "You are development-stage, with no production deployment." | True. Classification C, synthetic data only. The proposed first step is a synthetic-data evaluation, not a production deployment. |
| "No independent evaluation has been completed." | True on the assurance register's terms: a review is recorded only at its authenticated state. Any evaluation is therefore proposed as the first step, with the institution controlling its findings. |
| "No other institution uses this." | True. No customer, pilot customer, or adopter is recorded. |
| "Your procurement file is incomplete." | True; see `PROCUREMENT_READINESS.md` for the itemised gaps. |
| "Why not extend what we already license?" | A genuine question discovery must ask, not argue past. The testable difference is fail-closed authorization as a system property and records verifiable without the vendor. |
| "What does it save us?" | Unknown. No savings figure is offered; `ROI_MODEL.md` is an illustrative-estimate model with editable assumptions, and no guaranteed or implied savings are claimed anywhere in this set. |

## 8. What would change this document

Recorded discovery evidence (see `CUSTOMER_DISCOVERY.md`): which
role actually controls budget, which alternative the institution
would otherwise choose, and which objection actually stops the
conversation. Until then this analysis is a structured hypothesis
about a buyer who has not yet been met.
