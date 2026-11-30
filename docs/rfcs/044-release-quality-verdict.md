# RFC-044 — Release Quality Verdict & Quality Extension


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine the moment a finished case is about to leave the building. Before it goes, three separate checkers have reported: the file's readiness gauge, the supervision checklist, and the rubber-stamp watch. This document proposes the single page those reports are stapled to: a release quality verdict that says, in one place, "release allowed," "release allowed, with these warnings attached," or "release blocked, for these named reasons" — and lists exactly what must happen next in the blocked and warned cases. A copy of that page is sealed into the finished record, so anyone checking the case later can see the state of supervision at the moment it left. Outsiders who receive the case get a plain summary — the outcome and the bands, never the internal numbers. This is a proposal on paper, not something the software does today, and the verdict itself still releases nothing: the release gate decides, using this page as its evidence. If it were built, release authorities, preparers, and auditors would use it.

### Summary

This proposes a single release quality verdict for each release: the readiness band, the supervision verdict, and the rubber-stamp band joined into one decision page — release allowed, allowed with warnings, or blocked for named reasons, next actions listed. The page is sealed into the finished record, and outsiders get a plain summary of outcomes and bands, never the internal numbers.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — makes its third layer a **Supervision Quality Release Kernel**, whose centre is a **Release Quality Verdict**: a final gate object joining the legacy release gates with the supervision quality controls, deciding release_allowed, release_allowed_with_warning, or release_blocked from the proof readiness band, the complacency risk band, and the supervision verdict status, with typed blocking reasons, warning reasons, required next actions, and immutability after export. Around it sit **quality manifest refs** (the verification manifest cites the quality objects it relied on), **export eligibility** (a database guard makes an export transition impossible while the latest verdict is blocked), and the first layer's **MatterLedgerRecord quality extension** — the readiness, risk, and supervision verdict objects attached to the finalized record under a visibility setting (internal only, public summary, auditor full), with public summaries redacting internal numerical scores. This RFC adopts the joining object, the manifest refs, the eligibility rule, and the extension, under the series' standing discipline: the verdict is an *input object the gate consumes*, not a second gate — the source's own database trigger, which hard-codes one policy's answer into storage, is replaced here by the gate's evaluation under the matter's policy profile, so the policy that converts verdicts into consequences stays where this series keeps all such policy: signed, versioned, and visible.

### Problem

This round's evaluations are deliberately separate: RFC-040 judges a record, RFC-041 gauges a file, RFC-042 flags a pattern. Separation keeps each one honest, but a release authority cannot act on three vocabularies at once — and a gate that consumes three inputs ad hoc will, in practice, consume whichever is easiest to check and let the others become decoration. The failure this prevents is specific: a matter released while one of its quality evaluations said *blocked*, because nothing in the release path was obliged to put the three answers on one page and confront their combination. There is a second, quieter failure: even where all three were checked, the finished record does not say what they were, so a later auditor must reconstruct the supervision state at release time from fragments — or trust that it was fine. Joining the evaluations into one cited, sealed verdict solves both: the combination rule is specified once, the gate's obligation is to a single object, and the object travels with the record it describes. Per RFC-031's novelty test, this RFC declares itself an **integration measure**: it creates no new evaluation, only the governed junction between evaluations that exist and the decision that must answer to them.

### Proposal

Specify a **Release Quality Verdict**: a per-release decision record joining the round's three evaluations, plus the **quality extension** that carries them into the finalized record.

- **Inputs and combination.** The verdict cites, by reference and hash: the matter's current Proof Readiness band (RFC-041), the Supervision Quality Verdict status for the release's approvals (RFC-040), and the highest Rubber-Stamp Risk band among them (RFC-042). The combination is a stated rule, not a judgement call: a blocked supervision verdict, or a not_ready readiness band, or a critical risk band yields **release_blocked** with the corresponding typed reasons; a warned supervision verdict, a high risk band, or a review_ready band yields at most **release_allowed_with_warning**; otherwise **release_allowed**. Every blocking and warning reason names its source evaluation, and `requiredNextActions` lists, for each reason, the act that would clear it.
- **Quality manifest refs.** Where a release proceeds, the verification manifest gains quality refs: the identifiers and hashes of the readiness index, the supervision verdicts, the risk assessments, and this verdict — so the exported packet's own manifest states the quality evidence the release relied on, and a verifier can check that the cited objects are the ones in the chain.
- **Export eligibility.** Under a strict policy profile, an export or finalization transition requires a release quality verdict whose decision is not release_blocked, current over the matter's present record heads (ninth review amendment 2, amending RFC-002). Under lesser profiles the verdict is computed and recorded but advisory. Eligibility is evaluated by the gate at decision time from stored records — never by a storage-layer trigger encoding one profile's answer for all.
- **Quality extension.** At finalization, the verdict and its three cited evaluations are attached to the finalized record (the state RFC-032 names) as a quality extension, under a visibility setting: internal_only, public_summary, or auditor_full. The **public quality summary** derived under public_summary carries the decision, the three bands/statuses, and the reason *categories* — never numeric scores, factor weights, or any per-approval internals (ninth review amendment 3, amending RFC-010). auditor_full is a named visibility for identified auditors under the matter's access scope, not a public mode.
- **Immutability.** The verdict is immutable once an export or finalization cites it; the extension is immutable after export. A matter whose records later change (RFC-035 supersession) gets a new verdict for any new release; the sealed extension of the earlier release stands as the truth about that release.
- **The verdict authorises nothing.** release_allowed is not a release: it is the quality evidence in order. The server-side gate (RFC-002) still decides, on all of its conditions, of which this verdict is one. A release_blocked verdict, conversely, blocks only where a profile has adopted it as a condition — the verdict states the fact; the profile states the consequence.

### Data model / schema

```jsonc
// ReleaseQualityVerdict — one per release evaluation
{
  "type": "release_quality_verdict",
  "releaseVerdictId": "rqv_<uuid>",
  "matterId": "matter_<uuid>",
  "manifestRef": "string | null",       // manifest this evaluation serves
  "evaluatedAt": "string",
  "evaluatedBy": "system",              // system | release_authority | auditor
  "decision": "release_allowed",        // release_allowed |
                                        // release_allowed_with_warning |
                                        // release_blocked
  "proofReadinessBand": "release_ready",// RFC-041 band, cited
  "supervisionVerdictStatus": "quality_passed", // RFC-040 status, cited
  "rubberStampRiskBand": "low",         // RFC-042 highest band, cited
  "inputRefs": {                        // hashes of the evaluations joined
    "readinessIndexRef": "string",
    "supervisionVerdictRefs": ["string"],
    "riskAssessmentRefs": ["string"]
  },
  "blockingReasons": ["string"],        // typed, each naming its source
  "warningReasons": ["string"],
  "requiredNextActions": ["string"],
  "immutableAfterExport": true
}

// QualityExtension — attached to the finalized record
{
  "type": "matter_quality_extension",
  "qualityExtensionVersion": 1,
  "releaseVerdictRef": "string",
  "includedAt": "string",
  "publicVisibility": "public_summary"  // internal_only | public_summary |
                                        // auditor_full
}
```

Invariants:

- The combination rule is total and deterministic: any triple of cited inputs yields exactly one decision under this specification, recomputable by both verifiers from the cited objects.
- A verdict whose cited input hashes do not resolve to the evaluations in the chain is non-conformant; manifest quality refs must match the verdict's `inputRefs`.
- The public quality summary contains no numeric score, weight, or factor from RFC-041 or RFC-042 objects; conformance is tested at the field level, not by reviewer impression.
- A superseded matter state never mutates a sealed extension: corrections produce new verdicts and, on re-release, new extensions (RFC-035).

### Gate & Proof Spine integration

- This verdict is the single quality input to RFC-002's gate: the gate's evaluation cites the release verdict by hash where the matter's profile requires one, and the ninth review's amendment to RFC-002 records that consumption rule. All other gate conditions (adequacy, consent quorum, chain integrity) are unchanged and independent — a quality verdict in order never substitutes for them.
- Manifest quality refs extend the baseline verification manifest format as an optional, versioned block; verifiers that predate the block validate the rest of the manifest exactly as before, and verifiers that know the block check the refs against the chain.
- The quality extension rides the finalized record's existing anchoring (Merkle log commitment and RFC 3161 timestamping of the finalized state), adding no new anchoring machinery.
- Public summary derivation is an RFC-010 export-profile function: the same redaction discipline, the same conformance vectors, extended by amendment 3's field-level rule.

### API sketch

```
POST   /api/v1/matters/{matterId}/release-quality-verdict
                                                   -> 201 Verdict computed over the
                                                      matter's current evaluations
GET    /api/v1/matters/{matterId}/release-quality-verdict
                                                   -> 200 Latest verdict + cited inputs
GET    /api/v1/matters/{matterId}/quality-extension
                                                   -> 200 The sealed extension, as visible
                                                      under the caller's scope
GET    /api/v1/matters/{matterId}/public-quality-summary
                                                   -> 200 Public summary (bands and
                                                      outcomes only), where the
                                                      extension's visibility permits
```

### Security & threat considerations

- **Stale verdict release:** a release proceeding on a verdict computed before a late correction landed. Mitigation: eligibility requires the verdict to be current over the matter's present heads; the gate re-derives head currency at decision time (its existing second-evaluation discipline), so a stale verdict fails closed.
- **Warning normalisation:** release_allowed_with_warning becoming the path of least resistance, warnings accumulating unread. Mitigation: warnings and their required actions are sealed into the extension — a matter released repeatedly with the same warning is a visible pattern for RFC-046's aggregate signals and for human review, not a private shrug.
- **Summary leakage by category:** reason categories in the public summary revealing more than intended (e.g. a category that effectively discloses a supervision failure on a named matter). Mitigation: categories are a closed, coarse set fixed by amendment; profiles in sensitive domains (RFC-024) may set visibility to internal_only, and the summary never names individuals — it describes a matter's release state, not its reviewers.
- **Two-gates confusion:** implementers treating release_allowed as sufficient and skipping the gate's other conditions. Mitigation: the verdict object carries no release capability, the API offers no transition on its authority, and conformance tests include a matter with an allowed quality verdict failing the gate on an unrelated condition — and staying unreleased.

### Tests & conformance

- Combination vectors: the full input triple table — each blocking input singly and combined, warning combinations, the all-clear case — yielding exactly the specified decisions and reason sets, in server and both verifiers.
- Currency vectors: a verdict computed, a record then superseded (RFC-035), a release attempted under a strict profile (fails eligibility: verdict stale), and under a standard profile (verdict advisory, release proceeds on the gate's other conditions, staleness recorded).
- Manifest vectors: quality refs matching the chain (verify), refs citing an evaluation not in the chain (reject), a manifest without the quality block under a profile that requires it (incomplete, not invalid).
- Redaction vectors: public summaries derived from extensions containing maximal internal detail — field-level assertion that no score, weight, or factor survives; auditor_full visibility refused to a caller outside the matter's auditor scope.

### Rollout

1. Computation in shadow: verdicts are computed at release preparation and recorded, with no eligibility effect, while the combination rule is validated against release authorities' own judgements on the same matters.
2. Advisory surfacing: verdicts and required next actions appear in the release flow; warned and blocked verdicts require an explicit, recorded acknowledgement to proceed under standard profiles.
3. Strict-profile eligibility: regulated profiles adopt the non-blocked-verdict condition through the RFC-002 amendment, as a recorded policy act per profile — never as a global default flipped in code.

### Non-goals

- The verdict does not merge or replace RFC-002's own conditions, RFC-010's export profiles, or the release authority's judgement; it joins three quality evaluations and nothing else.
- No numeric quality score for a release, a matter, or an institution is defined here or carried in the public summary — bands and outcomes only, per amendment 3.
- The public quality summary is not a certification, seal, or marketing artefact: it states what the release's own evidence showed, in controlled vocabulary, and RFC-036's language discipline applies to any surface presenting it.

### Open questions

- Should a warned verdict's acknowledgement be a supervision-record act (RFC-039) by the release authority — making the acceptance of warnings itself supervised — or a simpler signed acknowledgement?
- How many prior verdicts should the extension cite where a matter was released, corrected, and re-released: the full verdict history, or the latest only with the history reachable in the chain?
- Does the combination rule need a fourth input — RFC-043 profile-defect state — so a matter whose profile is defective cannot reach release_allowed until the profile is repaired?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
