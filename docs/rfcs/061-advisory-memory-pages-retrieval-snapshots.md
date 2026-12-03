# RFC-061 — Advisory Memory Pages, Resolvers & Retrieval Snapshots

### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Advisory systems remember things: summaries of what an institution has learned about a case, a policy, a recurring pattern. In most systems that memory is a pile of notes nobody governs — a summary can be quietly rewritten, a plan can rest on search results nobody recorded, and a helpful note can harden into "what we know" without ever being checked. This document proposes governing that memory like everything else in the system. Each memory page keeps two layers apart: a summary of current understanding that may be rewritten, above a history that may only grow. Lookup runs through recorded rules. Every search that grounds a plan leaves a snapshot of exactly what was shown, and snapshots expire — a plan built on an expired snapshot is sent back for a fresh search. And nothing in the memory becomes proof by being copied: it climbs a ladder of source checks, human review, and the usual release machinery, or it stays advice. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself.

### Summary

This proposes governing the advisory layer's own memory: pages holding a mutable summary of current understanding above an append-only, source-anchored history; resolver records governing how pages are found, merged, and aged; and retrieval snapshots that record exactly what an advisory run was shown — and must be rejected once stale.

### Source concept

The fourteenth body of material — the Aletheia AI extraction package — carries a memory pattern it names **GBrain**: every piece of knowledge has one primary home; a resolver is read before anything is created; and each page holds "Compiled Truth" above a divider with an append-only Timeline below it, over an entity registry, a fact store, an event ledger, and a relationship graph. The same package's hardening layer specifies the pattern as enforceable objects: a **ChessmanPage** contract (the long-lived advisory memory object — "It is not proof"), **resolver governance** (each resolver defining page class, matching, alias, and conflict rules, a staleness threshold, source priority, and promotion eligibility), a **RetrievalSnapshot staleness policy** (time limits per retrieval class, refresh triggers, and a planner rule: reject stale snapshots), a **RetrievalSnapshot excluded source set** (sources withheld, with reasons), a **Brain writeback boundary** (the stores the advisory layer may and may not write), a **Brain to Proof Promotion Ladder** (the rungs advisory content must climb to become proof-relevant), and **care jobs** (low-authority maintenance producing advisory signals only). Two companion documents corroborate the boundary from other sides: the Agent Counselor canon places the memory functions in its internal architecture layer, not the public product; and the Aletheia AI V3 API package states the writeback boundary as a dependency rule — the advisory package may not import the proof package, and the Proof Spine must not depend on the advisory layer.

What the series already owns, and this RFC does not duplicate: RFC-057 governs *changes* to the institution's settled practice artefacts (templates, checklists, precedents) as approved deltas; RFC-032's Binder is the per-matter working packet *of record*; RFC-047's focus snapshots select which matter objects sit on the planner's desk for one run; RFC-018's read models are deterministic projections of the ledger, rebuilt from it exactly. An advisory memory page is none of these: its upper layer is a synthesis that is explicitly *not* a projection, its store is not a matter record, and the basis on which retrieval grounds a plan — what was looked up, under which rules, from which index state, with what withheld — is recorded nowhere in the series. That store, its lookup rules, and its retrieval basis are what this RFC specifies.

### Problem

The advisory layer accumulates a working memory — entity summaries, pattern notes, policy digests, prior-matter recollections — and planners and reviewers lean on it. Today nothing governs it, and each of its failure modes is one this series exists to prevent in matter records:

- **Synthesis drift.** A "current understanding" summary is rewritten as understanding improves — legitimately — but with no record of what it rested on or what it replaced, last quarter's tentative note is this quarter's unquestioned fact. The summary's confidence outlives its evidence.
- **Unrecorded retrieval.** A plan rests on whatever a search happened to return from whatever the indexes then contained. When a source is corrected or a new contradiction lands, nothing marks the plan's basis as overtaken, because the basis was never recorded. Staleness is discovered, if at all, by accident.
- **Invisible exclusion.** Retrieval filters — tenant scope, visibility, residency — silently withhold sources. A reviewer cannot distinguish "no source exists" from "a source exists and was withheld from you," and neither can the record.
- **Writeback creep.** An enrichment loop that may write anywhere will eventually write somewhere it must not: a status, an approval, a hash. The path from "the memory improves itself" to "the memory mutated proof state" is a missing boundary, not a malice.
- **Promotion by accident.** Advisory content becomes proof by being copied into a record — pasted into a draft, quoted into a finding — without source checks, human review, or any of the rungs the rest of the system requires. The copy is invisible; the authority it acquires is not earned.

### Proposal

Specify the advisory memory layer as governed records: pages, resolvers, and retrieval snapshots, inside an explicit writeback boundary, with a promotion ladder as the only path from memory to proof. None of these records authorises a release, an export, or a correction: Brain may improve; Proof Spine must authorize — and this layer is Brain all the way down.

1. **Advisory memory pages.** A page is a record in an advisory store, scoped `tenant`, `matter`, or `global`, and typed (`matter`, `entity`, `policy`, `pattern`, `issue`, `template`, `diagnostic`). Each page has two layers, kept apart by construction. Above the line, the **compiled synthesis**: the current best understanding — summaries, known gaps, related matters, suggested questions — carrying confidence and staleness markers, the resolver version that produced it, and its source references. It may be rewritten as understanding improves; every rewrite is a recorded event naming its actor and basis, never a silent edit. Below the line, the **timeline**: append-only entries, each carrying a date, a source reference (an RFC-052 anchor where the source is extracted text), the observation, the extractor version, a confidence, a review status, and a promotion status. Timeline entries are appended, superseded, or revoked through recorded events; they are never overwritten. Page status is `draft | active | stale | superseded | revoked`. An **entity registry** sits beside the pages — canonical names, aliases, source references, confidence, visibility and retention classes — giving entities one primary home; registry merges are recorded with both predecessors retained as aliases, never erased. A page is advisory memory: it is not a proof object, not a gate input, and not a view of the record. Where a page and the ledger disagree, the page is wrong by definition (RFC-018's rule, applied to synthesis).
2. **Resolver records.** Lookup over pages runs through resolvers: versioned records each defining a page class, matching rules, alias rules, conflict rules, source priority, a staleness policy, promotion eligibility, a human-review requirement, and visibility and retention classes. Conflicts are recorded as data: when two pages or entries conflict, both stay and the conflict is an object a reviewer can see — RFC-007's discipline applied to memory — never a silent merge. A resolver's lifecycle is `draft | active | superseded | revoked`; only an active resolver may run, and activating a resolver version is a signed act. A resolver may improve search and disambiguation; it may not approve, release, export, close, or mutate proof state, and its outputs are advisory unless promoted under point 6.
3. **Retrieval snapshots.** Every retrieval that grounds a plan or an advisory output produces a snapshot record: the pipeline versions (intent classifier, query decomposition, embedding model where used, keyword and vector index versions), the fusion parameters, the deduplication rules applied, the filters applied (tenant, matter, residency, visibility), the source set returned with its ranking, the suppressed duplicates (primary source, suppressed identifiers, reason, and whether any suppressed source had higher authority — deduplication compresses context; it never destroys traceability), and the **excluded source set**: sources withheld by visibility, tenant scope, residency, or policy, each with a reason code where recording it is safe. The snapshot is hashed. An advisory output resting on retrieved memory cites its snapshot by hash, alongside its RFC-011 provenance record and any RFC-047 focus snapshot. The rule is the source's own: **no planner output without a retrieval snapshot**, where the output rests on retrieved memory.
4. **Staleness and rejection.** A snapshot is valid for a bounded time and a bounded world-state. Time limits per retrieval class are held as signed configuration — the source's values (60 minutes general, 15 minutes high-urgency, 24 hours policy lookup) are recorded as starting points, not findings. Independently of the clock, a snapshot is invalidated at once by events in its scope: a new artefact, a new contradiction, or a configuration change. A planner invocation presented with an expired or invalidated snapshot must reject it — the rejection is a recorded event with the source's error form (`retrievalSnapshotStale`, release impact: none; the cost of rejection is a fresh retrieval, never a blocked release) — and re-retrieve. Staleness is computed from the records and the cited configuration, never asserted by the requester.
5. **The writeback boundary.** The advisory layer's writable stores are enumerated: pages, the entity registry and its edges, page links, retrieval indexes, advisory signals, care-job runs, and candidate task recommendations. The proof stores are enumerated as non-writable from it: matter status, consent scopes, artefact hashes, timeline events and evidence marked release-eligible, approvals, override records, verification manifests, export receipts, ledger records, replay targets and reports, derived release states, and the event log itself. This is the V3 package's dependency rule stated as a runtime boundary rather than a code-layout preference. A write attempted outside the boundary is refused and recorded as a boundary-violation record, in the family of RFC-004's authority diagnostics.
6. **The promotion ladder.** Advisory content becomes proof-relevant only by climbing, in order: source-reference integrity (its RFC-052 anchors resolve); human review; deterministic service validation; creation of a Proof Spine object through the normal path; event-log recording; manifest binding where release-relevant; and replay compatibility. No rung may be skipped, and the climb is recorded against the timeline entry it came from, whose promotion status changes to name the proof object created. Promotion creates a new proof object that cites its advisory origin; the page itself remains advisory, and a promoted object is thereafter governed by the proof rules, not by this RFC.
7. **Care jobs.** Scheduled maintenance over the store — stale-page detection, duplicate-entity suggestions, missing source-pointer detection, citation hygiene checks, orphaned-evidence detection, unresolved-contradiction aging, resolver-conflict detection — runs as recorded jobs whose outputs are advisory signals and candidate recommendations only, feeding RFC-046's learning signals. A care job may flag, suggest, and recommend. It may not merge entities of record, rewrite a synthesis except through the recorded rewrite event of point 1, approve anything, or touch proof state. The enrichment loop improves the memory; the boundary in point 5 is what stops it becoming an unauthorised mutation path.

### Data model / schema

```jsonc
// AdvisoryMemoryPage — two layers, kept apart by construction.
{
  "pageId": "page_<uuid>",
  "tenantId": "tenant_<uuid>",
  "scope": "tenant",                    // tenant | matter | global
  "matterId": "matter_<uuid>",          // present when scope is matter
  "pageType": "pattern",                // matter | entity | policy | pattern |
                                        // issue | template | diagnostic
  "canonicalTitle": "string",
  "compiledSynthesis": {
    "body": "string",                   // mutable — rewrites are recorded events
    "confidence": 0.0,                  // the synthesis's own marker, not a score
    "stalenessMarker": "current",       // current | aging | stale
    "resolverVersion": "string",        // resolver that produced this synthesis
    "sourceRefs": ["anchor_<uuid>"],    // RFC-052 anchors / record references
    "rewrittenByRef": "string",
    "rewriteEventId": "event_<uuid>"    // the recorded rewrite this version came from
  },
  "timeline": [ {                       // append-only; never overwritten
    "entryId": "entry_<uuid>",
    "observedAt": "RFC3339",
    "sourceRef": "anchor_<uuid>",       // RFC-052 anchor or record reference
    "observation": "string",
    "extractorVersion": "string",
    "confidence": 0.0,
    "reviewStatus": "unreviewed",       // unreviewed | reviewed | disputed
    "promotionStatus": "none"           // none | promoted:<objectId>
  } ],
  "status": "active",                   // draft | active | stale |
                                        // superseded | revoked
  "visibilityClass": "string",
  "retentionClass": "string",           // retention itself is RFC-060's
  "pageHash": "sha256:<hex>",
  "lastVerifiedAt": "RFC3339"
}
```

```jsonc
// ResolverRecord — lookup is a governed, versioned act.
{
  "resolverId": "resolver_<uuid>",
  "tenantId": "tenant_<uuid>",
  "pageClass": "string",
  "version": "string",
  "matchingRules": { },                 // recorded, not implied
  "aliasRules": { },
  "conflictRules": { },                 // conflicts surface as objects (point 2)
  "sourcePriority": ["string"],
  "stalenessPolicy": { "ttlMinutesByClass": { } },  // detail under RetrievalSnapshot
  "promotionEligibility": "string",
  "humanReviewRequired": true,
  "visibilityClass": "string",
  "retentionClass": "string",
  "status": "active",                   // draft | active | superseded | revoked
  "activatedByRef": "string",           // activation is a signed act
  "hash": "sha256:<hex>",
  "signature": "ed25519"
}
```

```jsonc
// RetrievalSnapshot — the recorded basis of one advisory retrieval.
{
  "snapshotId": "retrieval_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "resolverId": "resolver_<uuid>",
  "pipeline": {
    "classifierVersion": "string",
    "decompositionVersion": "string",
    "embeddingModelVersion": "string",  // where used
    "keywordIndexVersion": "string",
    "vectorIndexVersion": "string",
    "fusionParameters": { },
    "deduplicationRules": ["string"]
  },
  "filtersApplied": ["tenant", "matter", "visibility"],
  "returnedSources": [ { "sourceRef": "string", "rank": 0 } ],
  "suppressedDuplicates": [ {
    "primarySourceRef": "string",
    "suppressedSourceRefs": ["string"],
    "reason": "string",
    "suppressedHadHigherAuthority": false
  } ],
  "excludedSources": [ {                // withheld, with reason codes where safe
    "sourceType": "string",
    "sourceRef": "string",
    "reason": "visibilityClassRestricted"  // | outsideTenantScope |
                                           // residencyRestricted | policyWithheld
  } ],
  "staleness": {
    "ttlMinutes": 60,                   // from signed configuration, by class
    "createdAt": "RFC3339",
    "invalidatedByEventIds": []         // new artefact / contradiction / config
  },
  "snapshotHash": "sha256:<hex>",
  "signature": "ed25519"
}
```

Invariants:

- A timeline entry, once appended, is never modified in place: correction is a superseding entry, revocation is a recorded event, and both leave the original readable.
- A compiled synthesis whose cited source references no longer resolve is marked stale by the machinery, not by someone remembering to check; a synthesis may not cite a page — including itself — as a source. Facts enter matters through RFC-052 anchors, never through pages.
- Two retrievals with the same query, the same index state, and the same deterministic parameters produce the same snapshot hash; a snapshot that disagrees with recomputation from its recorded pipeline versions is non-conformant.
- A planner invocation citing an expired or invalidated snapshot is refused before planning begins; there is no proceed-on-stale path, and the refusal is a record, not a log line.
- No advisory-store write may target a proof store; the boundary is evaluated on the write's target, not on the writer's stated intent.

### Gate & Proof Spine integration

- The gate never reads pages, resolvers, or snapshots. Nothing in this layer is a gate input, a release predicate, or evidence; the Proof Spine's objects are created only through the promotion ladder's normal path or not at all.
- RFC-047's focus snapshots and this RFC's retrieval snapshots are companions, not substitutes: the focus snapshot records which matter objects sat on the planner's desk; the retrieval snapshot records what the memory store and indexes returned. A planning run may cite both, and each is meaningless as a replacement for the other.
- RFC-057's deltas govern changes to practice artefacts; resolver versions and page lifecycle are this RFC's records. Where a resolver functions as institutional practice (its rules decide what reviewers see), changing it is deliberately visible under both: the resolver record carries the version, and a profile may additionally require the change to travel RFC-057's lifecycle — the stricter path governs, as RFC-057 already provides for artefacts that are arguably both.
- RFC-046 consumes care-job signals as learning inputs; RFC-011's provenance record for an advisory output cites the retrieval snapshot hash beside the model and prompt, so "what was it shown" is answerable from the output's own record.
- RFC-058's degraded-mode declarations name advisory-layer outage as a standard declared cause: when this layer is down, planner-dependent actions are suspended and the manual path proceeds; releases are unaffected, because nothing here was ever load-bearing for one.
- Snapshots, resolver activations, page lifecycle events, and promotion records are canonical-JSON, signed chain events in the baseline style, committed to the Merkle transparency log, and covered by evidence v2 conformance vectors, so both offline verifiers can recompute snapshot hashes and staleness from an export package without the server.

### API sketch

```text
POST /api/v1/memory/pages                              → 201 page created (draft)
POST /api/v1/memory/pages/{pageId}/timeline            → 201 timeline entry appended
POST /api/v1/memory/pages/{pageId}/rewrite             → 200 synthesis rewritten (recorded event)
GET  /api/v1/memory/pages/{pageId}                     → 200 page, both layers, status
POST /api/v1/memory/resolvers                          → 201 resolver version recorded (draft)
POST /api/v1/memory/resolvers/{resolverId}/activate    → 200 resolver active (signed act)
POST /api/v1/memory/retrievals                         → 201 retrieval snapshot recorded
POST /api/v1/memory/retrievals/{snapshotId}/check      → 200 fresh | 409 stale (recorded rejection)
POST /api/v1/memory/pages/{pageId}/promote             → 201 promotion climb recorded; proof object cited
GET  /api/v1/memory/care-jobs                          → 200 care-job runs and their signals
```

### Security & threat considerations

- **Memory poisoning.** A synthesis quietly rewritten to soften a pattern — a recurring contradiction reworded into a footnote — steers every later plan. Mitigations: rewrites are recorded events with named actors and bases; the timeline below the line is append-only and source-anchored, so a synthesis that outruns its timeline is visible on inspection; promotion requires the ladder, so a poisoned page still cannot become proof without human review and source checks.
- **Stale grounding.** A plan built on a snapshot taken before a key source was corrected. Mitigations: event-driven invalidation, not just clocks; rejection computed from records; the refusal recorded, so a pattern of stale attempts is itself evidence under RFC-046.
- **Exclusion leakage.** Recording an excluded source can reveal that a restricted source exists. Mitigations: reason codes from a closed set, identifiers recorded only where the reader's own access would permit them, and counts-only recording where a profile requires it — the trade-off is an open question below, not a silent default.
- **Cross-tenant leakage.** Global-scope pages and a shared entity registry are the obvious bleed paths. Mitigations: tenant filtering is part of the recorded snapshot, so a leak is auditable after the fact; visibility classes are resolver-enforced; global scope is a per-profile decision, and the rollout begins without it.
- **Resolver capture.** A resolver tuned to bury a page class — conflicts resolved by always preferring the comfortable source. Mitigations: activation is a signed act, versions are retained, conflict rules must surface conflicts as objects rather than resolve them invisibly, and care jobs detect resolver conflicts as a named signal.

### Tests & conformance

- Snapshot vectors: identical query, index state, and parameters produce identical snapshot hashes in both verifiers; a snapshot whose recorded exclusions omit a source the filters withheld is non-conformant.
- Staleness vectors: a snapshot past its class TTL is rejected; a snapshot invalidated by a new artefact in scope is rejected before its TTL; a fresh snapshot is accepted; each rejection produces the recorded event with release impact none.
- Boundary vectors: an advisory write targeting each enumerated proof store is refused and recorded; an advisory write to an enumerated advisory store succeeds.
- Page vectors: an in-place timeline edit is refused; a synthesis rewrite leaves a recorded event and the prior synthesis reconstructable; a synthesis citing a page as its source is rejected at validation.
- Promotion vectors: a climb skipping human review is refused; a completed climb yields a proof object citing its page entry, and the entry's promotion status names it; a revoked timeline entry's prior promotion stands as a proof object and is correctable only through RFC-035.

### Rollout

1. Pages and snapshots in observation mode in pilot scopes: snapshots recorded and cited by advisory outputs, staleness computed and displayed but rejection advisory-only (warnings), so the institution learns its true staleness and exclusion distribution before anything is refused.
2. Staleness rejection enforced for planner invocations, and the writeback boundary enforced with violation records, per profile.
3. The promotion ladder and care jobs enabled; resolver activation discipline enforced; global-scope pages considered per profile only after tenant-scope operation has produced evidence.

The order matters, as it did for RFC-060: records first, enforcement last. A staleness rule enforced before the snapshot record is trusted would refuse plans on the strength of machinery nobody has watched work.

### Non-goals

- Not a replacement for the record. Pages never enter a matter as evidence, and the Binder (RFC-032) never reads a page as a source; the path from memory to matter runs through RFC-052 anchors and the promotion ladder, or it does not run.
- No synthesis is a read model. RFC-018 owns views of the ledger, which are deterministic projections; a compiled synthesis is a judgement-bearing summary, and presenting one as a view of record state is non-conformant.
- No automatic promotion, and no promotion by copying. Text pasted from a page into a draft is a new artefact under RFC-011's provenance, carrying no authority from its origin.
- No cross-institution memory. Federation of verified evidence is RFC-022's; advisory memory is tenant-local, and one institution's pages are never another's retrieval results.
- The entity registry decides nothing. It supports continuity, duplicate detection, and alias resolution; it is not a scoring surface, a basis for adverse action, or a labelling of persons — the source's own boundary, adopted.
- Ranking quality is not governed here. This RFC governs that a retrieval's basis is recorded, bounded, and fresh — not that the retrieval was good. A faithfully recorded, fresh, badly ranked snapshot is conformant, and improving ranking is retrieval engineering, not governance.

### Open questions

- The source's time limits are starting points recorded as configuration. Should the high-urgency class exist at all, or is event-driven invalidation alone sufficient — is a 15-minute-old snapshot of a quiet matter actually stale in any sense that matters?
- When does recording an exclusion itself leak? For some profiles, is counts-only recording ("3 sources withheld") the right default, with identifiers available only to roles who could have seen the sources anyway?
- Should global-scope pages exist in a first pilot, or should the store begin tenant- and matter-scoped only, with global scope earned the way RFC-022's federation was — after there is evidence worth sharing?
- A promoted object whose timeline entry is later revoked: the promotion stands as a proof object, correctable through RFC-035 — but should the revocation automatically raise a review of every object promoted from that page?

Status: Proposal — not implemented in v22.
