# Data Handling — Institutional Pilot Evaluator Program

**The one rule everything else follows: synthetic data
exclusively.** Every matter, name, document, and figure in a
pilot is made-up example data. No real client, customer,
employee, or matter information may be entered at any point, in
any field, including free-text fields and feedback forms.

## 1. What data exists in a pilot

- **Synthetic scenario data** — the seeded matters and the
  institution's scenario variants, in the institution's own
  pilot-instance store.
- **Evaluation records the institution produces** — evidence
  packages, manifests, receipts, ledger records, replay results,
  audit exports, verifier outputs. These are the institution's
  to keep (see the evaluator brief's "what you keep").
- **Program administration records** — the application, the
  charter, the baseline questionnaire, feedback items, meeting
  summaries, the evaluation report. These are Santa Barbara Legal Clinic business
  records about the pilot, held in the Santa Barbara Legal Clinic's application
  system — never in the public demonstration environment, never
  in synthetic datasets, and never exposed through public URLs,
  analytics, or logs.

## 2. Separation

- Each pilot institution receives a **separately provisioned
  console instance**: its own database, its own keys and key
  service, named invite-only accounts, reviewer MFA. One
  institution's data is never visible to another.
- Applicant and participant contact information lives only in
  the application record. It is never published (an institution
  is named publicly only with its written consent, and
  individuals' email addresses are never published).
- Application data is kept separate from the legal services
  intake of Santa Barbara Legal Clinic; the pilot application
  system and the Santa Barbara Legal Clinic's legal intake are different systems
  with different records.

## 3. What must never be submitted

Social Security or government identification numbers · medical
records · employee personnel files · confidential or privileged
litigation records · actual workplace investigation materials ·
personal information about third parties · passwords or
credentials · live customer records · sensitive financial
account information. The application provides **no document
upload**; if prohibited material is submitted in a text field,
the Santa Barbara Legal Clinic flags the record, does not forward the material, asks
the applicant to resubmit without it, and records the action.

## 4. Retention and withdrawal

- Retention periods are configurable and are recorded on the
  charter where the institution's agreement sets them; where the
  charter is silent, the application system's defaults apply
  (drafts purged 90 days after last save; declined/archived
  applications retained 24 months, then purged; purges are
  executed by a documented command and audit-logged).
- A participant may withdraw at any phase and request removal of
  its materials from pilot publications; the request is honoured
  and the removal recorded. Findings the participant has already
  authenticated as its own stand as written (they are the
  participant's record, not the Santa Barbara Legal Clinic's to retract).
- On any completion outcome, the institution's pilot workspace
  becomes read-only for participants and its records are
  preserved under the charter's retention terms.

## 5. Security posture — stated as it is

Transport is encrypted (HTTPS) on the Santa Barbara Legal Clinic's hosted
deployments; storage uses the managed platform encryption those
deployments provide. The program claims **no** application-level
field encryption, **no** security certification, and **no**
regulatory compliance status that has not been independently
established. Reviewer accounts use multi-factor authentication;
Santa Barbara Legal Clinic administrative access is by named individual accounts
under role-based permissions, with an append-only audit log of
status changes, exports, and contact-record reads.

## 6. Publication

An institution's evaluation is published only in the form it
chooses — named, anonymous, or unpublished — recorded in its
evaluation report. The Institutional Evaluation Register
displays only verified program information and honours
withdrawal requests; the Independent Assurance Register is a
separate register for technical reviews and follows the Reviewer
Independence Standard.
