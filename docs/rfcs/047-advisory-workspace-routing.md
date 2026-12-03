# RFC-047 — Advisory Workspace Routing & Focus Snapshots


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a legal assistant preparing advice on a case with two hundred documents. A person can only hold a few things in mind at once, so they put the urgent items on the desk, file the rest, and — if they are careful — write down why each item was left in the file. This document proposes the same discipline for the software planner that prepares advice. For each case it keeps a small working set: which items it held in focus, which it set aside, the reason for each choice, and how full each category of material was against a fixed limit. The record is sealed so it cannot be quietly rewritten later, and any advice produced from it must name the record it came from. The categories are labelled after a psychology model of memory, but they are software categories — kinds of material on a desk — and nothing in this document measures or judges any person's mind. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers checking AI-prepared advice, and the staff who configure the planner, would use it.

### Summary

This proposes a bounded working set for the advisory planner: for each case, a sealed record of which items the planner held in focus, which it set aside and why, and how full each category of material was against a fixed limit. Any advice produced from the working set must cite the record, so a reviewer can see what the planner considered and what it never looked at.

### Source concept

The tenth body of ChessmanOS material — **Aletheia AI Liaise**, a bounded simulation layer for the canon's internal planner — models the planner's attention as a **cognitive workspace** (`cognitive-workspace.ts`, `workspace-router.ts`): material is sorted into seven channels (a routing channel, three channels named for a psychology model of working memory — spoken material, visual/structural material, and case context — and three operational channels: source memory, constraint memory, release memory), each channel carrying a fixed capacity (5, 7, 7, 9, 12, 8, 5 in the source). A deterministic router ranks candidate objects — release-critical first, then by salience — selects a working set (nine objects in the source), defers the rest, and emits a **focus record** (selected and suppressed object lists, a reason for each, and a routing note) and a hashed **snapshot** (per-channel loads with load ratios and overload flags, the working set, the deferred set, overload warnings), with `advisoryOnly: true` and `humanReviewRequired: true` as literal schema values. This RFC adopts the mechanism — bounded set, recorded reasons, sealed snapshot — and not the psychology: the channels are categories of *material*, and the source's own router note states the boundary this series requires, that routing "prevents the advisory layer from becoming release authority."

### Problem

The advisory planner's attention is currently implicit and unbounded. Nothing records which artefacts a piece of advice was actually produced from: the planner may have considered every contradiction in the matter or none of them, and the record cannot distinguish the two. Three failures follow. First, **silent omission**: a release-critical contradiction that never entered the planner's working set leaves no trace — the advice looks identical to advice produced with it in view. Second, **unbounded load**: as matters grow, the planner ingests everything, and the quality of its output degrades in ways nobody can observe, because load itself is never measured or recorded. Third, **irreproducibility**: two advisory runs over the same matter may attend to different material with no record of either selection, so a disputed recommendation cannot be replayed against what produced it (RFC-013's replay has nothing to bite on). Per RFC-031's novelty test, this RFC's target is a **capability improvement**: the planner's attention becomes a bounded, recorded, checkable artefact, instead of an unobservable internal state.

### Proposal

Adopt **workspace routing with focus snapshots** for advisory work on a matter.

- **Channels and capacities.** Candidate objects for advisory work are classified into the seven channels by kind of material. Each channel has a capacity limit held as **signed, versioned configuration** (RFC-015 discipline) — the source's values (routing 5, spoken material 7, structural material 7, case context 9, sources 12, constraints 8, release material 5) are recorded as starting points, not findings. A channel's **load** is computed, never asserted: active item count, capacity, load ratio (active ÷ capacity, clamped to [0,1]), and an overload flag set when the count exceeds capacity.
- **Deterministic selection.** The working set is selected by a fixed rule: release-critical objects first, then descending salience, up to a configured working-set size (nine in the source). The selection is a deterministic computation over recorded inputs (RFC-015), so both offline verifiers can recompute it. **Salience is an input with provenance**: whatever assigns a salience value — a stage service under RFC-004, by object class and state — records that assignment as part of the routed object set the snapshot cites; salience is never an unrecorded planner internal.
- **The focus record.** Every routing emits a focus record naming the selected objects, the **suppressed (deferred) objects**, a **reason for selection** and a **reason for suppression**, and a routing note. Suppression is deferral, never deletion: deferred objects remain in the chain, remain citable, and a human reviewer can pull any deferred object into focus — the pull is a new routing event, recorded like the first.
- **The snapshot.** The routing result is sealed as a snapshot: channel loads, the focus record, the working set, the deferred set, and overload warnings, under a canonical hash, as an Ed25519-signed chain event committed to the RFC 9162 Merkle log. The snapshot carries `advisoryOnly` and `humanReviewRequired` as fixed true values; a snapshot claiming otherwise is non-conformant on its face.
- **Citation.** Any advisory output produced from a working set cites its snapshot by hash, alongside its RFC-011 provenance record. An advisory output with no snapshot citation is uncited advice and is labelled as such wherever it surfaces.
- **Routing authorises nothing.** The workspace bounds what the planner *looks at*. It grants no authority, filters nothing out of the record, and changes no gate input: the gate continues to evaluate the full chain, not the planner's desk.

### Data model / schema

```jsonc
// CognitiveWorkspaceSnapshot — signed chain event; the routing result
{
  "type": "cognitive_workspace_snapshot",
  "snapshotId": "cws_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "channelLoads": [
    {
      "channel": "release_memory",   // central_executive | phonological_loop |
                                     // visuospatial_sketchpad | episodic_buffer |
                                     // source_memory | constraint_memory |
                                     // release_memory (see Proposal: kinds of material)
      "activeItemCount": 0,          // computed from the selected set
      "capacityLimit": 5,            // from the cited capacity configuration
      "loadRatio": 0.0,              // activeItemCount / capacityLimit, clamped [0,1]
      "overload": false              // activeItemCount > capacityLimit
    }
  ],
  "focus": {
    "focusId": "focus_<uuid>",
    "selectedObjectIds": ["string"],
    "suppressedObjectIds": ["string"],
    "reasonForSelection": "string",  // stated, never empty
    "reasonForSuppression": "string",// stated, never empty
    "routingNote": "string"
  },
  "workingSetObjectIds": ["string"],
  "deferredObjectIds": ["string"],
  "overloadWarnings": ["string"],
  "capacityConfigRef": "string",     // signed configuration the capacities came from
  "advisoryOnly": true,              // literal; any other value is non-conformant
  "humanReviewRequired": true,       // literal; any other value is non-conformant
  "snapshotHash": "sha256:<hex>",    // canonical hash over the snapshot material
  "createdAt": "RFC3339"
}
```

Invariants:

- Loads are recomputed from the selected set and the cited capacity configuration; a snapshot whose loads disagree with recomputation is non-conformant in both verifiers.
- Every candidate object presented to the router appears in exactly one of the working set or the deferred set; an object that vanishes between candidacy and snapshot invalidates the snapshot.
- A release-critical object may be deferred only when the working set is full of release-critical objects, and its deferral always raises an overload warning naming it; salience alone can never suppress a release-critical object silently.
- Snapshots are append-only: a re-routing is a new snapshot citing its predecessor, never an edit.

### Gate & Proof Spine integration

- The gate does not read workspace state to authorise anything, and no gate condition is relaxed by a tidy desk: evaluation is over the full signed chain exactly as elsewhere.
- The gate's admissibility discipline extends by policy: where a deployment's policy requires it, an advisory output presented as a decision input must cite a snapshot whose recomputation verifies, in the same way RFC-011 provenance is required — the citation makes the input *admissible for consideration*, never authoritative.
- Overload warnings travel with the output: a console or packet that presents advice produced under an overloaded snapshot must present the warning with it (RFC-018 verify-before-dependence applies to the display as much as to the data).
- Snapshots are inputs to RFC-013 replay: a counterfactual re-run re-routes under the cited capacity configuration and reports any selection divergence as part of the replay result.

### API sketch

```
POST   /api/v1/matters/{matterId}/advisory/workspace        -> 201 CognitiveWorkspaceSnapshot
                                                                 (routing run under the
                                                                 cited capacity config)
GET    /api/v1/matters/{matterId}/advisory/workspace/latest -> 200 CognitiveWorkspaceSnapshot
POST   /api/v1/matters/{matterId}/advisory/workspace/{snapshotId}/focus
                                                            -> 201 CognitiveWorkspaceSnapshot
                                                                 (human pull of deferred
                                                                 objects; new snapshot)
POST   /api/v1/matters/{matterId}/advisory/workspace/{snapshotId}/verify
                                                            -> 200 Recomputation report
                                                                 (verifier path)
```

### Security & threat considerations

- **Salience flooding:** an actor (or a buggy extractor) submits many high-salience trivia to crowd a contradiction out of the working set. Mitigation: release-critical objects rank before all salience, a crowded-out release-critical object raises a named overload warning, and the deferred set is part of the sealed record — the crowding is visible, not silent.
- **Suppression as censorship:** routing used to keep inconvenient material away from reviewers. Mitigation: suppression defers planner attention only; the object remains in the chain, in the binder (RFC-032), and in every export; the focus record's stated suppression reason is itself reviewable, and human pull is a first-class operation.
- **Capacity weakening:** limits raised by configuration edit until overload can never trigger. Mitigation: capacities are signed, versioned configuration; every snapshot cites the configuration it ran under, so a loosened desk is visible in the record it produced.
- **Snapshot substitution:** advice paired after the fact with a more favourable snapshot. Mitigation: the citation is by hash in the output's RFC-011 provenance record, created at generation time by the generating stage identity; a mismatched pair fails verification.

### Tests & conformance

- Evidence v2 conformance vectors: a fixed candidate set with known salience and criticality (selection, loads, and hash agree under both verifiers); a set overflowing the routing channel (overload flag and warning present); a set in which a release-critical object is deferred by capacity (named warning present; without the warning the vector must fail).
- Adversarial tests: a candidate object omitted from both sets (snapshot rejected on recomputation); a snapshot with `advisoryOnly` false (rejected on its face); salience values altered after routing (recomputation diverges, snapshot invalid).
- Property test: for randomised candidate sets, the JavaScript and Python verifiers' recomputed selection and loads equal the snapshot's, byte for byte on the canonical form.

### Rollout

1. Routing runs in observation mode behind the feature flag: snapshots recorded and exported, no citation required, divergences between the working set and what reviewers actually used logged for evaluation.
2. Citation required: advisory outputs entering a matter as decision inputs must cite a verifying snapshot (policy-gated, per matter type).
3. Overload surfacing enabled in consoles: warnings displayed with the advice they qualify, under RFC-018's rules.

### Non-goals

- No model of any person's mind: the channels are categories of material for a software planner. Nothing here measures, infers, or scores a human being's attention, memory, competence, or state — the standing bar on profiling (RFC-004) applies unchanged, and the psychology vocabulary is retained only as channel labels with the operational meanings stated in the Proposal.
- Routing never filters the record: every candidate object remains in the signed chain and available to the gate, to reviewers, and to export, whether or not the planner looked at it.
- The workspace is not a second binder: RFC-032's binder is the matter's working packet and completeness state; the workspace is the planner's attention over a task. The two cite each other; neither absorbs the other.

### Open questions

- What capacity values should ship per channel for the pilot, and what pilot evidence (under an RFC-009 pre-registered plan) would justify changing them?
- Should the working-set size vary by matter type or task kind, and if so, is that variation configuration or a property of the routing request?
- Who may assign salience above the release-critical threshold classes — is salience ever a human-set field, and if so how is that assignment attested?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
