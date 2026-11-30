# Sustainability — Aletheia ProofOS Commons v22

**Status:** v22, 2026-11-29. This document describes the open-commons model
that sustains the project: how it is funded, what is sold and what is not, and
the safeguards that keep independent verification independent. Every funding
source named here is either established or explicitly labelled in-progress or
proposed. Nothing here claims funding, sponsorship, or adoption that does not
exist.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. Not approved for production. Sustainability work does not
change that status.

## 1. The open-core model

Aletheia ProofOS Commons is open-core under the Mozilla Public License 2.0
(MPL-2.0). The core — the release gate, the proof records, the evidence format,
and both offline verifiers — is open source and stays open source. The licence
is stated in `LICENSE` and in the repository. No part of the core is held back
for paying customers, and no feature that affects whether a release can be
verified is paywalled.

Revenue, where it exists, comes from services around the open core, not from
the core itself. That distinction is the whole model: the thing that decides
whether a decision is verifiable must belong to everyone who relies on it, and
the thing that is sold must be help using it.

## 2. Funding sources

### 2.1 Philanthropy (proposed)

**Proposed.** Grants and donations from foundations and individuals whose
mission includes access to justice, trustworthy public-interest technology, or
institutional accountability. No philanthropic funding is established today,
and no foundation is named here. Philanthropic funding, if received, would be
reported in the repository (funder, amount, purpose) so that its influence —
or lack of it — is visible.

### 2.2 Research grants (proposed)

**Proposed.** Grants supporting the research questions in
`docs/research/RESEARCH_PROGRAM.md`. No research grant is established today.
A research grant would fund study, not product direction: it would not buy a
change to the gate semantics, the evidence format, or the project’s status.

### 2.3 Fellowships (in progress — not awarded)

**In progress.** A Mozilla Fellowship application is in progress, with a Letter
of Intent due December 17, 2026. The application is not submitted, not awarded,
and not a commitment by Mozilla. It is stated here as in-progress, not as
funding. If the fellowship is awarded, that fact — and its terms — will be
recorded here. If it is not awarded, that will be recorded too.

### 2.4 Institutional sponsorship (proposed)

**Proposed.** Sponsorship from institutions that use or support the system —
for example, a legal-aid organization funding a feature it needs. No sponsor
exists today and none is named. Sponsorship would be accepted only under the
safeguards in §4: a sponsor does not control the specification, does not
receive exclusive features, and does not influence verification outcomes.

### 2.5 Paid services around the open core (established as a model; no revenue claimed)

**Established as a model; no revenue is claimed.** The paid services are:

- **Independent assessments** — a structured review of an organization's use
  of the system, against the verification evidence. Priced as a service; see
  §4 for the independence rules that apply.
- **Implementation support** — help deploying, configuring, and operating the
  system, including key management and evidence export.
- **Training** — training for caseworkers, reviewers, administrators, and
  auditors in operating the system and verifying evidence.

Indicative pricing for planning (not a price list, and no sale has been made):
audits in the range of $7,500–$15,000, baseline checks around $2,500, adoption
support $3,000–$8,000, training around $750 per person. Planning targets
discussed internally are $30,000–$60,000 in the first year of
funded work and $75,000–$125,000 the year after; those are targets, not forecasts and not
revenue. The first step is five willingness-to-pay conversations in January —
conversations, not commitments.

## 3. What is never sold

- **Verification outcomes.** No payment buys a VALID result, a PERMIT decision,
  or a passing assessment. A verifier's verdict comes from the evidence and
  the trusted keys, and nothing else.
- **Exclusive control of the specification.** The specification
  (`docs/spec/OPEN_VERIFICATION_SPEC.md`) is public. No vendor, sponsor, or
  customer receives exclusive control over it, and no extension is kept
  private for a paying customer.
- **The core.** The gate, the proof records, the evidence format, and the
  verifiers are open source under MPL-2.0. They are not licensed separately
  for a fee.
- **Endorsement.** No payment buys a claim that the project endorses, or is
  endorsed by, any organization.

## 4. Independence safeguards (established as policy)

These safeguards are the project's policy now, while it is small, so that they
are in place before money arrives rather than negotiated after it does:

1. **Independent verification is never contingent on purchasing services.**
   Anyone can verify an evidence package with the public verifiers and a
   trusted-keys file, without buying anything, contacting the steward, or
   having an account. Verification needs no purchase, no permission, and no
   relationship with the project.
2. **No exclusive control of the spec by vendors.** A vendor that sells
   implementation support, hosting, or related services has no more control
   over the specification than any other contributor. Specification changes go
   through the open process in `docs/GOVERNANCE.md`.
3. **Paid support is not independent auditing.** Implementation support,
   training, and adoption help are services sold by the steward or a provider;
   they are not independent audits. An assessment performed by the same party
   that implemented the system is not an independent assessment, and must not
   be described as one. Independent assessment requires a party with no
   implementation or financial relationship to the deployment being assessed.
   See `docs/CONFLICT_OF_INTEREST.md`.
4. **Conflict-of-interest safeguards.** Advisory and assessment conflicts are
   disclosed and managed under the framework in `docs/CONFLICT_OF_INTEREST.md`
   (proposed framework, honestly labelled as proposed). In particular: a
   person who advises an organization on adopting the system does not assess
   that organization's deployment; a sponsor does not assess a deployment it
   funded; and any financial relationship between an assessor and the assessed
   organization is disclosed in the assessment report.
5. **Funding transparency.** Funding received — source, amount, and purpose —
   is recorded in the repository. A funder does not receive a private channel
   for directing the project; funding does not buy roadmap control.
6. **Status is not for sale.** The development-only verdict — not
   approved for real use —
   changes only when the verification evidence earns a change
   (`docs/VERIFICATION.md`), never because a customer, sponsor, or funder
   needs a different verdict.

## 5. Costs the model must cover

Honestly stated, the costs are: maintainer time (code, review, verification
evidence); hosting for the project site and demo (the landing site is static;
the demo application is not yet hosted — see `docs/DEMO_DEPLOYMENT.md`);
continuous-integration compute; and, if the project grows, independent review
and conformance work that cannot be done by the steward alone. The model in
§2 is sized to those costs, not to growth for its own sake. If the services
in §2.5 never sell, the project continues as a stewarded open-source project
at the pace the steward can sustain — it does not close, and the core does not
become proprietary.

## 6. What would change this document

A funding source moves from proposed to established only when money is
received or a signed agreement exists, and the fact is recorded here with
source, amount, and purpose. The fellowship moves from in-progress to awarded
(or not awarded) only when Mozilla decides. The indicative pricing in §2.5
becomes a price list only when a service is actually offered. Until then, this
document is a plan, not a report.
