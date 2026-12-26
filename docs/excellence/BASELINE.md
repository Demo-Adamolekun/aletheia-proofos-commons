# Phase Zero Baseline — Aletheia ProofOS Commons

**EX-2 (CN-INV deliverable 0) · Master Execution Directive §4**

| | |
|---|---|
| Repository | Demo-Adamolekun/aletheia-proofos-commons |
| Default branch | main |
| Baseline commit | `dc39821e63ddb20262ee28ee5455901de3b442b7` (merge of PR #244, PRV-2, 2026-12-25T18:48:56Z) |
| Package version | 22.0.1 (`package.json`) |
| Validation record | `BUILD_VALIDATION.json` — v22 record dated 2026-11-28 (internal version field 22.0.0); classification **C** (development-only, pilot with synthetic data only, NO-GO for production) |
| Inspection date | 2026-12-25 |
| Inspector | Programme agent run (EX-2), under Demo's adoption of the Master Execution Directive reconciliation (2026-12-25 15:50 EST) |

## Method

- Repository read at the pinned baseline commit through the GitHub
  connector (README, `package.json`, `BUILD_VALIDATION.json`,
  `docs/CLAIMS_AND_EVIDENCE.md`, `docs/INDEPENDENT_ASSURANCE.md`,
  `docs/LIMITATIONS.md`, `docs/KNOWN_LIMITATIONS.md`, the prior
  `docs/GAP_ANALYSIS.md`, `site/index.html`, `site/pilot.html`), plus
  code search for implementation locations and the open-PR list.
- Public pages read as published text on 2026-12-25 (~20:53 UTC
  crawls): the landing page
  (demo-adamolekun.github.io/aletheia-proofos-commons) and the clinic
  website (santa-barbara-legal-clinic.replit.app).
- The live demo is a client-rendered application; a text fetch
  returns its loading shell only. **Live-demo state in this baseline
  is therefore taken from the same-day verification records** — the
  2026-12-24 click-depth audit and the 2026-12-25 republish live
  verification (implementation checklist §B) — and is cited as such
  per claim. An interactive click-depth re-inspection was not run in
  this pass; that is a stated limitation of this baseline's method,
  and the timed unassisted walkthrough remains a separate queued
  item (Guided Demo Slice C, §9).
- No rubric scores are computed in this package. Scoring is EX-1's
  instrument (internal only, per reconciliation E-4). Scores found
  inside `BUILD_VALIDATION.json` from a prior AI validation pass are
  recorded as present in the artefact (EVIDENCE_REGISTER.json,
  EV-001) and are **not inherited as facts**.

## In-flight at baseline (not part of this baseline)

Two supersede PRs are open on this exact base and are **not**
reflected in main at the baseline commit:

- **PR #245** — Section 10: first complete commercial workflow
  (Aletheia Compliance Intelligence). Built and CI-verified on its
  branch; the claims it carries are classified Designed in the
  register (CR-039) until it merges.
- **PR #246** — Defect 2 live-key fix: the recovered-keys artifact
  gains the live signing key's true validity window. Its content is
  byte-identical to PR #242's, whose CI finished fully green by
  latest-per-name. The live closure it feeds is a deployment step
  after merge (see CR-016).

When both land, this baseline needs a delta note, not a rewrite:
CR-039 and CR-016 are the entries whose states the landings can
change, and only the post-republish live verification can change
CR-016.

## The baseline in one view

Claims register (`evidence/claims_register.json`, CR-1 as extended
per E-5): **56 material claims** across the README, landing page,
clinic website, pilot page, live demo, and repository documentation.

| Status (directive §4) | Count |
|---|---|
| Proposed | 4 |
| Designed | 7 |
| Implemented | 6 |
| Internally tested | 15 |
| Deployed | 16 |
| Externally reproduced | 0 |
| Independently evaluated | 0 |
| Institutionally adopted | 0 |
| Commercially validated | 0 |
| Unsupported | 2 |
| Contradicted | 6 |
| **Total** | **56** |

The four external states are empty, and that is the baseline's most
important single fact. It is consistent across every record the
programme holds: the Independent Assurance Register carries no
authenticated review (CR-048); the one external exercise on record
(2026-12-03) is unauthenticated in the register and therefore does
not lift any claim (EV-012); the Brightfield engagement is in
formation, its only response two AI drafts that record no findings
(CR-047, EV-009). Nothing in this baseline is externally validated,
and nothing is written as if it were.

The six Contradicted entries are all live-surface claims, and five
of the six trace to two root causes: Defect 2's incomplete live
closure (CR-016, CR-042) and copy that has not caught up with the
build in one direction or the other (CR-043, CR-044, CR-056), plus
one label that overstates an unbuilt object (CR-027). The two
Unsupported entries are a landing-page count that includes an
unmerged specification tranche (CR-055) and a clinic-site framing
sentence the implementation does not establish (CR-054). Every one
is itemised, with its evidence and its owning queue item, in
GAP_ANALYSIS.md.

## Initial use case (directive §5, recorded — not re-selected)

The selection was made by the Master Engineering and
Commercialization Directive (2026-12-24) §3/§10 and is recorded
here as the baseline's standing answer: from the directive's
candidate list, **regulated approval workflows** is the selected
initial use case — compliance and operational-risk departments in
regional financial institutions, the Chief Compliance Officer as
economic buyer, and the Alder Creek dual-approval synthetic
workflow as its first complete demonstration. The selection scores
highest on the directive's criteria where it matters for a first
case: consequences of failure are concrete (unauthorized release),
evaluators are accessible (the pilot evaluator programme), the
workflow is measurable end to end, and purchasing authority is
identifiable. The remaining candidates (AI-assisted institutional
decisions, policy exception management, public-sector
accountability, legal and administrative authorization, AI agent
execution governance) are served by the same spine and are not
separate first cases.

## What this package contains

| File | Contents |
|---|---|
| `docs/excellence/BASELINE.md` | This document |
| `evidence/claims_register.json` + `docs/CLAIMS_REGISTER.md` | The single claims register (CR-1), status vocabulary extended to the directive's eleven states per E-5, with the eight-state mapping preserved per entry |
| `evidence/claims_register.schema.json` | The register's checked-in JSON schema |
| `docs/excellence/CLAIM_REGISTER.json` | Generated view of the register for this package (E-5: a view, never a second register) |
| `docs/excellence/EVIDENCE_REGISTER.json` | The twelve evidence artefacts the classifications rest on, each with what it does and does not establish |
| `docs/excellence/GAP_ANALYSIS.md` | Cross-surface discrepancies D-1…D-10 with resolutions, the capability-gap summary at baseline, and the open-PR reckoning |
| `docs/excellence/ACCEPTANCE_CRITERIA.md` | The acceptance criteria this baseline was produced under, and the standing criteria it hands forward |

The prior `docs/GAP_ANALYSIS.md` (a V20-to-V21 gap inventory) is
superseded by `docs/excellence/GAP_ANALYSIS.md` **by link**: it
remains in place as the historical record of its versions, and is
not overwritten.

## Baseline delta note — 2026-12-26

This baseline stands as inspected at `dc39821`. This note records what
landed after it; it is a delta note, not a rewrite, as the baseline
itself prescribes. GAP_ANALYSIS Part 3's in-flight list is superseded
by this note.

- **PR #245 merged** (merge commit `0b928c1da5364180077f65781d5c46ad2faab2a4`) — Section 10, the first
  complete commercial workflow (Aletheia Compliance Intelligence), is
  on main. **CR-039 is re-stated: Designed → Internally tested**
  (legacy: Implemented and internally tested). EV-010 is updated: the
  benchmark results now sit on main. Not live: the demonstration has
  not been republished since the merge and the 16-step live
  acceptance has not run, so no Deployed or verified-live state is
  recorded.
- **PR #247 merged** (merge commit `cde1dce873832c4cf0349d11d07ff28903f68397`) — the Defect 2 live-key
  fix, superseding PR #246. **CR-016 is updated but its state does
  not change** (Contradicted): the merged half is the code and the
  corrected artifact; the remaining half is deployment — a republish
  with the completed artifact copied into the deployment, the Dec 4
  key re-export in the same session, and per-matter live
  re-verification. Per this baseline's own rule, only that live
  verification can change CR-016.
- **PCA (RFC-073, PR #221)** was already in the baseline tree; no
  state changes. CR-021 remains Internally tested: no live exercise
  of PCA appears in any verification record, and the republish that
  carries the Defect 2 closure is the event that can change that.
- **Benchmark Application Sprint merged** (PR #249, merge commit
  `91f721cca0745a7a70b8ee360f2854515e20c2f1`) — README and landing presentation corrections:
  the settled principle line on both surfaces, the factual badge
  row, the Scope and non-goals consolidation, the public Roadmap,
  the Releasing practice, the verify-a-sample-package route, and
  limitations linkage. No register entry's state changes as a
  result; CR-056's landing-copy understatement is outside the
  sprint's scope and remains Contradicted, owned by the N-1/N-3
  landing pass.

Counts after this note: Designed 6 · Internally tested 16 · all
other counts unchanged · total 56 · every external state remains 0.
