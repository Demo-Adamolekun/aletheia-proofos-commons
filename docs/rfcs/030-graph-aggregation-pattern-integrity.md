# RFC-030 — Graph-Level Aggregation & Pattern Integrity Score


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a legal clinic wants one total showing how its cases are going this quarter, and another organisation works out the same total a different way, so the two numbers disagree. This document proposes fixed ways to combine numbers: for a single case, for one whole institution, for groups of similar patterns inside it, and across institutions. Every combined number would state its time period, its scope, which definition was used, and a range showing how uncertain it is. Combined numbers could never be turned back into a score for an individual person, and very small groups would be hidden. The document also records a proposed Pattern Integrity Score, about patterns across an institution over time — not about individual people — and says it is not adopted, because its terms are not defined well enough to measure. This document is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were ever built, staff and auditors reading combined figures, and institutions sharing totals, would be affected.

### Summary

This proposes fixed ways to combine numbers across cases, groups of similar patterns, and whole institutions, so totals are worked out the same way every time. It also records a proposed Pattern Integrity Score, about patterns across an institution over time — not about individual people. That score is not adopted, and combined scores must never score a person.

### Source concept

The sixth body of Santa Barbara Legal Clinic's proprietary ChessmanOS source material: the **Integrity Graph** material (a multi-scale memory topology whose nodes fall into four mirrors — Self, Institution, Narrative, Capital — with metrics computed "at the graph level, not per module"), the global metric stack (§5.2 and the Cathedral Mirror synthesis), and a proposed global score, the **Pattern Integrity Index**, defined in the source only as "coherence over time minus contradiction inflation," asserted to be computable over users, teams, companies, cities, and nations. This RFC adopts the multi-scale aggregation (combining numbers from many cases into one larger number) the graph makes possible, fixes its scopes and rollup rules against the existing series, and admits the Pattern Integrity metric only as a *proposed* register entry under a non-colliding name — not as a metric.

### Problem

RFC-014 gives the graph a schema and RFC-005/006 give metrics at loop and scope level, but nothing defines how measurements aggregate *across* the graph: across cases within a tenant, across pattern families, or across tenants. Without defined scopes and rollup rules, every aggregate is an ad-hoc query, two dashboards disagree, portfolio figures (which RFC-009 already requires to carry intervals) are computed by unstated methods, and the pressure the source applies — one global score, computable over anything, including users — goes unanswered until it is answered badly, in a slide. The source's proposed global score shows the failure mode precisely: a name whose abbreviation collides with *personally identifiable information* in a system that processes exactly that, a definition ("coherence minus contradiction inflation") in which neither term is operational, and a claimed domain that begins with *users* — persons — in direct conflict with this series' rule that composites never score people. Aggregation needs a specification before it needs a score.

### Proposal

**Aggregation scopes.** Define four scopes over the RFC-014 graph, corresponding to the source's four regions, with their meanings fixed here:

| Scope | Source region | Meaning in this series |
|---|---|---|
| **SELF** | Self | A single case and its loops — the scope RFC-005 already works at |
| **INSTITUTION** | Institution | One tenant: all its cases, clauses, and loops |
| **NARRATIVE** | Narrative | Cross-case pattern scope *within* a tenant: flag families, contradiction patterns, clause families |
| **CAPITAL** | Capital | Portfolio scope: across scopes within a tenant, and across tenants **only** through RFC-022 artefact classes |

**Rollup rules** — binding at every scope:

- Aggregates are computed **deterministically (RFC-015) from packets and Metric Snapshots only**. An aggregate that reads raw graph state, telemetry, or model output is not an aggregate under this RFC; it is an unverifiable number.
- Every aggregate carries its **window, scope, definition version (RFC-026), and confidence interval (RFC-009)**. An aggregate missing any of the four is not exportable (RFC-010) and not disclosable (RFC-025).
- **Aggregation never rolls down.** No aggregate at any scope produces, implies, or can be decomposed into a score of an identified person. This reaffirms RFC-005 (CSS is a loop/scope composite), RFC-024 (no person-level outputs in the Behavioral Health profile), and RFC-026 (person-level scores are a prohibited claim form). A query whose result set would identify a person's composite standing is refused, not redacted after the fact.
- Small-cell suppression applies at NARRATIVE and CAPITAL scopes: an aggregate over a population small enough that its value effectively describes an identifiable unit (a single case, a single team) is reported at the next scope up or suppressed, under thresholds held as signed versioned configuration.
- Cross-tenant aggregation (CAPITAL scope spanning tenants) consumes **only** RFC-022's permitted artefact classes — verified packets, aggregate snapshots with intervals, intervention proposals — and verifies before depending (RFC-018). Raw graph exports for aggregation purposes do not exist.

**Pattern Integrity Score — proposed, not adopted.** The source's Pattern Integrity Index is admitted to the RFC-026 register **only** as a proposed entry, under the name **Pattern Integrity Score**, with status **NOT ADOPTED**:

- The abbreviation **"PII" is prohibited anywhere in this series** — in schemas, events, interfaces, documents, and speech — because it denotes personally identifiable information, including in this system's own sensitivity handling. Any artefact using it for the metric is non-conformant (not following the rules in this document).
- The score **may not be computed for claims, displayed in any interface, exported, or disclosed** while its status is NOT ADOPTED. It appears in exactly one place: its register entry, as a proposal under review.
- The reason is definitional, and the register entry states it plainly: "coherence over time minus contradiction inflation" names no measurable quantities. Neither coherence nor contradiction inflation has an operational definition, a unit, a window semantics, or a computation. A number produced under this definition would be unconstrained — two honest implementations could produce unrelated values — and RFC-026 exists to prevent exactly that.
- **What a future definition must contain to be considered:** (1) operational definitions of both terms over RFC-014 graph objects and RFC-027 units, with units and window semantics; (2) a deterministic computation on the RFC-015 list, recomputable by both offline verifiers from packets alone; (3) stated validity limits in the register's form — what the score is a proxy for, what it cannot distinguish, and over which scopes it is meaningful; (4) a demonstration that the computation cannot be decomposed into person-level values at any scope; (5) interval behaviour — how uncertainty in the inputs propagates to the score. A proposal missing any element is returned without review of the rest.
- Adoption, if it ever happens, is a register change under RFC-026's rules plus a series amendment; it is not a configuration change, a flag flip, or a dashboard decision.

**This feature never authorises anything itself.** Aggregates inform humans and auditors. No aggregate — and certainly no unadopted score — opens a gate, advances a loop, or grades a tenant.

### Data model / schema

```jsonc
// Graph aggregate — the only shape in which cross-scope numbers exist
{
  "aggregate_id": "AGG_...",
  "tenant_scope": "TEN_001 | FEDERATION_SET_...",  // RFC-022 set, if cross-tenant
  "scope": "SELF | INSTITUTION | NARRATIVE | CAPITAL",
  "scope_ref": "CASE_... | TEN_001 | PATTERN_FAMILY_... | PORTFOLIO_...",
  "metric": "pci | dli | css | flag_half_life | risk_entropy | ...",
  "definition_version": 4,              // RFC-026 register version in force
  "window": { "start": "RFC3339", "end": "RFC3339" },
  "value": 0.0,
  "interval": { "lower": 0.0, "upper": 0.0, "level": 0.95 },
  "inputs": {
    "snapshot_refs": ["MS_..."],        // packets/snapshots only — never raw state
    "unit_count": 0,
    "suppressed_cells": 0               // small-cell suppressions applied
  },
  "computation_packet": "PKT_..."       // the aggregate itself is packet-written
}

// RFC-026 register entry (proposed) — the score's only permitted residence
{
  "metric": "Pattern Integrity Score",
  "status": "PROPOSED — NOT ADOPTED",
  "abbreviation": null,                 // "PII" prohibited; no abbreviation assigned
  "source_definition": "coherence over time minus contradiction inflation",
  "blocking_defects": [
    "Neither term is operationally defined",
    "No deterministic computation specified",
    "Claimed domain includes persons (prohibited)"
  ],
  "adoption_requirements": "See RFC-030: operational definitions, deterministic "
    + "computation, validity limits, non-decomposability, interval behaviour"
}
```

Invariants:

- An aggregate whose `inputs.snapshot_refs` is empty, or whose interval or definition version is absent, is invalid on its face.
- No schema in the series contains a field for a person-level composite, and no aggregate type has a person scope; the scope enum has no such value to select.
- The string "PII" in a metric context fails schema and document linting alike; its only permitted occurrence is in the register entry and amendment text recording the prohibition.

### Gate & Proof Spine integration

- Aggregates are written as Ed25519-signed (Ed25519 is a type of digital signature) chain events anchored in the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); the computation packet cites every input snapshot, so the offline JavaScript and Python verifiers can recompute any aggregate from its cited inputs under its cited definition version and confirm the value and interval.
- The gate treats aggregates as evidence, never as authority: no release, canonization (RFC-028), or escalation decision may cite an aggregate as its *basis* — bases are packets, comparisons (RFC-005), and Commits (RFC-012). An aggregate may be attached as context, labelled with its definition version.
- Cross-tenant aggregates additionally verify under RFC-018/RFC-022: an aggregate computed over another tenant's snapshots without the federation artefacts to support it is unverifiable and void.
- Aggregate types and the register entry's schema are added to the evidence v2 conformance suite, including a negative vector for any artefact carrying the prohibited abbreviation in a metric field.

### API sketch

```
GET    /api/v1/aggregates                        -> 200 [Aggregate] (filter: scope,
                                                     metric, window; every result
                                                     carries interval + def. version)
GET    /api/v1/aggregates/{aggregateId}          -> 200 Aggregate + input snapshot
                                                     references (recomputable)
POST   /api/v1/aggregates/compute                -> 201 Aggregate (deterministic
                                                     recomputation over cited
                                                     snapshots; packet-written)
GET    /api/v1/register/metrics                  -> 200 RFC-026 register entries,
                                                     incl. PROPOSED — NOT ADOPTED
```

### Security & threat considerations

- **Re-identification through aggregation:** narrow scopes and differencing queries reconstruct a single case's — or person's — standing from portfolio numbers. Mitigation: small-cell suppression, scope floors, and the roll-down prohibition enforced at query construction, not at display; differencing across overlapping windows is a known attack and query patterns over aggregates are themselves logged as packets.
- **Scope shopping:** a requester picks the scope whose aggregate flatters the result. Mitigation: aggregates are inseparable from their scope and window labels (the label travels in the object, per RFC-010 export rules), and RFC-026's claims discipline requires the scope to be stated wherever the number is used.
- **Definition drift:** an aggregate computed under an old definition is compared against a new one as if continuous. Mitigation: definition version is a required field and a required citation; tooling must refuse trend lines across definition versions without an explicit, recorded bridging decision.
- **Unadopted-score leakage:** a prototype computes the Pattern Integrity Score "just for the dashboard," and it escapes into a deck. Mitigation: the score has no schema field, no event, and no API; computing it requires forking the register, which is a visible act — and RFC-026 lists presenting it as a prohibited claim form while NOT ADOPTED.
- **Federation overreach:** CAPITAL-scope aggregation becomes a pretext for pulling partner graph data. Mitigation: the computation consumes only RFC-022 artefact classes verified under RFC-018; there is no aggregate query path that reaches into another tenant's graph.

### Tests & conformance

- Evidence v2 vectors: an aggregate with window, scope, definition version, and interval accepted and recomputed identically by both verifiers; an aggregate missing any of the four rejected; an aggregate citing raw graph state instead of snapshots rejected.
- Roll-down vectors: a query whose population is a single identified person is refused; a small-cell aggregate below the configured threshold is suppressed or promoted a scope, per configuration, and the suppression is recorded in the output.
- Prohibition vectors: a schema, event, or document artefact using the prohibited abbreviation in a metric context fails linting/conformance; an attempted export or disclosure of the NOT ADOPTED score is refused with its register status cited.
- Cross-tenant vector: a CAPITAL aggregate over two tenants verifies when built from RFC-022 artefacts, and fails verification when any input snapshot lacks a federation provenance (the record of where it came from) chain.

### Rollout

1. Scope definitions, rollup rules, and suppression configuration published; aggregate schema and conformance vectors added.
2. SELF and INSTITUTION aggregates enabled for existing RFC-005/006 metrics behind a feature flag; NARRATIVE follows once pattern-family definitions stabilise in pilot use.
3. CAPITAL (cross-tenant) aggregation enabled only after RFC-022 has two tenants with verified artefacts to aggregate — the same sequencing discipline as RFC-022's own rollout. The Pattern Integrity Score has no rollout step; its register status changes only by amendment.

### Non-goals

- No global score is adopted by this RFC, and none is computed. The Pattern Integrity Score is a registered proposal with named defects, not a metric awaiting a flag flip.
- No person-level measurement of any kind, at any scope, under any name — including via the source's Self region, which this RFC fixes as case/loop scope, not individual scope.
- No civilisational or cross-sector scoring: the source's claimed domain (cities, nations, ecosystems) is not a scope in this series, and CAPITAL scope extends only as far as RFC-022 federation agreements actually reach.
- Aggregation is not surveillance: telemetry enters aggregates only as the packets and snapshots RFC-020 already produces under its consent and sensitivity rules, which this RFC does not widen.

### Open questions

- What small-cell thresholds are defensible per scope, and should they differ for NARRATIVE (pattern families) versus CAPITAL (portfolio) aggregates?
- Should definition-version bridging (comparing across a metric's redefinition) ever be permitted, or is a hard break in trend lines the only honest option?
- If a future Pattern Integrity definition is proposed, who besides the register's reviewers must sign off — given the name's history, is a fresh name a precondition of adoption?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
