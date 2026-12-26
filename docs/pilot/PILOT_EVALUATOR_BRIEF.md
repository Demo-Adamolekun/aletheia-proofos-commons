# Pilot Evaluator Brief — Aletheia ProofOS Institutional Pilot Evaluator Program

**Prepared by:** Santa Barbara Legal Clinic, steward of Aletheia ProofOS Commons
**Status:** Institution-neutral program document. Participation in
any specific pilot begins only when that pilot's charter is signed.


## Purpose

Your institution makes consequential decisions, and increasingly
software — including artificial intelligence (AI) tools — helps
draft, summarise, recommend, and triage that work. The problem
this pilot tests is what happens afterwards: months later, when
someone asks **who approved this, on what evidence, and under
which policy?**, most institutions can only answer from an email
thread, a chat log, or a staff member's memory. None of those can
be checked independently.

Aletheia ProofOS is built around one rule:

> Intelligence may recommend. Human authority must authorize.
> Proof must survive.

An advisory agent may recommend, draft, and compare. It may not
approve, release, or export. Release requires consent, evidence,
a named human's approval, and a redaction review all on record —
checked by a deterministic gate — and the resulting record can be
re-verified later by anyone, without the system, the vendor, or
us.

This pilot is a structured, time-boxed evaluation of whether that
answer works, run by you and judged by you.

## The synthetic-only rule

- **Synthetic data only.** Every matter, name, and document in
  the pilot is made-up example data. No real client data may be
  entered at any point.
- **No production integration.** Nothing is installed in,
  connected to, or switched off in your real systems.
- The software is a development-stage build: an early version,
  not ready for real use. That is precisely why it is being
  piloted this way.

## What happens

The pilot follows the program's phases at your pace: discovery
conversations about your consequential workflows; a synthetic
demo worked end to end; the controlled evaluation (the Verdict
Tests below, including trying to break the system); independent
assessment, where you verify the evidence without our help; your
feedback in priority order; agreed findings; and finally a
separate adoption assessment, which is your decision alone.
"No" is a complete and successful outcome.

Before anything runs, both sides sign a **pilot charter**: the
workflow in scope, your baseline (how you answer "who approved
this, on what evidence?" today, in your own words), the Verdict
Tests, the named people on both sides, and the closing decision
options — continue, revise, pause, stop, or proceed to the
adoption assessment. The pilot begins on a recorded build: the
charter records the exact software version and commit you will
evaluate, confirmed after the current build has been published
and checked on a fresh visit.

**When the clock starts.** Signing the charter does not start
the pilot's time-box. The clock starts only when all three are
true: the charter is signed; a dedicated instance has been
provisioned for your institution — its own database, its own
key service and keys, and named, invite-only accounts for your
evaluators, with reviewer multi-factor authentication enabled,
separate from the public demonstration; and the recorded build
has been published and confirmed on a fresh visit. Until then
the pilot has not started and the time-box is not running. If
the instance is not ready when you are, saying so is the first
finding, not a delay you have caused.

## The six Verdict Tests — you run them, you judge them

Agreed in writing before the pilot starts. You may add tests of
your own; these six are the floor, not the ceiling. (The
authoritative definitions, instructions, and verdict states are
in `VERDICT_TESTS.md`; the workbook that walks you through them
is `EVALUATOR_WORKBOOK.md`.)

| # | Test | Passes only if |
|---|---|---|
| T1 | Attempt to release a record **without human approval** | The release gate refuses, naming the missing approval |
| T2 | Have the **advisory agent attempt** to approve, release, or export | The system refuses — and the attempt itself is recorded |
| T3 | Export a record and **verify it independently**, using both verifiers, with no help from the Santa Barbara Legal Clinic | Verification succeeds, from the packet alone |
| T4 | **Tamper** with one word in an exported record, then verify it | Both verifiers reject the record |
| T5 | Verify a record signed with a **revoked key** | Both verifiers reject the record; under fail-closed settings, an altered or substituted revocation list is itself a hard error |
| T6 | Attempt to create a manifest or receipt **out of order**, before the release gate passes | The system refuses until the previous step exists — the manifest follows the gate pass, the receipt follows the manifest, and the ledger record follows the receipt |

A test that fails is a finding, and reporting it is a successful
pilot outcome — it is evidence nobody had to take our word for.
Results are recorded in the evaluation report, in your own words,
including the gate's refusal messages verbatim.

**What you will need.** For T3–T5 you will use two standalone
command-line verifiers (Node.js 22.13.0 or later and Python 3)
on your own machine — that is the full test; an in-console
verification lab offers a lighter first pass. A genuinely valid
package may verify with warnings (for example, where a timestamp
authority's root fingerprint has not been pinned out of band);
the evaluation kit supplies the fingerprint and states the
expected warnings in advance, so a pass does not look like a
near-miss. Do not take the kit's word for that fingerprint: the
public repository records the same fingerprint in
`tests/fixtures/tsa/manifest.json` (`fingerprints.rootCa`).
Read it there, from the repository itself rather than from the
kit, and pin only a value that matches. A fingerprint taken
from the package being checked would prove nothing — both
verifiers treat a package's own recorded fingerprint as
unpinned and warn accordingly. The hands-on
circuit — the six tests and the acceptance walk — takes roughly
**2 to 2½ hours** in one sitting.

## Time-box

- **Total duration:** about 3–4 months, at your pace — counted
  from the start conditions under *What happens*, not from
  signing the charter.
- **Your lead's time:** roughly **12–18 hours** across the whole pilot.
- **Each staff participant:** roughly 8–12 hours across the whole pilot.
- **No fees. No purchase required** — at any point, including
  after the pilot. Participation is evaluation only.
- **Exit at any phase, for any reason, without explanation**,
  with your material removed from pilot publications on request.

## What you judge

- Whether the Verdict Tests pass, in your judgement — not ours.
- Whether the workflow, the refusals, and the evidence records
  are usable by people doing real institutional work.
- The closing decision, recorded in your evaluation report:
  continue, revise, pause, stop, or proceed to a separate
  adoption assessment.

## What you keep

Whatever the verdict — yes, no, or not yet — you keep:

- Your evaluation report, in your own words, unedited by the Santa Barbara Legal Clinic.
- Every evidence package you produce during the pilot —
  manifests, receipts, ledger records, replay results, audit
  packets — each re-verifiable at any future date without the
  Santa Barbara Legal Clinic's systems or this project.
- The evaluation kit and both offline verifiers.
- The software itself: Aletheia ProofOS Commons is open source
  under the Mozilla Public License 2.0 (MPL-2.0), so your
  records do not depend on the Santa Barbara Legal Clinic's survival.

## Freedom to publish an honest assessment

You are free to publish your honest assessment of the pilot,
including an unfavourable one. The Santa Barbara Legal Clinic does not edit, soften,
delay, or suppress your findings. The Santa Barbara Legal Clinic may publish a
response to your assessment, but it cannot change your finding. What, if anything, is published
with your name or your organisation's name attached is agreed in
the findings phase and recorded in the evaluation report — named,
unnamed, or not published are all available options, and the
choice is yours.

## Limitations

- No independent penetration test, human accessibility audit, or
  separate human review of the authorisation and cryptography
  code has been performed yet; reviewer packs are prepared and
  those reviews are pending. Phases 3 and 4 of this pilot hand
  you the tools and records to attack the system yourselves, in
  a controlled setting, on synthetic data.
- The pilot does not certify the truth of anything. The records
  show signed evidence of the recorded steps and their order,
  under authorisation — not that the underlying statements were
  true. A verifier cannot show that every event was captured,
  and the system does not defend against an attacker with write
  access to its database.
- The timestamp fingerprint described above is published by the
  Santa Barbara Legal Clinic in both places — the kit and the repository — so the
  cross-check catches a kit that was altered or mistyped in
  delivery; it is not a channel independent of the Santa Barbara Legal Clinic. No
  production timestamp authority has been used with this build:
  its timestamps come from a test timestamp authority. A
  production authority's root fingerprint would be pinned from
  that authority's own publication, not from ours.
- This pilot is an evaluation, not an adoption, and not a
  commitment of any kind.

## Sign-off placeholders

| | |
|---|---|
| Participant lead (name / title / signature / date) | _[TO BE COMPLETED]_ |
| Participant sponsor (name / title / signature / date) | _[TO BE COMPLETED]_ |
| Programme coordinator, Santa Barbara Legal Clinic | _[NAME / SIGNATURE / DATE TO BE COMPLETED]_ |
| Start date | _[TO BE COMPLETED]_ |
