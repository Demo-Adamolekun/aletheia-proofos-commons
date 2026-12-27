# RFC-037 — Regulatory Mapping & Citation Bundles


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a clinic updates its intake form, and someone must answer: which rules bear on each part of this form, and what is still unclear? This document proposes a map as a proper record. For each clause or paragraph, the map lists the rules and authorities it touches, the evidence behind the link, and how sure the link is. Questions nobody can yet answer are written down as open questions with a seriousness rating, instead of being smoothed over. The map's sources are gathered into a sealed bundle, so a reviewer can check exactly what the map was built from. A person must approve the map before anyone relies on it, and the map itself decides nothing. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, lawyers, compliance staff, and drafters would use it.

### Summary

This proposes a map from each clause to the rules and authorities it touches, recorded as its own reviewable artefact. Every link carries its evidence and a confidence level. Unresolved points are recorded as open questions with a seriousness rating, never smoothed over. The map's sources are sealed into a bundle a reviewer can check, and a person must approve the map before it is relied on.

### Source concept

The eighth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Aletheia ProofOS Unified Schema Canon** — defines a **RegulatoryMap** (§X): for a matter or a draft, a set of clause-to-authority mappings, each with evidence references, a confidence level, and a review status that begins at candidate; **open questions** with severity ratings; **risk notes** tied to authorities; and a **CitationBundle** that seals the authorities, source documents, evidence links, and the hashes of the prompt, context, draft, and approvals the map was built from. A dedicated mapper service (§XXXVI), an approval flow in which a map is approved as its own act (§CCXXII), and console copy built around candidate mappings and authority review complete the picture. This RFC extends RFC-017 rather than repeating it: RFC-017 binds *draft paragraphs* to the authorities they rest on, at generation time, inside the drafting profile. The RegulatoryMap works the other direction and at a different moment — from *clauses* (of a draft, a form, a policy) to *the requirements that bear on them*, as a standalone analysis artefact that can be produced for material nobody drafted in the system.

### Problem

Compliance questions arrive in a form the current series cannot answer as a record. RFC-017 proves what a generated paragraph rests on; it does not record which obligations a clause engages, which of those engagements are uncertain, and what remains open. In practice those questions are answered in memos and meetings: a lawyer's analysis that lives outside the proof system, cannot be re-checked against the exact sources it used, and silently goes stale when an authority changes. The failure mode is not usually a wrong answer — it is an *unrecorded* one: an open question that was noticed and forgotten, a clause mapped to a rule that has since been amended, a confident summary with no bundle behind it. Per RFC-031's novelty test, the target is a **capability improvement**: regulatory analysis becomes a signed, source-sealed, reviewable artefact whose uncertainties are first-class fields, instead of prose whose confidence must be taken on trust.

### Proposal

Adopt the **RegulatoryMap** as a standalone analysis artefact, with the CitationBundle as its evidence seal.

- **Mappings are candidates until approved.** Each mapping links a clause (identified in its source document by hash) to one or more authority references, with evidence references for the link and a confidence level — `low`, `medium`, `high` — assigned by the mapper and challengeable at review. Every mapping begins in `candidate` status; a map may be relied on only after a named human approves it as a whole, in its own approval act (which, like all approvals, is recorded separately and confers no release authority).
- **Open questions are output, not failure.** Where the mapper cannot resolve which authority governs, or finds authorities in tension, it records an **open question** with a severity rating and the clauses affected. A map with open questions can still be approved — approval means "this is our current best map, with these stated gaps" — but the questions travel with the map wherever it is used, and a consumer view that hides them is non-conformant.
- **Risk notes.** A mapping may carry risk notes: short, authority-backed statements of what could go wrong if the clause is wrong about the requirement, each with its own severity. Risk notes are analysis, labelled as such; they are not integrity flags (RFC-006) and do not enter flag machinery.
- **The CitationBundle seals the inputs.** When a map is produced, its bundle records the authorities relied on (by reference and hash), the source documents, the evidence links, and — where a model assisted — the RFC-011 provenance references, including the prompt and context hashes and the draft hash. The bundle's own hash is recorded in the map. A reviewer can therefore re-check the map against *exactly* what it was built from; a map whose bundle does not resolve is unverifiable and may not be approved.
- **Staleness is detectable.** Authorities are referenced by versioned identifiers and hashes. When an authority's recorded version changes, maps citing the old version are reported as stale by a deterministic check — they are not edited, and they are not silently current either; re-mapping produces a new map version, and the old one stands as the record of what was believed when.
- **The map authorises nothing.** A RegulatoryMap is analysis. It does not amend a clause, approve a draft, satisfy a requirement, or certify compliance; it informs the humans and profiles (RFC-017) that do those things, and its approval is approval *of the analysis*, nothing more.

### Data model / schema

```jsonc
// RegulatoryMap + CitationBundle — signed chain artefacts
{
  "type": "regulatory_map",
  "regulatoryMapId": "regmap_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "subjectRef": {
    "documentId": "string",              // draft, form, policy, or clause set mapped
    "documentHash": "sha256:<hex>"
  },
  "clauseMappings": [
    {
      "mappingId": "mapping_<uuid>",
      "clauseRef": "string",             // clause identifier within the subject
      "paragraphRef": "string | null",
      "authorityRefs": [
        { "authorityId": "string", "authorityHash": "sha256:<hex>",
          "jurisdiction": "string" }
      ],
      "evidenceRefs": ["string"],
      "confidence": "medium",            // low | medium | high
      "reviewStatus": "candidate"        // candidate | requires_human_review | approved
    }
  ],
  "openQuestions": [
    {
      "questionId": "question_<uuid>",
      "text": "string",
      "severity": "high",                // low | medium | high | critical
      "relatedClauseRefs": ["string"]
    }
  ],
  "riskNotes": [
    {
      "riskNoteId": "note_<uuid>",
      "title": "string",
      "description": "string",
      "severity": "medium",
      "authorityRefs": ["string"]
    }
  ],
  "citationBundleId": "bundle_<uuid>",
  "bundleHash": "sha256:<hex>",
  "approvalRef": "string | null"         // the map's own approval act, when approved
}
```

Invariants:

- A map's `subjectRef` hash must match the subject document as mapped; mapping a document and then changing it produces a stale map, detectable by hash, never a silently updated one.
- No mapping is `approved` individually by the mapper: approval is of the map as a whole, by a human, recorded in `approvalRef`; a map with a null `approvalRef` is candidate analysis in its entirety, whatever its individual review statuses say.
- Every authority reference carries a jurisdiction; a mapping that relies on an authority from outside the matter's jurisdiction must say so in the mapping, extending RFC-017's jurisdiction discipline from drafts to analysis.
- Open questions and risk notes are part of the signed map: removing one is a new map version, and the version history shows what was once open.

### Gate & Proof Spine integration

- Maps and bundles are Ed25519-signed (signed using Ed25519, a digital signature method) chain events, committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); the bundle hash binds the map to its exact inputs so the analysis is reproducible from the record.
- Model assistance in mapping is recorded under RFC-011 provenance, and the pre-model redaction-receipt rule applies to any subject material sent to a model — the bundle references the receipts.
- Clause identifiers resolve against the clause graph (RFC-014, as extended by this review's index amendment adding clause node and relation classes), so a map, a draft's source map (RFC-017), and the graph all speak about the same clauses.
- The gate's role is unchanged and narrow: map approval is a recorded human act the gate witnesses; the map itself is never an input that can satisfy a release condition about the underlying clause. A release that must "comply" is decided on the material and its own checks, with the map available as evidence of diligence — not as a compliance certificate.

### API sketch

```
POST   /api/v1/matters/{matterId}/regulatory-maps        -> 201 RegulatoryMap (candidate;
                                                               bundle sealed at creation)
GET    /api/v1/regulatory-maps/{mapId}                   -> 200 Map + bundle + approval +
                                                               staleness status
POST   /api/v1/regulatory-maps/{mapId}/approve           -> 200 Map (human approval of the
                                                               analysis; gate-witnessed)
POST   /api/v1/regulatory-maps/{mapId}/check-staleness   -> 200 Per-authority version report
                                                               (verifier path)
```

### Security & threat considerations

- **False confidence:** a polished map read as settled law. Mitigation: confidence is per-mapping and mandatory, candidate status is the default and visible, open questions travel with the map, and interface language must call the artefact a map or analysis — never a determination (RFC-026's claims discipline applies to the map's own summaries).
- **Authority substitution:** a mapper citing a real authority that does not say what the mapping claims — the analytical form of RFC-017's citation problem. Mitigation: authority references are hash-bound in the bundle; the human spot-check discipline of RFC-017 applies to map approval, and `reviewed_source` witness attestations (RFC-034) can be required for high-severity mappings by profile.
- **Jurisdiction bleed:** persuasive foreign authority presented as governing. Mitigation: jurisdiction is a recorded field on every reference, and out-of-jurisdiction reliance must be explicit in the mapping, as in RFC-017.
- **Stale-map reliance:** decisions taken on a map whose authorities have moved. Mitigation: deterministic staleness checks against authority versions; consoles must surface staleness wherever a map is displayed, and approval of a stale map for new reliance is a fresh human act, recorded as such.

### Tests & conformance

- Evidence v2 conformance vectors: a map over a synthetic clause set with a sealed bundle (approval succeeds; bundle resolves in both verifiers); a map whose subject document changed after mapping (staleness check reports it; approval for new reliance requires a new version); a mapping citing an authority whose hash differs from the bundle's (verification fails).
- Open-question tests: a map approved with open questions renders them in every consumer view the conformance suite exercises; a view model that drops them fails.
- Jurisdiction tests: a mapping relying on an out-of-jurisdiction authority without an explicit marker is non-conformant on inspection by both verifiers.

### Rollout

1. Mapper run in candidate-only mode on one document class (the Santa Barbara Legal Clinic's intake forms): maps produced and sealed, reviewed by attorneys, approval recorded — with reviewer agreement rates logged as evaluation data, not product claims.
2. Approval flow enabled and maps admitted as diligence evidence in RFC-017 drafting reviews for the mapped document classes.
3. Staleness checking wired to authority-version updates; maps for further document classes added only where the evaluation data supports the mapper's confidence calibration.

### Non-goals

- The map is not legal advice and not a compliance determination: it is recorded analysis for the responsible humans, and no output of the mapper may be presented as either.
- No automatic clause amendment: where a map shows a clause at odds with a requirement, changing the clause is a human drafting act under RFC-017 and the constitution lifecycle (RFC-028) where applicable — the mapper proposes nothing directly into force.
- The mapper does not replace RFC-017's generation-time binding: drafts still bind paragraphs to authorities as they are written; this RFC analyses clauses and documents, including ones the system did not draft.

### Open questions

- Who maintains the authority corpus and its versions — and how are licensed sources that prohibit redistribution hashed and referenced, the same open problem RFC-017 records?
- Should high-severity open questions block map approval for reliance in release decisions, or is carrying them visibly sufficient?
- What confidence calibration evidence should a mapper (human or model-assisted) show before its `high` ratings are accepted at face value in review?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
