# When Provenance Is the Record — The February 2025 California Bar Examination and the Institutions Around It

**Steward:** Santa Barbara Legal Clinic
**Status:** Case study of a public record · Aletheia ProofOS is
development-only (classification C), synthetic data exclusively, MPL-2.0
**Subject:** The administration of the February 2025 California Bar
Examination by the State Bar of California; the supervisory actions of
the Supreme Court of California; the audit of the California State
Auditor (Report 2025-051, July 2026); and the institutional role of
the National Conference of Bar Examiners (NCBE)
**Sources:** Cited in full at the end. Accessed 2026-12-26.
**Revised 2026-12-26 (draft):** Sections 4–9 — threat model,
control mapping, the four verifications, counterfactual
limitations, reproducible simulation, and measurable results —
were added following external critique. This document remains a
draft for review only.

This case study examines a documented failure of examination
administration in California in February 2025, and the institutional
record that failure produced. It is a study of institutions and
documented public events. The facts below are stated as the cited
sources support them: findings of the California State Auditor are
written as the Auditor's findings; orders of the Supreme Court of
California are written as the court's orders; allegations in
litigation are written as allegations, which the defendants dispute.

**Disclosure.** The founder of the Santa Barbara Legal Clinic has a
dispute with the State Bar of California concerning his own
examination records. This study rests exclusively on the public
record cited below and does not address that dispute.

## 1. What happened

### 1.1 The decision to build a new examination

California's bar examination historically combined a written section
developed in California with the Multistate Bar Examination (MBE),
the 200-question multiple-choice examination developed and licensed
by the NCBE. The NCBE does not permit remote administration of
examinations using its materials; it made exceptions in 2020 and
2021 because of the pandemic, and no longer does. That single vendor
policy is the hinge on which the events of 2025 turned: a state that
wished to examine remotely could not use the national
multiple-choice instrument.

Two pressures converged. In May 2023, the Blue Ribbon Commission on
the Future of the Bar Exam — established in 2020 by the Supreme Court
and the State Bar Board of Trustees — recommended that California
develop its own examination rather than relying on the NCBE. At the
same time, the State Bar's Admissions Fund, which supports
examination and admissions activity, was projected to be insolvent
by the end of 2026 notwithstanding fee increases the Board approved
in September 2023. In March 2024, the State Bar reported that it was
exploring a hybrid examination, beginning in February 2025, that
would let applicants test remotely and help it manage costs. The
State Auditor later found that the State Bar's primary motivation
for the change was financial.

In August 2024 the State Bar contracted with Kaplan Exam Services,
LLC (Kaplan) to develop multiple-choice questions for the February
2025 examination — a reported five-year, $8.25 million agreement —
and in November 2024 it contracted with ProctorU Inc., doing business
as Meazure Learning (Meazure Learning), to administer the
examination. The Board approved contract amounts of $4.1 million for
Meazure Learning to administer the February 2025 examination and
$151,500 for a November 2024 experiment. The Supreme Court, which
holds ultimate authority over admission to practice in California,
denied the State Bar's first petition to modify the examination on
September 18, 2024, directing that the changes first be considered
and approved by the Committee of Bar Examiners (CBE); the CBE
approved the changes on September 30, 2024, and the Supreme Court
approved the modified examination in October 2024. The approvals were
complete less than six months before the examination.

### 1.2 Where the questions came from

The February 2025 examination contained 200 multiple-choice
questions. According to the State Auditor's reconstruction of the
State Bar's own question-tracking records, they came from three
sources:

- **117 questions** were developed by Kaplan under its contract.
- **54 questions** were drawn from the State Bar's First-Year Law
  Students' Examination — an examination for first-year students,
  repurposed for the licensing examination.
- **29 questions** were developed by ACS Ventures, LLC (ACS
  Ventures), the State Bar's psychometric contractor, using
  generative artificial intelligence. 23 of the 29 were among the 171
  questions ultimately scored.

The path to that composition was not a plan. Kaplan's contract did
not specify the legal topics the examination was required to cover,
and its compressed schedule — six months from contract to
examination — left gaps. When a shortage of 14 questions appeared
for the November 2024 experiment, the admissions office asked ACS
Ventures to fill it, and ACS Ventures drafted the questions using
AI; 11 were carried over to the February examination. When a topic
shortage appeared in the February questions themselves in October
2024, a former program director in the admissions office emailed ACS
Ventures on October 30, 2024 asking it to produce additional
questions. ACS Ventures drafted prompts and generated the questions
using AI.

The Auditor's findings on how this occurred are the institutional
core of this study:

- The State Bar's contract with Kaplan contained AI provisions:
  human authorship requirements, and a duty to disclose the extent
  and nature of any AI use before delivery. The State Bar's contract
  with ACS Ventures — executed in December 2023 for psychometric
  services — contained no such provisions, was never amended to
  cover question development, and did not contemplate ACS Ventures
  creating examination questions at all.
- The admissions office was aware that ACS Ventures would develop
  the questions using AI. It did not communicate that to the State
  Bar's executive leadership. The decision was not escalated to the
  executive director, the CBE, or the Board of Trustees.
- The Auditor recorded that, as of the audit, no one currently at
  the State Bar could identify who made the decision to ask ACS
  Ventures to generate multiple-choice questions for the November
  experiment or the February 2025 examination.
- ACS Ventures simultaneously occupied three roles: it developed
  questions, participated in validating questions, and performed the
  post-examination psychometric analysis of question performance —
  including analysis of its own questions. The Auditor recommended
  controls requiring separation of contractor responsibilities
  across the stages of examination development.
- Content validation was thinner than the model it replaced. The
  State Bar directed a single subject-matter expert to review all
  200 questions, rather than following the NCBE's approach of
  engaging subject-matter experts in each legal subject tested.
  After the examination, ACS Ventures identified 40 of the 200
  questions (20 percent) with performance issues; the State Bar had
  planned to remove 25 questions from scoring and ultimately removed
  29, including four with potential legal-accuracy issues. 19 of the
  40 flagged questions were nonetheless scored.

The use of AI in question drafting became public on April 21, 2025,
when the State Bar disclosed it in a news release — nearly two
months after the examination. A spokesperson for the Supreme Court
stated that until that release, the court was unaware that AI had
been used to draft any of the multiple-choice questions.

### 1.3 The administration

The examination was administered on February 25 and 26, 2025, to
approximately 4,200 test takers, remotely and at test centers,
through Meazure Learning's platform. (More than 5,600 candidates had
registered; roughly 1,300 withdrew during a troubled run-up, as the
ABA Journal reported.) The Auditor found that the State Bar had
contracted with Meazure Learning without first defining its business
requirements or establishing criteria to evaluate the vendor's
performance, and despite knowing that the platform lacked a tool —
highlighting and annotation for the performance test — that the
examination required. A contract amendment to bolt on a third-party
annotation tool was executed four days before the examination.

Warnings were on record and were not resolved. A November 8–9, 2024
experiment, with about 4,000 participants, produced roughly 200
emails describing freezes, crashes, and error messages, and a letter
from 11 deans of the California Accredited Law Schools association
reporting, among other things, apparent server bandwidth problems.
Meazure Learning attributed the problems to participants'
preparedness and computer specifications; the State Bar raised
system requirements and required a January 2025 mock examination,
but, the Auditor found, did not ensure that the causes of the
November failures were addressed, and proctor problems reported in
November — proctors who misunderstood or inconsistently enforced
rules — recurred in February.

In the State Bar's post-examination survey (2,810 respondents,
approximately 66 percent of test takers), of those who answered the
technical-problems question, 57 percent reported computer freezes
and 53 percent reported computer crashes; nearly 1,200 reported
error messages during the multiple-choice section. More than
two-thirds of respondents reported that copy-and-paste did not work;
about half reported that annotation tools such as highlight and
strikethrough did not work; about 400 reported they could not open
the performance test file and library materials at all. Around 1,000
of some 2,500 respondents to the proctoring questions reported
significant problems with proctors, and some examinations started up
to 90 minutes late. 78 test takers ultimately sat a full or partial
makeup examination.

### 1.4 The remedies

Because the disruptions were pervasive, outcomes were reconstructed
after the fact, in stages, under Supreme Court supervision:

- **March 4, 2025.** The Supreme Court directed the State Bar to
  plan on administering the July 2025 examination in the traditional
  in-person format, and to work with the vendor to produce an
  expedited, detailed report on the problems applicants encountered.
- **May 2, 2025 (Admin. Order 2025-05-02, S290627).** On the State
  Bar's April 29 petition, the court set the total raw passing score
  at 534 — lower than the 560 the testing expert had recommended —
  and approved psychometric imputation of scores for missing
  multiple-choice answers. The same order recorded the court's
  position on provenance: although the State Bar's petition
  indicated the examination contained a sufficient number of reliable
  questions, "the Court remains concerned over the processes used to
  draft those questions, including the previously undisclosed use of
  artificial intelligence," and would await the results of the
  impending audits. The court ordered that the NCBE's Multistate Bar
  Examination be used for the multiple-choice portion of the July
  2025 examination. The same day, Executive Director Leah Wilson
  announced she would step down.
- **May 5, 2025.** Results were released with a pass rate of 55.9
  percent, reflecting the first adjustments.
- **May–June 2025.** The CBE changed grading policy to award the
  higher of two read scores on written responses (230 additional
  passers by the CBE's estimate; the Auditor's accounting records
  227), and the Supreme Court approved imputing performance test
  scores for unsuccessful test takers (80 additional passers at that
  stage), extended further by June orders imputing performance test
  scores for all unsuccessful February test takers. The CBE also
  recorded that scoring errors identified in the process had, to
  that date, resulted in 13 test takers who were first told they had
  not passed later learning that they had.
- **June 2025.** The Supreme Court approved expanding the Provisional
  Licensure Program (Rule 9.49, effective September 1, 2025) to
  first-time February 2025 takers who withdrew or were unsuccessful,
  alongside fee waivers for the February cohort through 2026.

The Auditor's accounting of the cumulative effect: the
psychometrician's pre-remediation estimate of the pass rate was
about 36 percent; the four scoring adjustments raised the final pass
rate to 65.3 percent — almost double the pass rate of the previous
four February examinations.

### 1.5 Cost and accountability

The change had been justified as a cost saving. The Auditor found
none. From 2022 to 2024 the State Bar spent an average of $7.7
million per year administering two examinations. The February 2025
examination alone cost $5.1 million, excluding pending legal
matters, and the remedies cost at least $4 million in lost revenue:
approximately $2 million in refunds (the State Bar offered full
refunds to applicants who withdrew before the examination),
$4.9 million in approved fee waivers (about $2 million used as of
the audit), and $1.4 million in payments withheld from Meazure
Learning. The State Bar has since raised certain fees to keep the
Admissions Fund solvent through 2028.

Oversight followed on four tracks:

- **Judicial.** The Supreme Court's orders of March 4 and May 2,
  2025 restructured the July 2025 examination and conditioned
  further reliance on the new question-development process on the
  audits' results.
- **Legislative.** The Legislature and the Governor amended state
  law to require the State Auditor to audit the February 2025
  examination, including its bidding and contracting, its
  administration, the use of AI to create questions, and its costs
  (SB 47, Umberg; Business and Professions Code § 6145(d)). The
  Auditor's Report 2025-051 issued on July 9, 2026. The State Bar
  agreed with all of the report's recommendations. Effective October
  1, 2025, the Supreme Court had already approved rule revisions
  requiring the State Bar to conduct a cost-benefit analysis before
  changes that substantially modify the method of examination
  administration.
- **Institutional.** The Board of Trustees directed an internal
  investigation in March 2025, paused it during the Auditor's work,
  and reported to the Supreme Court on August 5, 2026 that no issues
  warranted further independent investigation beyond the audit.
- **Litigation, stated as allegations.** In May 2025 the State Bar
  sued Meazure Learning, alleging, among other things, that Meazure
  Learning knowingly misrepresented its remote testing capacity to
  secure the contract and breached the contract in several ways,
  including failing to provide a platform on which test takers could
  submit responses without issue; the Auditor noted the merits were
  not evaluated and the case was ongoing as of June 2026. Test
  takers brought federal class actions against ProctorU/Meazure
  Learning, consolidated as *In re ProctorU California Bar Exam
  Litigation*, No. 4:25-cv-02095-JST (N.D. Cal.), alleging the
  platform failed to perform as represented; Meazure disputed the
  claims and moved to dismiss, and no court has found wrongdoing. A
  proposed $1.35 million settlement — principally refunding the $153
  per-examinee laptop fee — was filed for preliminary approval in
  September 2026 and was pending a January 2027 hearing as of the
  reporting cited.

### 1.6 The return to the national instrument, and NextGen

The July 2025 examination was administered in person, with the
NCBE's MBE restored as the multiple-choice component, as the Supreme
Court had ordered. California's longer trajectory then completed a
full circle. In April 2026 the CBE adopted a risk-benefit analysis
recommending adoption of the NCBE's NextGen Uniform Bar Examination
(NextGen UBE) as the lower-risk, lower-cost, more operationally
efficient option; the Board of Trustees voted unanimously to
recommend it in May 2026; and on July 15, 2026 the Supreme Court
ordered (Admin. Order 2026-07-15-01, S296951) that the NextGen UBE
replace the General Bar Examination beginning with the July 2028
administration, with the passing score set at the equivalent of the
current 1390 of 2000 scaled points, and directed the CBE to submit
by February 26, 2027 a proposal for a California-specific component
to accompany the NextGen examination from July 2029.

The NCBE's institutional position frames all of this. The NCBE
develops the instruments on which American bar admissions largely
run: the MBE, the Multistate Essay Examination, and the Multistate
Performance Test (the legacy Uniform Bar Examination), the
Multistate Professional Responsibility Examination, and now the
NextGen UBE — a single integrated, computer-based examination first
administered in ten jurisdictions in July 2026. The legacy UBE will
be administered for the last time in February 2028; from July 2028
the NCBE will offer only the NextGen UBE and the MPRE. Jurisdictions
administer the examinations, grade the written components, and set
their own passing scores; the NCBE supplies the instruments and the
scaled multiple-choice scores. Its policies — including the refusal
of remote administration that precipitated California's experiment —
are therefore system-level facts for every jurisdiction, whether or
not a jurisdiction has any say in making them. And as the companion
Arkansas case study records, when Arkansas's reported scores proved
to have been manipulated, the NCBE stated the limit of its own
position directly: "NCBE cannot independently verify the accuracy or
completeness of the data Arkansas provided." The national body
receives figures and returns scales; verification of what it is
handed is not a function it performs.

## 2. The verification gap

California's failure was not a failure of effort or of expenditure.
It was a failure of records at four specific points, each documented
by the Auditor or the court:

- **Provenance was not recorded where it could be checked.** The
  single most consequential fact about the February 2025
  multiple-choice questions — which of the 200 items were written by
  the contracted developer, which were recycled from a different
  examination, and which were generated by AI — existed in no
  authoritative record available to the examination's governors.
  The composition of the examination had to be reconstructed after
  the fact from a staff tracking spreadsheet, for the Auditor's
  Appendix A. The governing court learned of the AI use from a press
  release. A control that did exist — the AI disclosure and
  human-authorship clauses in the Kaplan contract — attached to one
  vendor and not the other, and nothing in the system verified
  compliance by either.
- **Decisions were not attributable.** The decision to have the
  psychometric vendor generate questions with AI was taken inside a
  program office, communicated by email, never escalated under any
  framework — none existed — and, by the Auditor's account, could
  not afterward be attributed to any identifiable decision-maker.
  Oversight after the fact could reconstruct what happened; it could
  not establish who decided it.
- **Vendor capability was asserted, not evidenced.** The
  administration contract was awarded without defined business
  requirements or performance criteria; a known missing capability
  was carried into the examination and patched four days before it;
  and documented failures in the November experiment were answered
  with the vendor's attribution of them to test takers, which the
  State Bar did not independently verify before the live
  administration. When the platform then failed at scale, the first
  dispute was over whose account of the failures was true — the
  vendor's session data supported the vendor's account, and there
  was no session record held outside the vendor's custody against
  which to check it.
- **Outcomes were reconstructed because performance was not
  recorded.** Thousands of test takers' sessions were interrupted in
  ways the record could not fully reconstruct, so the remedy for
  missing work was statistical: scores imputed by model for
  responses never given, a passing score lowered below the expert
  recommendation, grading policy changed after release, and a pass
  rate moved from an estimated 36 percent to 65.3 percent by
  adjustment. Each step was authorized and documented. The sequence
  nonetheless shows an institution deciding outcomes by
  reconstruction because the primary record — what each test taker
  did, under what conditions — was not itself evidence it held.

In Arkansas, the record-keeper was the risk: one custodian could
alter the record silently. In California, the record was never made
in a form that could be checked at all — provenance unrecorded,
decisions unattributable, capability unverified, performance
unrecoverable. The common structure is that every downstream actor —
the court setting the passing score, the auditor reconstructing the
examination, the NCBE scaling what it is sent — worked from figures
and assertions produced upstream, with no sealed record made at the
moment the underlying events occurred against which those figures
could be verified.

## 3. What evidence-carrying records change

Aletheia ProofOS is infrastructure for decisions that carry their
own proof: at the moment a consequential record is created, it is
sealed as signed evidence, and copies can be verified by parties
outside the custodian's control using independent tools. Applied to
an examination programme of the kind at issue here, the changes are
specific:

- **Provenance sealed before administration.** Each examination item
  enters the record at delivery with its source, its method of
  authorship (including any AI involvement), and its validation
  history, sealed as a signed record. The composition of an
  examination is then a verifiable fact available to the governing
  court and the examining body before the examination is given —
  not a reconstruction assembled for an auditor afterward, and not a
  fact a programme office can fail to escalate, because the record
  itself discloses it.
- **Contract controls made checkable.** A contractual disclosure
  duty — of the kind the Kaplan contract contained and the ACS
  Ventures contract lacked — becomes verifiable against the sealed
  provenance record rather than dependent on the vendor's
  self-report. A discrepancy between the contract's requirements and
  the sealed record is a detectable event, attributable to the party
  that delivered the item.
- **Decisions as attributable events.** Directing a vendor to
  perform work outside its contracted scope, or approving a change
  in examination methodology, is recorded as a signed event
  identifying who decided it and when. The question the Auditor
  could not answer — who decided this — has an answer in the record
  at the time the decision is made.
- **Delivery evidence held outside the vendor.** Session records —
  launches, crashes, lost time, tool failures — are sealed as they
  occur and held in copies the delivery vendor does not solely
  control. When a platform fails, attribution of the failure (to
  the platform, to a local environment, to a third-party component)
  proceeds from evidence, not from the vendor's own session data
  offered in its own defence; and the population actually affected
  is identifiable from the record rather than estimated from a
  survey.
- **Scoring changes as events, not replacements.** Imputation,
  regrading policy, and passing-score adjustment remain available as
  remedies — they are sometimes the only remedies — but each is a
  new, signed, attributable event layered on a preserved original
  record, so the distance between the recorded performance and the
  reported outcome is itself a documented, auditable quantity.

The claims are detection and attribution. Nothing in this design
prevents an institution from commissioning AI-drafted questions,
selecting an unready vendor, or adjusting scores after a failure.
It removes the conditions under which those decisions are
unrecorded, unattributable, and discoverable only by audit.

## 4. Threat model

The vulnerabilities below are stated from the Auditor's findings
and the court's orders. They are vulnerabilities of provenance,
attribution, and verification. None of the documented findings in
this record is a finding of deliberate score manipulation; the
failure classes here are different from the Arkansas case, and the
claim the two studies share is the accountability and verification
vulnerability, not the conduct.

- **Vendor self-validation.** One contractor developed questions,
  participated in validating questions, and performed the
  post-examination psychometric analysis of question performance —
  including analysis of its own questions. The party whose work
  required checking was the party positioned to check it.
- **Undisclosed tooling in content production.** Questions were
  generated using AI under a psychometric contract that did not
  contemplate question development and contained none of the
  disclosure or human-authorship provisions the developer's
  contract contained. The use was disclosed by press release nearly
  two months after the examination; the governing court learned of
  it from that release.
- **Unrecorded provenance.** Which of the 200 questions came from
  which source existed in no authoritative record available to the
  examination's governors. The composition of the examination was
  reconstructed after the fact, from a staff tracking spreadsheet,
  for an auditor's appendix.
- **Unattributable decisions.** The direction to have the
  psychometric vendor generate questions was given inside a program
  office, was not escalated to the executive director, the CBE, or
  the Board, and could not afterward be attributed to any
  identifiable decision-maker.
- **Capability asserted without evidence.** The administration
  contract was awarded without defined business requirements or
  performance criteria; documented failures in the November 2024
  experiment were answered with the vendor's attribution of them to
  test takers, which was not independently verified; and the
  session data by which the February failures would later be judged
  was held solely by the vendor whose performance it described.
- **Outcomes unrecoverable from the primary record.** Session
  performance was not recorded in a form the institution held as
  evidence, so remedies for interrupted examinations were
  statistical reconstructions — imputation, regrading policy, and
  passing-score adjustment — rather than determinations from the
  record of what each test taker did.

## 5. Control mapping

Each documented failure point in Sections 1–2 maps to a specific
component of the Aletheia ProofOS architecture:

| Documented failure point | Applicable component |
|---|---|
| Question provenance unrecorded; AI use in question generation undisclosed until after the examination | Provenance sealed at delivery (Proof Spine): each item enters the record with its source, its method of authorship including any AI involvement, and its validation history, sealed before administration and held for the governing bodies (Integrity Graph) |
| Disclosure and human-authorship duties attached to one vendor's contract, absent from the other's, and verified for neither | Contract controls made checkable: the sealed provenance record is compared against the contract's terms, and a discrepancy is a detectable, attributable event (Integrity Graph; Proof Spine) |
| Direction to perform out-of-scope work given without escalation and afterward unattributable | Governed Execution: the direction is recorded as a signed event identifying who decided it and when; where governance requires an authorization and none exists, the absence is itself visible in the record |
| One vendor developing, validating, and psychometrically analyzing its own questions | Provenance of validation (Proof Spine): validation events are signed by the party that performed them, so the record shows who validated each item — and shows it where the validator and the developer are the same party |
| Platform capability asserted; failure accounts disputed from session data the vendor solely held | Delivery evidence held outside the vendor (Integrity Graph): session records are sealed as they occur, in copies the delivery vendor does not solely control, and can be checked by third parties with the independent verifiers |
| Scores adjusted after the fact — imputation, regrading policy, passing-score setting | Event model (Proof Spine): each adjustment is a new signed, attributable event layered on the preserved original record, so the distance between recorded performance and reported outcome is a documented quantity |
| Records relied on by an audit conducted the following year | Key history: records sealed under keys that later rotate or retire continue to verify, because retired keys remain in the trusted key history with their validity periods |

## 6. The four verifications

"Verification" names four different claims, and they do not stand
or fall together. Stated precisely:

1. **That a record has not been altered since it was sealed.** This
   the evidence infrastructure establishes. Signatures and
   hash-chained records, checked by either independent verifier,
   show whether the record presented is the record that was sealed,
   without trusting its custodian.
2. **That the original record was accurate.** This sealing alone
   does not establish. A seal proves that a record is the record
   that was sealed; it does not prove the record was right.
   Accuracy at origin is a property of capture. For examination
   items, the control is capture at delivery: the item is sealed
   with its provenance — source, authorship method, validation
   history — when the vendor delivers it. If a vendor misstated
   provenance at delivery, the seal would preserve the misstatement;
   but the misstatement would then be a sealed statement,
   attributable to the delivering party and checkable against the
   contract's disclosure duties — which is the difference from the
   present record, in which no provenance statement existed to
   check. For delivered examinations, completeness of session
   capture depends on instrumentation of the delivery platform
   itself; a verifier cannot show that every event that should
   have been recorded was captured.
3. **That an action was properly authorized.** This the record
   evidences. Under Governed Execution, a consequential direction —
   commissioning work outside a vendor's contracted scope, changing
   examination methodology — is recorded with the identity and role
   of the human who authorized it, as a signed event. Whether that
   person held legitimate authority is conferred by institutional
   governance, not by the record; the record makes the question the
   Auditor could not answer — who decided this — answerable at the
   time the decision is made.
4. **That a decision was substantively fair.** This no evidence
   infrastructure establishes. Whether AI-drafted questions should
   have been used at all, what the passing score should have been,
   and whether imputation was a fair remedy are questions of policy
   and judgment for the institution and its governing court. What
   the record does is support the processes that decide fairness —
   audit, oversight, judicial review — by making the first three
   verifications available to them. In this case the Supreme Court
   and the Auditor performed that review on a reconstructed record;
   sealed records would have put the primary record in their hands.

The California failure sat principally at the second and third
verifications: provenance was never recorded in checkable form, and
the consequential decision was never recorded at all.

## 7. Counterfactual limitations

What sealed records would not have done in California, stated as
plainly as what they would have done:

**Not prevented:**

- The platform failures themselves. Freezes, crashes, missing
  annotation tools, and late starts are vendor engineering and
  readiness failures. A sealed session record does not keep a
  session from crashing; it records that it crashed.
- The decision to use AI-drafted questions. That is a policy choice
  an institution may make openly and defend on its merits. The
  record would have disclosed the choice before the examination;
  it would not have forbidden it.
- Poor question quality. Provenance is not quality. A sealed record
  of an item's origin and validation history says nothing about
  whether the item is well drafted; the 40 questions later flagged
  with performance issues raise a psychometric quality question
  that evidence infrastructure does not answer.
- The procurement and cost failures. Contracting without defined
  requirements, and spending $5.1 million on an examination
  justified as a saving, are institutional judgment failures that
  better records inform but do not make.

**Detected and attributed:**

- The provenance composition of the examination would have been a
  verifiable fact available to the CBE, the Board, and the Supreme
  Court before administration — not a reconstruction assembled for
  an auditor afterward, and not a fact the governing court learned
  from a press release.
- A discrepancy between the sealed provenance record and a
  contract's disclosure and human-authorship duties would have
  been detectable at delivery, attributable to the delivering
  party.
- The direction to generate questions outside the psychometric
  contract's scope would exist as a signed event naming its
  decision-maker — or its absence, where governance required one,
  would have been visible at the time.
- Platform failure attribution would have proceeded from sealed
  session evidence held outside the vendor: the population
  actually affected, and the failure modes they experienced,
  identifiable from the record rather than estimated from a survey
  and disputed against the vendor's own account of its own data.
- Each post-examination adjustment would stand as a signed event
  on a preserved original record, so the movement from an estimated
  36 percent pass rate to 65.3 percent is documented step by step
  against the recorded performance it adjusted.

The claims throughout remain detection and attribution. Nothing in
this section claims the February 2025 failures would have been
prevented.

## 8. Reproducible simulation and independent verification

The detection claims in Section 3 are testable by any reviewer. The
canonical instructions are maintained in the repository at
`docs/VERIFICATION_DEMO.md`; this section specifies the simulation
for the examination-record case and follows those instructions
rather than restating a divergent copy. When the consolidated
verification examples (`examples/verification/`) land, they carry
the same procedure, and the instructions there govern if any detail
differs.

**The simulation — an altered examination record.** All data is
synthetic; no real examinee record is used at any step.

1. A synthetic examinee score record — a fictional examinee, a set
   of component scores, and a total score — is created and sealed
   as a signed evidence package, standing in for the sealing of a
   graded score at the moment the grading body assigns it.
2. A copy of the package is altered after sealing: the recorded
   total score is changed in the copy, standing in for the
   alteration of a sealed record after the fact.
3. The original package is verified with the standalone Node
   verifier and then with the standalone Python verifier.
4. The altered copy is verified with both verifiers.

**What the reviewer observes.** The original verifies under both
verifiers (exit 0; `valid=true`). The altered copy fails under both
(exit 1; `valid=false`), and each verifier's output names the
claims that no longer verify — in the executed reference run:
`manifest.coverage`, `signatures`, `attestation`, `evaluations`,
and `receipts` — identifying which parts of the record diverged
from what was sealed. The two verifiers are independent
implementations, and they agree exactly.

**Status of the steps.** The verifier mechanics in steps 3–4 are
executed and recorded in `docs/VERIFICATION_DEMO.md` (run
2026-11-27), where the same one-field alteration of a sealed record
— there, a recorded decision in a licensing package — is caught
identically by both verifiers. The examination-record package
specified in steps 1–2 is published with the consolidated
verification examples; until it lands, the licensing package in the
canonical instructions is the runnable form of the identical
operation. The live form of the same check — exporting an evidence
package from a matter in the public demo and verifying the export
with the standalone verifiers — is pending completion of a demo
republication in progress at the date of this revision (the
key-history closure recorded in the project's claims register as
CR-016). It is not claimed as runnable until it has been verified
end to end.

## 9. Measurable results

Only results that exist are stated here, each with its state.

- **Verification demonstration** (executed 2026-11-27; recorded in
  `docs/VERIFICATION_DEMO.md`). Valid package: both verifiers exit
  0, `valid=true`, 14 verified claims, 0 unverified. Tampered
  package (one recorded decision changed): both verifiers exit 1,
  `valid=false`, five claim groups unverified — `manifest.coverage`,
  `signatures`, `attestation`, `evaluations`, `receipts`. These are
  the outputs a reviewer running Section 8 will observe.
- **Compliance workflow measurement** (claims register CR-039;
  state: internally tested). The Aletheia Compliance Intelligence
  workflow, measured on its evaluation split over a synthetic
  dataset of 10,000 transactions (Alder Creek Community Bank):
  detection and scan completed in 11,557 ms against a 30,000 ms
  budget, with precision 1.000 and recall 1.000 against ground
  truth. These figures were measured on the merged implementation;
  they are not live-demo measurements.

No other performance figures are claimed in this study.

## 10. Limitations

- Tamper-evident records detect and attribute discrepancies; they
  do not prevent poor decisions. Procurement judgment, vendor
  readiness, and examination design remain functions of institutional
  practice. A sealed provenance record would have disclosed the AI
  use in this case; it would not by itself have made the questions
  better.
- A verifier can confirm that a sealed record matches what was
  sealed; it cannot show that every event that should have been
  recorded was captured. Completeness of capture depends on the
  process that produces the records — including, in a delivered
  examination, on instrumentation of the delivery platform itself.
- Aletheia ProofOS does not defend against an attacker with write
  access to its own database. The protection described in this study
  is that the evidence also exists outside that database, in copies
  held and verifiable by other parties; an alteration confined to
  one copy is a detectable mismatch, not a successful substitution.
- This study addresses the February 2025 administration and the
  institutional record it produced. It expresses no view on any
  individual examination, score, application, or accommodation
  decision, and none on the merits of the litigation it describes,
  which the cited sources leave where the courts have left it.
- This study is an analysis of a public record by the project's
  steward. It is not an evaluation of Aletheia ProofOS, which
  remains development-only (classification C), has not been deployed
  in any examination or licensing process, and has no independently
  evaluated results as of the date of this study.

## 11. Sources

- California State Auditor, *The State Bar's Poor Implementation of
  Changes to the Exam Negatively Affected Test Takers*, Report
  2025-051, July 9, 2026 —
  https://www.auditor.ca.gov/wp-content/uploads/2026/07/2025-051-Report.pdf
  — the audit's findings on question development and the use of AI,
  content validation and question removals, the Meazure Learning
  contracting and the November 2024 experiment, the technical and
  proctoring failures and survey results, the scoring adjustments
  and their effect on the pass rate (36 percent to 65.3 percent),
  costs ($5.1 million; at least $4 million in lost revenue; $1.4
  million withheld), the audit's statutory basis, and its
  recommendations, with which the State Bar agreed.
- Supreme Court of California, Administrative Order 2025-05-02,
  S290627 (May 2, 2025) —
  https://supreme.courts.ca.gov/sites/default/files/supremecourt/default/documents/m05022025%28f%29.pdf
  — the raw passing score of 534, the approved imputation, the
  court's stated concern over "the processes used to draft those
  questions, including the previously undisclosed use of artificial
  intelligence," and the order that the Multistate Bar Examination
  be used for July 2025.
- Supreme Court of California, news release, "California Supreme
  Court Approves Adoption of NextGen Uniform Bar Exam" (July 15,
  2026) —
  https://supreme.courts.ca.gov/news-and-events/california-supreme-court-approves-adoption-nextgen-uniform-bar-exam
  — adoption of the NextGen UBE from July 2028 (Admin. Order
  2026-07-15-01, S296951), the passing-score equivalence of 1390 of
  2000, and the direction that the CBE propose a California-specific
  component by February 26, 2027 for July 2029.
- State Bar of California, "Supreme Court Approves Expanding
  Provisional Licensure Program" (June 2025) —
  https://www.calbar.ca.gov/Portals/0/documents/admissions/Examinations/Supreme-Court-Approves-Expanding-Provisional-Licensure-Program.pdf
  — the June 2025 remedies: performance test score imputation for
  unsuccessful February 2025 test takers, the Provisional Licensure
  Program expansion under Rule 9.49, and the catalogue of earlier
  remedies including fee waivers through 2026 and the
  higher-of-two-reads scoring revision.
- Committee of Bar Examiners, Recitals and Resolutions (May 30,
  2025) —
  https://www.calbar.ca.gov/sites/default/files/portals/0/documents/admissions/CBE/CBE-May-30-Recitals-and-Resolutions.pdf
  — the CBE's recitals on the February 2025 disruptions, the
  higher-of-two-reads policy and its estimated 230 additional
  passers, and the 13 test takers identified as having been told
  they had not passed before learning that they had.
- State Bar of California, Board of Trustees, letter to the Supreme
  Court of California, "State Bar of California Internal
  Investigation Update" (August 5, 2026) —
  https://www.calbar.ca.gov/2026.08.05_Letter-Supreme-Court.pdf
  — the Board's account of its internal investigation, its pause
  during the State Auditor's audit, and its conclusion that no
  issues warranted further independent investigation.
- Associated Press, "California Bar discloses AI was used to develop
  some questions in problem-plagued February exam" (April 24, 2025),
  as republished —
  https://www.barchart.com/story/news/32018884/california-bar-discloses-ai-was-used-to-develop-some-questions-in-problem-plagued-february-exam
  — the April 21, 2025 disclosure, the composition of the scored
  questions (100 Kaplan, 48 first-year examination, 23
  ACS Ventures/AI of 171 scored, as the State Bar then presented
  them), and the Supreme Court spokesperson's statement that the
  court had been unaware of the AI use until the release.
- ABA Journal, "California Supreme Court orders return to
  Multistate Bar Examination, lowers bar pass score" (May 6, 2025) —
  https://www.abajournal.com/web/article/california-supreme-court-orders-return-to-mbe-lowers-bar-pass-score
  — the May 2, 2025 order's context, the 55.9 percent pass rate at
  release, the reported five-year $8.25 million Kaplan agreement,
  the March 4, 2025 in-person order, the registration and withdrawal
  figures, and Executive Director Wilson's announced departure.
- Senate Committee analysis of SB 47 (Umberg), "February 2025 bar
  exam: audit" (version of April 24, 2025) — California State Senate
  committee analysis, as retrieved —
  the statutory audit mandate and the legislative record of the AI
  disclosure, including the account that ACS Ventures generated
  questions by running prompts through a commercial AI chatbot.
- National Conference of Bar Examiners, "NextGen UBE" —
  https://www.ncbex.org/nextgen-ube — the NextGen UBE's first
  administration in July 2026 and its phased rollout.
- National Conference of Bar Examiners, "FAQs About Bar Admissions:
  The Transition to the NextGen UBE," *The Bar Examiner*, Summer
  2026 —
  https://thebarexaminer.ncbex.org/article/summer-2026/faqs-about-bar-admissions-726/
  — the legacy UBE's components, its final administration in
  February 2028, and that from July 2028 the NCBE will offer only
  the NextGen UBE and the MPRE.
- National Conference of Bar Examiners, statement on Arkansas bar
  examination results, December 2026 — quoted in the companion
  Arkansas case study: "NCBE cannot independently verify the
  accuracy or completeness of the data Arkansas provided."
- Justia News, "California Bar Examinees Secure Settlement With Exam
  Software Provider" (2026) —
  https://news.justia.com/california-bar-examinees-secure-settlement-with-exam-software-provider/
  — the consolidated federal class action (*In re ProctorU
  California Bar Exam Litigation*, No. 4:25-cv-02095-JST) and the
  proposed $1.35 million settlement pending preliminary approval.
  The claims in that litigation are allegations; Meazure Learning
  disputed them, and no court has found wrongdoing.

All sources accessed 2026-12-26.
