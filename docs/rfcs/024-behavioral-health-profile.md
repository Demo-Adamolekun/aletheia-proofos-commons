# RFC-024 — Behavioral Health Profile: PHI & Clinical Safety Boundaries


### Status

Proposal. Tier 1 — build next.

### In plain words

A behavioural health service handles very private information while doing ordinary office work, such as booking appointments and following up when someone misses one. This document sets how the Proof Spine would be limited for that setting. Health information is treated as most private from the moment it arrives. Private details are hidden, and that hiding is recorded, before any computer model can see the data. Only grouped figures with names removed may be shared outside. If a message suggests a person is in crisis, it goes straight to a named clinician or on-call person, not into a normal queue. The system would help only with admin and coordination. It must never diagnose, suggest treatment, score a person's risk, or counsel someone in crisis. This is a proposal on paper, not something the software does today. It cannot approve or authorise anything by itself. If built, it would affect service staff, clinicians on call, and patients whose records and consent are handled under these rules.

### Summary

This sets how the Proof Spine would be set up for behavioural health, for admin work only. Protected health information is treated as most private by default on arrival. Private details are hidden before any model sees data, and that hiding is recorded. Only grouped figures with names removed may leave. The system must never diagnose, treat, score a person's risk, or counsel a person in crisis.

### Source concept

The fifth body of Santa Barbara Legal Clinic's proprietary ChessmanOS source material presents **Chessman Behavioral Health Services** as a second operating domain on the same stack as the legal clinic: a behavioural-health console, EHR (electronic health records) and case-system adapters, crisis and missed-appointment loops, and outcome measures (crisis rates, missed visits, CSS) feeding institutional integrity views. This RFC is the second **domain profile** in the series, after RFC-017 (Legal Draft Profile). It adopts the operational premise — the same Proof Spine can run administrative loops for a behavioural-health service — and specifies the boundaries that make that premise safe to build: what the data is, what the system may do, and what it may never do.

### Problem

Behavioural-health data is the most sensitive data this system would ever touch, and behavioural-health settings contain the highest-stakes failure mode in the source material: a person in crisis. The source treats the domain as a straightforward vertical extension — same loop, same metrics, patient trust as a "moat" — with no data classification for protected health information (PHI), no rule about what happens when a crisis signal arrives in an input channel, and outcome language ("proven improvements in crisis rates") that slides from operational measurement toward clinical efficacy claims the system has no basis to make. A profile that imported the legal domain's assumptions unchanged would put PHI in front of models under legal-domain redaction rules, queue crisis signals behind ordinary loop processing, and invite exactly the claims RFC-026 exists to prohibit. The domain needs its own profile, written before any adapter is built, not retrofitted after an incident.

### Proposal

Adopt the **Behavioral Health Profile** as a constrained configuration of the existing stack, with the following rules binding on every loop, connector, and surface operating under it.

**Data classification and handling.**

- PHI is classified at the **highest RFC-014 sensitivity level (restricted)** by default, at ingestion, before any processing. Downgrading a record's classification is a signed, packet-recorded decision by an authorised human, never a connector default.
- Masking and redaction run **before any model call**, under RFC-011's redaction-receipt rule: the receipt (fields masked, rule-set version, payload hashes before and after) is written first, and each masking action emits a `PHIMaskApplied` event (RFC-023). A model call with no preceding receipt for its payload is a conformance failure (meaning it does not follow the rules in this document).
- **De-identified aggregates are the only form** in which behavioural-health data may appear in Metric Snapshots, in RFC-025 disclosures, or in any RFC-022 federation artefact class. Record-level data does not cross those boundaries in any form, de-identified or not; aggregates cross only where the receiving artefact class already permits aggregates.
- EHR and case-system access runs through RFC-020 connectors with per-connector scopes recorded as System Connector nodes; a connector whose scope includes record-level PHI carries the profile's strictest minimisation rules.

**Scope of function — administrative only.**

The system under this profile performs **administrative and coordination functions only**: scheduling support, missed-appointment follow-up drafts for human review, documentation support, and operational reporting. The following are **out of scope entirely** — not L3 under RFC-021, not advisory under RFC-012, not features awaiting a gate:

- diagnosis or diagnostic suggestion;
- treatment recommendation or care planning;
- risk assessment of a person (including any scoring of an individual's likelihood of crisis, harm, or non-attendance used to act on that individual);
- crisis counselling or any therapeutic communication with a patient.

These are excluded by the same logic as RFC-008's token exclusions: naming them "never autonomous" would imply an autonomy level at which they become permissible. There is none. **This profile authorises nothing itself**; the administrative actions it does permit still require the server-decides gate and, where RFC-012 applies, a human Commit — and no Commit can bring an out-of-scope function into scope. That requires a different system and a different review, not a signature.

**Crisis escalation.**

- Crisis signals detected in **any** input channel (messages, forms, call notes, connector feeds) **escalate immediately to a named human clinician or on-call role**, bypassing loop queues, batching, and autonomy levels entirely. Escalation latency is measured from ingestion timestamp, not from loop processing.
- The escalation and its human acknowledgement are **packet-recorded**: signal reference (not signal content beyond what the responder needs), escalated-to role, ingestion time, acknowledgement time. An escalation with no acknowledgement inside the window set by the profile's configuration escalates again, to the next named role.
- Detection is deliberately over-inclusive: a false-positive escalation is an operational cost; a missed crisis signal routed into an ordinary loop is a safety failure. Tuning that trades recall for precision on this channel requires a signed configuration change with clinical sign-off recorded.

**Metrics and claims.**

- This profile's metrics are **operational only**: missed-visit rate, follow-up completion rate, documentation latency, escalation acknowledgement time. They are reported with intervals under RFC-009 and carry RFC-026 register entries.
- **No clinical efficacy, symptom, or outcome claims** may be made from these metrics — not in exports (RFC-010), not in disclosures (RFC-025), not in decks or reports. A fall in missed-visit rate is a fact about scheduling, not evidence about any person's health, and documents must say so in those terms.

**Consent.**

- Patient-facing uses require **recorded consent artefacts bound to packets** before processing for that person begins. Withdrawal of consent **halts processing for that person's records** — ingestion, model calls, aggregation inclusion — except retention required by law, which is recorded as a legal-hold fact, not treated as consent.

### Data model / schema

```jsonc
// Behavioural-health profile bindings on existing objects — no new store
{
  "profile": "behavioral-health",
  "tenant_id": "TEN_001",
  "record_classification_default": "restricted",   // RFC-014 highest level
  "masking": {
    "receipt_required_before_model_call": true,
    "event": "PHIMaskApplied",                     // RFC-023, per masking action
    "rule_set_version": "string"
  },
  "crisis_escalation": {
    "target_role": "string",                       // named clinician / on-call role
    "ack_window_seconds": 0,                       // set by signed profile config
    "fallback_role": "string",                     // re-escalation target
    "bypasses_loop_queue": true
  },
  "consent": {
    "artefact_packet": "PKT_...",                  // consent bound to a packet
    "status": "granted | withdrawn | never_given",
    "withdrawal_effect": "halt_processing_except_legal_hold"
  },
  "permitted_metric_classes": ["operational"],     // clinical classes do not exist here
  "out_of_scope_functions": [
    "diagnosis", "treatment_recommendation",
    "person_risk_assessment", "crisis_counselling"
  ]
}
```

Invariants:

- A record ingested under this profile with no classification is treated as restricted until classified; unclassified is never a lower level by default.
- Aggregation jobs read only records whose consent status permits inclusion, evaluated at job time — a withdrawal after aggregation does not rewrite history, but excludes the record from every subsequent aggregate.
- The `out_of_scope_functions` list is part of the signed profile configuration; removing an entry is a spec change under RFC-015's rule, not a configuration edit.

### Gate & Proof Spine integration

- Classification, masking receipts, consent artefacts, escalations, and acknowledgements are Ed25519-signed (Ed25519 is a digital signature method that lets others check who signed) chain events, anchored in the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); escalation and acknowledgement times are timestamped via RFC 3161 CMS/X.509, because acknowledgement latency is a safety metric and must not rest on a local clock assertion.
- The gate enforces the profile mechanically: model-call releases require a preceding redaction receipt for the payload hash; releases for out-of-scope function classes do not exist as gate operations at all.
- `PHIMaskApplied` and escalation events flow through the RFC-023 contract, so the loop state machine and read models (RFC-018) can show masking and escalation state without exposing record content.
- De-identified aggregates entering Metric Snapshots are written by packet like any snapshot (RFC-014), with the aggregation job's inputs recorded as record references and consent-status evidence, so an aggregate can be audited without re-exposing the records.

### API sketch

```
POST   /api/v1/bh/records                        -> 201 Record (classified restricted
                                                     by default; consent checked)
POST   /api/v1/bh/records/{id}/mask              -> 201 Masking receipt + PHIMaskApplied
                                                     event (required before model use)
POST   /api/v1/bh/escalations                    -> 201 Escalation packet (immediate,
                                                     bypasses loop queue)
POST   /api/v1/bh/escalations/{id}/acknowledge   -> 200 Acknowledgement packet
POST   /api/v1/bh/consent/{personRef}            -> 200 Consent status change packet
                                                     (grant | withdraw; withdrawal halts
                                                     processing except legal hold)
GET    /api/v1/bh/metrics                        -> 200 [Operational Metric Snapshot]
                                                     (aggregates only, with intervals)
```

### Security & threat considerations

- **PHI leakage into model context:** the central threat of the profile. Mitigation is structural, not procedural: no receipt, no model call, enforced at the gate; receipts record pre- and post-masking hashes so a skipped or weakened masking pass is detectable after the fact.
- **Re-identification through aggregates:** small-cell aggregates can identify individuals even with names removed. Mitigation: minimum cell sizes in the aggregation configuration, suppression of small cells rather than rounding theatre, and aggregate definitions registered as signed configuration so a quiet change to cell size is visible.
- **Crisis signal buried in a queue:** an escalation path that shares infrastructure with ordinary loops fails exactly when load spikes. Mitigation: the escalation endpoint does not enqueue behind loop work; its acknowledgement chain is monitored independently, and unacknowledged escalation is itself an alerting event.
- **Function creep:** administrative tooling drifting toward clinical use ("just summarise this patient's risk"). Mitigation: out-of-scope classes have no gate operations and no API surface; a request for one is not a denied request, it is an unrepresentable one, and repeated attempts are visible in logs as a governance signal.
- **Consent theatre:** consent recorded once and treated as perpetual and universal. Mitigation: consent artefacts are scoped (which uses), packet-bound, and withdrawal is a first-class operation whose processing halt is verifiable from the chain.
- **Insider access:** restricted classification plus RFC-014 field-level sensitivity means record content is not browsable through read models; access is per-record, purpose-bound, and packet-recorded.

### Tests & conformance

- Evidence v2 conformance vectors: a model call attempted with no preceding masking receipt for its payload (must be refused at the gate); a record-level behavioural-health artefact presented to the RFC-025 interface (must be refused — aggregates only); a snapshot job including a record whose consent was withdrawn before job time (must exclude it).
- Escalation drill (proposed check, not a result): a synthetic crisis signal injected at ingestion produces an escalation packet and an acknowledgement packet, with no loop transition occurring in between; acknowledgement latency is computed from the timestamped packets.
- Classification test: records ingested with missing or malformed classification metadata are retrievable only at restricted handling until classified.
- Claims test: an export (RFC-010) generated from this profile's metrics contains the operational-metrics statement and no clinical claim forms listed in RFC-026's prohibited list; the checker is textual and mechanical, not a reviewer's judgement.

### Rollout

1. Profile configuration, classification defaults, and masking-receipt enforcement published; conformance vectors added.
2. Connectors onboarded read-only (RFC-020 Phase-B style): ingestion, classification, and masking exercised on real feeds with no model calls and no patient-facing use.
3. Administrative functions enabled per-function, each with its consent artefacts in place; crisis escalation path drilled before — not after — any patient-facing surface exists.
4. Operational metrics begin reporting only after a full reporting window of clean conformance, and first reports are reviewed against RFC-026 before any external use.

### Non-goals

- No clinical functionality of any kind, at any autonomy level, under any future amendment of this profile short of a new profile with its own review. This is the profile's founding exclusion, not a placeholder.
- No person-level scoring: no individual risk, attendance-likelihood, or engagement score is computed or stored, whether or not it would be acted on.
- No use of behavioural-health data to burnish institutional integrity claims: aggregates inform operations; they are not marketing evidence, and RFC-026's claims discipline applies to them with full force.
- This profile asserts nothing about any real behavioural-health provider's participation, systems, or consent to be involved.

### Open questions

- What minimum cell size and suppression rule should the aggregation configuration default to, and who (which clinical governance role) owns changes to it?
- Should crisis-signal detection run on all input channels or only designated ones — and does running it on all channels create a surveillance expectation the service must explicitly manage?
- How are consent artefacts handled for patients who cannot consent (minors, guardianship), and whose signature does the packet then require?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
