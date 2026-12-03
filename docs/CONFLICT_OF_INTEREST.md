# Conflict of Interest — Aletheia ProofOS Commons v22

**Status:** v22, 2026-11-29. This is a **proposed framework**, honestly labelled
as proposed. It is not established policy yet, because the situations it
governs — paid assessments, advisory roles, sponsorship — barely exist today:
no assessment has been sold, no sponsor exists, and no advisory participant has
been appointed. The framework is written now, while the project is small, so
that the rules are in place before money or influence arrives, rather than
negotiated after. It becomes established only when the steward adopts it by a
recorded decision (see `docs/GOVERNANCE.md` §5). Until then, the binding rules
are the independence safeguards in `docs/SUSTAINABILITY.md` §4.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. Not approved for production.

## 1. What counts as a conflict

A conflict of interest exists when a person's or organization's ability to give
an independent judgment about this project — or about a deployment of it — could
reasonably be affected by a financial, personal, or organizational relationship.
The test is not whether judgment was in fact affected; it is whether a
reasonable outsider could think it might have been. Examples:

- **Assessment conflicts.** Assessing a deployment you implemented, configured,
  or trained staff on; assessing a deployment run by your employer; assessing a
  deployment funded by an organization that pays you.
- **Advisory conflicts.** Advising an organization on adopting the system while
  also being paid by a vendor selling services for it; advising the steward on
  specification changes while holding a financial interest in a particular
  outcome (for example, a proprietary extension).
- **Sponsorship conflicts.** A sponsor funding the project while also being
  assessed, reviewed, or held out as an adopter; a sponsor's funding being
  conditional on a particular status verdict, feature, or verification outcome.
- **Review conflicts.** Reviewing code, evidence, or a security report in which
  you have a personal or financial stake, or reviewing your own work as if it
  were independent.

## 2. Disclosure (proposed)

**Proposed.** Anyone in an advisory, assessment, review, or sponsorship role
discloses, in writing and in the open (in the repository, or in the assessment
or review report itself):

1. Who pays them, and for what, in connection with this project or the
   deployment in question.
2. Any financial interest in a vendor, sponsor, or assessed organization.
3. Any personal relationship with a person whose work they are assessing or
   reviewing.
4. Any prior work on the system or deployment being assessed (implementation,
   configuration, training, or support).

Disclosure is made before the work starts, and updated if the facts change
during it. A disclosure that reveals a conflict does not automatically end the
work — see §3 for how conflicts are managed — but an undisclosed conflict, once
discovered, does: the work is set aside until the conflict is disclosed and a
management decision is recorded.

## 3. Management (proposed)

**Proposed.** Conflicts are managed, in order of preference:

1. **Avoidance.** The simplest management: the conflicted person does not do
   the work. An implementer does not assess their own deployment; an adviser
   to a sponsor does not review the sponsor's deployment. Avoidance is the
   default for independent assessments.
2. **Separation.** Where avoidance is not possible (for example, a small team
   in which the only qualified assessor did some implementation work), the
   conflicted work is separated: a different person performs the assessment,
   or the conflicted person's contribution is limited to factual explanation
   with no judgment about the outcome. The separation is described in the
   report.
3. **Disclosure plus independent check.** Where neither avoidance nor
   separation is possible, the conflict is disclosed prominently in the report
   and the judgment is checked by an independent party who has no conflict.
   This is the last resort, not the norm, and it is never used for the
   project's own status decision.

**Proposed.** The following are never managed by disclosure alone — they are
prohibited:

- Selling or implying a verification outcome: no payment buys a VALID result,
  a PERMIT decision, or a passing assessment.
- Describing implementation support as independent auditing.
- A sponsor, funder, or customer directing the status verdict.
- An assessor assessing a deployment they have a financial interest in without
  avoidance or separation.

## 4. Assessment independence (proposed)

**Proposed.** An assessment is independent only when the assessor:

- has no implementation, configuration, training, or support relationship with
  the deployment being assessed;
- receives no payment from the assessed organization other than the assessment
  fee, and no payment contingent on the outcome;
- has no financial interest in the project's funding or sponsorship;
- discloses all relationships under §2 in the assessment report itself.

An assessment that does not meet these conditions may still be useful — for
example, as a self-review or an implementation review — but it must be labelled
as such, never as independent.

## 5. Records (proposed)

**Proposed.** Disclosures and conflict-management decisions are recorded in the
repository (or, where personal details are involved, in the assessment report
with personal details limited to what the report needs). The record states the
conflict, the management chosen, and who decided it. A decision to proceed
despite a disclosed conflict is recorded with its reasoning, so that it can be
challenged later.

## 6. What this framework does not do

This framework does not create a compliance department, a legal opinion, or a
guarantee that no conflict will occur. It creates a rule (disclose), a default
(avoid), and a record (write it down). In a project of this size, that is the
proportionate control. If the project grows to the point where paid assessments
and sponsorships are routine, this framework should be reviewed and, if needed,
replaced by a fuller policy — by a recorded steward decision, not by drift.

## 7. The steward's structural conflict (established fact; added 2026-12-03)

Santa Barbara Legal Clinic builds the Commons, stewards it, runs the first
pilot of it, and develops a related commercial product. That concentration
is a structural conflict of the kind §1 describes, and it is named here
rather than left implicit. It is the reason the Institutional Credibility
and Public Interest Assurance Framework (adopted 2026-12-03) separates
evidence production (the Clinic) from credibility judgment (independent
reviewers working under `REVIEWER_INDEPENDENCE.md`), documents the
proprietary boundary (`PROPRIETARY_BOUNDARY.md`), and adopts a funding
firewall (`FUNDING_TRANSPARENCY.md`). No disclosure is recorded under §5
today, because the paid relationships this framework governs do not yet
exist.
