# Procurement Readiness — Aletheia ProofOS

**Status: INTERNAL programme document — a readiness checklist that
records gaps as gaps.** Part of the internal commercial document
set (EX-9 / CA-1). Not published as a claim of readiness.

**Figure labelling:** **Estimate** / **Observed** / **Hypothesis**,
as defined in `IDEAL_CUSTOMER.md`. States below are **Observed**
where they rest on a programme record (the assurance register, the
classification record, or a repository artefact) and are otherwise
marked as to-be-confirmed at engagement time. This checklist does
not declare the platform procurement-ready; on the current record
it is not ready for a production procurement at a regulated
institution, and §3 says why in itemised form.

**Date of this version:** 2026-12-27. **Inputs:** independent
validation report (2026-12-24) §§1.3, 9-class findings as carried
in its buyer map; the repository's security and readiness
documents as they exist on main (see §2).

---

## 1. Purpose and scope

To give any future engagement a single, honest starting list:
what a regulated institution's vendor management and
information-security review will ask for, what exists today, and
what does not. The segment context is `IDEAL_CUSTOMER.md`:
regulated financial institutions run the most demanding
third-party risk process a young vendor can face, which is why the
hypothesised first engagement is a synthetic-data evaluation (see
§4), not a production procurement.

## 2. What exists today (Observed, repository artefacts)

These documents exist in the repository and can be handed to a
reviewer as they are. Existence is not sufficiency: a reviewer's
assessment of each is the reviewer's.

- Security policy and reporting route: `SECURITY.md` at the
  repository root.
- Security, threat-model, authorization, cryptography, and
  key-management documentation in `docs/` (including
  `docs/THREAT_MODEL.md`, `docs/AUTHORIZATION.md`,
  `docs/CRYPTOGRAPHY.md`, `docs/KEYS.md`,
  `docs/ASVS_MAPPING.md`, `docs/SECURITY_REVIEW_PACK.md`).
- Production-readiness record: `docs/PRODUCTION_READINESS.md`,
  which records the platform's own classification — currently
  **classification C, development-only** — rather than claiming a
  higher state.
- Limitations records: `docs/LIMITATIONS.md` and
  `docs/KNOWN_LIMITATIONS.md`.
- Independent-assurance register: `docs/INDEPENDENT_ASSURANCE.md`
  — the single register in which a review is recorded at its
  authenticated state; review states live there only, nowhere
  else.
- Build and test evidence: `BUILD_VALIDATION.json` and the
  evidence matrices, generated from the tree they describe.
- Licence: Mozilla Public License, Version 2.0 (`LICENSE`);
  standalone verifiers in the Commons, runnable offline.
- Pilot / evaluation terms in `docs/pilot/`, including evaluator
  independence terms (evaluators control their findings and may
  publish unfavourable conclusions).

## 3. Gaps a production procurement would find (Observed as absent)

Each item below is recorded as absent on the current programme
record. Closing an item means the artefact or event exists and is
recorded in the assurance register or the readiness record — not
that this checklist's wording changes.

| Item a reviewer will ask for | Current state |
|---|---|
| Production deployment (a live, production-classified instance) | Absent. The public deployment is a demonstration; classification is C, development-only, synthetic data only. |
| Independent penetration test | Absent. None has been performed or commissioned on record. |
| SOC 2 (or equivalent) audit | Absent. None has been performed; the one-time cost is a five-to-six-figure programme cost, none of it spent (see `UNIT_ECONOMICS.md` §2). |
| Completed independent institutional evaluation | Absent as a completed state. The assurance register records reviews only at their authenticated state; no completed evaluation is recorded there. |
| Data-processing / data-protection terms for customer data | Not applicable yet by design — no customer data is processed, because engagements to date are synthetic-only — and therefore **not drafted as contract terms**. Drafting is a pre-engagement task, not a claim. |
| Customer-data handling commitments (learning layer) | A design rule exists (no automatic training on customer information; aggregate signals only, cohort-suppressed). It is a contractual commitment waiting to be written, per the commercial-architecture staging — not yet a written term. |
| Support model with stated service commitments | Absent as a commercial artefact. Support is founder-delivered; no service-level commitment has been offered to anyone. |
| Insurance, financial-standing, and corporate documentation a vendor file requires | To be assembled per engagement from the Santa Barbara Legal Clinic's actual records at that time; nothing is pre-stated here, because figures stated in advance of the request would go stale and risk misstating the position. |
| Professional review of the intellectual-property inventory and any edition structure | Not engaged. A Demo-engaged item; see `PRICING_HYPOTHESES.md` §5. |

## 4. The synthetic-evaluation path (why it is the hypothesised entry)

A defined evaluation on synthetic data — no production data, no
production integration, a pinned version and commit, named
evaluator accounts, and findings under the evaluator's control —
avoids the production-procurement questions rather than answering
them badly. What it still requires, and what the programme's
evaluator materials already specify:

- Environment confirmation and setup instructions an evaluator
  can complete without founder assistance, with a completion
  checklist.
- A standardised evaluation protocol with expected results and
  failure criteria (the pilot programme's Verdict Tests).
- Reproducibility: the evaluator can export an evidence package
  and verify it with the standalone verifiers, offline.
- A findings template the evaluator controls, and publication
  terms under which unfavourable conclusions may be published.
- A status record generated from the assurance register, so the
  evaluation's state is never hand-maintained in two places.

Readiness for *that* path is a separate, narrower question from
production readiness, and it is assessed in the pilot programme's
own readiness record — not asserted here.

## 5. Exit and portability (procurement-relevant, Observed as design)

- An institution can export its complete decision-record set as
  evidence packages at any time and unconditionally at
  termination; the package format is documented and its verifiers
  are open.
- Packages verify offline after exit, with no account, no live
  system, and no vendor involvement; the exit procedure includes
  the institution verifying a sample of its own packages with the
  standalone verifiers before the engagement ends, so post-exit
  verifiability is demonstrated, not promised.
- No export fees and no proprietary-only format for decision
  records are contemplated in any term this programme would
  propose. These are commitments of design intent recorded in the
  commercial-architecture staging; they become contractual only
  when written into an actual agreement Demo authorises.

## 6. Maintenance of this checklist

Re-issued when: a §3 gap closes (with the closing artefact named),
the classification changes under its own authorisation process, or
a real procurement supplies its actual questionnaire — at which
point the institution's questions, not this template, govern the
response, and this document is updated to match what was actually
asked.
