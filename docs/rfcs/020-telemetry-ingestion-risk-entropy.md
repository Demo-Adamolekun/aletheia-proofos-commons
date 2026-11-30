# RFC-020 — Telemetry Ingestion & Risk Entropy Scoring


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Think of a clinic whose appointment system, case notes, and staff reports all send in signals at different times, sometimes with the wrong clock time. Without care, staff might think nothing is wrong when a feed has simply stopped, or trust a time that was never correct. This document sets rules for taking in that data. Each source must say what it may send. Each signal is stored in a standard form showing where it came from, which clock gave its time, and how sure it is. A score then shows how far the recent pattern differs from the pattern recorded at the start. If that difference passes a set limit, it raises a flag for a person to look at. This is a proposal on paper, not something the software does today. It cannot approve or authorise anything by itself. If built, it would affect clinic staff who review flags, and people whose reports are handled under its privacy rules.

### Summary

This sets how data is collected and a warning score is worked out. Each source must state what it may send, and send only what is needed. Each signal is put in a standard form recording which clock gave its time, how sure it is, and where it came from. A clock that looks wrong is flagged, not quietly fixed. Passing a set limit raises a flag. Data and flags are evidence only and allow no action.

### Source concept

The telemetry (recorded signals sent in from systems, people, and sensors) material running through the Santa Barbara Legal Clinic's proprietary ChessmanOS **SBLC Co-Pilot Deployment** document (the fourth body of source material): real-time data collection from digital signals, human reports, and environmental sensors; normalisation into a shared indexing schema for cross-comparison; multi-agent signal fusion that continuously detects contradictions and emergent behaviour; and **Risk Entropy Measurement** (a score showing how far recent activity differs from what was expected) — quantifying divergence from predicted integrity baselines to flag areas for preemptive intervention. In the source this telemetry feeds dashboards and, in the later phases, autonomous action. This RFC adopts the ingestion and measurement layer and rejects the direct line from measurement to action: here, telemetry produces evidence and flags, and nothing else.

### Problem

RFC-019's Phase B requires telemetry connectors to be registered and health-baselined, and RFC-014 defines System Connector, Integration Health, Behavior Event, and Risk Entropy Bucket nodes — but no RFC defines how external signals actually enter the graph: how they are normalised, whose clock their timestamps carry, how much confidence an event deserves, or what happens to human-reported data about identifiable people. Nor is Risk Entropy defined anywhere: the source names it as a divergence measure without a formula, which invites every implementer to invent a different one. Unspecified ingestion is where proof systems quietly rot — events arrive with silent clock skew, connector failures masquerade as calm, and sensitive human reports end up in model contexts with no record of consent or redaction. The ingestion contract and the entropy definition need to be fixed before Phase B of any pilot is real.

### Proposal

Adopt a **Telemetry Ingestion** layer and a deterministic **Risk Entropy** score:

- **Connector registration.** Every telemetry source is a System Connector node (RFC-014) with a declared mode (read-only in this RFC), a declared scope, and a data-minimisation rule naming the fields it may emit. A connector emitting outside its declared scope is a conformance failure (meaning it does not follow the rules in this document), not a configuration drift.
- **Normalisation envelope.** Every ingested signal becomes a Behavior Event node carrying: source connector ID, `occurred_at` **and the clock source it came from**, ingestion timestamp, a per-event `confidence`, and provenance (the connector's attestation of origin). Events whose clock source is unknown or whose skew against the ingestion clock exceeds a configured bound are stored flagged, never silently corrected.
- **Integration Health.** Each connector reports latency and error-rate windows as Integration Health nodes, written by packet. A silent connector is itself a health event: absence of signal is recorded, not mistaken for absence of problems.
- **Risk Entropy.** A **deterministic** score (on RFC-015's deterministic list, alongside metric calculation and flag trigger/decay) computed over a defined window: the divergence between the window's observed Behavior Event distribution and the institution's recorded baseline distribution (RFC-019 Phase A) or the distribution predicted by the governing RFC-009 plan. The formula, windowing, and baseline reference are versioned configuration under RFC-015's policy rule; the score is written as a Risk Entropy Bucket node **by packet**, citing the event set it was computed over.
- **Flags, never interventions.** A Risk Entropy threshold crossing raises a Shadow Flag through the existing RFC-006/RFC-007 machinery. It does not trigger, schedule, or recommend any specific intervention by itself, and it never reaches the gate as an authorisation input. What a flag means is decided by humans and, where relevant, RFC-016 shadow review.
- **This layer authorises nothing.** Ingestion records claims about what sensors and people reported; entropy scores describe divergence. Neither changes releasable state, and neither is evidence of anything beyond what its provenance supports.

Privacy and consent rules, binding at ingestion:

- Human-reported telemetry is classified at ingestion using RFC-014 sensitivity levels; the classification travels with the event and its derivatives.
- Redaction runs before any model call, with RFC-011 redaction receipts, exactly as for graph reads.
- **Telemetry is never used to score individuals.** Aggregation is at loop/process level only — the same rule the series applies to CSS (RFC-005/006 amendment) and to stage scoping (RFC-004). An entropy computation whose unit of analysis is a named person is non-conformant by definition.

### Data model / schema

```jsonc
// Ingested telemetry event — a Behavior Event node with an ingestion envelope
{
  "tenant_id": "TEN_001",
  "node_id": "EV_991",
  "node_type": "behavior_event",
  "version_id": 1,
  "connector_id": "CONN_...",           // System Connector node (RFC-014)
  "source_system": "string",
  "occurred_at": "RFC3339",
  "clock_source": "string",             // which clock produced occurred_at;
                                        // "unknown" is stored flagged, not fixed
  "ingested_at": "RFC3339",
  "confidence": 0.92,                   // per-event, assigned by connector rule
  "sensitivity": "internal",            // RFC-014 level, set at ingestion
  "payload_ref": "string",              // reference, not inline payload, for
                                        // confidential/restricted sources
  "created_at": "RFC3339",
  "updated_at": "RFC3339"
}

// Risk Entropy Bucket — written by packet, computed deterministically
{
  "tenant_id": "TEN_001",
  "node_id": "REB_...",
  "node_type": "risk_entropy_bucket",
  "version_id": 1,
  "scope": "string",
  "window_start": "RFC3339",
  "window_end": "RFC3339",
  "score": 0.0,                         // divergence, [0,1], formula version below
  "formula_version": "string",          // RFC-015 versioned configuration
  "baseline_ref": "string",             // Phase A baseline set or RFC-009 plan id
  "event_set_ref": "string",            // the event window the score covers
  "computed_by_packet": "PKT_...",
  "created_at": "RFC3339",
  "updated_at": "RFC3339"
}
```

Invariants:

- No Behavior Event exists without a registered connector, a clock source (possibly `"unknown"`, flagged), and a sensitivity level.
- A Risk Entropy Bucket is valid only if its `computed_by_packet` resolves and its `event_set_ref` covers exactly the events in its window for its scope.
- Recomputing a bucket from its cited event set, baseline, and formula version must reproduce its score exactly (determinism, per RFC-015); a mismatch is a conformance failure.
- Derived aggregates inherit the strictest sensitivity of their inputs.

### Gate & Proof Spine integration

- Ingestion events enter the signed chain as signed records from the connector's stage identity (RFC-004); the Merkle log (RFC 9162; a public list where each entry is sealed so later changes show) makes a window's event set tamper-evident as a whole, which is what makes an entropy score over that set checkable.
- Entropy computation sits on RFC-015's deterministic side of the boundary: same inputs, same score, in the service and in an independent reimplementation. Models may summarise a bucket for humans; they may not compute, adjust, or smooth one.
- Threshold crossings raise Shadow Flags via RFC-006 (half-life/decay) and propagate via RFC-007; flags are signed chain events like any other state claim.
- Timestamps that matter (window boundaries, Phase C duration checks under RFC-019) are anchored via RFC 3161 CMS/X.509; an event's self-reported `occurred_at` is a claim with a named clock source, not an anchor.
- The offline JavaScript and Python verifiers verify bucket reproducibility and flag provenance; they do not need to trust the ingestion service.

### API sketch

```
POST   /api/v1/telemetry/connectors              -> 201 System Connector (scope +
                                                     minimisation rule recorded)
POST   /api/v1/telemetry/events                  -> 202 (batch ingest; per-event
                                                     envelope validated, rejects listed)
GET    /api/v1/telemetry/connectors/{id}/health  -> 200 [Integration Health] (windows)
POST   /api/v1/telemetry/entropy/compute         -> 201 Risk Entropy Bucket (packet-written;
                                                     deterministic over cited window)
GET    /api/v1/telemetry/entropy                 -> 200 [Risk Entropy Bucket] (?scope=&window=)
```

### Security & threat considerations

- **Telemetry poisoning:** a compromised or careless source flooding events to manufacture entropy (and flags) or to mask real divergence in noise. Mitigation: per-event provenance and confidence, connector scopes enforced at ingestion, and entropy computed over attested event sets — poisoned data is at least attributable data, and a connector whose events repeatedly fail corroboration loses health standing visibly.
- **Clock manipulation:** backdated or forward-dated events distorting windows and Phase C checks. Mitigation: clock source is recorded per event, skew is flagged not corrected, and phase-relevant boundaries rely on TSA-anchored times, not source clocks.
- **Surveillance creep:** human-reported telemetry repurposed to monitor individuals. Mitigation: the no-individual-scoring rule is a conformance property, not a policy promise — aggregations are process-level by construction, restricted raw reports sit behind `payload_ref` with RFC-014 access rules, and connector scopes are recorded where reviewers can see them narrow or widen.
- **Silent connector death:** a failed feed read as institutional calm. Mitigation: health windows are packet-written and absence of signal within an expected cadence raises its own health event.
- **Model leakage:** sensitive reports reaching a model context via an entropy summary. Mitigation: redaction with RFC-011 receipts before any model call, and summaries inherit input sensitivity.

### Tests & conformance

- Evidence v2 conformance vectors: an event with no clock source (must be stored flagged or rejected per configuration, never silently timestamped); an event outside its connector's declared scope (must be rejected); an entropy bucket whose score does not reproduce from its cited event set (must fail verification); a threshold crossing that produces anything other than a Shadow Flag (any direct gate effect is a failure).
- Determinism test: the same window, baseline, and formula version computed by the service and an independent implementation yield identical scores across fixture windows, including empty and single-event windows.
- Aggregation test: no API path returns an entropy figure or event aggregate keyed to an individual actor; attempted per-person queries are rejected.
- Health test: a connector that stops emitting produces a health event within its declared cadence bound.

### Rollout

1. Behind a feature flag: connector registration and ingestion envelope for system/digital signals only; health reporting on.
2. Entropy computation enabled for one pilot scope against its Phase A baseline; flags observed through a full RFC-019 Phase C before any threshold is treated as meaningful.
3. Human-reported sources onboarded last, per connector, only after sensitivity classification and redaction receipts are demonstrated on synthetic reports.

### Non-goals

- No real-time actuation of any kind: this RFC ends at flags. "Preemptive intervention" in the source's sense — action taken on a prediction before a human decision — is explicitly out (see RFC-021).
- No environmental-sensor mandate: such sources are supported by the envelope where a pilot genuinely has them, but no sensor hardware, placement, or procurement is specified.
- No individual-level analytics, leaderboards, or per-person divergence reporting, in any phase, under any flag.

### Open questions

- Which divergence measure should formula version 1 be — a distribution-distance over event-type histograms, or a deviation measure over the RFC-005 metric set — and what pilot evidence would distinguish them?
- What confidence floor should an event need before it counts toward an entropy window, and is the floor per connector or global?
- How long are restricted human-reported payloads retained, and who may authorise early destruction?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
