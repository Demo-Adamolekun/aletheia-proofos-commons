# Role Separation Note — One Person, Two Roles

**Applies to:** any person serving as both **pilot evaluator**
and **independent technical reviewer** for Aletheia ProofOS.
**Status:** Program document. Takes effect for an individual when
both engagements are agreed in writing and the independence
disclosure (`INDEPENDENCE_DISCLOSURE.md`) is completed.


## The situation, stated plainly

The same person is doing two different jobs:

- **As pilot evaluator**, they are a *participant*. They run the
  pilot on synthetic data, work matters through the console, run
  the Verdict Tests, and report what the experience was like and
  whether the tests passed in their judgement.
- **As independent technical reviewer**, they are an *examiner*.
  They inspect the software within an agreed scope and reach
  technical judgements about it.

Holding both roles is a prior-involvement conflict for the review
role. It does not bar the review — but it must be disclosed (in
the independence disclosure, §4), and the two roles must be kept
visibly separate so a reader can tell which hat produced which
statement. That separation is what this note sets down.

## The separation rules

1. **Two documents, two kinds of statement.**
   - The **pilot evaluation report** records experience and
     participant verdicts: what the participant did, what the
     system did, whether each Verdict Test passed in the
     participant's judgement, and the closing recommendation. It
     is written in the participant's own words.
   - The **review findings document** records technical
     judgements: scope, version and commit examined, methodology,
     evidence, findings, limitations, and remaining risks. It is
     written and controlled by the reviewer.
   - A statement never migrates between the two. "The gate
     refused my release attempt" is a pilot observation; "the
     gate's refusal logic is correctly implemented in the version
     examined" is a review finding, and it needs review evidence
     behind it, not just the pilot experience.
2. **Each document cross-references the other role.** The pilot
   report states that its author is also the independent
   technical reviewer, with a pointer to the review. The review
   findings state that their author is also a pilot evaluator,
   with a pointer to the pilot report and to the disclosure form.
   No reader of either document can miss the dual role.
3. **Neither set of conclusions can be edited by Santa Barbara
   Legal Clinic.** The Santa Barbara Legal Clinic does not edit, soften, delay, or
   suppress a pilot verdict or a review finding. For both
   documents the Santa Barbara Legal Clinic's only routes are:
   - a **factual-correction window**: the Santa Barbara Legal Clinic may point out a
     demonstrable factual error (a wrong version number, a
     misquoted refusal message, a date). If the author agrees,
     the correction is made and **logged** — what changed, when,
     and why. If the author does not agree, the text stands as
     written and the Santa Barbara Legal Clinic may note its disagreement alongside,
     never inside, the document.
   - a **response or remediation status published next to** the
     document, clearly the Santa Barbara Legal Clinic's own words.
4. **Evidence discipline differs, and both sides respect it.**
   Pilot verdicts rest on what the participant ran and saw.
   Review findings rest on the recorded scope, version, and
   methodology — and stay at **PROPOSED** until the reviewer
   authenticates them as their own. Pilot participation alone
   never upgrades a claim to "independently reviewed."
5. **Compensation, if any, is walled off from both.** Any payment
   is for the work, never for a favourable pilot verdict or a
   favourable review conclusion — in amount, timing, or offers
   of further work. The compensation status is recorded in the
   disclosure form.

## Why this is enough — and its limit

Disclosed, cross-referenced, and separately authored, the two
roles give the project two different kinds of evidence: a real
participant's verdict, and a named external engineer's technical
findings whose independence limits are on the record. What this
arrangement cannot claim is the independence of a reviewer with
no other involvement — and no project document may describe it
that way. If a future claim needs that stronger form, it needs a
different reviewer.

## Acknowledgement placeholders

| | |
|---|---|
| Reviewer / pilot evaluator (name / signature / date) | _[TO BE COMPLETED]_ |
| For Santa Barbara Legal Clinic | _[NAME / SIGNATURE / DATE TO BE COMPLETED]_ |
