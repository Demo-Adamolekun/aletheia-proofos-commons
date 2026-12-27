# Examination Integrity — Open Dataset

**Steward:** the Santa Barbara Legal Clinic
**Cite as:** Santa Barbara Legal Clinic, *Examination Integrity —
Open Dataset*, Aletheia ProofOS Commons, 2026-12-27.
`docs/public-interest/dataset/`.

## What this dataset is

A structured, machine-readable record of the documented events in
two published case studies of examination record integrity:

- `examination-integrity-events.csv` — 44 events in comma-separated
  form.
- `examination-integrity-events.json` — the same 44 events, with the
  same fields and values, in JSON form.

The dataset contains 13 events from Arkansas and 31 events from
California. Each event is one row, with these fields:

| Field | Meaning |
| --- | --- |
| `event_id` | Stable identifier: `AR-001`–`AR-013` for Arkansas, `CA-001`–`CA-031` for California. |
| `jurisdiction` | `Arkansas` or `California`. |
| `exam_or_administration` | The examination or administration the event concerns. |
| `date` | The date as the underlying record gives it: a full ISO date where the record gives one, a month or year where it gives only that, and an ISO interval (for example `2020-07/2025-07`) where the record describes a period. |
| `date_precision` | `day`, `month`, `year`, or `approximate` — how precise the `date` value is. |
| `event_type` | The kind of event: for example `score-change`, `order`, `administration`, `finding`, `litigation`, or `disclosure`. |
| `description` | What the record shows, in plain language, faithful to the case study from which the event was extracted. Findings are written as the finding body's findings, orders as the court's orders, and charges and litigation claims as charges and allegations. |
| `source_citation` | The primary source the case study cites for that event. |
| `source_reference` | The document identifier, docket, or report number for that source, as cited. |
| `certainty` | `documented`, or `stated-as-uncertain-in-source` — see Method. |

## Provenance

This dataset was built from the two published case studies and the
primary sources they cite, and from nothing else:

- Santa Barbara Legal Clinic, *When the Record Keeper Is the Risk —
  The Arkansas Bar Examination Score-Tampering Case, 2020–2025*,
  Aletheia ProofOS Commons, 2026-12-26.
  [`docs/public-interest/ARKANSAS_CASE_STUDY.md`](../ARKANSAS_CASE_STUDY.md)
- Santa Barbara Legal Clinic, *When Provenance Is the Record — The
  February 2025 California Bar Examination and the Institutions
  Around It*, Aletheia ProofOS Commons, 2026-12-26.
  [`docs/public-interest/CALIFORNIA_NCBE_CASE_STUDY.md`](../CALIFORNIA_NCBE_CASE_STUDY.md)

No event was added from any other source. Every row carries the
citation of the primary source the relevant case study cites for
that event, so a reader can trace each row back through the study
to the underlying document, order, report, or docket.

## Method

- Rows were extracted from the chronology and the body of each case
  study. There is one row per documented event. Where a single
  chronology entry in a study records two distinct events — for
  example, the December 15, 2026 increase of a criminal charge and
  the setting of a hearing in *Butler v. Baker* on the same date —
  the events appear as separate rows.
- Dates are as precise as the underlying record, and no more
  precise. A study that gives a month yields a month-precision row;
  a study that gives a period yields an interval.
- The `certainty` field records what the sources themselves say
  about certainty. `documented` means the case study states the
  event on the cited source without qualification. 
  `stated-as-uncertain-in-source` means the study, or its source
  notes, records the event as tentative, scheduled, or subject to a
  discrepancy in the sources. Six rows carry that marking:
  - `AR-011` — a hearing the district court set as *tentative*.
  - `AR-012` and `AR-013` — future effect and provision dates
    recorded in the Arkansas study as scheduled.
  - `CA-008` — the Supreme Court of California's October 2024
    approval, which the sources date to October 21 and to
    October 22, 2024 in different places; the study gives only
    October 2024.
  - `CA-030` — a proposed settlement recorded as pending a
    January 2027 hearing, for which the retrieved sources reported
    three different hearing dates; no specific date is given here.
  - `CA-031` — a proposal deadline directed for a future date,
    recorded in the California study as scheduled.
- One further discrepancy is preserved inside a description rather
  than resolved: at `CA-021`, the Committee of Bar Examiners
  estimated 230 additional passers from the higher-of-two-reads
  policy and the California State Auditor's accounting records 227.
  Both figures are given, each attributed to its source.

## Limitations

- This dataset is a derivative of the two case studies named above.
  It is not an independent investigation, and it adds no event,
  date, or figure that those studies do not document.
- It covers only what those studies document. An event's absence
  from this dataset means only that the studies do not record it;
  it is not evidence that the event did not occur.
- Dates are as precise as the underlying record. Month-, year-, and
  interval-dated rows should not be read as day-precise.
- Events recorded as scheduled or tentative are recorded as the
  studies record them, as of the studies' date of 2026-12-26. This
  dataset does not update them.
- The Arkansas per curiam order is relied on as the Arkansas case
  study relies on it: as reported and quoted in the sources that
  study cites.
