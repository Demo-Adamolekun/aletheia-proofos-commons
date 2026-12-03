# Proprietary Boundary — what is public, what is not, and why it holds

**Status:** adopted 2026-12-03 as part of the Institutional Credibility and
Public Interest Assurance Framework. This document formalizes the boundary
that the README describes in prose ("What's open, what's not"). It governs
the relationship between **Aletheia ProofOS Commons** (this repository,
MPL-2.0), the commercial **Aletheia ProofOS AgentCounselor** product, and
**ChessmanOS**, the Clinic's proprietary technology.

**The governing principle:** no proprietary component is necessary to
exercise the fundamental accountability and verification capabilities the
Commons promises. Anyone can build, run, verify, implement against the
specification, and fork the Commons without any proprietary product,
subscription, or permission from Santa Barbara Legal Clinic.

## The boundary

| Component | Governance |
|---|---|
| Proof Spine public specification | Public — permanently available under open terms |
| Evidence package format | Public — independently implementable (`docs/EVIDENCE_FORMAT.md`) |
| Core authorization engine (the release gate) | Open source — in this repository |
| Reference implementation | Open source — in this repository |
| Independent verifiers | Open source — both verifiers are in this repository |
| Conformance test suite | Open source — in this repository (`docs/spec/`, test suites) |
| Public research findings | Publicly accessible, subject to legitimate privacy and security restrictions |
| Commons AgentCounselor demonstration | Open source — the public demo runs this repository's code |
| Commercial enterprise AgentCounselor | May remain proprietary |
| Advanced commercial integrations | May remain proprietary |
| Managed hosting services | Commercial |
| ChessmanOS internal technologies | May remain proprietary |
| Proprietary invention disclosures | Privately maintained, in a dated internal register |

Programme status: the boundary as documented is **Implemented** for the
Commons side (the public components above are in this repository today). It
has not been independently audited; the open source licensing review in
[`INDEPENDENT_ASSURANCE.md`](INDEPENDENT_ASSURANCE.md) is the review that
would examine it, and it is **not yet commissioned**.

## How the boundary is maintained

- New designs for the Commons are drafted privately first and published
  selectively (the README states this model; it is unchanged by this
  document). What is published into this repository is MPL-2.0 from the
  moment it lands here, with the rights that license grants to everyone.
- Invention disclosures for the proprietary work are kept in a dated
  internal register and are not part of this repository.
- Public funding, if any is ever received for Commons work, is accounted
  under [`FUNDING_TRANSPARENCY.md`](FUNDING_TRANSPARENCY.md), so philanthropic
  support for public infrastructure is separately identifiable from
  commercial development.
- If a future change would make a proprietary component necessary for a
  Commons capability listed above, that change contradicts this document and
  the [`PUBLIC_BENEFIT_COVENANT.md`](PUBLIC_BENEFIT_COVENANT.md), and must be
  recorded as a governance decision with its reasons, in the open.

Nothing in this document claims a legal instrument exists where one does
not: the boundary is enforced today by the license, by what is and is not in
this repository, and by the Clinic's published commitments.
