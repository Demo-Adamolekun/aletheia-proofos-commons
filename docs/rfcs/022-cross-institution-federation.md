# RFC-022 — Cross-Institution Federation & Intervention Propagation


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Suppose one legal clinic tests a new way to handle intake, and the signed records show it worked. Another clinic might want to learn from that, but it should not receive the first clinic's private case files, and it should not copy the change without its own review. This document sets what may be shared between separate organisations: only checked signed records, summary figures shown with a range, and proposals for action. Raw data and private content stay inside each organisation. A proposal that arrives starts as an unapproved draft. Local staff must check it in advance, plan how they would judge it, and a local person must sign the decision before anything happens. This is a proposal on paper, not something the software does today. It cannot approve or authorise anything by itself. If built, it would be used by organisations that agree to share, and would affect their staff and the people whose grouped figures are included.

### Summary

This sets how separate organisations may share. They may share only three things: checked signed records, summary figures shown with a range, and proposals for action. Raw data and private content never cross to another organisation. Sharing passes on evidence, not permission to act. A proposal that arrives becomes an unapproved draft. It still needs a local check and a signed local decision.

### Source concept

Phase 13 of the Santa Barbara Legal Clinic's proprietary ChessmanOS **SBLC Co-Pilot Deployment** document (the fourth body of source material): individual pilot nodes become "a fully interconnected, adaptive network" — an institutional mesh synchronising Integrity Graphs and archetype mappings across institutions over encrypted low-latency channels, recognising cross-node patterns, propagating successful local interventions to similar contexts elsewhere, and adjusting incentive allocations network-wide. This RFC adopts the legitimate core — institutions learning from each other's *verified evidence* — and removes the parts that cannot survive contact with tenant isolation: no synchronised graphs, no raw cross-institution data flow, and no propagation of authority. What crosses a boundary is evidence. What never crosses is the right to act on it.

### Problem

RFC-014 makes tenant isolation a structural property: primary identity includes `tenant_id`, and there is no tenant-less query path. RFC-019 ends each pilot at a Phase E decision, which raises the obvious question the source is reaching for: when one institution's pilot verifies that an intervention works, how does another institution benefit — without importing the first institution's data, trusting its say-so, or letting its conclusions execute anywhere else? Today there is no answer: no artefact format for cross-tenant exchange, no rule for what may cross, and no procedure by which a received idea becomes a local decision. The failure modes of getting this wrong are severe and asymmetric — one leaked restricted node or one auto-applied foreign intervention does more damage than a year of unshared lessons. The exchange contract needs to be specified before any mesh is improvised.

### Proposal

Adopt a **Federation** (separate organisations sharing set items under an agreement while keeping their own data and decisions separate) model in which tenants exchange exactly three classes of artefact, and nothing else:

- **(a) Verified Proof Packets, or references to them** — packets in the existing format, verifiable offline, carrying their own signatures, Merkle anchoring (recording in a public list where each entry is sealed so later changes show), and RFC 3161 timestamps.
- **(b) Aggregate Metric Snapshots** — RFC-014 Metric Snapshot content aggregated across a scope, reported **with confidence intervals** under the RFC-009 portfolio rule; point claims without intervals are not a permitted federation artefact.
- **(c) Intervention proposals** — a description of an intervention derived from the sender's own ResolutionPaths (RFC-001), its pre-registered plan reference (RFC-009), and its forecast-vs-realized record (RFC-005), offered as evidence for local consideration.

Hard boundaries:

- **Raw telemetry (recorded signals sent in from systems and people), graph internals, and any confidential or restricted node content never cross a tenant boundary** — not encrypted-in-transit, not "anonymised" by assertion, not via a shared mesh store. RFC-020 event data and RFC-014 graph state are tenant-local, full stop.
- **Propagation transfers evidence, never authority.** A received intervention proposal enters the receiving tenant as an **uncommitted ResolutionPath draft**. Before anything executes locally it requires: local RFC-016 shadow review; a local RFC-009 pre-registered plan if its effects will be evaluated; and a local signed human Commit under RFC-012, released by the local gate. There is no federation path — technical or procedural — by which a foreign artefact executes, auto-commits, or inherits the sender's approvals.
- **Verify-before-dependence (RFC-018) applies to every inbound artefact.** Verification failure does not merely reject the artefact: it is **quarantined** and an incident record is raised in the receiving tenant, signed and packet-backed, so a pattern of bad inbound artefacts is itself visible evidence about the sending side.
- **Federation agreements are signed configuration.** Each pair of tenants records, as signed versioned configuration under RFC-015's rule, exactly which of the three artefact classes they exchange, for which scopes, and since when. An artefact class not named in a live agreement is not receivable; the receiving service rejects it before verification, and the rejection is logged.

Autonomy note: federation changes nothing about RFC-021. A received proposal sits at L1 in the receiving tenant regardless of the autonomy level it enjoyed at home.

### Data model / schema

```jsonc
// Federation agreement — signed configuration, one per tenant pair
{
  "agreement_id": "FED_...",
  "version_id": 1,
  "lineage_parent": "agreement version | null",
  "tenant_pair": ["TEN_001", "TEN_002"],
  "artefact_classes": ["proof_packet", "metric_snapshot", "intervention_proposal"],
  "scopes": ["string"],
  "granted_by": ["actor_id (sending tenant)", "actor_id (receiving tenant)"],
  "grant_packet": "PKT_...",
  "effective_at": "RFC3339",
  "expires_at": "RFC3339 | null"
}

// Inbound artefact envelope — wraps one artefact of a permitted class
{
  "artefact_id": "string",
  "agreement_id": "FED_...",
  "artefact_class": "proof_packet | metric_snapshot | intervention_proposal",
  "from_tenant": "TEN_002",
  "to_tenant": "TEN_001",
  "payload_ref": "string",              // the artefact itself, in its native
                                        // verifiable format (packet / snapshot /
                                        // proposal citing sender-side packets)
  "received_at": "RFC3339",
  "verification": {
    "status": "verified | quarantined",
    "verifier": "js | python",          // RFC-018: verified locally, offline
    "incident_packet": "PKT_... | null" // set iff quarantined
  },
  "local_path_id": "RP_... | null"      // proposals only: the local uncommitted
                                        // ResolutionPath draft created on receipt
}
```

Invariants:

- An inbound envelope can exist only under a live agreement naming its artefact class; otherwise receipt is rejected pre-verification and logged.
- A metric snapshot artefact without confidence intervals is malformed and is quarantined, not repaired.
- A proposal's `local_path_id`, when set, references a ResolutionPath in the **receiving** tenant with no Commit; any state beyond draft must trace to local packets (RFC-016 review, RFC-009 plan, RFC-012 Commit) in the receiving tenant only.
- Quarantined artefacts are retained, marked, and excluded from every read model and computation until a recorded human decision releases or destroys them.

### Gate & Proof Spine integration

- Inbound packets are verified with the existing offline JavaScript and Python verifiers (RFC-018) against their own signatures, RFC 9162 Merkle anchoring, and RFC 3161 CMS/X.509 timestamps — the receiving tenant trusts the cryptography, not the sender's infrastructure or reputation.
- Agreements, receipts, quarantines, and incident records are Ed25519-signed (Ed25519 is a digital signature method that lets others check who signed) chain events in the receiving tenant (and the agreement in both), so "what did we accept, from whom, under which agreement, and what did verification say" is answerable from the chain alone.
- The local decision chain a proposal must climb — shadow review, plan, Commit, gate release — is the ordinary one. Federation adds an *origin* for ResolutionPath drafts; it adds no new decision rights anywhere in the Proof Spine.
- Aggregate snapshots exchanged under (b) are computed deterministically (RFC-015) from the sender's packets, so a receiver with packet access under (a) can spot-check an aggregate against its cited evidence set.

### API sketch

```
POST   /api/v1/federation/agreements             -> 201 Agreement (both tenants'
                                                     signers recorded; signed config)
GET    /api/v1/federation/agreements             -> 200 [Agreement] (?live=true)
POST   /api/v1/federation/inbound                -> 202 Envelope (agreement checked,
                                                     then verification queued)
GET    /api/v1/federation/inbound                -> 200 [Envelope] (?status=verified |
                                                     quarantined)
POST   /api/v1/federation/inbound/{id}/adopt     -> 201 Local ResolutionPath draft
                                                     (proposals only; uncommitted)
GET    /api/v1/federation/outbound               -> 200 [Envelope] (what this tenant
                                                     has sent, under which agreements)
```

There is no endpoint by which an inbound artefact can be committed, executed, or marked trusted; adoption produces a draft, and the draft joins the ordinary local pipeline.

### Security & threat considerations

- **Confidentiality breach via helpfulness:** a sender including "just a little" raw context to make a proposal intelligible. Mitigation: artefact classes are format-checked at receipt; a proposal carrying tenant-local payloads outside its permitted schema is quarantined like a verification failure, and repeated occurrences are incident evidence under the agreement.
- **Authority laundering:** a proposal that arrives wearing its home institution's approvals, witnesses, and "proven" status, pressuring local reviewers to rubber-stamp it. Mitigation: sender-side approvals are evidence about the sender's process only; the local pipeline is structurally identical whether a draft originated locally or via federation, and RFC-018 read models display origin without displaying it as endorsement.
- **Aggregate re-identification:** small-scope snapshots from which individual cases or persons could be inferred. Mitigation: snapshots are process-level aggregates with intervals (RFC-009 rule, RFC-020's no-individual rule); minimum scope sizes for exchange are set in the agreement, and an undersized aggregate is malformed.
- **Malicious or sloppy sender:** forged packets, stale snapshots presented as current, cherry-picked realized results. Mitigation: cryptographic verification, timestamps, quarantine-plus-incident on failure, and the RFC-005 record a proposal must cite — forecast *and* realized, not realized alone.
- **Agreement drift:** scopes and classes quietly widening. Mitigation: agreements are versioned signed configuration with expiry; widening is a new version signed by both tenants, visible in both chains.

### Tests & conformance

- Evidence v2 conformance vectors (test cases that check a system follows the rules in this document): an artefact of a class not named in the pair's agreement (rejected pre-verification, rejection logged); a packet failing verification inbound (quarantined, incident packet raised, excluded from read models); a metric snapshot without intervals (quarantined as malformed); a proposal whose local adoption is attempted with any step skipped — no shadow review, no plan, no Commit (execution must be impossible at the gate).
- Round-trip test: a fixture proposal adopted in the receiving tenant produces a draft whose subsequent lifecycle cites only receiving-tenant packets; sender packet IDs appear solely as evidence references in the draft's provenance (the record of where something came from and what it is based on).
- Isolation test: no federation API path, including error responses and outbound listings, returns raw telemetry, graph internals, or confidential/restricted node content from either tenant.
- Agreement expiry test: artefacts received after an agreement's expiry are rejected even if identical artefacts were accepted while it was live.

### Rollout

1. Behind a feature flag, agreements and inbound verification only, between two test tenants with synthetic packets; quarantine and incident paths exercised deliberately.
2. Class (a) and (b) exchange enabled for one real tenant pair under a narrow, expiring agreement; class (c) proposals remain disabled.
3. Class (c) enabled only after at least one full local cycle — proposal received, reviewed, planned, committed or rejected, and evaluated — has been completed and recorded end-to-end.

### Non-goals

- No institutional mesh, graph synchronisation, shared store, or real-time cross-tenant channel of any kind. Federation here is artefact exchange at human timescales, by design.
- No network-wide incentive, token, or allocation mechanism (excluded under RFC-008 and the fourth-review amendments); agreements are bilateral and administrative, not market instruments.
- No benchmarking league tables or cross-institution rankings are produced from exchanged snapshots; aggregates are evidence for local decisions, not scores of institutions — the same restraint this series applies to scoring persons applies to scoring tenants.

### Open questions

- What minimum scope size makes an exchanged aggregate safe against re-identification, and should it be a series-wide constant or per-agreement?
- Should quarantine incidents be shared back to the sending tenant automatically as a federation artefact class of their own, or only on request?
- When a proposal is adopted and succeeds locally, does the receiving tenant owe the sender a realized-results artefact — and should agreements say so up front?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
