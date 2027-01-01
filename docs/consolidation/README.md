# Consolidation — the CN family

The consolidation programme's definitional document set: first
establish, at artefact level, what the product actually is; then
publish the canonical architecture, domain model, and
single-source-of-truth register against that evidence; then align
the customer experience, the AI discipline, the verification
confirmation, the permanent regression matrix, and the
documentation against definitions that no longer conflict.

Consolidation judges and connects what the committed queue builds;
it does not jump it, and it deletes nothing. Retirement of any
artefact, capability, historical record, or public interface is a
per-item decision for the project owner on a per-item impact
analysis. The M0-quarantined constructs are recorded in the
inventory as found; this set neither computes, displays, nor
exports them, and does not retire their residue.

| Document | Increment | Contents |
|---|---|---|
| CANONICAL_QUEUE.md | CN-INV deliverable 1 | The queue-lettering arbitration of record — the document other families cite for their identifiers (22-series, 25-series, the family's own positions) |
| INVENTORY.md | CN-INV | The artefact-level inventory: 17 classes enumerated against the base commit, the eleven-class defect pass, findings stated as found |
| ARCHITECTURE.md | CN-ARCH (16A) | Eight layers against existing capability; the twenty-entity domain model with authoritative owners; the single-source-of-truth register; the assertion-scheme mapping; the terminology table; the sixteen-stage workflow |
| UX_NAVIGATION.md | CN-UX (19A) | The seven-function experience model and the page mapping; the definitional half of the increment (the navigation build is staged separately and is not claimed here) |
| AI_CONSOLIDATION.md | CN-AI (26C) | The AI touchpoint inventory, the deterministic-vs-AI determination framework, the model-interface discipline, and the advisory-airlock invariant |
| VERIFICATION_INTEROPERABILITY.md | CN-VER (25D) | The five-artefact relationship record and the interoperability confirmation plan, with the live-arm gate recorded as met |
| REGRESSION_MATRIX.md | CN-REG (40A) | The twelve-case permanent regression matrix over the Golden Scenario core, with partial and blocked cases recorded at their true state |
| DOCUMENTATION_ALIGNMENT.md | CN-DOC (35A) | The ten documentation classes traced to inventory rows; this pass's findings; the consolidation set's own limitations |

Base of record for every count and state in this set: main
`3f567e8838d02746077bd39ebbd9257cedbdd52c` (merge of PR #292),
2026-12-27.

## Register transitions recorded (not applied)

The following transitions are **recorded** by this set. Recording
is not applying: no claims-register entry, assurance-register
entry, or public surface was changed by this set beyond these
documents themselves.

- CN-INV: Staged (2026-12-24) → **Documented** — inventory and
  canonical queue published in this set; five tree passes remain
  outstanding (INVENTORY.md §4).
- CN-INV tree passes: Outstanding → **Executed** (2026-12-27) —
  the five passes of INVENTORY.md §4 ran on a processed tree and
  are recorded in INVENTORY.md §5, as code
  (`scripts/consolidation-inventory.mjs`) with a pinning test.
  Nothing was deleted or retired; M0 residue retirement remains
  a per-item owner decision.
- CN-ARCH (16A): Staged → **Documented** — definitional documents
  published; no migration proposed or applied.
- CN-UX (19A): Staged → **Documented in part** — mapping and
  standards published; the console navigation build remains
  staged.
- CN-UX (19A) navigation build: Staged → **Built** (2026-12-27) —
  seven-function navigation model in `web/src/navigation.ts`,
  top bar renders it, error contract confirmed on the wire;
  recorded in UX_NAVIGATION.md §5.
- CN-AI (26C): Staged → **Documented in part** — inventory and
  discipline published; the executed airlock audit remains staged.
- CN-AI (26C) executed audit: Staged → **Executed** (2026-12-27) —
  live-fire airlock audit PASS on PostgreSQL, import-graph sweep
  landed as a test, and per-call token accounting completed in
  the Anthropic adapter (it previously discarded the provider's
  usage block); recorded in AI_CONSOLIDATION.md §6.
- CN-VER (25D): Staged → **Documented in part** — plan published,
  live-arm gate recorded as met; the confirmation run remains
  staged.
- CN-VER (25D) confirmation run: Staged → **Executed**
  (2026-12-27) — five-artefact conformance on PostgreSQL, verifier
  parity re-run, and per-key-era regression cases landed as
  `tests/integration/verification-conformance.test.ts`;
  recorded in VERIFICATION_INTEROPERABILITY.md §5.
- CN-REG (40A): Staged → **Documented in part** — matrix published
  as the suite's coverage contract; the fixture build remains
  staged; cases 5, 11, and 12 recorded partial/blocked.
- CN-REG (40A) fixture build: Staged → **Built in part**
  (2026-12-27) — cases 1–10 implemented at the level the
  machinery enforces in `tests/integration/regression-matrix
  .test.ts`; cases 11 and 12 remain blocked on OB-1 (22Y) and
  stage 16 respectively, recorded as named skips in the suite;
  recorded in REGRESSION_MATRIX.md §5.
- CN-DOC (35A): Staged → **Documented** — tracing published;
  mechanical enforcement remains with the docs-and-claims
  automation items.
- Queue lettering: the 22-series and 25-series arbitrations in
  CANONICAL_QUEUE.md are recorded as the canonical assignments
  from this set's landing forward.
