# RFC-007 — Contradiction Propagation


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a clinic makes three decisions, each relying on the same intake document. Months later, staff learn that the document's fingerprint does not match, or its time stamp is invalid, or the signing key behind it was cancelled. Today, someone would have to search by hand to find every decision that used it, and some might never be found. This document proposes a signed map that records, for each case, which decisions relied on which documents and roles. When a check fails, the system follows the map and flags every affected decision and case for human review. It does not change, cancel, or remake any decision itself. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, clinic staff, reviewers, and the people whose cases were decided using the faulty evidence would be the ones affected.

### Summary

When a document or other piece of evidence is later found to be faulty, this plan keeps a signed map of which decisions relied on which documents. The map is built from signed records and is never the main record itself. The system then works through the map to list every affected decision, so staff can see how far the damage spreads instead of hunting for it by hand.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **Integrity Graph**: a graph of claims and entities (in the source material: Self / Institution / Narrative / Capital nodes) in which influence and contradiction propagate between connected nodes, modelled with reaction–diffusion dynamics (propagation coefficients, decay, and charge-like accumulation of unresolved contradiction).

### Problem

Verification in the baseline is point-in-time and point-in-object: a document hash verifies, or a timestamp token verifies, when it is checked. But decisions depend on documents. If a document that supported three decisions is later found to have a mismatched hash, an invalid timestamp, or a revoked signing key (a signing key that has been cancelled), nothing in the baseline automatically identifies those three decisions as affected. The blast radius of bad evidence is discovered manually, late, or never.

### Proposal

Maintain a **dependency graph** over four node types — **Matter, Role, Document, Decision** — with signed edges recording dependency ("this decision relied on this document", "this document was submitted under this role for this matter"). Edges are derived from, and reference, signed chain events; the graph is a materialised view, never a source of truth.

When a verification failure occurs for a node — a document hash mismatch, an RFC 3161 CMS/X.509 timestamp that fails verification, a signature that no longer verifies — a **propagation pass** walks dependent edges and raises a risk flag (RFC-006, confidence state `bruised`) on every dependent Decision and Matter, with the failing node and the path recorded. This is the source material's reaction–diffusion idea **simplified to what the existing RFC 9162 Merkle log (a public list where each entry is sealed so later changes show) and signed chain actually support**: deterministic breadth-first propagation over recorded dependencies, one hop per dependency layer, no continuous dynamics, no tuned coefficients. If the graph cannot justify a flag from signed edges, it does not raise one.

### Data model / schema

```jsonc
// GraphNode / GraphEdge — materialised from signed chain events
{
  "type": "graph_node",
  "nodeId": "node_<uuid>",
  "nodeKind": "document",              // matter | role | document | decision
  "ref": "string",                     // ID of the underlying object
  "createdByEventId": "ev_<uuid>"
}

{
  "type": "graph_edge",
  "edgeId": "edge_<uuid>",
  "fromNodeId": "node_<uuid>",         // dependent
  "toNodeId": "node_<uuid>",           // dependency
  "relation": "relies_on",             // relies_on | submitted_by | decided_in | supersedes
  "sourceEventId": "ev_<uuid>",        // the signed event that establishes this dependency
  "createdAt": "RFC3339"
}

// PropagationRun — signed chain event recording a blast-radius pass
{
  "type": "propagation_run",
  "runId": "pr_<uuid>",
  "trigger": {
    "nodeId": "node_<uuid>",
    "failureKind": "hash_mismatch",    // hash_mismatch | tsa_verification_failed | signature_invalid | key_revoked
    "verificationEventId": "ev_<uuid>",
    "detectedAt": "RFC3339"
  },
  "affected": [
    { "nodeId": "node_<uuid>", "nodeKind": "decision", "pathNodeIds": ["node_<uuid>"],
      "flagId": "flag_<uuid>" }        // RFC-006 flag raised for this node
  ],
  "maxDepth": 0,
  "nodesVisited": 0,
  "runBy": "stage:verify",
  "at": "RFC3339"
}
```

Invariants:

- Every edge cites a `sourceEventId` that establishes the dependency; an edge without a verifiable source event is not admitted to the graph.
- Propagation only *raises flags*. It never alters, invalidates, or re-decides a Decision — reassessment is a human process, normally via a ResolutionPath (RFC-001).
- A propagation run is itself a signed event, so the full blast-radius claim can be re-derived from the export by the offline verifiers.

### Gate & Proof Spine integration

- The graph adds **no new authority**. The gate does not consult the graph to authorise anything in this RFC; the graph's output is risk flags (RFC-006), which are advisory unless a separate policy (for example a Mint Guard configuration, RFC-002) chooses to weigh them.
- Underlying verification remains the baseline's: hashes against the signed chain, Merkle inclusion against the RFC 9162 log, timestamps as RFC 3161 CMS/X.509 objects. Propagation consumes verification *outcomes*; it does not reimplement verification.
- Verifier integration: both offline verifiers gain a graph check — from an export, rebuild the edge set from the cited source events, re-run the deterministic propagation for any recorded failure, and confirm the recorded `affected` set matches exactly.

### API sketch

```
GET    /api/v1/graph/nodes/{id}/dependents            -> 200 [GraphNode + path]
GET    /api/v1/graph/nodes/{id}/dependencies          -> 200 [GraphNode + path]
POST   /api/v1/graph/propagation-runs                 -> 201 PropagationRun (triggered by a verification failure event)
GET    /api/v1/matters/{id}/blast-radius              -> 200 latest PropagationRun affecting the matter, if any
```

Feature flag: `contradiction_propagation_enabled`, default off; graph construction may run in observe-only mode before flags are raised.

### Security & threat considerations

- **Edge forgery / graph poisoning:** because edges require signed source events, an attacker who can write to the graph store but not sign events cannot inject dependencies that verifiers will accept; a store-only edge is ignored and its presence is itself an integrity signal.
- **Denial-of-service by flag cascade:** a single widely-depended-upon document failing could raise very many flags. Mitigations: propagation records one run with the full affected set rather than independent flag storms; flag UI groups by run; severity of propagated flags is capped at `high` (a human sets `critical`).
- **False reassurance:** the graph only knows recorded dependencies. Absence of a flag means "no recorded dependency on known-bad evidence", not "this decision is sound". UI and export language must say so.
- **Cycles:** dependency cycles (A relies on B, B relies on A) are possible through supersession chains; propagation is depth-bounded and visited-set based, and cycle detection is part of graph construction tests.

### Tests & conformance

- Graph construction tests: edges derived from fixture event sets, including cycle cases and an edge with an unverifiable source event (must be excluded and logged).
- Propagation tests: linear chain (failure at depth 3 flags exactly the dependents above it); fan-out (one document, many decisions); diamond dependency (shared sub-dependency visited once); failure of a node with no dependents (empty affected set, run still recorded).
- Evidence v2 conformance vectors (checks that an export follows the shared Evidence v2 format): export containing a propagation run, re-derived identically by both offline verifiers; an export whose recorded `affected` set omits a dependent (both verifiers must reject); a forged edge inserted in the store (verifiers must reject the run that used it).
- Adversarial tests: trigger a propagation run citing a verification failure event that does not exist; attempt to use propagation to modify a decision record (no such code path — test asserts decisions are byte-identical after a run).

### Rollout

1. Graph construction in observe-only mode over existing event history; compare derived edges against known matter structures manually.
2. Propagation runs recorded but flags raised only in a review queue.
3. Flags raised directly (RFC-006 lifecycle), still advisory only.
4. Reassess after the first real verification-failure incident or one pilot cycle, whichever comes first.

### Non-goals

- No reaction–diffusion simulation, influence scoring, or continuous "charge" dynamics — the deterministic dependency walk replaces them.
- No automatic invalidation, reversal, or re-decision of any Decision.
- No graph-based authorisation: the gate never approves or refuses solely because of graph state under this RFC.
- No modelling of persons as graph nodes: Role is a functional capacity in a matter, not an identity profile (see RFC-004's exclusion of profiling).

### Open questions

- What is the right default `maxDepth`, given that deep propagation may flag matters only tangentially connected to the failed evidence?
- Should a propagation-raised flag notify the responsible partner/operator immediately, or surface at next matter access?
- How should superseded documents be handled: does dependency on a superseded-but-valid document warrant a flag, or only dependency on a *failed* one? (This RFC says: only failed.)

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
