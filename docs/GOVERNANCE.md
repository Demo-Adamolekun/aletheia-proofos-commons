# Governance — Aletheia ProofOS Commons v22

**Status:** v22, 2026-11-29. This document describes how the project is
governed today (established fact) and proposes how broader participation could
work in future (explicitly proposed, not established). Every paragraph is
labelled. Nothing here invents an endorsement, a participating body, or a
participant.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. Not approved for production.

## 1. Stewardship (established)

**Established.** The current steward of Aletheia ProofOS Commons is the Santa
Barbara Legal Clinic. That is the only established stewardship fact. The
steward maintains the repository, decides what is merged, keeps the
verification evidence honest, and holds the release decision for versions. No
other organization shares stewardship today, and no other organization is
claimed to endorse, fund, or govern the project.

## 2. Decision-making as it actually works today (established)

**Established.** Decisions are made by the steward, in the open, in the
repository. The working rules, as they operate today:

- **The one rule governs.** "Brain may improve; Proof Spine must authorize."
  Any change that lets an advisor, a client, or a shortcut authorize a release
  is wrong, no matter how convenient. See `docs/CONTRIBUTING.md`.
- **Evidence first.** A verification claim is only as good as the run behind
  it. No verification row is marked done on the basis of a plan, a placeholder,
  or another version's evidence. When a verification row changes, its status,
  evidence, and the verdict are updated in the same change, citing the evidence
  file. See `docs/VERIFICATION.md` §8 and `docs/CONTRIBUTING.md`.
- **Decisions are recorded.** Architecture decisions are recorded in
  `docs/DECISIONS.md` (ADRs). ADRs are history: supersession is annotated, not
  rewritten. Disputed design decisions are discussed where the record is (the
  pull request or the ADR), not in a side channel. See `docs/CODE_OF_CONDUCT.md`.
- **Fabricated verification is a conduct violation.** Submitting work known to
  be fabricated — including fake verification runs, invented evidence, or a
  "green" claim for a run that never happened — is unacceptable behaviour under
  the code of conduct, not just a quality issue. See `docs/CODE_OF_CONDUCT.md`.
- **Releases.** Version 22.0.0 is the current release. A release is a stable,
  citable snapshot for reviewers, not a production certification. What a
  release means, and what it does not mean, is stated in the release notes.
- **Security reports** are handled as described in `docs/SECURITY_DISCLOSURE.md`
  and `docs/SECURITY.md`.

**Established.** There is no vote, no board, no committee, and no formal
membership today. The steward decides, and the repository record shows what
was decided and why.

## 3. Maintainer responsibilities (established)

**Established.** The steward, acting as maintainer, is responsible for:

- keeping the verification story true: every claim traceable to a run, every
  gap stated plainly, the development-only verdict — not approved for real use — unchanged
  until the evidence earns a change;
- keeping the proof spine intact: the gate, the verifiers, and the evidence
  format are not weakened silently (coverage floors, the CI Trivy gate, and the
  double-build check are part of this);
- keeping synthetic data synthetic: no real client records in tests, demos,
  screenshots, or vectors;
- reviewing contributions against `docs/CONTRIBUTING.md`, including the rule
  that a change touching the authorization boundary says so in its description
  and receives the strictest review;
- keeping the public documentation written for a public reader, not as
  internal memos.

## 4. Proposed pathway to broader participation (proposed — not established)

**Proposed.** The following roles and structures are a proposal for how broader
participation could work if and when the project grows. None of them exists
today. No person or organization is named, because none has agreed to any of
them. Creating any of these roles requires a steward decision, recorded in the
repository, and the agreement of the people involved.

### 4.1 Technical maintainers (proposed)

**Proposed.** Additional maintainers with merge rights over defined areas (for
example, the verifiers, the gate, or the client), appointed by the steward
against public criteria: sustained, reviewed contributions; demonstrated
understanding of the authorization boundary; and agreement to the evidence-first
rule. Technical maintainers would not be able to change the project’s status verdict, the
release-gate semantics, or the stewardship of the project on their own — those
would remain steward decisions.

### 4.2 Institutional advisory participants (proposed)

**Proposed.** Representatives of organizations that use, or are considering
using, the system — for example legal-aid organizations or other small
institutions making consequential decisions — who advise on whether the system
fits real operational needs. Advisory participation would be exactly that:
advice. It would carry no decision rights over the codebase, the specification,
or the project’s status, and it would not imply endorsement of the project by the
participant's organization. Any advisory participant would be named only with
their organization's agreement, in the repository.

### 4.3 Research collaborators (proposed)

**Proposed.** Researchers working on the questions in
`docs/research/RESEARCH_PROGRAM.md`, under the terms stated there: synthetic
data only, questions and negative results published, no claim beyond the
evidence. Research collaboration would not carry decision rights over the
project, and a research result would not change the project's status or
verification claims on its own — it would be reviewed like any other evidence.

### 4.4 Independent security reviewers (proposed)

**Proposed.** Security reviewers with no paid or organizational relationship to
the steward, who review the code and the verification story and publish their
findings. Their independence would be protected by the rules in
`docs/CONFLICT_OF_INTEREST.md` and `docs/SUSTAINABILITY.md`: independent review
is never contingent on purchasing services, and paid support is not independent
auditing. No reviewer is named here, because none has been engaged.

### 4.5 Specification working groups (proposed)

**Proposed.** If the open verification specification
(`docs/spec/OPEN_VERIFICATION_SPEC.md`) attracts independent implementations
(Stage 1 of `docs/spec/CONFORMANCE_ROADMAP.md`), a working group of implementers
could maintain the specification: deciding version changes, extension proposals,
and conformance-suite updates. The group would operate in the open, and its
decisions would be recorded. The group does not exist today, and its formation
is a trigger for a later stewardship stage, not a current step. See
`docs/STEWARDSHIP_ROADMAP.md`.

### 4.6 Future stewardship representatives (proposed)

**Proposed.** If stewardship ever broadens beyond a single clinic (see
`docs/STEWARDSHIP_ROADMAP.md`), representatives of the additional stewards would
share the responsibilities in §3 under a written agreement recorded in the
repository. No such agreement exists, no additional steward exists, and no
timeline is set. The staged pathway in the stewardship roadmap — not this
document — defines the conditions for that step.

## 5. What does not change without a recorded decision (established)

**Established.** The following do not change by custom, implication, or the
passage of time. Each requires an explicit, recorded steward decision:

- the steward (Santa Barbara Legal Clinic);
- the development-only verdict for v22 — not approved for real use;
- the governing principle ("Brain may improve; Proof Spine must authorize.");
- the open-core licence (MPL-2.0);
- the rule that verification claims require a recorded run.

## 6. Amendments to this document (established)

**Established.** This document is maintained by the steward. Changes that
describe how things actually work today are recorded as fact. Changes that
propose something new are labelled proposed until the thing exists. A proposal
does not become established by being written here.

## 7. The Commons Governance Council (proposed — not established; added 2026-12-03)

**Proposed.** Under the Institutional Credibility and Public Interest
Assurance Framework adopted 2026-12-03, the adopted direction is a five-seat
Commons Governance Council:

| Seat | Responsibility | Status |
|---|---|---|
| Santa Barbara Legal Clinic representative | Institutional stewardship | **Proposed — not occupied** |
| Independent software engineer | Technical architecture | **Proposed — not occupied** |
| Public interest organization representative | Community needs | **Proposed — not occupied** |
| Security or cryptography specialist | Technical assurance | **Proposed — not occupied** |
| Digital rights or accessibility representative | Human rights and inclusion | **Proposed — not occupied** |

**No seat is occupied. No individual has been invited, and no one has
accepted any role.** A seat is described as occupied only when an individual
has formally accepted the responsibility, and the register of members will
be published here when that happens. When constituted, the council's
intended authority covers public specification changes, roadmap priorities,
contribution standards, release policies, conflicts of interest, and
proposed changes to licensing; meeting minutes, voting procedures,
membership terms, and conflict disclosures will be published. Until then,
those decisions rest with the steward, as §§1–2 describe. Per §6, this
section records a proposal; it does not establish the council by being
written here.
