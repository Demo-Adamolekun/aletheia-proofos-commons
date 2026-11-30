# RFC-014 — Integrity Graph Schema


### Status

Proposal. Tier 1 — build next.

### In plain words

Think of a clinic's files as a web of connected facts: a case links to a rule, a rule links to a person who approved a step, and each link should point to the proof behind it. Today those facts live in separate places with no shared format, so a simple question — every decision that changed this clause, and what actually happened — cannot be answered from one place.

This document sets out one shared format for that web: nineteen kinds of item, the links between them kept as records that must list their proof, changes saved as new versions rather than edits, and private fields labelled and hidden before any model sees them. A change with no proof behind it cannot be entered at all.

This is a proposal on paper, not something the software does today. The format records claims about what happened; it cannot approve or authorise anything by itself. Only the existing gate can change what may be released.

If built, it would be used by the teams building the system's other features, and would affect every case, clause and approval stored in it.

### Summary

Sets one shared map for cases, people, rules and proof: nineteen item kinds, all sharing basic fields, and links between items are records listing the proof packets behind them. Changes make a new version, never edit the old one. Fields carry a privacy label and are blacked out before any model sees them. No change can be recorded without a proof packet behind it. RFC-007 rules operate over it.

### Source concept

The Santa Barbara Legal Clinic's proprietary ChessmanOS **Integrity Graph Nodes Version 1** specification: a canonical node (one item in the map, such as a case or a clause) and relationship model so that the kernel services, the proof ledger, and the Console "can read and write the same living map" — first-class graph objects for policy, behaviour, people, structure, and proof, with versioned facts, lineage, tenant isolation, and sensitive fields scoped and redactable before any model sees them.

### Problem

RFC-007 specifies contradiction *propagation behaviour* — what happens when a document hash (a short code that changes if the document changes) or timestamp fails verification — but it assumes a graph to propagate over, and no RFC defines that graph's data model. Today the objects RFC-007, RFC-010, and RFC-013 reason about (cases, clauses, packets, flags, approvals) live in the signed chain and in service-local stores with no shared schema: no common identity, no versioning rule, no sensitivity labelling, and no uniform way to say which proof packet justifies a given relationship. Without a canonical schema, each read model (a prepared view of the records, made for one purpose) invents its own joins, lineage questions ("every decision that changed this clause, and what actually happened") cannot be answered from one model, and a graph store migration would have to reverse-engineer semantics from four different features. The schema needs to be specified before the behaviour layered on it hardens.

### Proposal

Adopt a single canonical **Integrity Graph Schema** as the data-model foundation under RFC-007:

- **Node taxonomy.** Nineteen node types: Case, Clause, Actor, Role, Department, Policy Document, Behavior Event, Resolution Path, Witness, Approval, Proof Packet, Metric Snapshot, Shadow Flag, Risk Entropy Bucket, Narrative Element, Ritual, System Connector, Integration Health, Console Card.
- **Shared node fields.** Every node carries `tenant_id`, `node_id`, `created_at`, `updated_at`, `version_id`, and optional `lineage_parent`, `sensitivity`, and `tags`, plus its type-specific fields.
- **Edges as first-class objects.** Relationships are stored as objects (an edge is the recorded link between two items) with their own `edge_id`, `from_id`, `to_id`, `edge_type`, `created_at`, an **evidence list of Proof Packet IDs**, and optional `confidence` — never as bare foreign keys. The named edge taxonomy includes `case_has_clause`, `case_has_event`, `case_has_path`, `case_has_packet`, `clause_refines_clause`, `clause_conflicts_clause`, `clause_supersedes_clause`, `clause_applies_to_case`, `actor_belongs_department`, `actor_has_role`, `actor_witnessed_packet`, `actor_approved_path`, `path_selected_for_case`, `path_executes_against_clause`, `event_caused_flag`, `packet_updates_metrics`, `packet_confirms_action`, `packet_links_document`, `narrative_embeds_ritual`, `ritual_applies_department`, `connector_feeds_event`, and `health_reports_connector`.
- **Versioning by supersession.** A change to a node creates a new node version with `version_id` incremented and `lineage_parent` pointing at the prior version. In-place edits to graph facts are prohibited. Queries default to the latest version per tenant unless a time bound is given.
- **Sensitivity and redaction.** Field-level sensitivity is one of `public`, `internal`, `confidential`, `restricted`. Redaction rules run before any model call (see RFC-011 and the redaction-receipt amendment recorded in the series README); packet exports filter restricted fields unless a legal scope explicitly allows inclusion.
- **Packet-binding rule.** Every write that changes institutional state must cite at least one Proof Packet ID in the evidence list of the edges it creates or the version it supersedes. A state change with no packet behind it is not representable in this schema.
- **Lifecycle rules.** Case status transitions, Resolution Path selection/execution/verification, and Shadow Flag raising/decay/clearing occur **only** through packets that record the transition; the graph never transitions state on its own.

RFC-007's propagation rules operate over this schema unchanged; this RFC defines the model, RFC-007 defines behaviour over it.

### Data model / schema

```jsonc
// Node — shared envelope; type-specific fields sit alongside
{
  "tenant_id": "TEN_001",
  "node_id": "CL_417_v1",               // stable per version; version carried in version_id
  "node_type": "clause",                // case | clause | actor | role | department |
                                        // policy_document | behavior_event | resolution_path |
                                        // witness | approval | proof_packet | metric_snapshot |
                                        // shadow_flag | risk_entropy_bucket | narrative_element |
                                        // ritual | system_connector | integration_health | console_card
  "version_id": 1,
  "lineage_parent": "node_id | null",   // prior version, if this supersedes one
  "sensitivity": "internal",            // public | internal | confidential | restricted (default ceiling;
                                        // individual fields may be labelled stricter)
  "tags": ["string"],
  "created_at": "RFC3339",
  "updated_at": "RFC3339",
  // type-specific fields, e.g. for a clause:
  "clause_id": "CL_417",
  "source_uri": "string",
  "text": "string",
  "effective_at": "RFC3339",
  "jurisdiction": "string",
  "risk_category": "string",
  "policy_code_ref": "string | null"
}

// Edge — first-class object, never a bare foreign key
{
  "tenant_id": "TEN_001",
  "edge_id": "E_CASE_CLAUSE_001",
  "from_id": "CASE_2025_001",
  "to_id": "CL_417_v1",
  "edge_type": "case_has_clause",       // one of the named taxonomy
  "created_at": "RFC3339",
  "evidence": ["PKT_2025_000430"],      // Proof Packet IDs; >= 1 for state-changing edges
  "confidence": 0.92                    // optional; required for inferred edges
}
```

Invariants:

- Primary identity is (`tenant_id`, `node_id`, `version_id`); no query crosses tenants.
- A superseding version must set `lineage_parent`; a node with a `lineage_parent` must have a strictly greater `version_id` than its parent.
- An edge whose creation changes institutional state must have a non-empty `evidence` list whose packet IDs resolve to Proof Packet nodes in the same tenant.
- A lifecycle transition (Case, Resolution Path, Shadow Flag) is valid only if a packet recording it exists and is cited.

### Gate & Proof Spine integration

- The graph is a **derived, rebuildable store over the signed chain**, not a second source of truth: every node version and edge traces to Ed25519-signed (signed with a digital signature method that makes later changes detectable) chain events and Proof Packets, and the graph can be rebuilt from the chain and checked against it.
- Proof Packet nodes bind to the existing packet format: their `hash`, Merkle root (the single seal value covering a whole set of records, so any change shows), and signature set are the packet's own; graph writes cite packet IDs, they do not re-sign content.
- RFC-007's verification-driven flagging reads this schema: when a packet fails verification under the offline JavaScript or Python verifier, propagation walks the named edges from the affected Document/Decision nodes.
- The schema authorises nothing: creating nodes or edges records claims about state; only the server-decides gate changes releasable state, and lifecycle transitions require the packet the gate issued.

### API sketch

```
POST   /api/v1/graph/nodes                       -> 201 Node (new version; supersedes via lineage_parent)
GET    /api/v1/graph/nodes/{nodeId}              -> 200 Node (latest version; ?at=RFC3339 for time-bound)
GET    /api/v1/graph/nodes/{nodeId}/versions     -> 200 [Node] (full lineage)
POST   /api/v1/graph/edges                       -> 201 Edge (evidence list validated against packets)
GET    /api/v1/graph/nodes/{nodeId}/edges        -> 200 [Edge] (?type= filters by edge_type)
POST   /api/v1/graph/rebuild                     -> 202 (rebuild derived graph from signed chain; admin)
```

### Security & threat considerations

- **Unbacked state changes:** a writer asserting a relationship or transition with no packet. Mitigation: the packet-binding rule is enforced at write time — empty or unresolvable evidence on a state-changing edge is rejected, not flagged after the fact.
- **Lineage forgery:** a superseding version pointing at an unrelated parent to launder history. Mitigation: `lineage_parent` must reference an existing version in the same tenant, and lineage walks are reproducible by the verifiers from the chain.
- **Sensitivity leakage to models:** confidential or restricted fields reaching a model call through a graph query. Mitigation: redaction runs on graph reads destined for model contexts, the stricter of node-level and field-level labels wins, and redaction receipts are recorded (see the series README amendments).
- **Cross-tenant contamination:** shared `node_id` values across tenants. Mitigation: tenant is part of primary identity everywhere; there is no tenant-less query path.
- **Inferred edges presented as fact:** model-suggested relationships stored indistinguishably from attested ones. Mitigation: inferred edges must carry `confidence` and cite the packet that recorded the inference; attested and inferred edges are distinguishable in every read model.

### Tests & conformance

- Evidence v2 conformance vectors (standard test examples the result must match): a node supersession chain of length ≥ 3 (verifiers must resolve latest and time-bound versions identically); a state-changing edge with an empty evidence list (must be rejected); an edge citing a packet from another tenant (must be rejected); a lifecycle transition with no recording packet (must be rejected).
- Replay test: rebuild the graph from the signed chain for a fixture tenant and diff against the live graph — node versions, edges, and evidence lists must match exactly.
- Redaction test: a graph read for a model context over nodes containing restricted fields returns those fields redacted, with a receipt recorded.
- Property test: for random versioned-node fixtures, latest-version and time-bound queries agree between the service and an independent reimplementation of the versioning rule.

### Rollout

1. Schema published; new writes from RFC-001/RFC-006 features carry the shared envelope and packet citations.
2. Existing chain data backfilled into the graph as a derived store; rebuild-diff test runs in CI.
3. RFC-007 propagation and RFC-018 read models switch to the schema as their only graph interface.

### Non-goals

- No choice of graph database is mandated: the schema is storage-neutral and can be implemented over the existing Postgres store; a dedicated graph store is a deployment decision, not part of this RFC.
- No graph-neural-network or learned inference over the graph is specified; inferred edges are recorded, not computed, here.
- The graph is not a public API surface: external consumers interact through RFC-018 read models and RFC-010 exports, not raw graph queries.

### Open questions

- Should `confidence` be required on all edges, or only inferred ones?
- What retention applies to superseded versions once a scope closes — full lineage forever, or archival after a defined period?
- Should Narrative Element and Ritual node types remain in the core schema, or move to a profile extension if no core feature consumes them?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
