# Gap Analysis — Phase Zero Baseline

**EX-2 · Baseline commit `dc39821e63ddb20262ee28ee5455901de3b442b7` · package 22.0.1 · 2026-12-25**

This document supersedes `docs/GAP_ANALYSIS.md` **by link**: that
file is the V20-to-V21 gap inventory and remains in place as the
historical record of its versions. It is not overwritten.

Discrepancies are resolved from implementation evidence. Where
uncertainty remains, the conservative language is stated and is the
recommended public wording until the owning item lands.

---

## Part 1 — Cross-surface discrepancies

### D-1 — Clinic card 09: guided walkthrough claimed live; it cannot complete live
- **Surfaces:** clinic website ("Live today" card 09) vs live demo.
- **Evidence:** CR-042. The console's guided journey is seven
  segments; Slices A–B are built (CR-040, CR-041), Slice B is not
  yet in the live demo, and the journey's verification step cannot
  complete on a fresh live export until Defect 2 closes live
  (CR-016). The card's "8-step walkthrough… to a verified evidence
  package" is not true of any live surface today.
- **Resolution:** claim classified **Contradicted**. Owning items:
  corrective C2 (first slice touching the page) and Guided Slice C.
  Conservative language until then: the walkthrough is in build;
  the live demo offers the console and the Verification Lab today.

### D-2 — "Lineage Packets — Live" labels an unbuilt object as its view
- **Surfaces:** clinic website Design Lineage section vs repository.
- **Evidence:** CR-027. The RFC-074 Lineage Packet object is
  specified only (private staging); the Design Lineage view exists
  but serves no Lineage Packet objects.
- **Resolution:** claim classified **Contradicted**. Owning item:
  website slice W4 (removes the stale lineage section). The
  Concordance baseline (provenance, packages, verifiers) is live
  and is classified separately (CR-026).

### D-3 — Landing page: six worked cases "ready to work end to end" vs four matters live
- **Surfaces:** landing page (`site/index.html`) vs live demo.
- **Evidence:** CR-043; click-depth audit finding K5. The live
  deployment shows four matters; the page lists six seeded cases.
- **Resolution:** claim classified **Contradicted** (checklist item
  K5). Owning item: Guided Slice C checklist — copy or seed is
  corrected at that pass, deliberately, not silently.

### D-4 — Control coverage claimed as a console feature; the live endpoint errors
- **Surfaces:** landing page feature list vs live demo.
- **Evidence:** CR-044. `GET control-coverage` returns 500
  ("permission denied for table control_library") on the live
  deployment — an app-role grants gap. The staged PG-034 migration
  covers the table (locally validated 20/20); its firing is
  authorized under Demo's 2026-12-25 standing authorization.
- **Resolution:** claim classified **Contradicted** on the live
  surface until PG-034 fires and the endpoint returns data live.

### D-5 — README five-minute path, step 4: fresh live exports fail verification
- **Surfaces:** README vs live demo.
- **Evidence:** CR-016; click-depth findings N1/N2; the 2026-12-25
  republish record (retired-key half proven live; gate preview
  still 503 on two matters; the live key's window restamped again
  at that publish).
- **Resolution:** the capability claim stands as Internally tested
  (CR-015); the live-path claim is classified **Contradicted** at
  baseline. Owning chain: PR #246 (in flight) → artifact copy per
  DEMO_DEPLOYMENT.md §3a + Key 2 re-export in the same workspace
  session → republish → per-matter live re-verification. Only that
  live checklist can reclassify this entry. The README path stands
  as the published project objective at Demo's direction
  (2026-12-24), with claims being made functional as the
  programme's definition of done — recorded, not smoothed over.

### D-6 — README component table: two stale entries in opposite directions
- **Surfaces:** README vs repository.
- **Evidence:** Governed Execution's status word reads "Merging"
  although PR #216 merged and the component was verified live on
  2026-12-24 (CR-025) — an understatement. The same table carries
  the full pre-rename name "Parliamentary Cognitive Architecture"
  (CR-021) — rename-register residue, reconciliation item C-2.
- **Resolution:** both are copy corrections owned by the N-1/N-2
  documentation pass. Neither changes any capability classification.

### D-7 — Landing page "Rolling into the console now" understates two built capabilities
- **Surfaces:** landing page vs repository and published build.
- **Evidence:** CR-056. Guided tours are described as "in build…
  not in the running console yet" although Slice A merged (PR #226)
  and is in the published build; typed advisory roles are described
  as "specification only" although PCA was built and merged
  (PR #221).
- **Resolution:** classified **Contradicted** (stale in the
  direction of understatement). Owning items: the N-1/N-3 landing
  pass. Recorded so the correction is deliberate.

### D-8 — Specification counts disagree: 68 (README/registry) vs 110 (landing page)
- **Surfaces:** README vs landing page vs repository.
- **Evidence:** CR-007, CR-055. The registry on main holds 68
  RFCs. The landing page's 110 counts the RFC-076–110 registration
  tranche, which exists only in open PR #154.
- **Resolution:** the landing figure is classified **Unsupported**
  as a statement about the published design corpus until the
  tranche merges; the register's figure for main is 68. Owning
  items: PR #154's per-item disposition (Part 3 below) and the
  N-1/N-2 consistency pass.

### D-9 — Clinic site: "Two configured deployments" framing vs the site's implementation
- **Surfaces:** clinic website vs clinic-site repository.
- **Evidence:** CR-054. The clinic website is a separate
  Node/Express + PostgreSQL application whose console-equivalent
  surface is the labelled simulation (CR-053); it does not run the
  ProofOS server. Feature parity is the standing rule for ProofOS
  deployments (public demo and partner pilots); the sentence as
  written asserts the website itself is a Proof Spine deployment.
- **Resolution:** classified **Unsupported** as written.
  Conservative language: the clinic site presents the Clinic's own
  pilot configuration and a labelled simulation of the gate; the
  Proof Spine itself runs in the public demo and in provisioned
  pilot instances. Owning items: website redesign W2/W6 copy.

### D-10 — Brightfield: "has joined as a founding institutional pilot partner" vs the paper state
- **Surfaces:** clinic website vs programme record.
- **Evidence:** CR-047, EV-009. Naming consent is recorded in
  writing in the signed agreement (§8); the Scope and Disclosure
  Agreement was signed by both parties on 2026-12-27 (founder's
  statement; signed record kept internally). The only response on
  record is two AI drafts recording no findings by Bulka, all
  Verdict Tests Blocked, Week 0 not started.
- **Resolution:** the engagement claim is reclassified
  **Implemented** on the signed scope (CR-047). The site's own
  qualification — no evaluation run, no findings to report — is
  accurate and stays. The partnership wording itself is settled by
  the signed scope, not by copy editing: the signed scope has
  returned and the claim is reclassified on that evidence; the
  completed independence disclosure remains outstanding and
  precedes any review work. Owning chain: window priority 1
  (provisioning + paperwork), tracked by the validator-confirmation
  watch.

---

## Part 2 — Capability gaps at baseline

Updated from the product audit (EV-008) to the baseline commit.
Classes are the audit's, re-stated at dc39821:

- **In flight, not gaps:** Section 10 workflow (PR #245);
  Defect 2 live-key artifact (PR #246).
- **Missing (no implementation):** the general §13 scientific
  evaluation framework; the COP metric dictionary and measurement
  layer; counterfactual scenario analysis; the economic value/ROI
  engine; the executive intelligence dashboard as specified; the
  pilot lifecycle back half (charter-to-proposal artefacts);
  an OpenAPI specification (prose `docs/API.md` only); TLA+
  artefacts (named in the stack record, zero in tree).
- **Built, not live:** Aletheia AI, the Anthropic-backed advisor —
  transport fixed and secrets saved; blocked on the Anthropic
  Console credit, which is Demo's payment step (CR-038). The
  template advisor runs in its place, labelled (CR-037).
- **Partial:** AOCA's remaining §9 rule classes (in PR #245);
  obligation source typing (in PR #245); Constitution Engine
  completion (staged, Tier 3); Learning Loop forecast-error loop;
  Aletheia Core as a named layer (CR-035); Aletheia Runtime
  (CR-034); mobile M1 device half / M5 / M6 (CR-046);
  task-based console experience.
- **Documentation/design only:** OII (CR-032), AOPA (CR-031) —
  both Stage 4 research programmes under guardrails; the
  Lineage Packet object (CR-027).
- **Obsolete:** the clinic site's Design Lineage section and
  Pilot 001 presented as the site's pilot offer (audit row 43;
  owned by W4/W6).
- **Quarantined (never computed, shown, or exported):** the M0
  constructs — Pattern Integrity Score, Compliance Load Index,
  "fractal indexing" (CR-033). They appear in the register only as
  this exclusion note, per CR-1's acceptance rule.

## Part 3 — Open-PR reckoning (inventory only)

21 pull requests are open at baseline. Two are the in-flight
supersedes (#245, #246 — Part 1 and the BASELINE in-flight note).
The remaining **19 predate the current programme** (2026-12-02 →
2026-12-06). This is an inventory: **closing or merging any of them
is a separate per-item decision** (BATCH 2(c) discipline). Nothing
in this package acts on them.

| PR | Opened | What it is | Inventory note |
|---|---|---|---|
| #36 | 2026-12-02 | v23 Phase 4 (F9), stacked on #37's base chain | v23 stacked chain (bases are feature branches, not main); the current main descends from the v22 line |
| #37 | 2026-12-02 | v23 Phase 5 (F10–F12), stacked | Same chain |
| #38 | 2026-12-02 | v23 Phase 6 (F13), stacked | Same chain |
| #40 | 2026-12-02 | v23 Phase 7 (F14), stacked | Same chain |
| #46 | 2026-12-03 | v23 Phase 8 (F15), stacked | Head of the same chain |
| #73 | 2026-12-03 | Clause Integrity Graph (RFC-014) + Source Lineage Anchors (RFC-052) | Overlaps shipped work: the Integrity Graph on main was built by Slices 1–3 (PRs #211/#212/#215). Duplicate-work risk — the case Phase Zero's PR check exists for |
| #78 | 2026-12-03 | Clause Change Impact Simulation (RFC-055), stacked on #73 | Depends on #73's disposition |
| #85 | 2026-12-03 | Guided in-product tours (package 6) | Overlaps the Guided Demo programme (Slices A–C), a different implementation of the same idea |
| #90 | 2026-12-03 | v23 Phase 2 (F6) transplant: transparency log, C2SP checkpoints, dual-TSA | The transparency log exists on main via the v22 line (CR-050) |
| #98 | 2026-12-03 | RFC-068 Resolution Paths | Specification-era transplant; Resolution Book on main is a separate line (CR-023) |
| #99 | 2026-12-03 | RFC-072 Grounding Check | Specification-era transplant; no grounding-check implementation on main |
| #100 | 2026-12-03 | Appendix C #18 — dissent overridden only via attributable record | Carries the fields CR-012 records as not on main |
| #101 | 2026-12-03 | RFC-064 Deliberation Trace | Specification-era transplant; PCA (PR #221) is the deliberation line on main |
| #102 | 2026-12-03 | RFC-065 Operational Readiness Mirror | Specification-era transplant |
| #103 | 2026-12-03 | RFC-066 Correlation Identifiers | Specification-era transplant |
| #104 | 2026-12-03 | v23 Phase 3 (F7/F8) transplant: root-signed revocation statements | Revocation machinery on main is the v22 line's (CR-018) |
| #107 | 2026-12-04 | Institutional Credibility Framework — Stage 1 (docs) | Overlaps docs/INDEPENDENT_ASSURANCE.md and the PEP documents now on main |
| #154 | 2026-12-04 | Register RFC-076–110 (Abstraction Tranche) as specifications | The source of the landing page's 110 count (D-8); the registry on main is 68 |
| #202 | 2026-12-06 | RFC-028 constitution lifecycle wiring | The RFC-028 lifecycle is on main (CR-024); whether #202 is an earlier wiring attempt or carries anything main lacks is a per-item review question, unexamined here |

**Reckoning:** the tail is not 19 pending features; it is the
fossil record of two superseded build lines (the v23 phase stack
and the December transplant batch) plus a small number of items
whose content later landed by another route (#73, #90, #104,
#107, #202 in whole or part). No item in the tail blocks any
queued work. The risk it carries is exactly one: a future run
mistaking an open PR for pending work and rebuilding what already
exists — which this inventory now prevents.
