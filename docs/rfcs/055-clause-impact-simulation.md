# RFC-055 — Clause Change Impact Simulation & Commit Gate


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a lawyer edits one clause in a contract — say, how long confidentiality lasts. That one change quietly affects four other clauses: the definition it relies on, the liability cap, the insurance requirement, the termination terms. In most systems she saves the edit and finds out later, if ever. This document proposes that before such an edit is accepted into the working record, the system must work out — from the map of how the document's clauses refer to and depend on each other — which other clauses the change touches, how serious the disturbance looks, and what review it needs. A change whose effects have not been worked out cannot be committed, the way a release cannot happen before its checks. The simulation does not judge whether the change is wise; it makes sure nobody makes it blind. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, drafters, reviewers, and anyone responsible for a document's consistency would use it.

### Summary

This proposes a required rehearsal before a clause in a governed document is changed: using the map of how clauses depend on each other, the system lists which other clauses the change touches and how serious the disturbance looks. A change whose effects have not been worked out cannot enter the working record. Nobody edits blind; the wisdom of the change stays with people.

### Source concept

The eleventh body of material — the **InfraR&D Cloud / Source Schema** canon — devotes its first engine, the **Clause Integrity Graph**, to legal consequence simulation: clause objects with dependencies, versions, and downstream impact, and a **ClauseImpactSimulation** carrying the changed clause, the proposed change's hash, the impacted clause set, an impact severity (`none | low | medium | high | critical`), review instructions, and a `commitAllowed` flag — with the engine's rule stated in code: a clause edit cannot commit without an impact simulation that clears, and the simulation's outcome is itself issued as a **ClauseImpactReceipt**. The substrate is already in this series: RFC-014's integrity graph carries the canon's ClauseNode and ClauseRelationEdge (adopted in the eighth review), and RFC-007 specifies how contradictions propagate along such edges after the fact. This RFC adds the missing tense: propagation computed *before* a change lands, as a condition of landing it. One element is bounded in adoption: the source routes simulated changes to personality-flavoured review lenses (its "Ti/Ni logic audit"); the routing adopted here is by work characteristic and clause class only, under the RFC-004 amendment recorded in this round — what kind of review a disturbance needs is a property of the disturbance, never of a person's type.

### Problem

RFC-007's contradiction propagation answers "this record now conflicts with that one — who is affected?" after a change exists. But the cheapest moment to learn about a clause change's blast radius is before it is committed, when the cost of the knowledge is a rehearsal rather than a repair. Governed documents — contracts under RFC-017's draft profile, policies, regulatory mappings under RFC-037 — are exactly the artefacts whose clauses interlock most densely, and whose inconsistencies are discovered latest and at the worst time: by a counterparty, a regulator, or a court. Today nothing in the series requires, or even records, a pre-commit impact pass: a drafter with proper authority can change a defined term and silently alter the meaning of eleven clauses that use it, and the record will show a clean, authorised edit. The failure is not malice or incompetence; it is that the system knows the dependency structure (RFC-014) and never consults it at the one moment it is decisive.

### Proposal

Specify **Clause Change Impact Simulation**: a deterministic pre-commit evaluation over the clause graph, required before a governed document's clause change enters the working record.

- **Trigger and input.** A proposed clause change (the clause, its current version, the proposed text's hash) against a document whose clauses and relations are recorded under RFC-014. The simulation input is the graph state at a named version — simulations cite the graph they ran against, so a simulation over a stale graph is visibly stale.
- **Computation.** The simulation walks the relation graph from the changed clause (refines, requires, limits, supersedes, conflicts — RFC-014's relation types) to a profile-set depth, and classifies each reached clause by disturbance kind: directly reworded by dependency (uses a changed defined term), condition altered (a clause it requires or that limits it changed), or merely adjacent. Severity is computed from the reached set by a registered rule (counts by kind and relation strength), never by a model's impression; where the graph is known incomplete — clauses without recorded relations — the simulation says so and treats unmapped reachability as its own finding, not as safety.
- **Commit gate.** A clause change may be committed to the working record only with a simulation over the current graph whose outcome the profile accepts: low severities commit with the simulation attached; higher severities require named review of the impacted set (recorded under RFC-039) before commit; `critical` — or any simulation reporting an incompletely mapped graph around the changed clause — blocks commit until the graph or the change is repaired. The commit, when it happens, cites the simulation; the simulation's record (the source's impact receipt) is the evidence the commit was not blind.
- **Simulation is not approval.** A cleared simulation says the effects were enumerated and the required review happened; it does not say the change is good, lawful, or consistent in substance — post-change, RFC-007's propagation and ordinary review still apply, and a contradiction the simulation missed is a finding about the graph, recorded as such.
- **The simulation authorises nothing.** It gates a *commit into the working record*, inside the Brain side of the boundary; it confers no release authority, and released artefacts still pass RFC-002's gate on all of its conditions.

### Data model / schema

```jsonc
// ClauseImpactSimulation — pre-commit, deterministic, cited by the commit
{
  "type": "clause_impact_simulation",
  "simulationId": "simulation_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "documentId": "document_<uuid>",
  "changedClauseId": "clause_<uuid>",
  "baseClauseVersion": 0,
  "proposedChangeHash": "sha256:…",
  "graphVersion": 0,               // RFC-014 graph state simulated against
  "impacted": [
    { "clauseId": "clause_<uuid>",
      "disturbance": "definition_dependency", // definition_dependency |
                                   // condition_altered | adjacent
      "pathRelationTypes": ["requires"] }
  ],
  "severity": "high",              // none | low | medium | high | critical
  "graphCompleteness": "complete", // complete | incomplete_around_change
  "requiredReview": { "reviewerRole": "string",
                      "impactedSetHash": "sha256:…" },
  "commitAllowed": false,          // per profile, given severity + review
  "packetId": "packet_<uuid>",
  "computedAt": "string"
}
```

Invariants:

- The same graph version, change, and severity rule produce the same impacted set and severity in every implementation (RFC-015); severity rules are registered configuration under RFC-026, versioned, and cited by each simulation.
- A commit record for a governed clause change that cites no simulation, or a simulation over a superseded graph version, is non-conformant on its face.
- The impacted set is computed from recorded relations only; an implementation that supplements the graph with model-inferred relations inside the simulation (rather than recording them as proposed graph amendments, reviewed as such) is non-conformant.
- Simulations are retained with the document's history, including simulations for changes that were abandoned — the record of what was considered and not done is part of the document's governance.

### Gate & Proof Spine integration

- RFC-014 supplies the graph; this RFC is its first load-bearing consumer at write time (RFC-007 consumes it at propagation time). Gaps the simulation exposes in the graph are repaired through the graph's own amendment discipline, and the repair rate is process evidence under RFC-046.
- RFC-017's legal draft profile is the first profile expected to require simulations (its documents are clause-dense by construction); RFC-037's citation bundles inherit the discipline when a mapped clause changes — a bundle citing a changed clause is flagged for re-verification, in the manner of RFC-052's anchor-stale state.
- The commit gate specified here is a working-record gate, deliberately weaker than and prior to RFC-002's release gate: it governs entry into the Binder (RFC-032), whose completeness state can require that committed clause changes carry their simulations.
- Review of high-severity impacted sets lands in RFC-039 supervision records, and a reviewer may always demand a simulation for a change a profile would have let through — the floor is the profile's, the ceiling is the reviewer's judgement.

### API sketch

```
POST   /api/v1/matters/{matterId}/documents/{documentId}/clause-changes/simulate
                                                   -> 201 Simulation over the
                                                      current graph (no commit)
POST   /api/v1/matters/{matterId}/documents/{documentId}/clause-changes
                                                   -> 201 Change committed —
                                                      requires a clearing
                                                      simulation reference
                                                      (and its required
                                                      review, where applicable)
GET    /api/v1/documents/{documentId}/simulations  -> 200 Simulations for the
                                                      document, incl. those
                                                      for abandoned changes
```

### Security & threat considerations

- **Graph starvation:** keeping relations unrecorded so simulations come back empty. Mitigation: incompleteness around the changed clause is itself a blocking finding; a document whose graph is persistently incomplete cannot use the simulation pathway at all, which makes starving the graph self-defeating.
- **Severity-rule capture:** a profile whose severity rule rates everything low. Mitigation: severity rules are registered claims (RFC-026) with versions cited per simulation; post-change contradictions (RFC-007) traceable to a change whose simulation said `low` are the exact evidence that indicts the rule, surfaced by RFC-046.
- **Simulation as rubber stamp:** reviewers clearing high-severity sets without reading them. Mitigation: the review is an RFC-039 record over a named impacted set — what was reviewed is enumerable, and supervision quality mechanisms (RFC-040) apply to it as to any approval.
- **Change splitting:** dividing one large change into many small ones, each simulating as low. Mitigation: simulations are computed against the graph *and* the working record's pending change set; profiles may require a combined simulation over all uncommitted changes to a document before any of them commits.

### Tests & conformance

- Impact vectors: graphs with known dependency structures (definition chains, condition webs, isolated clauses) yielding exactly the expected impacted sets and disturbance kinds.
- Severity vectors: reached sets at each severity boundary under a fixed rule; an incompletely mapped neighbourhood yielding the blocking completeness finding regardless of reached count.
- Commit vectors: commit without simulation (refused); commit citing a simulation over a superseded graph (refused); high-severity commit without the required review record (refused); the same with it (accepted, simulation cited).
- Determinism vectors: identical graph, change, and rule versions producing identical simulations across implementations (RFC-015).

### Rollout

1. Simulations computed and displayed on clause changes in pilot scopes, commit not yet gated: drafter sees the impacted set, and the project learns whether the graph is complete enough for the mechanism to mean anything.
2. Commit gating enabled per profile for documents whose graphs pass a completeness review; abandoned-change simulations begin accumulating as governance evidence.
3. Severity rules calibrated on the RFC-007 record (simulations that under-rated changes later contradicted), under RFC-026's amendment discipline, before any profile makes `critical` blocks unconditional.

### Non-goals

- The simulation does not assess legal merit, drafting quality, or substantive consistency of the change; it enumerates structural disturbance. A change can simulate clean and still be a bad change.
- No automatic repair is specified: the system never rewrites impacted clauses to restore consistency on its own motion; it reports, and people decide.
- This RFC does not extend RFC-014's graph schema; where the simulation needs relation information the graph lacks, that is an RFC-014 amendment proposal, not a silent extension here.

### Open questions

- What depth and relation-strength cut-offs keep impacted sets useful rather than exhaustive — the whole document is reachable from almost anywhere at depth five — and should those parameters be per document class?
- Should an abandoned change's simulation be visible to later drafters of the same document (as a warning about known-sensitive clauses), or is that a chilling record the series should not keep?
- How should simulations treat a change proposed by an advisory agent under RFC-017 — same gate, or a stricter default severity floor, given the change's author cannot explain it?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
