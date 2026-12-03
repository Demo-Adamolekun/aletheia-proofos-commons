# Build Spec — Clause Integrity Graph (RFC-014 + RFC-052, RFC-055; RFC-007 staged)

**Status:** Build specification for the batch-2 PRs of the Build Everything programme (owner direction, 2026-12-03: all five IP families and all RFCs are in build).
**Governing specifications:** RFC-014 (Integrity Graph Schema), RFC-052 (Source Lineage Anchors & Extraction Provenance), RFC-055 (Clause Change Impact Simulation & Commit Gate). RFC-007 (Contradiction Propagation) is **staged** by this batch — see §7. This document specifies the builds; it does not re-specify the RFCs. Where a build implements a subset, the subset and the reason are stated.

## 1. What this batch builds, in order

1. **PR-A — the graph and its anchors (RFC-014 + RFC-052).** A tenant-scoped graph store over the existing async store: versioned nodes in RFC-014's nineteen-type taxonomy, first-class edges in its named taxonomy with the packet-binding rule enforced at write time, sensitivity labelling with redaction-before-model reads that leave receipts, and RFC-052 source lineage anchors over the content-addressed source artefacts this system already keeps (`contents`, addressed by SHA-256): anchors created at extraction time, verification by recompute, the citation rule for facts and claims, and the anchor-stale cascade when a source is superseded.
2. **PR-B — the rehearsal before a clause changes (RFC-055), stacked on PR-A.** A deterministic impact simulation over the clause relations PR-A records, a registered severity rule, and a commit gate: a governed clause change enters the working record only through a simulation over the current graph, with named review of high-severity impacted sets and a hard block on critical.
3. **RFC-007 — staged, not built (§7).** The propagation engine's records (ContradictionRecord and its dispositions) are PR #7's branch, which is unmerged and owned by the merge-sequence workstream. Building the engine on main now would fork those records. The staging note in §7 records the design and the exact unblock condition.

## 2. RFC-014 — the graph store

Module: `src/server/graph/integrity-graph.ts`. Tables (migration SQLite 019 / PG 024 — the next pair above every claim in the migration claim map: main to 010/013, packages to 015/018, the phases renumber block at 016–017 / 020–022, batch 1 at 018/023): `graph_nodes`, `graph_edges`, `graph_redaction_receipts`.

- **Nodes.** Shared envelope exactly as RFC-014 specifies: `tenant_id`, `node_id`, `version_id`, `lineage_parent`, `sensitivity`, `tags`, timestamps, plus type-specific fields carried as a JSON object with an optional per-field sensitivity map. Primary identity is (`tenant_id`, `node_id`, `version_id`); there is no tenant-less query path. The nineteen node types are a closed set; an unknown type is refused.
- **Versioning by supersession.** A node's versions form a chain through `lineage_parent` (which names the prior version's `node_id`). Creating a version whose parent does not exist in the same tenant is refused; a superseding version's `version_id` must be strictly greater than its parent's. "Latest" and time-bound resolution walk the chain deterministically (greatest `version_id`, then `created_at`, then `node_id`), so two readers resolve the same version from the same rows.
- **Edges as first-class objects.** `edge_id`, `from_id`, `to_id`, `edge_type` from RFC-014's named taxonomy (closed set), `created_at`, an evidence list of Proof Packet IDs, and optional `confidence`. **Packet-binding rule, enforced at write time:** every edge must cite at least one packet ID, and every cited ID must resolve to a `proof_packet` node in the same tenant — an empty list, an unresolvable ID, or a packet from another tenant is refused, never flagged after the fact. An edge marked inferred must carry `confidence`; attested and inferred edges are distinguishable in every read.
- **Sensitivity and redaction.** Levels `public < internal < confidential < restricted`; a field's effective label is the stricter of the node's ceiling and its per-field label. A model-context read returns fields labelled `confidential` or `restricted` replaced by a redaction marker and records a receipt (node, version, fields redacted, purpose, time) in `graph_redaction_receipts`.
- **Graph version.** A tenant's graph version is its count of node versions plus edges — a deterministic, monotonically increasing number that RFC-055 simulations cite to prove they ran against current state.
- **The graph authorises nothing.** It records claims about state; only the release gate changes releasable state. This module writes only to its own tables.

## 3. RFC-052 — source lineage anchors

Module: `src/server/graph/source-anchors.ts`. Tables (same migration pair): `source_anchors`, `anchor_verifications`, `anchor_citations`, `source_supersessions`.

- **Sources.** A source artefact is a row of the existing content-addressed store: `sourceId` is the caller's logical identifier for the artefact within a matter, and `sourceContentHash` pins the exact version anchored into — a `contents` row with that hash must exist at creation, or the anchor is refused. Anchoring into "the current version, whatever it is" is non-conformant and has no representation here.
- **Anchor content.** Matter, source, location (character range and/or line range over the source text — at least one coordinate system is required; a structural selector may accompany them and is recorded as given), the extracted text's SHA-256 (computed server-side from the extracted text the caller supplies), the extraction method (`human | model | hybrid`), the extracting actor, the model run reference where the method involves a model, and the packet the anchor belongs to (recorded, in the manner of RFC-011 provenance).
- **Method discipline.** A `model` or `hybrid` anchor must name a model run; a `human` anchor must not (the RFC's method vectors: a human-method anchor naming a model run is non-conformant). Hybrid names both actor and run.
- **Verification.** Recompute the extracted text's hash from the source at the recorded coordinates and compare. Result is one of `match | mismatch | source_absent`, recorded as a separate verification record with the verifier's identity. A mismatch states the mismatch only — never a guess at which of the three causes (source changed, coordinates wrong, extraction wrong) applies.
- **Citation rule.** A citation records a subject (kind + id, e.g. a fact or a claim) resting on extracted text or asserted without extraction. Basis `extracted` requires at least one anchor on the same matter — a citation claiming extracted text with no anchor is refused at record time. Basis `asserted` requires the asserted basis in words and forbids anchors: the absence of an anchor must visibly mean "not extracted", never "extracted but unrecorded".
- **Supersession cascade.** A source supersession record (matter, source, from-hash, to-hash, rationale, recorded by) applies RFC-035's correction discipline to sources. The anchor-stale set is derived deterministically from it: every anchor pinned to the superseded hash, and every citation resting on those anchors. Anchor-stale content is listed as such; re-anchoring is a new anchor, and the old one remains in the record. **Reconciliation (recorded):** RFC-035's own records are PR #27's vehicle; this module's supersession record is the anchor-domain application of the same discipline, and the two reconcile when PR #27 merges — the derivation rule (same input, same stale set) is the shared contract.

## 4. RFC-055 — clause change impact simulation (PR-B)

Module: `src/server/graph/impact-simulation.ts`. Tables (migration SQLite 020 / PG 025, claimed by PR-B above PR-A's pair): `clause_impact_simulations`, `clause_impact_reviews`.

- **Input.** A proposed clause change: the clause (resolved to its latest version), the proposed text (hashed into the record), against the tenant's current graph version. A simulation cites the graph version it ran against; a commit citing a simulation over a superseded graph version is refused on its face.
- **Computation.** A deterministic breadth-first walk from the changed clause over recorded clause relations only — `clause_refines_clause`, `clause_conflicts_clause`, `clause_supersedes_clause`, `clause_applies_to_case` — to depth 3. Each reached clause is classified: `definition_dependency` (it refines the changed clause, or is reached through a refines edge at depth 1), `condition_altered` (reached through a conflicts or supersedes edge), or `adjacent` (everything else reached). No model-inferred relation is ever supplemented inside a simulation.
- **Completeness.** If the changed clause's chain has no recorded relations at all, the simulation reports `incomplete_around_change` — unmapped reachability is a finding, not safety.
- **Severity.** Computed by the registered rule `clause-impact-severity/v1`, cited by every simulation: `critical` when the graph is incomplete around the change; `high` when any reached clause is `condition_altered` or the impacted set has five or more clauses; `medium` when any is a `definition_dependency` or the set has three or more; `low` when the set is non-empty; otherwise `none`. Severity is a label computed from counts by kind under a versioned rule — never a model's impression, and never a score of a person.
- **Commit gate.** `commitAllowed` is false for `critical` (until the graph or the change is repaired) and for `high` until a named review of the exact impacted set is recorded (a review record naming the reviewer and the impacted set's hash). Committing creates the clause's new version through the RFC-014 module, citing the simulation in the new version's fields; simulations are retained whether or not the change is ever committed, including abandoned ones.
- **Simulation is not approval.** A cleared simulation says the effects were enumerated and the required review happened. It confers no release authority; released artefacts still pass the release gate on all of its conditions.

## 5. API and permissions

This codebase's route conventions apply (the RFCs' `/api/v1` sketches are not adopted). New permissions: `graph.read` (admin, auditor), `graph.manage` (admin) — the same role discipline as batch 1's learning signals. Tenant scope resolves from the caller's `user_tenants` memberships (falling back to the seeded `default` tenant); a requested tenant outside membership is refused.

| Route | Access | Behaviour |
|---|---|---|
| `GET /api/graph/nodes` | `graph.read` | Latest version of each node in the tenant (`type` filter) |
| `POST /api/graph/nodes` | `graph.manage` | Record a node version (new node, or superseding via `lineageParent`) |
| `GET /api/graph/nodes/:nodeId` | `graph.read` | The chain's latest version (or `?at=` time-bound) |
| `GET /api/graph/nodes/:nodeId/versions` | `graph.read` | The full lineage chain |
| `GET /api/graph/nodes/:nodeId/edges` | `graph.read` | Edges touching the chain (`type` filter) |
| `POST /api/graph/edges` | `graph.manage` | Record an edge; evidence validated against packets at write time |
| `POST /api/graph/nodes/:nodeId/model-view` | `graph.read` | The node redacted for a model context; records the redaction receipt |
| `POST /api/graph/matters/:matterId/anchors` | `graph.manage` | Record an anchor at extraction time |
| `GET /api/graph/matters/:matterId/anchors` | `graph.read` | Anchors on a matter (`sourceId` filter) |
| `GET /api/graph/anchors/:anchorId` | `graph.read` | One anchor with its verification records |
| `POST /api/graph/anchors/:anchorId/verify` | `graph.manage` | Recompute and record a verification |
| `POST /api/graph/matters/:matterId/citations` | `graph.manage` | Record a fact/claim citation under the citation rule |
| `POST /api/graph/matters/:matterId/source-supersessions` | `graph.manage` | Record a source supersession (RFC-035 discipline for sources) |
| `GET /api/graph/matters/:matterId/anchors/stale` | `graph.read` | The derived anchor-stale anchors and citations |
| `POST /api/graph/simulations` | `graph.manage` | Compute and retain a clause impact simulation (PR-B) |
| `GET /api/graph/clauses/:nodeId/simulations` | `graph.read` | Simulations recorded for a clause chain (PR-B) |
| `POST /api/graph/simulations/:simulationId/reviews` | `graph.manage` | Record the named review of a simulation's impacted set (PR-B) |
| `POST /api/graph/simulations/:simulationId/commit` | `graph.manage` | Commit the simulated change as the clause's new version (PR-B) |

## 6. Surfaces

- **Console / web app:** `#/graph` — the Integrity graph view: nodes and their lineage, edges with their evidence, a model-context redacted view, the anchors panel (record, verify, citations, supersessions, the stale list), and (PR-B) the clause impact section (simulate, review, commit). EN/ES throughout. The standing notice is part of the view: the graph records claims about state and authorises nothing; an anchor proves where words came from, not that they are true.
- **Live demo:** after merge, the standing republish + fresh-visit verification (a main-chat step) completes the batch's definition of done.
- **Mobile contract:** the graph and anchor JSON objects are the contract — read-only rendering of node lineage, edges with evidence, anchor verification states, and simulation outcomes, placed with the app's matter/activity surfaces when its scaffold reaches them. No mobile-side writes in this contract (recording stays a console act). As with batch 1, the new strings flow into the generated mobile locale artifacts in the same PR; the app describes the feature only once a merged mobile build actually renders it.
- **Description:** README showcase and the landing page carry the feature from these PRs, and the landing page's Design Lineage line records the Clause Integrity Graph family as in build. Clinic-website copy is a follow-on owned by the clinic workstream.

## 7. RFC-007 — staged (recorded decision)

**What is staged:** the contradiction propagation engine — deterministic breadth-first propagation over recorded dependencies, raising RFC-006 lifecycle flags on affected decisions and matters, with propagation runs as signed records.

**Why staged:** the engine propagates *contradiction records*, and those records — `ContradictionRecord`, its dispositions, and the gate's conditional contradictions check — are PR #7's branch (`feat/proof-object-completeness`), which is unmerged and owned by the merge-sequence workstream. The programme plan (§4) records batch 2's dependency on PR #7's records, and the coordination rule is to stage rather than collide. Building a second contradiction record on main would fork the object the gate checks.

**What batch 2 already gives it:** PR-A's graph is the substrate RFC-007's own text assumes ("RFC-007 specifies propagation behaviour… over this schema"): dependency edges over the RFC-014 store, derived from signed records, with the packet-binding rule keeping unbacked edges out. Batch 1's deferred `recurring_contradiction` learning signal names this same record source.

**Unblock condition and first steps when PR #7 merges:** (1) map PR #7's contradiction records onto graph nodes/edges as a derived view (never a second source of truth); (2) implement the propagation pass as a pure function over the derived edge set, with the RFC's conformance cases (linear chain, fan-out, diamond, cycle, no-dependents) as tests; (3) record propagation runs and raise flags in the RFC-006 lifecycle states, behind the RFC's feature flag, default off, observe-only first per its rollout.

## 8. Tests

- **Unit (pure helpers):** chain resolution (latest and time-bound over a ≥3-length supersession chain, identical results from a reimplementation of the rule); redaction (stricter label wins; confidential/restricted fields redacted, others untouched); anchor span extraction and hashing (character and line coordinates); the stale-set derivation (same supersession input, same set); (PR-B) the impact walk over known dependency structures (definition chains, condition webs, isolated clauses) and the severity rule at each boundary.
- **Integration (API):** unauthenticated 401; roles without `graph.read`/`graph.manage` refused; node create + supersede chain; lineage parent from another tenant refused; edge with empty evidence refused; edge citing an unresolvable or cross-tenant packet refused; inferred edge without confidence refused; model-view redaction with receipt; anchor create + verify match; one-character extraction difference → mismatch; verification of an anchor whose source is absent → `source_absent`; citation claiming extracted text without an anchor refused; asserted citation accepted and visibly anchor-free; human anchor naming a model run refused; source supersession → the exact stale set; (PR-B) commit without a clearing simulation refused by construction, commit over a superseded graph refused, high-severity commit without the review record refused and with it accepted, critical blocked.
- The interface-coverage and i18n-parity suites cover the new routes and strings by construction.
