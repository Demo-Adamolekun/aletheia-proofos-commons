# RFC-052 — Source Lineage Anchors & Extraction Provenance


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a draft statement in a case file: "The contract was signed on 3 March." Where did that come from? Somewhere in a 200-page bundle, somebody — or some program — read it and typed it in. Today, in most systems, the trail stops there: you cannot point to the exact page and lines the words came from, and if the bundle is replaced by a corrected version, nobody can tell which statements were resting on the old text. This document proposes an anchor for every extracted piece of text: the exact place it came from (page, lines, or character range), how it was extracted — by hand, by machine, or both — and a fingerprint (a short code computed from the words) of what was extracted. Facts and claims in a case cite these anchors, so a checker can walk any statement back to the words it rests on, and a source that changes under an anchor shows up immediately as a mismatch. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers, drafters, and anyone verifying a finished case would use it.

### Summary

This proposes an anchor for every piece of text extracted from a source: the exact place it came from — page, lines, or character range — how it was extracted, by hand, machine, or both, and a fingerprint of the extracted words. Facts and claims cite anchors, so any statement can be traced to the words it rests on, and a source changed under an anchor shows as a mismatch.

### Source concept

The eleventh body of material — the **InfraR&D Cloud / Source Schema** canon (fifty schemas for a proof runtime) — specifies a **SourceLineageAnchor** (schema 4): a binding from extracted text to its original source location (page, line range, byte range, or selector), carrying the extracted text's hash, the extraction method (`human | model | hybrid`), and a confidence value. Its neighbours give the anchor its purpose: **FactCapture** (schema 5) and **Claim** (schema 6) both carry `sourceAnchorIds`, so no fact or claim floats free of the coordinates it was read from, and the **SourceArtifact** (schema 3) it anchors into already carries a content hash and chain of custody. The second source in this round, a full implementation dump of an Aletheia ProofOS monorepo, implements the same idea in code (file hash records and evidence links as prerequisites in its proof sequence) — an implementation restatement, counted once. What this RFC adopts is the anchor as a first-class, signed object in the record; the source's per-extraction `confidence` number is adopted only as a recorded extraction attribute, never as a quality score for the source or the extractor (RFC-026 governs what any number may claim).

### Problem

The baseline ProofPacket proves which records existed and who signed them, and RFC-011 records what a model was asked and what it produced. But the step between a source document and the facts and claims drawn from it is unrecorded: extraction — the reading of a bundle into statements — happens off the record. That gap has three concrete costs. First, verification is expensive: a checker who doubts one statement must re-read the source to find its basis, because the record does not say where the basis is. Second, source correction is unsafe: when a source is replaced (a corrected statement, an amended contract), nothing enumerates the facts and claims extracted from the superseded text, so stale statements survive silently. Third, extraction method is invisible: a fact typed by a lawyer from the page and a fact produced by a model skimming a scan enter the record indistinguishably, although the supervision each deserves (RFC-039) differs. RFC-037's citation bundles map *authorities* to requirements; nothing in the series yet anchors *extracted matter content* to its coordinates.

### Proposal

Specify **Source Lineage Anchors**: a signed record object created at extraction time, cited by every fact and claim that rests on extracted text.

- **Anchor content.** Each anchor names: the source artefact (by its baseline identity and content hash), a location (page and line range, byte range, or a structural selector — at least one coordinate system, recorded as given, never normalised silently), the extracted text's hash, the extraction method (`human`, `model`, or `hybrid`), the extracting actor or process (a person, or a model run under RFC-011's provenance), and the packet it belongs to.
- **Citation rule.** A fact or claim object that rests on extracted text must cite at least one anchor; a fact asserted without extraction (a party's instruction, a reviewer's own knowledge) records that basis instead — the anchor is for extracted text, and the absence of an anchor must mean "not extracted", never "extracted but unrecorded". Draft-generation under RFC-017 inherits the rule: a generated sentence resting on source text cites the anchors of the facts it uses.
- **Verification.** Anchor verification is mechanical and offline-capable: recompute the extracted text's hash from the source at the recorded coordinates and compare. A mismatch has exactly three possible causes — the source changed, the coordinates are wrong, or the extraction was wrong — and the record states the mismatch without guessing which. Verification results are themselves records, in the manner of RFC-003's verifier outputs.
- **Supersession cascade.** When a source artefact is superseded (RFC-035's correction discipline applied to sources), the system enumerates every anchor into the old version and every fact and claim citing them, and marks those facts and claims *anchor-stale* — a visible state, not a silent edit. Anchor-stale content cannot support a release until a human re-anchors it to the new source or withdraws it; the re-anchoring is a new anchor, and the old one remains in the record.
- **The anchor authorises nothing.** An anchor proves where words came from; it does not prove the words are true, that a claim resting on them is supported (that is RFC-053's burden question), or that anything may be released. It is evidence about provenance, evaluated by the mechanisms that hold those powers.

### Data model / schema

```jsonc
// SourceLineageAnchor — one per extraction event, signed, append-only
{
  "type": "source_lineage_anchor",
  "anchorId": "anchor_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "sourceId": "source_<uuid>",          // baseline source artefact
  "sourceContentHash": "sha256:…",      // the version anchored into
  "location": {                          // at least one coordinate system
    "page": 0, "lineStart": 0, "lineEnd": 0,
    "byteStart": 0, "byteEnd": 0, "selector": "string"
  },
  "extractedTextHash": "sha256:…",
  "extractionMethod": "human",           // human | model | hybrid
  "extractedBy": { "actorId": "actor_<uuid>",
                   "modelRunId": null }, // set for model/hybrid (RFC-011)
  "packetId": "packet_<uuid>",
  "createdAt": "string"
}
// AnchorVerification — a later, separate record
{
  "type": "anchor_verification",
  "anchorId": "anchor_<uuid>",
  "result": "match",                     // match | mismatch | source_absent
  "verifiedBy": "verifier_<id>",         // implementation identity (RFC-003)
  "verifiedAt": "string"
}
```

Invariants:

- Anchors are immutable. A corrected extraction is a new anchor citing the old one; the old anchor and its verifications remain.
- An anchor's `sourceContentHash` pins the version it was taken from; anchoring into "the current version, whatever it is" is non-conformant.
- No anchor carries a truth value for the extracted text. The recorded extraction confidence, where a profile keeps it, is an attribute of the extraction event, is never aggregated into a score over sources or people, and is a registered claim under RFC-026 if it is ever cited.

### Gate & Proof Spine integration

- Anchors live in the matter's signed chain alongside the facts and claims that cite them; they are inputs to existing mechanisms, not a new authority: RFC-002's gate may be profiled to require that release-bound facts carry anchors that verify, RFC-053's burdens count anchored support, RFC-039's supervision record can name the anchors a reviewer relied on, and RFC-045-style replay re-verifies anchors as part of reconstructing a matter.
- The offline verifiers gain one mechanical check (anchor recompute) of the same character as their existing hash checks; a divergence between verifiers on an anchor result is handled by RFC-003's divergence discipline, not by this RFC.
- Anchor-stale marking on source supersession composes with RFC-035: the correction that supersedes a source is one record; the enumeration of affected anchors is derived from it deterministically, so two implementations derive the same stale set (RFC-015).

### API sketch

```
POST   /api/v1/matters/{matterId}/anchors            -> 201 Anchor recorded
                                                          (at extraction time)
GET    /api/v1/matters/{matterId}/anchors?sourceId=… -> 200 Anchors into a source
GET    /api/v1/anchors/{anchorId}                    -> 200 Anchor + its
                                                          verification records
POST   /api/v1/anchors/{anchorId}/verify             -> 200 Verification recorded
                                                          (recompute + compare)
GET    /api/v1/matters/{matterId}/anchors/stale      -> 200 Anchor-stale facts
                                                          and claims (derived)
```

### Security & threat considerations

- **Coordinate forgery:** an anchor pointing at real but irrelevant text, so a false claim appears sourced. Mitigation: the anchor proves location, not relevance — relevance is the reviewer's and RFC-053's question, and the record keeps the two visibly separate so a verifying anchor is never displayed as a supported claim.
- **Hash-only leakage:** extracted-text hashes of short or predictable passages can be brute-forced to recover content. Mitigation: anchors follow the series' existing discipline for hashes of low-entropy content (RFC-010's export rules govern what leaves the tenant; inside the tenant, anchors inherit the source's sensitivity class).
- **Selector fragility:** structural selectors can silently retarget when a source is re-rendered. Mitigation: verification recomputes from the pinned content hash, so a retargeted selector produces a mismatch, not a false match; profiles should prefer page/byte coordinates for fixed artefacts.
- **Method laundering:** model extraction recorded as human to borrow unearned trust. Mitigation: `extractedBy` binds the actor or the RFC-011 model run; a hybrid extraction must name both, and the supervision record (RFC-039) samples anchor verification precisely where method claims matter.

### Tests & conformance

- Anchor vectors: extraction events over fixed test sources yielding anchors whose recompute matches; a one-character source change yielding a mismatch; a superseded source yielding the exact expected anchor-stale set.
- Citation vectors: a fact resting on extracted text without an anchor (rejected at record time); a fact recorded as asserted-not-extracted (accepted, visibly anchor-free).
- Determinism vectors: two implementations deriving identical stale sets from the same supersession record (RFC-015), and identical verification results over the same corpus.
- Method vectors: model and hybrid extractions carrying resolvable RFC-011 run references; a human-method anchor naming a model run (non-conformant).

### Rollout

1. Anchors recorded for new extractions in pilot scopes; existing facts and claims are not retro-anchored (a backfilled anchor would claim an extraction event nobody witnessed).
2. Anchor verification joins the offline verifier check set; stale-marking enabled on source supersession.
3. Profiles may then require verifying anchors for release-bound facts (through RFC-002's policy), per matter type, on pilot evidence.

### Non-goals

- Anchors do not assess whether extracted text supports a claim — that is RFC-053's burden evaluation, deliberately separate so provenance and support can fail independently.
- No extraction-quality scoring of sources, models, or people is defined here; the recorded method and confidence are event attributes, and RFC-026's discipline governs any use of them in a claim.
- This RFC does not specify OCR, parsing, or extraction tooling; it specifies the record an extraction leaves, whatever tool performed it.

### Open questions

- Which coordinate systems should the series require implementations to support for the common source types (paginated documents, email, transcripts with timestamps), and should a transcript anchor's coordinates be time-based?
- Should anchor verification be part of the baseline verifier conformance corpus (evidence v2), or a profile-level addition until pilot evidence shows its cost?
- How should anchors address a source that is itself an export from another tenant (RFC-022 federation), where the extracting party cannot recompute against the original?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
