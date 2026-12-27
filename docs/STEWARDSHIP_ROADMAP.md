# Stewardship Roadmap — Aletheia ProofOS Commons v22

**Status:** v22, 2026-11-29. This document is a staged pathway from
single-steward maintenance (now) toward broader independent stewardship. Each
stage lists the trigger — the condition that must be met before the stage is
real. No stage has a date, and no date here is a commitment. A stage is reached
when its trigger is met and the steward records the move; it is not reached by
the passage of time.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. Not approved for production. Stewardship stages do not
change that status; only verification evidence can do that.

## Stage 0 — Single steward (now)

**Current state.** The Santa Barbara Legal Clinic is the sole steward. It
maintains the repository, decides what is merged, keeps the verification
evidence honest, and holds the release decision. There is no vote, no board, no
committee, and no formal membership. See `docs/GOVERNANCE.md` §§1–3.

**Trigger to leave this stage:** any one of the following becomes true and is
recorded by the steward — sustained contributions from outside the Santa Barbara Legal Clinic; an
independent implementation attempt (Stage 1 of
`docs/spec/CONFORMANCE_ROADMAP.md`); or a second organization using the system
in a pilot. Until then, the project stays here, and that is fine: a small
project with one steward is a normal and honest state.

## Stage 1 — Open participation (next)

**What changes.** The proposed participation roles in `docs/GOVERNANCE.md` §4
begin to exist: technical maintainers appointed against public criteria,
institutional advisory participants, research collaborators, and independent
security reviewers. Participation is advisory or contributory, not
decision-making over the project as a whole: the steward still holds the
release decision, the status verdict, and the specification.

**Trigger.** Sustained outside contribution — for example, reviewed pull
requests from at least two people outside the Santa Barbara Legal Clinic over a sustained period,
or one research collaboration under `docs/research/RESEARCH_PROGRAM.md` — plus
a steward decision, recorded in the repository, appointing the first
participants by name and with their agreement. No one is appointed by being
named in this document.

**What does not change.** The steward, the licence (MPL-2.0), the governing
principle, and the evidence-first rule. Advisory participation does not imply
endorsement by a participant's organization, and no participant is named
without their organization's agreement.

## Stage 2 — Shared specification maintenance (later)

**What changes.** The open verification specification
(`docs/spec/OPEN_VERIFICATION_SPEC.md`) is maintained by a working group of
implementers rather than by the steward alone: the group decides specification
version changes, extension proposals, and conformance-suite updates, in the
open, with decisions recorded. The steward remains the steward of the
reference implementation; the specification gains a second home.

**Trigger.** All of: at least one independent implementation has been built
from the specification (Stage 1 of the conformance roadmap, completed); the
published conformance suite exists (Stage 2 of the conformance roadmap); and
at least two organizations other than the steward are using the specification.
A working group of one is not a working group.

**What does not change.** The reference implementation's status and
release decisions stay with the steward. The specification working group does
not decide whether v22 — or any version — is production-ready.

## Stage 3 — Multi-steward governance (later still)

**What changes.** Stewardship of the project itself is shared by more than one
organization under a written agreement recorded in the repository: shared
responsibility for maintenance, releases, the verification story, and the
status decision. The agreement states how decisions are made (for
example, consensus or a defined vote), how a steward leaves, and how disputes
are resolved.

**Trigger.** All of: the specification working group from Stage 2 is operating;
at least two organizations besides the Santa Barbara Legal Clinic are running the system in
production or in a sustained pilot (not merely evaluating it); and those
organizations have agreed, in writing, to share stewardship responsibilities
and to fund or staff their share. No organization is named here, because none
has agreed.

**What does not change.** The open-core licence, the governing principle, and
the rule that verification claims require a recorded run. A multi-steward
agreement cannot weaken those; it can only add stewards bound by them.

## Stage 4 — Independent stewardship (aspirational)

**What changes.** Stewardship passes to an independent body — for example, a
nonprofit foundation or a consortium — that exists to hold the project for the
public benefit, with the Santa Barbara Legal Clinic as one participant among others. The body would
hold the trademark and domain, if any, and the release and status
decisions, under the same evidence-first rules.

**Trigger.** All of: Stage 3 is operating stably; the project has sustained
funding independent of any single organization (see `docs/SUSTAINABILITY.md`);
and an independent body exists that is willing and able to take on
stewardship, with its own governance and funding. This stage is aspirational.
There is no such body today, no candidate is named, and no timeline is set. If
it never happens, the project continues under Stage 2 or Stage 3 stewardship —
that is a success, not a failure.

## Guards that apply at every stage

- **No stage is reached by announcement.** Each stage requires its trigger
  plus a recorded steward decision. Writing that a stage has been reached does
  not reach it.
- **No endorsement is implied.** Participation at any stage does not imply
  that a participant's organization endorses the project, and the project does
  not claim otherwise.
- **No single funder, vendor, or sponsor controls the project.** The
  independence safeguards in `docs/SUSTAINABILITY.md` §4 apply at every stage,
  including the rule that no vendor receives exclusive control of the
  specification and that paid support is not independent auditing.
- **The status follows the evidence.** A stewardship change never
  changes the development-only verdict — not approved for real use — on its own. Only verification
  evidence, recorded in `docs/VERIFICATION.md`, can do that.
- **Exit is always possible.** A steward or participant can leave at any stage.
  The written agreement for Stages 3 and 4 must state what happens to the
  repository, the specification, and the release history when one does — the
  default is that everything stays open under MPL-2.0, and no departing party
  takes the project with them.
