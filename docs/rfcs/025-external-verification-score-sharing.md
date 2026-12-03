# RFC-025 — External Verification & Score-Sharing Interface


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a funder asks a legal clinic to prove that a decision record is genuine. Today that proof might only be checkable by the clinic itself. This document proposes two things. First, anyone holding a proof record could check it themselves, using free checking tools, without seeing anything private. Second, summary numbers could be shared with a named outside organisation only under a signed agreement that says exactly what is shared, why, and when it stops. Every sharing would be recorded, personal details would never be included, and the agreement could be cancelled at any time. This document does not build that sharing tool, and it does not let anyone sell or price the numbers. It is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were ever built, clinic staff, funders, regulators and partner organisations would use it or be affected by it.

### Summary

This proposes a way for outsiders to check proof records themselves, without seeing anything private. Anyone could check the codes, signatures, sealed list entries and times on a record they already hold. Summaries could be shared only under a signed, limited agreement that says who receives what, why, and when it ends. Sharing must never become a market feed.

### Source concept

The fifth body of Santa Barbara Legal Clinic's proprietary ChessmanOS source material proposes an outward face for the system: slides describing Lineage Packets and the Integrity Graph as "proof oracles" that banks, reinsurers, and regulators can query, an "Integrity Market API" (§2.5) exposing scores, proof packets, and tokens to external partners, and `ScoreSharedWithPartner` as a first-class emitted event. This RFC adopts the defensible core — external parties being able to **verify** proofs without trusting the operator, and receiving **aggregate** snapshots under explicit control — and replaces the market framing with a verification-and-disclosure interface. The pricing, collateral, and yield uses proposed in the source remain excluded, as they have been since RFC-008.

### Problem

Proof that only the operator can check is a claim, not a proof. The system's regulators, funders, and partner institutions need to verify packets independently (the offline verifiers exist for this) and, in bounded cases, to receive aggregate integrity and metric snapshots. But an external interface is also the highest-risk surface in the series: it is where restricted data leaks, where an advisory score escapes its context and starts being treated as a rating, and where "sharing" quietly becomes a feed. The source's version maximises the risk — scores and tokens exposed through a market API, with sharing policies mentioned as data the layer "owns" but no rule that a disclosure be authorised, minimised, logged, or revocable. Without a specified interface, each external disclosure becomes an ad hoc export with no policy behind it, no record of what was shown to whom, and no way to revoke access that has already been granted.

### Proposal

Adopt a **read-only External Verification & Score-Sharing Interface** with two functions and one governing artefact.

**Function 1 — Verification.** Any external party may verify Proof Packets through the RFC-018 verify-before-dependence flow: packet resolution, hash (a short code made from the contents, so any change shows) and signature recomputation, Merkle inclusion (a public list where each entry is sealed so later changes show), and timestamp validation, using the offline JavaScript and Python verifiers or an equivalent independent implementation. Verification requires no Sharing Policy and discloses nothing: the verifier already holds the packet, and the interface confirms or refutes it. Verification failure blocks the dependent action on the verifier's side and is their incident to raise; this interface's duty is that verification be *possible* without operator cooperation or permission.

**Function 2 — Disclosure of aggregates.** The interface may disclose **aggregate Integrity Score Snapshots (RFC-008)** and **aggregate Metric Snapshots** — and nothing else — **only under a Sharing Policy**:

```text
A Sharing Policy is a signed, versioned configuration naming:
  - the external party (identified, not "partners" in general),
  - the exact artefact classes and fields disclosed,
  - the purpose for which disclosure is made,
  - the expiry, after which disclosure stops without renewal.
```

Rules binding on every disclosure:

- **Every query and every disclosure is written as a packet** — who asked, what was disclosed, under which policy version, when — and emits a `ScoreSharedWithPartner` event (RFC-023). A disclosure with no packet did not happen; a disclosure discovered with no packet is an incident.
- **Data minimisation is structural:** raw telemetry, graph internals, restricted or confidential node content, and anything identifying individuals are **never** disclosed through this interface — they are not fields the interface can return, under any policy. A policy purporting to authorise them is invalid on its face.
- **Scores travel with their context or not at all:** a disclosed score carries its RFC-026 validity statement and its confidence interval. A score disclosed without its validity statement is a **conformance failure** (a failure to follow the rules in this document), on the same footing as a bad signature.
- **Revocation (ending the permission to share) is immediate and recorded:** revoking or expiring a Sharing Policy stops disclosure at once; the revocation is itself a packet. Revocation cannot un-disclose what was already shown — which is precisely why minimisation is structural rather than promissory.
- **This interface authorises nothing itself.** It discloses evidence about decisions the gate and humans already made; it grants no rights, triggers no actions, and its outputs carry no authority in the receiving system beyond what that system independently verifies.

### Data model / schema

```jsonc
// Sharing Policy — signed, versioned configuration; one per external party
{
  "policy_id": "SHARE_...",
  "version": 1,
  "external_party": "string",              // identified legal party, not a class
  "artefact_classes": [                    // exhaustive; anything unlisted is denied
    { "class": "integrity_score_snapshot", // RFC-008 aggregate
      "fields": ["score", "interval", "validity_statement_ref",
                 "snapshot_window", "definition_version"] },
    { "class": "metric_snapshot",          // aggregate Metric Snapshots only
      "fields": ["metric", "value", "interval", "window",
                 "definition_version"] }
  ],
  "purpose": "string",
  "expires_at": "RFC3339",
  "status": "active | revoked | expired",
  "signed_by": "string"                    // authorised human; policy is config under
                                           // RFC-015 versioning discipline
}

// Disclosure record — one packet per disclosure
{
  "disclosure_packet": "PKT_...",
  "policy_ref": "SHARE_...@v1",
  "querier": "string",
  "artefacts_disclosed": ["..."],          // snapshot ids actually returned
  "validity_statements_included": true,    // false here is a conformance failure
  "event": "ScoreSharedWithPartner"        // RFC-023
}
```

Invariants:

- The set of fields returnable by the interface is the union over *active* policies for that party, intersected with the structurally permitted classes; no query parameter can widen it.
- Behavioural-health data enters disclosure only as de-identified aggregates permitted by RFC-024, and only where the policy's artefact classes name them.
- Definition versions (RFC-026) are part of every disclosed snapshot: a receiver can tell which metric definition a number was computed under, and historical disclosures remain interpretable after definitions change.

### Gate & Proof Spine integration

- Sharing Policies are signed configuration under RFC-015's versioning rule: granting, amending, and revoking are Ed25519-signed events (Ed25519 is a type of digital signature) in the chain, anchored in the RFC 9162 Merkle log, with policy effective times timestamped via RFC 3161 CMS/X.509.
- Disclosure packets are ordinary Proof Packets: the disclosure record is itself verifiable by the party who received the disclosure, so a receiver can later prove what it was shown and under what authority.
- The interface is read-only against the proof store and read models (RFC-018): it holds no write path into loops, graph, or gate, and its compromise cannot manufacture state — at worst it could over-disclose, which the structural minimisation and per-disclosure packets are designed to bound and expose.
- Verification (Function 1) uses the same offline verifiers as RFC-003/RFC-018; divergence between verifiers on an externally presented packet follows RFC-003 handling.

### API sketch

```
POST   /api/v1/external/verify               -> 200 Verification result (packet
                                                 recomputation; no policy required,
                                                 nothing disclosed)
GET    /api/v1/external/snapshots            -> 200 [Aggregate snapshot] (requires an
                                                 active Sharing Policy naming the
                                                 querier; fields per policy only;
                                                 writes a disclosure packet)
GET    /api/v1/external/policies/{policyId}  -> 200 Sharing Policy (status, version,
                                                 expiry — visible to the named party)
POST   /api/v1/external/policies/{id}/revoke -> 200 Revocation packet (authorised
                                                 humans only; effective immediately)
```

### Security & threat considerations

- **Score laundering:** a disclosed aggregate is re-presented downstream as a rating, a price input, or a judgement of an institution or person stripped of interval and validity statement. Mitigation is partial by nature — the interface binds the statement to the artefact and records the disclosure, so misuse is attributable — and the prohibited-claims register (RFC-026) names this form explicitly. The interface cannot prevent misuse; it can refuse to participate in it and can prove what was actually disclosed.
- **Policy sprawl:** many narrow policies accumulate until their union is a general feed. Mitigation: policies are per-party, expiring, and enumerable; the disclosure packet chain makes the *actual* disclosure volume auditable, and a periodic review of active policies is part of the profile's operation, not an afterthought.
- **Enumeration and probing:** an external party queries repeatedly to reconstruct record-level data from aggregates. Mitigation: aggregates only, minimum cell sizes inherited from RFC-024 where applicable, query logging as packets (probing is visible), and rate/shape limits as signed configuration.
- **Insider over-disclosure:** an operator grants a policy broader than intended. Mitigation: policies are signed by a named human and versioned; the grant is reviewable before its first disclosure, and the structural ceiling (no restricted content, ever) caps the damage a bad policy can do.
- **Stale authority:** a party keeps disclosing after its real-world mandate ends. Mitigation: expiry is mandatory and short by default; renewal is a new signed version, not an automatic extension.

### Tests & conformance

- Evidence v2 conformance vectors: a snapshot query from a party with no active policy (must return nothing and write no disclosure); a query under an expired policy (same); a policy naming a restricted field class (policy must be rejected as invalid on creation, not merely unenforced); a disclosure attempted without its validity statement (must fail).
- Revocation test: a policy is revoked mid-window; the next query returns nothing, and the chain shows grant, disclosures, and revocation packets in order.
- Minimisation test: a fuzzed set of query parameters against the interface returns only fields within the structural ceiling and the querier's policy union; no parameter combination yields record-level or restricted content.
- Audit replay: given the disclosure packet chain, both offline verifiers reconstruct exactly what a named party was shown over a window, under which policy versions.

### Rollout

1. Verification function first: it discloses nothing and exercises the RFC-018 flow with real external parties before any disclosure exists.
2. Disclosure enabled behind a feature flag with a single pilot policy — one named party, aggregate snapshots only, short expiry — and its disclosure packets reviewed before a second policy is granted.
3. Policy grant/revoke operations rehearsed (including a live revocation) before the flag becomes a default.

### Non-goals

- **No pricing, collateral, or terms:** this interface does not price risk, set or adjust collateral, vary fees or terms, or feed any market, lending, or procurement-scoring mechanism. ICM, IBL, and DEX remain excluded under RFC-008, and connecting this interface's output to such a mechanism is a misuse the disclosure record is designed to expose, not a roadmap item.
- No raw data sharing of any kind: no telemetry, no graph access, no record-level export. Bulk export for a party's *own* records is RFC-010's subject, under its own rules, not this interface's.
- No person-level disclosure: nothing returned by this interface identifies or scores an individual, and aggregate classes that could do so at small cell sizes are suppressed per RFC-024.
- The interface creates no relationship: granting a policy asserts nothing about a partnership, endorsement, or the receiving party's use of what it verifies.

### Open questions

- Should verification (Function 1) be rate-limited or authenticated at all, given it discloses nothing — or is openness itself the property that makes proofs credible?
- What default maximum policy lifetime balances operational reality against stale-authority risk?
- Should disclosure packets be visible to the receiving party as a standing feed (so they can audit what they were shown), or produced on request?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
