# CN-DOC (35A) — Documentation Alignment Pass

Position 35A, with programme item 35 (the Phase 13 pass), per
CANONICAL_QUEUE.md §3.

**Rule:** every significant capability claim in any documentation
class must trace to an inventory row (INVENTORY.md). A claim that
cannot is corrected or removed in the same increment that finds
it — the claims-register discipline, extended from the website to
all documentation.

## 1. The ten classes, traced

| # | Class | Canonical home | Traces to |
|---|---|---|---|
| 1 | README | Repository root `README.md` | Inventory classes 1, 6, 9, 10; governed by the standing rule that every user-visible change carries README and landing updates in the same change |
| 2 | Architecture documentation | This set: ARCHITECTURE.md; `docs/architecture/` | Inventory classes 2, 8, 9, 11, 12 |
| 3 | API documentation | Generated OpenAPI (API/SDK items) supersedes prose-only `docs/API.md` as the reference; the prose remains as guide material | Inventory class 5 (128 routes at the 2026-12-04 extraction, refresh outstanding — INVENTORY.md §4) |
| 4 | Developer onboarding | Written against ARCHITECTURE.md, not against module folklore | Inventory classes 2, 13, 14, 15 |
| 5 | Customer documentation | Seven-function vocabulary (UX_NAVIGATION.md; ARCHITECTURE.md §5) | Inventory class 6 |
| 6 | Pilot instructions | Intake documents + portal charter pack (`docs/pilot/`) | Inventory classes 1, 7 |
| 7 | Verification instructions | Evaluator-environment documentation; VERIFICATION_INTEROPERABILITY.md | Inventory class 11. Defect 2's live state is no longer a disclosure item — it has closed; instructions must not carry the staging-era warning as if current |
| 8 | Website product descriptions | Claims registers + the website family's W7 re-review | Inventory classes 1, 6, 9 |
| 9 | Deployment documentation | `DEMO_DEPLOYMENT.md` incl. its key-history invariants; the publish runbook | Inventory classes 3, 4, 14, 16 |
| 10 | Known limitations | `docs/LIMITATIONS.md` — the maintained public limitations record | Fed by every item's "what this does not claim"; this set's own limitations are in §3 below |

## 2. Findings of this pass

1. **API documentation staleness, stated as found:** `docs/API.md`
   records its own extraction date (2026-12-04, 128 routes) and
   notes later additions in prose. Until the generated OpenAPI
   lands and the route re-count (INVENTORY.md §4, pass 2) runs,
   the prose document is a dated extraction, not a current
   reference, and is labelled as such by its own header. No route
   count newer than the header's is claimed anywhere in this set.
2. **Documentation volume:** 217 Markdown files under `docs/` at
   base. A set that size cannot be kept honest by inspection
   alone; the docs-and-claims automation items (N-6 / DA-1) are
   the mechanical arm of this pass, and this document does not
   substitute for them.
3. **Consolidation's own documents** are class 2 and class 10
   material and are bound by the same tracing rule; every count
   they carry names its query and its base commit.

## 3. Known limitations of the consolidation set itself

- The inventory is search-based (INVENTORY.md, method note): five
  named passes remain outstanding and are staged, not done.
- CN-UX's navigation build, CN-AI's executed airlock audit,
  CN-VER's confirmation run, and CN-REG's fixture build are
  staged builds, not landed code; each document in this set says
  so in its own status section.
- The release-readiness assessment format (capabilities verified /
  partially implemented / experimental / requiring external
  evaluation / remaining technical debt / production deployment
  blockers / commercial readiness limitations) is the shape every
  release assessment under this programme takes; issuing an
  assessment is a separate act from publishing this format, and
  none is issued by this set.

## 4. Release readiness — the standing blockers this pass records

Recorded here because the documentation classes must not outrun
them: the deployment classification remains development-only,
synthetic data; no external evaluation has completed on record
beyond what the assurance register states; observed willingness
to pay is none; pricing is unpublished hypotheses only, held in
the internal commercial set. Any documentation class found
stating otherwise is corrected under the rule at the head of this
document.
