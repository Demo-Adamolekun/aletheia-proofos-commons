# RFC-018 — Replayable Read Models & Verify-Before-Dependence


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

A record can be perfect and still mislead everyone reading it on a screen. Imagine a clinic dashboard showing a case as resolved when the proof packets do not support that, or stale figures staff act on. The same risk is bigger outside: a partner organisation reads a result and acts on it without checking the proof behind it.

This document sets two rules. First, every console view must be built only from checked proof packets and must be rebuildable from the record alone; each card on screen lists the packets it came from, and if a view disagrees with the record, the view is treated as faulty and fixed or withdrawn. Second, anyone outside the part of the system that produced a packet must check it before relying on it, and a failed check blocks the action that depends on it.

This is a proposal on paper, not something the software does today. Checking a packet cannot approve or authorise anything by itself; it only decides whether someone may rely on it.

If built, staff reading the console, partner systems and exporters would use it, and it would affect anyone whose case the views describe.

### Summary

Adopts two linked rules. First, every console view is built only from checked proof packets, can be rebuilt from the record alone, and lists, on each card, the packets it came from; if a view disagrees with the record, the view is wrong by definition. Second, outsiders must check a packet before relying on what it says; if the check fails, the action depending on it is blocked.

### Source concept

Two ideas from the Santa Barbara Legal Clinic's proprietary ChessmanOS Integrity Engine material. First, the **Console Card** — the minimal auditable object every loop writes, linked to its underlying proofs and metrics "so any console view can be replayed later from the ledger alone" — together with the five graph **read models** (prepared views of the records, each made for one purpose) defined for the Console (Contradiction Map, OODA stream, Resolution Path Studio, KPI bar, Lineage explorer). Second, the **Verified Integrity Oracle** rule from the Lineage Packets design: components that need to treat an action as verified must call the verification function and check membership, signatures, and flow consistency *before* updating any state that depends on that action.

### Problem

A proof system can have a perfect ledger and still mislead everyone who looks at it, if the views over the ledger are computed by code that can drift, cache stale state, or quietly fill gaps. The console is where humans actually form beliefs about what the system has proven; if a view shows a state the packets do not support, the human acts on the view, not the ledger — and the ledger's integrity stops mattering. The same hazard applies, with higher stakes, to external consumers: a partner system or exporter that reads a state assertion and acts on it without verifying the underlying packet has reintroduced exactly the trust-the-server assumption ProofOS exists to remove. Neither hazard is addressed by signing more records; both are addressed by constraining how records may be *read and relied on*.

### Proposal

Adopt two coupled rules.

**Rule 1 — Every view is a replayable read model** (a view that can be rebuilt step by step from the original records). Each console view — **Contradiction Map, OODA stream, Resolution Path Studio, KPI bar, Lineage explorer** — is defined as a deterministic projection (one that always produces the same view from the same packets) over verified Proof Packets on the RFC-014 Integrity Graph. A view must be rebuildable from the ledger alone, packet by packet, with no input from service-local state, caches, or configuration that is not itself on record. The **Console Card** is the unit of presentation:

- every card cites the packet trail it was derived from,
- replaying the trail must reproduce the card exactly,
- and where a view and the ledger disagree, **the view is defective by definition** — the remedy is to fix or withdraw the view, never to edit the ledger to match it.

**Rule 2 — Verify before dependence.** Any consumer outside the component that produced a packet — a partner system, an exporter, a future perimeter adapter, another tenant's service — must verify the packet before depending on the state it asserts: recompute hashes (the short codes that change if a packet's content changes), check signatures and Merkle inclusion (proof that the packet sits in the sealed public list), and confirm flow consistency, using the offline JavaScript or Python verifier or the verify interface. Verification failure **blocks the dependent action** and raises an incident record; there is no proceed-on-warning path for dependent state changes.

### Data model / schema

```jsonc
// ConsoleCard — canonical JSON; derived object, always reproducible from its trail
{
  "type": "console_card",
  "cardId": "card_<uuid>",
  "cardType": "contradiction",           // contradiction | suggestion | alert | review_request
  "target": {
    "kind": "case",                      // case | clause | resolution_path | proof_packet
    "id": "string"
  },
  "state": "open",                       // open | in_progress | resolved
  "createdBy": "actor_<uuid> | stage_<uuid>",
  "packetTrail": ["packet_id"],          // ordered; replaying these packets reproduces this card
  "derivedFromGraphVersion": "string",   // RFC-014 graph state the projection ran over
  "createdAt": "RFC3339"
}

// ReadModelDefinition — one per view, versioned with the view's code
{
  "type": "read_model_definition",
  "viewId": "kpi_bar",                   // contradiction_map | ooda_stream | resolution_path_studio |
                                         // kpi_bar | lineage_explorer
  "version": 1,
  "inputs": "verified_packets_only",     // the only permitted input class
  "projectionRef": "string"              // deterministic projection implementation + version (RFC-015 (a))
}

// DependenceVerification — recorded by any external consumer before acting on a packet
{
  "type": "dependence_verification",
  "verificationId": "dv_<uuid>",
  "consumerId": "string",                // partner system, exporter, or adapter identity
  "packetId": "string",
  "verifierUsed": "js | python | verify_interface",
  "result": "verified",                  // verified | failed
  "dependentActionRef": "string | null", // the action this verification gates; null when failed
  "incidentRef": "string | null",        // incident record raised on failure
  "verifiedAt": "RFC3339"
}
```

Invariants:

- A Console Card whose packet trail does not replay to the card's stated content is invalid; replay is part of conformance (checking against the agreed tests), not a debugging aid.
- A read model may consume only packets that verify; an unverifiable packet is excluded and its exclusion is itself visible in the view's derivation record.
- A dependent action with no preceding `dependence_verification` record showing `verified` is a protocol violation, detectable after the fact from the records alone.

### Gate & Proof Spine integration

- Read models are consumers of the Proof Spine, not additions to it: they read Ed25519-signed (signed with a digital signature method that makes later changes detectable) packets, check RFC 9162 Merkle inclusion and RFC 3161 timestamps through the same verification path as the offline verifiers, and write nothing back to the chain except cards and verification records as new signed events.
- Projections are deterministic computations under RFC-015 list (a): the same packet set must produce the same view in the service, in the JavaScript verifier's replay, and in the Python verifier's replay.
- Verify-before-dependence extends the gate's principle outward: the gate decides release inside the system; this rule prevents systems *outside* the gate from treating unverified assertions as released state. It authorises nothing — verification is a precondition for reliance, and reliance decisions remain the consumer's, recorded as such.
- Incident records raised on verification failure are chain events, so a pattern of failures is auditable rather than anecdotal.

### API sketch

```
GET    /api/v1/views/{viewId}                          -> 200 View state + read-model definition version
POST   /api/v1/views/{viewId}/replay                   -> 200 Replay result (view rebuilt from ledger;
                                                          diff vs served state, empty when healthy)
GET    /api/v1/console-cards/{cardId}                  -> 200 ConsoleCard + packet trail
POST   /api/v1/verify/dependence                       -> 200 DependenceVerification (verify a packet for
                                                          a named dependent action; failure raises incident)
```

### Security & threat considerations

- **View-layer drift:** a projection bug or a well-meaning "enrichment" makes the console show unproven state. Mitigation: replay endpoint and conformance replay tests; a non-empty replay diff is treated as a defect in the view and blocks reliance on that view until resolved.
- **Stale-cache reliance:** a consumer acts on a cached state after the underlying packet has been superseded or a key revoked (cancelled, so it must no longer be trusted). Mitigation: dependence verification is performed at action time against current revocation and supersession state, not at cache time.
- **Verification theatre:** a consumer records a verification it did not perform. Mitigation: verification records name the verifier and version used and are reproducible — an auditor can re-run the named verifier on the named packet and compare; a fabricated record diverges from the reproducible result.
- **Incident suppression:** failed verifications quietly dropped to keep a partner integration looking healthy. Mitigation: the incident record is created by the verification path itself, and the absence of a dependent action's verification record is independently detectable.

### Tests & conformance

- Evidence v2 conformance vectors: a Console Card with a complete trail (replay reproduces it in both verifiers); a card whose trail omits a packet its content depends on (replay diff non-empty — card invalid); a view definition consuming an unverifiable packet (packet excluded, exclusion recorded).
- Replay test in CI: for fixture tenants, rebuild all five views from the ledger alone and diff against served state; required result is an empty diff.
- Dependence tests: a dependent action attempted with a tampered packet (verification fails, action blocked, incident recorded); a dependent action attempted with no verification record (protocol violation flagged by the audit query); a valid packet verified through each of the three verifier routes (identical results).

### Rollout

1. Read-model definitions published for the five views; replay endpoint available; replay diffs reported, not yet blocking.
2. Console Cards become the sole presentation unit for new console surfaces; legacy views without trails are marked non-replayable in the UI.
3. Verify-before-dependence required for exporters (RFC-010 integrations first); partner-system enforcement follows on pilot evidence.

### Non-goals

- No prescription of visual design: this RFC governs what views may claim and how they are derived, not how they look.
- No real-time guarantee: replayability is a correctness property, not a latency one; a view may lag the ledger, provided its derivation state (graph version, packet watermark) is displayed and accurate.
- External consumers are not brought inside the trust boundary: verification lets them rely on packets without trusting the server, it does not make them part of the system or give their actions any standing in the chain beyond their recorded verification events.

### Open questions

- Should replay run continuously (streaming diff) or on demand and in CI, given ledger growth?
- What watermark/lag disclosure is sufficient for the KPI bar, where stale figures could mislead a time-sensitive decision?
- Should dependence verification records be retained for the same period as the packets they concern, or longer?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
