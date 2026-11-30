# RFC-027 — Canonical Event Unit Schema & Confidence Bands


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a complaint email arrives at a regulator's office, a phone note is taken at a clinic, and an appointment log is updated. Each arrives in a different shape, so later nobody can tell what came from where, or how reliable it was. This document proposes one standard form for every incoming item. The form would record where the item came from, when it happened, how serious it is, who saw it, and a link to the evidence, rather than the sensitive content itself. It would also carry a simple label — low, medium or high — for how strong the item itself is, worked out by fixed rules, never as a judgement of a person. A weak item alone could not support an important decision. This document is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were ever built, staff sending in reports, people whose cases the items concern, and decision-makers relying on them would be affected.

### Summary

This proposes one standard form for every item that starts a piece of work. The form would record where the item came from, when it happened, how serious it is, who saw it, and a link to the evidence. It would also carry a simple label — low, medium or high — for how strong the item itself is. A field based on personality types would not be allowed.

### Source concept

The sixth body of Santa Barbara Legal Clinic's proprietary ChessmanOS source material: §5.1's core data objects, which define a **Cognitive Pattern Unit (CPU)** — the atomic object every loop begins from — with fields including eventId, scopeId, actorId, timestamps for the OODA stages, inputType, a text pointer, a dyadVector, a Fig State label (Unripe / Bruised / Ripe), Shadow Flags, severity, and witnesses. This RFC adopts the CPU as the canonical (the one standard form everyone must use) input unit of the whole series, fixes its schema against the RFCs that already touch input (RFC-020 ingestion, RFC-014 graph storage, RFC-023 loop progression), operationalises the Fig State label as an input-confidence band, and rejects the dyadVector field.

### Problem

Three RFCs describe the same thing from three sides and never meet. RFC-020 defines an ingestion *envelope* (source, timestamp with clock source, confidence, provenance) but no stored object. RFC-014 defines a Behavior Event node but not the unit that arrives from a connector. RFC-023's state machine advances loops over inputs whose shape is nowhere fixed. Each implementation would invent its own unit, and the fields that matter for authorisation — what the source was, how trustworthy the input is, what sensitivity it carries, which evidence it points at — would land in different places or nowhere. The source's own CPU definition shows both halves of the problem: it has the right instinct (one atomic unit, stage timestamps, severity, witnesses, evidence link) and two fields this series cannot accept — a raw actorId with no sensitivity treatment, and a dyadVector, a typology-derived feature vector that RFC-004 and RFC-026 bar from evidence. Its Fig State label is also undefined: three evocative words with no assignment rule, which in practice would become a judgement call recorded as if it were a measurement.

### Proposal

Adopt the **Canonical Event Unit (CPU)** as the single input object of the series:

- **One unit, one pipeline.** Every input to a loop — connector telemetry (RFC-020), human reports, document arrivals, system events — is normalised into exactly one CPU at ingestion. RFC-020's envelope fields are the CPU's ingestion fields; there is no second envelope format.
- **Graph identity.** A CPU is stored in the RFC-014 graph as a Behavior Event node (or contributes its payload to one, where a connector batches raw signals into a single event), and every edge from that node cites packets under RFC-014's packet-binding rule. A CPU that cannot be placed in the graph is not an input the loop may use.
- **Evidence by reference.** The CPU carries a hash (a short code made from the contents, so any change shows) and a reference to its content, not the content itself. Sensitive payloads stay in their store under their RFC-014 sensitivity level; the unit that travels through queues, read models, and exports is the reference plus metadata. Inline sensitive content in a CPU is a conformance failure (a failure to follow the rules in this document).
- **Pseudonymous actors.** `actor_ref` is a pseudonymous reference resolvable only inside the tenant and only at the sensitivity level the unit carries. Raw identity appears in a CPU only where the source system and the unit's sensitivity jointly permit it — and never in exported or cross-tenant forms (RFC-022).
- **Stage timestamps accumulate.** The unit is created at Observe with `occurred_at` and its clock source recorded; as its loop progresses under RFC-023, the oriented / decided / acted / verified timestamps are appended by the transitions that cause them. Timestamps are never back-filled or rewritten; a stage that has not happened has a null timestamp.

**Confidence bands.** The source's Fig State (Unripe / Bruised / Ripe) is adopted in operationalised form only: a three-band **input-confidence label** — **LOW**, **MEDIUM**, **HIGH** — describing the evidentiary quality of the unit itself.

- Bands are assigned by **deterministic rules on the RFC-015 list**, over recorded inputs only: the source's reliability class (per RFC-020 connector registration), the corroboration count (how many independent units assert the same fact), and the payload's schema conformance at ingestion. No model judgement participates in band assignment.
- Band thresholds and the reliability-class table are **signed, versioned configuration**; a threshold change is a recorded configuration event, and units keep the band they were assigned under the version in force at ingestion.
- **The band is a property of the input unit, and of nothing else.** It is not a psychological state, not a mood, not a property of the person the input concerns or the person who submitted it, and it may not be displayed, exported, aggregated, or described as any of those. An interface that renders a confidence band as a state of a person is non-conformant.
- **Gate relevance.** A LOW-band unit may inform Observe and Orient freely. It may **not alone support a Commit recommendation**: a ResolutionPath whose evidence set rests on a material fact attested only by LOW-band units fails RFC-016 shadow review's evidence check, and the gate checks the band composition of a committed path's evidence set at release. Corroboration that raises the effective support must itself be recorded as units, not asserted in prose.

**Rejected field.** The source's `dyadVector` is **not adopted**. It is undefined in the source, and on its face it encodes typology-derived features of a person or interaction; RFC-004 bars typology from agent authority and RFC-026 bars it from evidence. A CPU schema containing a dyadVector — or any personality-derived feature vector — is non-conformant.

**This feature never authorises anything itself.** A CPU is evidence-in-waiting. It proposes nothing, commits nothing, and releases nothing; it is the material the Brain reasons over and the Proof Spine checks.

### Data model / schema

```jsonc
// Canonical Event Unit (CPU) — created at ingestion; stage timestamps appended
// only by the RFC-023 transitions that cause them
{
  "event_id": "CPU_...",
  "tenant_id": "TEN_001",
  "scope_id": "SCOPE_...",
  "case_id": "CASE_2025_001 | null",
  "actor_ref": "ACTREF_...",            // pseudonymous; resolvable only in-tenant
  "input_type": "connector_telemetry | human_report | document | system_event",
  "source_connector": "CONN_...",       // RFC-020 connector registration
  "occurred_at": "RFC3339",
  "clock_source": "string",             // recorded, never silently corrected
  "stage_timestamps": {
    "observed": "RFC3339",
    "oriented": "RFC3339 | null",
    "decided":  "RFC3339 | null",
    "acted":    "RFC3339 | null",
    "verified": "RFC3339 | null"
  },
  "content": {
    "hash": "sha256:...",               // hash of the payload as ingested
    "ref": "store://...",               // reference, NOT inline content
    "media_type": "string"
  },
  "severity": "low | medium | high | critical",
  "witness_refs": ["ACTREF_..."],       // attestations attached at ingestion
  "shadow_flag_refs": ["FLAG_..."],     // RFC-006 flags this unit raised or bears on
  "sensitivity": "public | internal | confidential | restricted",  // RFC-014 levels
  "confidence_band": "LOW | MEDIUM | HIGH",
  "band_basis": {
    "config_version": 3,                // signed band configuration in force
    "source_reliability_class": "A | B | C",
    "corroboration_count": 2,
    "schema_conformant": true
  },
  "provenance_ref": "PKT_..."           // RFC-011 provenance / ingestion packet
}
```

Invariants:

- `confidence_band` is always accompanied by its `band_basis`; a band with no recorded basis is invalid, and verifiers recompute the band from the basis under the cited configuration version.
- A unit's band and basis are immutable after ingestion. New corroboration arrives as new units; it does not edit old ones.
- No field of the CPU contains a personality-derived feature, a dyad vector, or a per-person score of any kind.

### Gate & Proof Spine integration

- CPU creation is an Ed25519-signed (Ed25519 is a type of digital signature) chain event with canonical JSON serialisation, anchored in the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); ingestion times are timestamped via RFC 3161 CMS/X.509 where they matter to a path's window.
- The offline JavaScript and Python verifiers recompute confidence bands from `band_basis` under the cited signed configuration version and reject units whose stated band disagrees — band inflation is therefore detectable offline, not a server assertion.
- At release, the gate checks the band composition of the committed path's evidence set: a path whose material facts rest solely on LOW-band units is refused, citing the units and the rule.
- CPU and band types are added to the evidence v2 conformance suite, including a negative vector for a schema containing a dyadVector field.

### API sketch

```
POST   /api/v1/event-units                       -> 201 CPU (ingestion normalises,
                                                     assigns band, writes provenance)
GET    /api/v1/event-units/{eventId}             -> 200 CPU (content by reference;
                                                     payload fetch is a separate,
                                                     sensitivity-checked call)
GET    /api/v1/scopes/{scopeId}/event-units      -> 200 [CPU] (filter: band, type,
                                                     window, flag refs)
GET    /api/v1/config/confidence-bands           -> 200 Signed band configuration
                                                     (current + historical versions)
```

### Security & threat considerations

- **Band inflation:** an operator or a compromised connector marks weak input HIGH to carry a path. Mitigation: bands are recomputed by the verifiers from a recorded basis under signed configuration; a connector whose units repeatedly fail recomputation loses reliability class by rule, and the demotion is recorded.
- **Identity leakage through actor refs:** pseudonymous references are correlated across units until they identify a person. Mitigation: actor_ref resolution is in-tenant only, sensitivity-gated, and excluded from exports and federation artefacts (RFC-022); aggregation over units never produces person-level outputs (RFC-005/026 rule, applied here at the schema level).
- **Payload substitution:** the referenced content is swapped after ingestion so the unit appears to attest something else. Mitigation: the unit carries the payload hash as ingested; any fetch whose content does not hash to the recorded value fails, and the failure is an incident record.
- **Confidence laundering through corroboration:** one source submits the same claim through several connectors to manufacture a corroboration count. Mitigation: corroboration counts only *independent* sources, where independence is defined in the band configuration by source registration, not by submission path; the basis records the sources counted, so the claim is auditable.
- **Band as stigma:** a LOW band on a person's report is read as a judgement of the person. Mitigation: the band's definition is bound to the unit in the schema and in the register (RFC-026); interfaces must label it as input confidence, and the conformance suite includes a rendering check for the profiles that display bands (RFC-017, RFC-024).

### Tests & conformance

- Evidence v2 vectors: a well-formed CPU accepted; a CPU with inline restricted content rejected; a CPU with a dyadVector (or any personality-feature field) rejected; a band inconsistent with its basis under the cited configuration version rejected by both verifiers.
- Corroboration vectors: corroboration from non-independent sources does not raise the band; corroboration from independent registered sources does, exactly as the configuration specifies.
- Gate vector: a committed path whose only support for a material fact is LOW-band units is refused at release; the same path with a MEDIUM-band corroborating unit is not refused on band grounds.
- Immutability test: an attempted edit to a stored unit's band, basis, or timestamps produces no state change and a conformance failure; stage timestamps appear only via their RFC-023 transitions.

### Rollout

1. CPU schema, band rules, and signed band configuration published; conformance vectors added.
2. RFC-020 connectors switched to emit CPUs behind a feature flag; dual-running compares envelope-only records against CPUs for one pilot scope.
3. Gate band-composition check enabled once shadow review (RFC-016) reports band composition on path evidence sets.

### Non-goals

- No dyadVector, personality features, or typology-derived data in evidence — rejected here as in RFC-004 and RFC-026.
- The confidence band is not a trust score for people, sources-as-people, or institutions; source reliability class describes a connector's measured ingestion quality, nothing more.
- No content storage: the CPU is a reference object. Building the payload stores it points at is existing system work, not this RFC.
- Fig State's source vocabulary (Unripe / Bruised / Ripe) is not carried into schemas, events, or interfaces; the bands are LOW / MEDIUM / HIGH.

### Open questions

- Should corroboration ever raise a unit's *effective* support across scopes, or is band composition evaluated strictly within the path's own evidence set?
- What minimum observation history should a new connector need before its reliability class can rise above the lowest class?
- Should severity and confidence band interact (a critical-severity LOW-band unit escalating faster), or must the two axes stay independent to keep both auditable?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
