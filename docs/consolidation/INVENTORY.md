# CN-INV — Complete Product Inventory (artefact level)

The consolidation artefact inventory: every concrete thing in the
repository, enumerated by class, with the evidence the enumeration
rests on. It extends the Phase 1 audit (47 capabilities) one level
down, to artefacts.

**Method and its limits, stated first.** This pass was executed
through the repository's connector search and file-read tools
against main `3f567e8838d02746077bd39ebbd9257cedbdd52c` (merge of
PR #292, 2026-12-27). Counts below are search-index counts at that
commit, reproducible by re-running the stated query. Search-based
enumeration cannot see import graphs, runtime wiring, or files the
index does not return; classes that require executing the tree
(dependency-vs-import analysis, route-by-route permission mapping,
test execution) are recorded as **enumerated in part**, with the
remaining pass named. Findings are stated as found, including
unfavourable ones. Nothing in this inventory deletes, retires, or
reclassifies any artefact; dispositions are recorded as candidates
only, and retirement of any item is a separate per-item decision
for the project owner.

## 1. Enumeration by artefact class

| # | Class | Count / state at base | Evidence (query against the base commit) |
|---|---|---|---|
| 1 | Applications | ProofOS server + console, clinic website (separate repository), mobile app, standalone verifiers (Node, Python), CLI | Component register; repository top level |
| 2 | Services | 121 TypeScript files under `src/server/` | `path:src/server extension:ts` → 121 |
| 3 | Databases | SQLite + PostgreSQL stores; the demo deployment's two-database reality is recorded in DEMO_DEPLOYMENT.md | Register; deployment documentation |
| 4 | Database migrations | Ledger in both dialects, incl. reserved numbers recorded in the register; enumerated in part — the dialect-by-dialect ledger re-count requires a tree pass | Register; migration directories |
| 5 | API endpoints | 128 routes at the 2026-12-04 extraction recorded in docs/API.md, with later additions (reviewer-grant, action-proposal, legal-analysis, Matter Risk Mode) noted in that document's own header; a fresh route-by-route re-count is outstanding | docs/API.md header |
| 6 | User interfaces | 21 console pages under `web/src/pages/` (Demo, Graph, Specs, Audit, Admin, Guide, Matter, Grants, Verify, Policy, Action, Matters, Lineage, Controls, Security, Learning, Portfolio, Readiness, Constitution, PasswordReset, ComplianceWorkspace) | `path:web/src/pages extension:tsx` → 21 |
| 7 | Authentication mechanisms | Console session auth + CSRF; demo accounts; no API-key or developer-account model exists | ARCHITECTURE.md §Runtime |
| 8 | Authorization mechanisms | Server-side role permission map over four roles; Postgres row-level tenant isolation; the Proof Spine gate as sole authorization decider for protected actions | Register; ARCHITECTURE.md |
| 9 | Analytical algorithms | AOCA detector classes, AODA evaluation math, PCA role analyses, Learning Loop signals, Section 10 measurement module — each with specification and test evidence per the register | Register |
| 10 | AI integrations | One advisor interface with two implementations (deterministic template advisor; Anthropic-backed Aletheia AI); PCA's six typed roles run over that substrate — one integration, six role definitions | AI_CONSOLIDATION.md |
| 11 | Verification components | Five Proof Spine artefacts, both standalone verifiers, browser verification lab, verifier parity machinery in CI | VERIFICATION_INTEROPERABILITY.md |
| 12 | Workflow engines | No general-purpose workflow engine exists. Governed Execution's order lifecycle, the Resolution Book lifecycle, the RFC-028 constitution lifecycle, and the gate/dispatcher are the workflow machinery | Register — stated, not implied |
| 13 | Background processes | Key service, transparency-log operation; enumerated in part — a full scheduled/async sweep requires a tree pass | Register |
| 14 | Configuration sources | Environment variables, deployment secrets (names only), configuration constants in code, deployment configuration — each source named in the deployment documentation | DEMO_DEPLOYMENT.md |
| 15 | Automated tests | 183 TypeScript files under `tests/` | `path:tests extension:ts` → 183. Standing rule: skipped tests are reported separately from passes, never folded in |
| 16 | Deployment configurations | 7 GitHub workflows: production-ci, pages, tla, scorecard, advisor-science, release-attestation, release-provenance | `path:.github/workflows` → 7 |
| 17 | Documentation files | 217 Markdown files under `docs/` | `path:docs extension:md` → 217. Alignment pass: DOCUMENTATION_ALIGNMENT.md |

## 2. Defect-class pass — findings as found

| Defect class | Finding |
|---|---|
| Duplicated functionality | Two guided-demonstration surfaces (website demonstration vs console journey) — managed duplication, governed, not accidental. No new instance found by this pass |
| Disconnected modules | Aletheia Core has no distinct orchestration module; integration is de facto (register row 12). The Section 10 measurement module and the dashboard fragments (Portfolio / Readiness / Learning pages, all present in the 21-page enumeration) do not yet compose into one surface |
| Conflicting implementations | The queue lettering collisions — arbitrated in CANONICAL_QUEUE.md, which this inventory produces as deliverable 1. The inventory additionally found the Research Observatory and comparative-evaluation claims on 25A/25B/25C, beyond the two collisions the staging record knew of |
| Incomplete workflows | The sixteen-stage workflow (ARCHITECTURE.md, workflow table) has named gaps at registration, configuration, obligations, and reporting. Twelve of sixteen stages have real capability; the onboarding arc (stages 1–3), obligation management (13), executive reporting (16), and — at staging time — live verification (12) were the open transitions. Live verification's blocker (Defect 2) has since closed on the live deployment; see VERIFICATION_INTEROPERABILITY.md |
| Unused dependencies | **Not established.** This class requires a dependency-manifest-vs-import-graph pass over an executed tree, which this connector-based pass cannot perform. Recorded as outstanding, not as zero |
| Obsolete interfaces | The clinic site's Design Lineage section (a generation stale against the rename register) is sentenced by the website family's W4 item. Pre-rename residue in this repository: see Inconsistent terminology |
| Placeholder functionality | Surfaces whose copy outruns behaviour are governed by the claims registers; the standing example (clinic "Live today" card 09) is a website-family corrective, tracked there |
| Simulated backend results | The three honestly labelled simulated rows (clinic illustrated walkthrough, synthetic demo environment, template advisor) are not defects as labelled. This pass found no unlabelled simulation; the pass is search-based, so the finding is "none found by this method", not "none exist" |
| Inconsistent terminology | Pre-rename names persist as historical and registry material: "Phoenix Kernel" appears in 9 files, EdenBabel in 3, OuroborOS in 2 (search counts at base). Register names (Governed Execution, Concordance, Learning Loop) govern all public surfaces; the residue is in registry/design-lineage material and historical documents, which are records, not surfaces. No residue was removed by this inventory |
| Unreachable features | The console page enumeration (21 pages) exceeds the register-date count (18): Demo, Grants, and ComplianceWorkspace are among the additions. Whether every console route has a navigation path is a tree-and-runtime question this pass did not execute; recorded as outstanding |
| Unsupported marketing claims | Governed by the claims registers; DOCUMENTATION_ALIGNMENT.md traces the documentation classes to inventory rows. This pass re-verified no public claim beyond that tracing |

## 3. M0 quarantine — inventory finding, stated as found

The three quarantined constructs (Pattern Integrity Score,
Compliance Load Index, "fractal indexing") are under standing
quarantine: never computed, displayed as a value, or exported.
Search at base finds the terms in 16, 15, and 15 files
respectively. The occurrences this pass inspected are documentary
and registry material — RFC documents (including RFC-030 and
RFC-031), the RFC registry (`src/server/rfc-registry.ts`,
`docs/rfcs/registry.json`), the design-lineage generator and its
tests, the claims registers, and the excellence gap analysis. The
registry entry for "fractal indexing" carries the quarantine in
its own note: "Named in RFC-031 as a concept only: no complete
specification exists. It may not be computed, displayed as a value,
or exported (RFC-031)."

**Unfavourable part of the finding, stated plainly:** the residue
is not confined to prose. It sits in code-adjacent registry data
(`src/server/rfc-registry.ts`, `src/server/design-lineage.ts`)
that the running server serves, so the quarantine depends on the
registry notes being honoured by every consumer rather than on the
constructs' absence. This pass found no computation, display, or
export of a quarantined value. **No residue was deleted or retired
by this inventory.** Formal retirement of the residue is a per-item
decision for the project owner on an impact analysis; the
simplification review (programme item 35, with CN-DOC at 35A) is
where that proposal belongs.

## 4. Outstanding passes (named, not hidden)

1. Dependency manifest vs import graph (Unused dependencies class).
2. Route-by-route endpoint re-count with method, permission, and
   consumer (class 5 refresh beyond the 2026-12-04 extraction).
3. Migration ledger re-count, both dialects (class 4).
4. Navigation-reachability sweep over the 21 console pages
   (Unreachable features class).
5. Background-process sweep (class 13).

Each requires processing a local tree. They are staged, with the
exact approval sentence, in the consolidation run record; they are
not silently folded into this document's counts.

## 5. Tree passes — executed 2026-12-27 (CN-INV completion)

The five passes above were executed on a processed tree at main
`1a4498cb14773559065ced167a2c2cda7c56b3ea` (merge of PR #302),
under the project owner's approval of that date. They live as code
— `scripts/consolidation-inventory.mjs` (operator entry point:
`npm run audit:inventory`, `--json` for the machine record) —
pinned by `tests/integration/consolidation-inventory.test.ts`, so
the counts below are re-derived on every run rather than copied
from this page. Results, as found:

1. **Dependencies vs imports.** 21 declared dependencies in the
   root manifest: 15 accounted by direct import somewhere in
   `src/`, `core/`, `web/src/`, `verifier/`, `scripts/`, `tests/`,
   or `mobile/src/`; 6 accounted as tooling or type packages
   (dependency-cruiser, knip, typescript via its `tsc` binary, and
   the three `@types/*` packages). None unaccounted; no import of
   an undeclared package. The Unused dependencies class is
   therefore established at **zero unused**, on this evidence —
   superseding §2's "not established".
2. **Endpoints.** The router as built carries **209 routes**
   (111 POST, 93 GET, 3 PATCH, 2 PUT), each with its access value
   recorded by the script's JSON record (11 public, 21 session,
   the remainder permission-gated, every value a permission the
   role map actually defines). This supersedes the 2026-12-04
   extraction of 128 recorded in §1; the per-route consumer
   mapping remains the interface-coverage test's (every route is
   called from the console or carries a documented exception
   there). docs/API.md's per-route list is still the 2026-12-04
   extraction and is due a regeneration against this count.
3. **Migrations.** Two independent ledgers, numbered separately:
   SQLite 32 files, numbers 001–014, 018, 021–037 (gaps at 015,
   016, 017, 019, 020); PostgreSQL 37 files plus `roles.sql`,
   numbers 001–004, 006–017, 023, 026–044 (gaps at 005, 018–022,
   024, 025). Correspondence between the dialects is by slug, not
   number: 31 slugs are shared; `v19_evidence` exists only in the
   SQLite ledger, and six slugs (including `roles`,
   `tenant_rls_empty_context`, `app_role_grants`) exist only in
   the PostgreSQL ledger. The gaps are unassigned numbers in each
   ledger's own sequence; no gap is filled or renumbered by this
   pass.
4. **Navigation reachability.** 21 page files under
   `web/src/pages/`; 20 dispatched console routes; **zero
   unreachable** — every dispatched route has an inbound link
   somewhere in `web/src`, and every page file is imported by the
   console (Readiness renders inside the Matter page rather than
   as a top-level route). The Unreachable features class is
   therefore established at zero, on this evidence.
5. **Background processes.** The complete set, as found: the
   dispatcher and scheduled-job loop (`src/server/proofspine/
   dispatcher.ts`, the tree's only timer-loop file), the
   standalone worker entry point (`aletheia worker` in
   `src/server/cli.ts`), scheduled execution jobs and outbox
   delivery leases (`src/server/proofspine/jobs.ts`), the key
   service signer (`src/server/crypto/key-service.ts`), and the
   transparency log (`src/server/proofspine/transparency-log.ts`).
   No other timer, worker, or scheduler construct exists in
   `src/server`.

**M0 quarantine, re-verified on the tree.** The three quarantined
terms occur 18 times, in exactly five files — the RFC registry
and design-lineage data and their two generators, plus the
inventory script that names them in order to check them. No
occurrence in the console surface (`web/src`), and no quarantined
construct exists as a code identifier anywhere in `src/`: the
residue remains registry data whose own notes carry the
quarantine, as §3 found. **Nothing was deleted or retired by
these passes.** Formal retirement of any residue item remains a
per-item decision for the project owner on an impact analysis,
as §3 states.
