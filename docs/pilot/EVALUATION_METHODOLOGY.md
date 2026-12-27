# Evaluation Methodology — Aletheia ProofOS Institutional Pilot Evaluator Program

**Purpose.** This document defines, **before any results are
collected**, how a pilot evaluation is conducted and how its
measures are defined. A measure that is not defined here (or in
the pilot's charter, by reference to this document) does not
enter a pilot report.


## 1. The instruments inside a pilot

A pilot evaluation uses, in order:

1. **The acceptance walk** — the evaluator works a synthetic
   matter end to end (consent, document, claim, evidence,
   contradiction, draft, recommendation, gate, export), following
   `EVALUATOR_WORKBOOK.md`.
2. **The six Verdict Tests** (`VERDICT_TESTS.md`) — the minimum
   framework. Each test's record distinguishes the **automated
   execution result** (what the system did) from the **evaluator's
   verdict** (the evaluator's judgment, in one of the seven
   verdict states). No test defaults to Passed.
3. **Independent evidence assessment** — the evaluator reproduces
   verification of retained evidence without assistance from the Santa Barbara Legal Clinic,
   using the offline verifiers.
4. **Institutional feedback** (`INSTITUTIONAL_FEEDBACK_FORM.md`)
   and the **evaluation report** (`EVALUATION_REPORT_TEMPLATE.md`),
   written and controlled by the institution.

## 2. Measures — defined before collection

The program's research questions ask whether participants can:
identify who possessed decision authority · reconstruct the
sequence of a decision · identify missing evidence · understand
why an action was refused · detect conflicting information ·
distinguish advice from authorization · determine which policy
governed an action · reproduce a decision record independently ·
complete an institutional review with less effort.

**Observed measures** (recorded from the session, not from
opinion): time to reconstruct a decision · time to identify the
responsible approver · evidence retrieval time · task completion
rate · authorization errors · missing-evidence detection ·
number of clarification requests · administrative effort
(steps and time, as observed).

**Reported measures** (the participant's own assessment, labelled
as reported wherever displayed): reviewer comprehension ·
participant-reported confidence · perceived usefulness ·
willingness to evaluate further.

**Separation rule (binding).** Observed performance and
participant opinion are recorded and reported in separate,
labelled sections and are never blended into a composite.
Sample sizes, missing observations, limitations, and potential
sources of bias are recorded with every result set.

## 3. What a pilot can and cannot establish

- A single pilot establishes what **that institution observed**,
  on synthetic scenarios, on the recorded build. Its report says
  exactly that.
- A pilot does **not** establish comparative claims ("less
  effort," "fewer errors than our current process"). Those
  require the program's controlled comparative evaluation
  (equivalent matters worked in a conventional workflow and in
  Aletheia, under a pre-registered protocol). Until that
  instrument runs, pilot reports record effort and errors **as
  observed**, never as reduced.
- Findings from the founding cohort — three institutions — are
  **never presented as statistically representative of an
  industry**. Reports state the sector, the scenario, and the
  sample, and stop there.
- The methodology creates no psychological scores, personality
  profiles, or employee surveillance measures, and no claim of
  organizational improvement is made from pilot data alone.

## 4. Evidence discipline

- The software version and git commit under evaluation are
  recorded on the charter before work begins; findings apply to
  that version.
- Actual refusal messages and verifier outputs are preserved
  verbatim in the evaluation record.
- A test that could not be run is recorded in its true verdict
  state (Blocked / Not Observed), with the reason — never
  silently dropped and never rounded up.
- Known limitations at evaluation time (including any open defect
  affecting a test's live form) are stated in the report's
  limitations section, in the same document as the results.

## 5. Relationship to the program's other instruments

Three instruments exist and are never cited as one another: the
**system benchmark** (does the system decide correctly against
known ground truth — the system's record, not a pilot output);
the **evaluator environment / claim validation matrix** (can an
external evaluator confirm or contradict the product's claims);
and the **comparative evaluation** (do human participants make
fewer material errors, faster, than in a competent conventional
workflow). A pilot report cites its own instrument only.
