# RFC-010 — Proof Pack Export Profile


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a senior lawyer or a funder is given a proof packet: a large bundle of signed records that a computer can check, but that few people can read. Staff then copy figures into a one-page summary by hand, and a number can be copied wrongly, or a chart can be drawn from figures that were never in the packet. This document proposes a standard one-page export, made only from a packet that has already passed its checks. It would show a short summary, before-and-after charts with the figures behind them included, the relevant clauses and access rights as they stood at the time, and the evidence certificate. Every figure must be traceable back to the packet. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, decision-makers, auditors, and clinic staff preparing reports would use it.

### Summary

This plan sets a one-page summary of a proof packet that has been checked. It shows a summary, before-and-after charts for key measures, a snapshot of the clauses, a timeline, and an EADR certificate (a certificate showing whether the evidence was enough). Every figure must be traceable to the packet, so the summary earns trust the same way the packet does, instead of sounding trustworthy.

### Source concept

The Santa Barbara Legal Clinic's proprietary ChessmanOS **Proof Pack**: the one-page, procurement-grade deliverable of a pilot — executive summary, before/after KPI (key performance indicator — a headline measure of results) charts, canonical clause snapshot, constitution timeline, and an EADR (Evidence Adequacy Ratio — the share of claims that have been checked and passed) certificate — packaged so a decision-maker can act on it and an auditor can trace every figure in it.

### Problem

The baseline ProofPacket is a machine-verifiable artefact: complete, signed, and checkable offline, but not readable by the people who must act on it — a general counsel, a procurement officer, a pilot sponsor. Today, turning a packet into something a human can read is an ad-hoc, manual step, and manual steps are where figures get transcribed wrong, charts get drawn from numbers that are not in the packet, and snapshots get assembled from whatever the current database state happens to be rather than from the verified record. A readable summary that cannot be traced back to the packet is worse than no summary: it borrows the packet's credibility without inheriting its verifiability.

### Proposal

Define a **Proof Pack Export Profile**: a standardised, deterministic rendering of an **already-verified ProofPacket** into a one-page human-readable export. The export contains:

- **Before/after metric charts**, rendered from metric data carried in or referenced by the packet — charts are drawn from data, and the underlying data series is embedded in the export; a chart image with no data behind it is not permitted.
- A **clause/decision lineage snapshot**: the decision and clause lineage exactly as committed in the packet at packet time, not a live query.
- An **RBAC snapshot**: the role assignments and access state recorded for the matter at packet time.
- The **EADR certificate** produced by RFC-002's mint evaluation for the packet's evidence set, where one exists.

Every figure in the export must be **recomputable from the packet**. The export carries the packet's hash and plain-language verifier instructions so any reader can re-verify the underlying packet offline with the JavaScript or Python verifier. The profile is a rendering, not a record: **the packet is the evidence; the export is a view of it.**

### Data model / schema

```jsonc
// ProofPackExport — a rendering manifest, NOT a chain event of record
{
  "type": "proof_pack_export",
  "exportId": "ppe_<uuid>",
  "profileVersion": "1",
  "packetRef": "string",               // identifies the source ProofPacket
  "packetHash": "sha256:<hex>",        // hash of the exact packet rendered
  "renderedAt": "RFC3339",
  "renderedBy": "actor_<uuid> | service identity (RFC-004)",
  "sections": {
    "metricCharts": [
      {
        "metricId": "string",
        "seriesRef": "string",         // where the series lives in / is derived from the packet
        "seriesHash": "sha256:<hex>",  // hash of the embedded data series
        "before": 0.0,
        "after": 0.0
      }
    ],
    "lineageSnapshotRef": "string",    // snapshot committed in the packet
    "rbacSnapshotRef": "string",       // snapshot committed in the packet
    "eadrCertificateRef": "string | null"  // RFC-002 mint evaluation, if present
  },
  "verifierInstructions": {
    "packetHash": "sha256:<hex>",
    "tools": ["js-verifier", "python-verifier"],
    "stepsRef": "string"               // stable reference to the offline verification steps
  },
  "exportHash": "sha256:<hex>"         // hash of this manifest, for correspondence only
}
```

Invariants:

- An export can only be produced from a packet that has passed verification; the renderer takes the packet as input, never the live database.
- Every numeric figure displayed in the export appears in, or is arithmetically derived from, data whose hash is recorded in the manifest.
- Snapshots (lineage, RBAC) are the snapshots committed in the packet. If the packet contains no such snapshot, the section is omitted and the omission is shown — it is never back-filled from current state.

### Gate & Proof Spine integration

- The profile sits **downstream of the gate**: a packet exists only because the server-decides Ed25519 (a widely used digital-signature method) gate authorised the underlying release or closure, and the export renders that outcome. Rendering requires no gate decision and grants none.
- The export is not signed as evidence and is not committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show) as a record. Its `exportHash` exists so a recipient can confirm two copies of an export are identical, nothing more.
- The offline JavaScript and Python verifiers gain an export check: given a packet and an export manifest, recompute every figure, re-derive each chart series, confirm snapshot refs resolve to the packet's committed snapshots, and confirm the RFC-002 EADR certificate, where present, matches the packet's mint evaluation.
- Where RFC-009 applies, the export displays the plan status of any pilot result it presents, including post-hoc amendment flags, using the gate-computed evaluation link — the renderer does not compute plan status itself.

### API sketch

```
POST   /api/v1/proof-packets/{packetId}/exports        -> 201 ProofPackExport (rendered from verified packet)
GET    /api/v1/proof-pack-exports/{exportId}           -> 200 export document + manifest
POST   /api/v1/proof-pack-exports/{exportId}/verify    -> 200 per-figure recomputation report (verifier path)
```

### Security & threat considerations

- **Figure fabrication:** a renderer (or a modified renderer) could draw a chart that flatters the result. Mitigation: the data series is embedded and hashed in the manifest, and the verifier path recomputes every figure from the packet; a figure that does not recompute is a failed export, detectable by any recipient.
- **Snapshot substitution:** presenting current RBAC or lineage state as if it were the packet-time state. Mitigation: snapshot refs must resolve inside the packet; refs pointing at live state are invalid by construction.
- **Export-as-evidence confusion:** a recipient may treat the polished one-pager as the proof. Mitigation: the export carries the packet hash and verifier instructions on its face, and states that the packet is the artefact of record.
- **Selective export:** rendering only favourable packets. Mitigation: the profile governs rendering, not selection; which packets exist is determined by the chain, and an export's packet hash either resolves to a committed packet or it does not.

### Tests & conformance

- Evidence v2 conformance vectors: a packet with metric series, lineage and RBAC snapshots, and an EADR certificate (export must render and fully recompute); a packet with no RBAC snapshot (section must be omitted and the omission shown); a manifest whose chart series has been altered (verifier path must fail that figure); a manifest naming a packet hash that does not match the supplied packet (must fail).
- Adversarial tests: export requested for an unverified or tampered packet (renderer must refuse); snapshot ref pointing outside the packet (must fail); EADR certificate from a different packet's mint evaluation (must fail).
- Property test: for randomised packets, every figure in the rendered export equals the figure recomputed by both offline verifiers.

### Rollout

1. Profile published as a specification with a reference renderer for one packet type (pilot result packets under RFC-005/RFC-009).
2. Verifier-path export checks added to both offline verifiers and to the conformance suite.
3. Profile extended to remaining packet types; ad-hoc manual summaries deprecated for pilot reporting.

### Non-goals

- The export is never evidence. It is not signed as a record, not Merkle-committed, and must not be cited in place of the packet.
- No new metrics are defined here; the profile renders metrics defined by RFC-005/RFC-006 and certificates produced by RFC-002.
- No presentation customisation that can alter figures: branding and ordering may be configurable; values, series, and snapshot content may not.

### Open questions

- Should the one-page constraint be a hard profile rule, with overflow moved to a clearly-marked annex?
- In what formats must the profile be renderable (print PDF, HTML) for the conformance suite to be meaningful?
- Should exports be watermarked with the rendering profile version so stale renderers are identifiable?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
