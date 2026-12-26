# Project Brief — Aletheia ProofOS

**Steward:** Santa Barbara Legal Clinic (founder: Ademola Adamolekun)
**Repository:** Demo-Adamolekun/aletheia-proofos-commons (Mozilla Public License 2.0)
**Status:** Development-only (classification C) · Synthetic data exclusively · Not production-ready
**Evidence basis:** Phase Zero baseline, 2026-12-25. Claim classifications cited
below are from the claims register (`evidence/claims_register.json`).

## What the project is

Aletheia ProofOS is open source infrastructure for authorizing
computational and institutional actions and independently verifying the
evidence behind them. Its authorization and verification layer, the Proof
Spine, seals each governed decision — the applicable policy, the recorded
human authorization, and the ordered event sequence — into a signed
evidence package. Packages are verifiable offline by two standalone
implementations (JavaScript and Python) that share no code with the
platform's server, so verification does not require trusting the
operator.

Supporting capabilities are inspectable in the public repository: the
Integrity Graph (organizational state as typed, temporally versioned,
hash-sealed records), AOCA (deterministic contradiction detection across
that graph), PCA (six typed advisory roles whose structured rationale,
provenance, and dissent are recorded; advisory only — a recommendation
never creates authority), Governed Execution (an action is dispatched
only after recorded second-person authorization), and the Resolution Book
(interventions and their recorded outcomes).

## The problem it addresses

Small organizations make consequential decisions with computational
assistance but lack portable, independently verifiable evidence of the
human authority, applicable policy, decision sequence, and authorization
conditions governing those decisions. The initial use case is regulated
approval workflows — compliance and operational-risk functions in
regional financial institutions — selected because the consequences of
failure are concrete, the workflow is measurable end to end, and
evaluators are accessible through the pilot evaluator programme. The same
spine serves the adjacent cases (policy exception management, public
sector decision accountability, legal and administrative authorization,
AI agent execution governance); they are not separate products.

## Current state, as classified

The Phase Zero baseline classified 56 material claims across the
repository, documentation site, public demonstration, and institutional
website. The counts below are the baseline's as updated by its delta
note of 2026-12-26 (one claim re-stated after the Section 10 workflow
merged):

| State | Count |
|---|---|
| Deployed | 16 |
| Internally tested | 16 |
| Implemented | 6 |
| Designed | 6 |
| Proposed | 4 |
| Unsupported | 2 |
| Contradicted (live-surface claims under correction) | 6 |
| Externally reproduced | 0 |
| Independently evaluated | 0 |
| Institutionally adopted | 0 |
| Commercially validated | 0 |

The empty external states are the project's most important current fact.
No independent technical review has been authenticated
(`docs/INDEPENDENT_ASSURANCE.md`); no institution has adopted the
platform; observed willingness to pay is none. One pilot evaluation is
in formation under the Institutional Pilot Evaluator Program; it has not
begun, and no findings exist.

## Fellowship context

The project's steward submitted a letter of intent to the Mozilla
Foundation Fellowship on 2026-11-28. The fellowship's published focus
areas include shared security and audit infrastructure for small
organizations, which is this project's stated problem. No decision has
been communicated, and nothing in this document set states or implies
Mozilla endorsement, funding, or selection. These documents are public
project documentation; they are not application material and do not
supplement any submission.

## Where to verify any of this

- Claims and their evidence: `docs/CLAIMS_REGISTER.md`,
  `evidence/claims_register.json`
- Known limitations: `docs/LIMITATIONS.md`, `docs/KNOWN_LIMITATIONS.md`
- Independent assurance register: `docs/INDEPENDENT_ASSURANCE.md`
- Evaluator programme: `docs/pilot/`
- The concise narrative form of this brief: `CASE_STUDY.md` in this
  directory
