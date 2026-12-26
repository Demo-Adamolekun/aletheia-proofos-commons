# Impact Model — Aletheia ProofOS

**Purpose:** state the causal chain by which this project is intended to
produce public benefit, and mark — link by link — what has been observed,
what has only been demonstrated internally, and what remains prospective.
**Evidence basis:** Phase Zero baseline, 2026-12-25.

## The chain

### 1. Inputs (exist)

- An open source implementation (MPL-2.0) of an authorization and
  verification layer, maintained by the Santa Barbara Legal Clinic.
- Two standalone verifiers, a public specification registry (68 RFCs),
  and published evaluation materials (the Institutional Pilot Evaluator
  Program, including six Verdict Tests with defined pass conditions).
- Synthetic datasets and scenario corpora for development and
  evaluation. No production or personal data is used at this stage.

### 2. Activities (underway)

- Building and hardening the platform against the published acceptance
  criteria, with every material public claim classified in a maintained
  claims register.
- Offering structured, no-fee pilot evaluations to institutions, under
  which the evaluator controls its findings and may publish unfavourable
  conclusions.
- Publishing verification instructions and sample evidence packages so
  that any third party can reproduce the verification behaviour without
  assistance.

### 3. Outputs (internally demonstrated)

- Evidence packages that verify offline under both standalone verifiers
  (internally tested; claims register CR-015).
- A fail-closed release gate whose authorization properties hold under
  the platform's internal adversarial test set (CR-008…CR-011).
- A guided demonstration whose built segments run genuine system
  behaviour on synthetic matters (CR-040, CR-041).

### 4. Outcomes (not yet observed)

The short-term outcomes the model predicts, none of which has been
measured with an external institution:

- An evaluator, unassisted, can verify an evidence package and correctly
  state what it establishes and what it does not.
- An institution can reconstruct a governed decision — authorizer,
  policy, sequence — materially faster from a sealed package than from
  its ordinary records.
- Unauthorized execution attempts are detected and refused at a rate the
  institution can observe, rather than discovered after the fact, if at
  all.

Each outcome has a defined instrument (`MEASUREMENT_PLAN.md`). The first
measurement event is the first completed pilot evaluation.

### 5. Public benefit (intended, not established)

If the outcomes are observed, the benefit is distributional: the ability
to prove how a consequential decision was authorized stops being a
capability only large institutions can buy. Affected individuals gain a
checkable record; small organizations gain a defensible one; oversight
gains evidence rather than summaries.

## Where the model can fail

- **Verification may not transfer.** Internal tests show the verifiers
  work; they do not show that an unfamiliar evaluator succeeds
  unassisted. The usability studies designed for this question have not
  been run.
- **The evidence may not be complete.** A verifier establishes that
  recorded steps occurred in the recorded order under authorization. It
  cannot show that every event was captured, and the platform does not
  defend against an attacker with write access to its database. Both
  limits are stated in the product documentation and bound what any
  outcome claim may say.
- **Institutions may not adopt.** No institution has adopted the
  platform, no pilot has completed, and observed willingness to pay is
  none. The model's later links depend on adoption the project has not
  yet earned.
- **The live demonstration currently undercuts the model.** The
  documented verification path does not complete on a fresh live export
  (Defect 2; CR-016). Until that closes live and is re-verified, the
  strongest output claim is demonstrated on internal surfaces, not on
  the public one.

## Review discipline

This model is reviewed whenever a claims-register state changes in the
external columns (externally reproduced, independently evaluated,
institutionally adopted, commercially validated). As of this writing all
four are empty, and this document will be revised — not quietly edited —
when the first of them is populated, with the evidence cited.
