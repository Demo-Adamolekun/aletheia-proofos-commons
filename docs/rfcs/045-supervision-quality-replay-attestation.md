# RFC-045 — Supervision Quality Replay & Attestation


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine an outsider — a funder's auditor, say — who does not want to take the clinic's word that an approval was properly supervised. This document proposes that they do not have to. The whole quality chain — the supervision record, the checklist verdict on it, the readiness gauge, the release page — can be re-run from the sealed records by an independent checker, who compares every recomputed answer with the one the institution recorded at the time. Where they match, the checker issues a signed statement saying so. Where they differ, the difference is named precisely: a missing answer, a verdict that does not recompute, a public summary that kept a number it should have hidden. The checker learns nothing private in the process: the proof that private details were hidden is itself checkable, without revealing them. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, outside auditors and the institution's own reviewers would use it.

### Summary

This proposes replaying the supervision quality chain from the sealed records: an independent checker recomputes the supervision verdict, the readiness band, and the release verdict, comparing each with what was recorded. Matches earn a signed attestation; differences are reported under precise names. The check also proves the public summary hid what it should, revealing nothing it hid.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — devotes its fourth layer to a **Quality Replay and Attestation Kernel**: "a release quality verdict is not trusted because the system said it; it is trusted because the system can replay the evidence chain, recompute the quality gates, verify the manifest references, confirm public redaction, and produce an attestation." It specifies a replay input (scope, event range, configuration and policy references), a replay result with typed failure codes (event sequence gap, configuration mismatch, manifest quality refs missing, engagement response missing, edit delta missing, competence snapshot missing, release verdict mismatch, public redaction failed, quality extension missing), a **redaction proof** (evidence that the public packet was derived from the internal record under the named redaction profile, with internal scoring suppressed), replay **drift** reporting, and a signed **attestation** an external party can verify. This RFC adopts that kernel as the quality-chain extension of the series' existing replay machinery — RFC-013's counterfactual replay, RFC-018's replayable read models, RFC-003's dual verifiers — rather than as a parallel engine: the quality objects are new inputs to a discipline the series already has, and the attestation is a statement *about recomputation*, signed by the party that recomputed.

### Problem

Every evaluation in this round is claimed to be deterministic and recomputable — RFC-040 says so of its verdict, RFC-041 of its index, RFC-044 of its combination. Claims of recomputability that are never independently exercised are exactly the kind of claim this project exists to retire. The specific gap: the baseline's verifiers check packets, chains, and gate decisions, but the supervision quality chain — the records and verdicts this round adds — would otherwise be verified only by the server that produced it, which is the "trusting the story" failure the source document opens by rejecting. There is also a subtler gap on the disclosure side: RFC-044 promises that public summaries hide internal scores. A promise about an absence cannot be checked by reading the summary (the absence proves nothing about what was withheld, or whether the derivation was honest) — it needs a proof object: a checkable statement that the summary was derived from the sealed internal record by the named redaction rules, with the suppressed field classes enumerated and their suppression verified against commitments. Per RFC-031's novelty test, this RFC declares itself a **verification measure**: its target is that every quality claim this round makes can be re-derived by a party with no trust in, and no access beyond the evidence held by, the producing institution.

### Proposal

Specify **Supervision Quality Replay & Attestation**: replay inputs and results over the quality chain, a redaction proof for public summaries, and signed attestations of recomputation.

- **Replay input.** A replay request names its scope (release quality only; manifest quality refs; finalized-record quality; full quality replay), the matter, the event range, and the configuration and policy references in force for the original evaluations. Replay under different policy versions than the originals is a *counterfactual* (RFC-013's territory) and is reported as such, never as a mismatch.
- **Recomputation.** The replay recomputes, from the sealed records alone: the supervision records' assembly, RFC-040 verdicts, the RFC-041 index over its cited heads, RFC-042 assessments, and the RFC-044 verdict — comparing each recomputed object with the recorded one it cites. Results are per-object: matched, or a typed failure from a closed code set (event sequence gap, configuration mismatch, manifest quality refs missing, engagement response missing, edit delta missing, confidence disclosure missing, competence snapshot missing, release verdict mismatch, quality extension missing, public redaction failed).
- **Drift.** Where a recorded object and its recomputation differ in content but neither is invalid — a weights version legitimately superseded, a record corrected under RFC-035 — the result reports **drift** with the cause named, distinct from failure. Drift is the honest middle category: the chain explains the difference, and the explanation is itself in the chain.
- **Redaction proof.** For each public quality summary (RFC-044), a redaction proof states: the internal objects it derives from (by hash), the redaction profile version applied, the field classes suppressed (numeric scores, weights, factors, per-approval internals), and a verification that each suppressed class is committed-to by the internal objects and absent from the summary. The proof reveals the *classes* suppressed, never their values, and is checkable by the offline verifiers.
- **Attestation.** A party that completes a replay — the institution, an auditor, or any holder of the evidence — may issue a signed attestation: the replay input, the result set, the recomputation environment's identity, and the outcome, as one signed object in the evidence v2 format. An attestation states that recomputation was performed and what it found; it certifies no quality of its own.
- **Replay authorises nothing.** A passed replay does not release, unblock, or certify a matter; a failed replay does not void a release. Both are evidence — for auditors, for RFC-046's signals (replay drift is one of its named patterns), and for the humans who decide what a discrepancy means.

### Data model / schema

```jsonc
// QualityReplayInput / QualityReplayResult / RedactionProof / Attestation
{
  "type": "quality_replay_input",
  "replayInputId": "qri_<uuid>",
  "matterId": "matter_<uuid>",
  "replayScope": "full_quality_replay", // release_quality_only |
                                        // manifest_quality_refs |
                                        // matter_ledger_record_quality |
                                        // full_quality_replay
  "eventRange": { "startSequenceNo": 1, "endSequenceNo": 1 },
  "configurationRef": "string",
  "policyRefs": { "supervision": "string", "release": "string",
                  "replay": "string" },
  "requestedBy": "string",              // role or external party identity
  "requestedAt": "string"
}

{
  "type": "quality_replay_result",
  "replayResultId": "qrr_<uuid>",
  "replayInputRef": "string",
  "status": "passed",                   // passed | passed_with_drift | failed
  "perObject": [
    { "objectRef": "string",
      "outcome": "matched",             // matched | drift | failed
      "failureCodes": ["string"],       // closed typed set (see Proposal)
      "driftCause": "string | null" }
  ],
  "redactionProofRef": "string | null",
  "completedAt": "string"
}

{
  "type": "redaction_proof",
  "redactionProofId": "rdp_<uuid>",
  "summaryRef": "string",               // RFC-044 public summary proven
  "sourceObjectRefs": ["string"],       // internal objects, by hash
  "redactionProfileVersion": "string",
  "suppressedClasses": ["string"],      // field classes, never values
  "verified": true
}

{
  "type": "quality_replay_attestation",
  "attestationId": "qra_<uuid>",
  "replayResultRef": "string",
  "attesterIdentity": "string",         // key identity, as in RFC-034
  "attestedAt": "string",
  "signature": "string"                 // Ed25519, evidence v2 format
}
```

Invariants:

- Replay reads only sealed records and cited configuration; a replay that requires server cooperation beyond evidence retrieval is non-conformant — the offline verifiers must be able to perform it entire.
- Every per-object outcome is one of matched, drift (with a named cause present in the chain), or failed (with at least one typed code); an unexplained difference is a failed replay of the replay itself, reported as such.
- A redaction proof's `suppressedClasses` enumerates classes only; a proof containing a suppressed *value* is non-conformant on its face.
- An attestation's signature covers the replay input and the full result set; a partial attestation (some objects omitted) must declare its scope in the input it cites.

### Gate & Proof Spine integration

- Replay is an application of RFC-013's engine and RFC-018's read-model discipline to the quality objects; where RFC-013 already replays a matter, quality replay is a scope of that replay, not a second pass with different rules.
- Both offline verifiers gain the quality recomputation and the redaction-proof check, exercised by the evidence v2 conformance suite with identical vectors — the dual-verifier discipline of RFC-003 applies to every recomputation this RFC defines.
- Attestations are witness-class objects in RFC-034's sense: a signed statement by an identified party about what they did (recomputed) and found — they attest to the recomputation, and inherit RFC-034's rule that witnessing and approving are separate acts by separate mechanisms.
- Nothing in replay writes to the matter's chain except the replay's own request/result records, in a separate event family; a replay can never repair, amend, or annotate the objects it checks.

### API sketch

```
POST   /api/v1/matters/{matterId}/quality-replay   -> 202 Replay accepted; input
                                                      recorded (async for full scope)
GET    /api/v1/quality-replay/{replayResultId}     -> 200 Result + per-object outcomes
POST   /api/v1/verifier/quality-replay             -> 200 Offline recomputation over an
                                                      exported evidence set (verifier
                                                      path, no server trust)
POST   /api/v1/quality-replay/{replayResultId}/attest
                                                   -> 201 Signed attestation over the
                                                      result, by the attester's key
GET    /api/v1/matters/{matterId}/redaction-proofs -> 200 Redaction proofs for the
                                                      matter's public summaries
```

### Security & threat considerations

- **Attestation inflation:** a passed replay presented as a certification of correctness or quality. Mitigation: the attestation's vocabulary is fixed — it states recomputation matched, nothing more — and RFC-036's controlled-vocabulary discipline applies to surfaces presenting it; the underlying decision's merits are explicitly outside what replay examines.
- **Selective replay:** replaying only favourable scopes or ranges and attesting to those. Mitigation: the attestation cites its input, whose scope and range are part of the signed object; a reader can see exactly what was *not* replayed, and full-scope replay is the only scope profiles may require for audit purposes.
- **Redaction proof as oracle:** probing suppression proofs to infer suppressed values (e.g. by comparing proofs across matters). Mitigation: proofs commit to classes and hashes only; hash commitments use the baseline's canonical hashing over values that are themselves high-entropy record content, and proofs are visible only to scopes entitled to the summary they prove.
- **Replay as denial of service:** full-scope replays are expensive; an external party demanding them at will could tax the institution. Mitigation: replay over exported evidence is offline and costs the requester, not the institution; server-side replay endpoints are scope-gated and rate-limited like other audit surfaces.

### Tests & conformance

- Replay vectors: a complete quality chain replaying to passed in both verifiers; chains with each typed failure induced singly (a missing engagement response; a verdict that does not recompute; a manifest missing quality refs; an extension absent) yielding failed with exactly that code.
- Drift vectors: a chain whose weights version was legitimately superseded between evaluation and replay — outcome drift with the supersession cited, not failed; a chain corrected under RFC-035 between release and replay — drift naming the correction.
- Redaction vectors: a public summary with a numeric score planted (proof verification fails, code public redaction failed); a proof enumerating a suppressed value (schema-level non-conformance); a correct proof over a maximal-detail internal record (verifies, reveals no value).
- Attestation vectors: an attestation over a tampered result set (signature verification fails); a scoped attestation presented as full-scope (the cited input exposes the scope; surfaces must render it).

### Rollout

1. Internal replay: the institution replays its own quality chains on a schedule in pilot scopes, calibrating drift causes and failure-code precision against known record history.
2. Verifier release: the offline recomputation and redaction-proof checks ship in both verifiers with the conformance vectors, so any evidence holder can replay without the server.
3. External attestation: identified auditors issue attestations under RFC-034 witness discipline, in the context of RFC-019 pilot reviews — attestations appear in pilot evidence packages, where their meaning can be evaluated before any wider reliance.

### Non-goals

- Replay does not re-judge the underlying decisions, the reviewers, or the merits — it recomputes evaluations over records. A chain can replay perfectly around a substantively poor decision, and the attestation must never be worded to deny that.
- No public registry or leaderboard of attestations is defined; attestations travel with the evidence they concern (and may be listed under RFC-036 only as availability of the underlying record, under its rules).
- The redaction proof proves suppression under a named profile; it does not prove the profile itself is sufficient for any legal or ethical duty — that judgement belongs to the profile's adopters (notably RFC-024) and their regulators.

### Open questions

- Should full-scope replay be a standing requirement before a matter's quality extension can carry auditor_full visibility, or is on-demand replay sufficient?
- How are replay results over *corrected* matters (RFC-035) presented so that drift reads as the correction working, not as an inconsistency — the vocabulary is specified, but the presentation discipline needs pilot feedback.
- What recomputation environment identity should an attestation carry for the offline verifiers (tool version, vector suite version) so that a later verifier version can judge an older attestation's weight?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
