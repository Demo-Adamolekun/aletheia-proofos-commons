# RFC-039 — Supervision Record: Engagement, Correction & Accepted Uncertainty


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a senior lawyer approves a document a computer helped draft. The file shows her name and a tick — nothing about what she actually did. Did she read the doubtful paragraph? Change a word? Accept a shaky claim because a deadline loomed, and say so? This document proposes a supervision record for every approval: the questions the reviewer was asked about the weak points and the answers they gave, every change they made and why, the machine suggestions they accepted or rejected, the points where the material was uncertain and they accepted that uncertainty openly, and the sources they relied on. The record is signed and kept with the case, so a later checker can see the judgement itself, not just its result. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers, auditors, and anyone checking a finished case would use it.

### Summary

This proposes a signed supervision record for every approval: the questions the reviewer was asked about the weak points and their answers, every change they made and why, the machine suggestions they accepted or rejected, the uncertainty they knowingly accepted, and the sources they relied on. It shows not just that a person approved, but what their judgement did.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — opens by replacing the question "who approved this?" with six harder ones: what did they notice, what did they correct, what uncertainty did they accept, what source did they rely on, what competence context existed at approval time, and can the decision be replayed without trusting the story? Its second layer (Supervision Quality Runtime) specifies the machinery that answers them: **engagement questions** generated from gaps in the record, with signed **engagement responses**; **human edit deltas** carrying before/after content hashes and a mandatory rationale; **editorial operations** that reference the planner suggestion they act on; **confidence disclosures**, under which a low-confidence path may be accepted only with the uncertainty stated and acknowledged; and a **competence snapshot** captured at approval time. This RFC adopts the record machinery. One part of the snapshot is deliberately not adopted: the source's snapshot carries a per-reviewer `weighted_evidence_score_at_approval` and a competence band for the person. What is adopted here is a *context* record — the reviewer's role, the qualification basis for the stage, and a profile version — recorded as facts about the approval, never computed into a score or band of the person (see the ninth review's amendments in the series index, item 5).

### Problem

The baseline records approval as an attributable act: who approved, what, and when, inside a signed chain a verifier can check. RFC-001's ResolutionPath records the decision around it — expected effects, dissent, acceptance tests. Neither records the *supervision itself*: the engagement between the human and the machine-assisted material at the moment of approval. That gap is where the characteristic failure of AI-assisted work lives — an approval that is procedurally perfect and substantively empty: nothing read closely, nothing corrected, low-confidence content waved through, the machine's suggestion accepted because accepting is the path of least resistance. Today that failure is invisible in the record; the packet proves a person was present, not that judgement occurred. A reviewer auditing the case later cannot distinguish a careful approval from a rubber stamp, because the evidence that would distinguish them was never captured. Per RFC-031's novelty test, this RFC declares itself an **evidence measure**: its target is that the acts of supervision become signed, checkable record content, so the quality of an approval can be examined rather than assumed.

### Proposal

Specify a **Supervision Record**: a signed, append-only record attached to an approval, capturing the supervision acts that approval consisted of.

- **Engagement questions and responses.** Where the material under review has named gaps — a low-confidence path (RFC-027 bands), an unresolved contradiction (RFC-007), a missing source — the system derives engagement questions from those gaps by rule, and the reviewer's responses are recorded as signed entries. Questions are derived from the record's own gaps, never free-form model invention; where a model drafts a question, that drafting is an RFC-011 provenance-covered call and the question still cites the gap it derives from. A response states what the reviewer noticed and what they did about it.
- **Edit deltas.** Every human change to machine-assisted content is an edit delta: the target, the content hash before and the content hash after, and a rationale. A delta whose after-hash equals its before-hash is invalid by construction — a recorded "correction" that changed nothing is not a correction. Rationales are short and factual; their presence and the hash change are what the record proves, not their eloquence.
- **Editorial operations.** Where the reviewer acts on a machine suggestion — accepts, modifies, or rejects it — the operation records the suggestion it acts on (by reference, under RFC-011 provenance) and the reviewer's reason. Accepting a suggestion without a recorded reason is representable in the record as exactly that: an operation with an empty reason, visible to later checks rather than hidden by them.
- **Confidence disclosures and accepted uncertainty.** Accepting content on a low-confidence path requires a disclosure entry: the path, its confidence band, a plain statement of the uncertainty, the sources relied on despite it, and the reviewer's acknowledgement. Uncertainty accepted silently is not prohibited by this record — it is made *visible* by it, which is the point: the disclosure's absence is itself a checkable fact (RFC-040).
- **Source reliance.** Claims the reviewer relied on are cited to their sources by reference, so reliance is checkable against the binder (RFC-032) rather than asserted in prose.
- **Competence context.** The record carries a context snapshot: the reviewer's stage role (RFC-004), the qualification basis recorded for that stage (a credential, appointment, or supervision arrangement, cited by reference), and the version of that basis. These are facts about the approval's context. The record defines **no** competence score, band, or rating of the reviewer, and no field in it is an input to any per-person aggregate (see Non-goals).
- **The record authorises nothing.** A complete supervision record is evidence about an approval; it does not make the approval valid, and an incomplete one does not void it. What completeness *means* for a release is decided by the gate under policy (RFC-040 evaluates the record; RFC-044 carries the result into release decisions). The record is the evidence, never the decider.

### Data model / schema

```jsonc
// SupervisionRecord — signed, append-only; attached to one approval
{
  "type": "supervision_record",
  "supervisionRecordId": "suprec_<uuid>",
  "matterId": "matter_<uuid>",
  "approvalRef": "string",              // the approval this record supervises
  "reviewerRole": "string",             // RFC-004 stage role of the approver
  "engagementQuestions": [
    { "questionId": "string",
      "derivedFromGap": "low_confidence_path", // typed gap code, closed set
      "gapRef": "string",               // the record entry the gap names
      "question": "string",
      "required": true }
  ],
  "engagementResponses": [
    { "questionId": "string",
      "response": "string",
      "respondedAt": "string" }         // signed chain event time
  ],
  "editDeltas": [
    { "deltaId": "string",
      "targetRef": "string",
      "beforeHash": "sha256:<hex>",
      "afterHash": "sha256:<hex>",      // invariant: != beforeHash
      "rationale": "string" }
  ],
  "editorialOperations": [
    { "operationId": "string",
      "kind": "accept",                 // accept | modify | reject
      "suggestionRef": "string",        // RFC-011 provenance reference
      "reason": "string" }              // may be empty; emptiness is recorded
  ],
  "confidenceDisclosures": [
    { "pathRef": "string",
      "confidenceBand": "string",       // RFC-027 band vocabulary
      "uncertaintyStatement": "string",
      "sourceRefs": ["string"],
      "acknowledged": true }
  ],
  "sourceReliance": [
    { "claimRef": "string", "sourceRef": "string", "sourceKind": "string" }
  ],
  "competenceContext": {
    "qualificationBasisRef": "string",  // credential / appointment record
    "basisVersion": "string",
    "snapshotPresent": true             // presence is the fact recorded
  }
}
```

Invariants:

- Append-only: entries are added as signed chain events; an entry is corrected only by supersession (RFC-035), never edited.
- An edit delta with `afterHash == beforeHash` is non-conformant on its face and is rejected by both verifiers.
- Every engagement question cites a typed gap and a record reference; a question citing no gap is non-conformant.
- Every low-confidence acceptance in the supervised approval has either a matching disclosure entry or a visible absence — the schema cannot represent the acceptance as disclosed when it was not.
- No field of this record is a score, band, or rating of the reviewer, and the schema contains no field in which one could be stored.

### Gate & Proof Spine integration

- Supervision records are signed chain event families under RFC-027's canonical event unit, committed with the matter's records, and covered by the evidence v2 conformance suite so both offline verifiers parse them identically.
- RFC-001 ResolutionPaths may cite supervision records as approval evidence, and a path's acceptance tests may name supervision completeness as a closure condition (ninth review amendment 1) — the path cites; the record proves.
- The gate does not read this record directly at this RFC's level: RFC-040 evaluates it into a verdict, and RFC-044 carries verdicts into release decisions. Keeping evaluation separate from capture means the record stays a faithful account even where policy chooses to tolerate an incomplete one.
- Engagement question derivation is deterministic over the record's gap set (RFC-015): the same gaps derive the same required questions in any conformant implementation.

### API sketch

```
POST   /api/v1/matters/{matterId}/approvals/{approvalId}/supervision/questions
                                                   -> 201 Derived question set for the
                                                      record's current gaps (idempotent)
POST   /api/v1/matters/{matterId}/supervision/responses
                                                   -> 201 Signed engagement response
POST   /api/v1/matters/{matterId}/supervision/edit-deltas
                                                   -> 201 Signed edit delta (hash-change
                                                      invariant enforced)
POST   /api/v1/matters/{matterId}/supervision/disclosures
                                                   -> 201 Signed confidence disclosure
GET    /api/v1/matters/{matterId}/approvals/{approvalId}/supervision
                                                   -> 200 The supervision record as
                                                      assembled from the chain
```

### Security & threat considerations

- **Performative supervision:** a reviewer (or a tool acting for one) generates plausible responses and rationales without doing the work — the record becomes theatre. Mitigation is partial and is stated honestly: the record proves the *form* of engagement (a response exists, a change was made and explained, uncertainty was named), and form is what evidence can prove; whether the engagement was sincere is a human judgement the record informs but cannot settle. What the record does prevent is the cheaper failure — no engagement at all passing as engagement — and it makes theatre expensive to sustain across replay (RFC-045) and aggregate patterns (RFC-046).
- **Rationale stuffing by model:** the same model whose work is supervised drafting the reviewer's rationales. Mitigation: rationale entries record their authorship class under RFC-011 provenance (human-typed vs. model-drafted-and-adopted); a record whose rationales are all model-drafted is a visible fact, and profiles (RFC-017, RFC-024) may forbid adopted rationales for high-stakes approvals.
- **Record as surveillance:** supervision records keyed to reviewers could be mined into productivity or quality rankings of people. Mitigation: the schema carries no person-score fields; access to records is scope-bound like the matter itself; aggregation over records is governed exclusively by RFC-046's non-attribution and minimum-cohort rules; and this RFC's Non-goals state the prohibition normatively so an implementation that ranks reviewers from these records is non-conformant, not merely impolite.
- **Disclosure chilling:** reviewers avoiding honest uncertainty statements because disclosures are permanent. Mitigation: a disclosure is a statement about the *material's* uncertainty, not an admission about the reviewer; profiles should treat a well-formed disclosure as a positive completeness signal (RFC-040 does), so honesty is what the completeness check rewards.

### Tests & conformance

- Conformance vectors: a complete record (all required questions answered, deltas with rationales and hash changes, disclosures for every low-confidence acceptance) assembling identically in both verifiers; a delta with equal before/after hashes (rejected); a question citing no gap (rejected); an acceptance on a low-confidence path with no disclosure (record assembles, absence visible as a first-class fact for RFC-040).
- Authorship vectors: a rationale recorded as model-drafted-and-adopted carries its provenance class through export and replay unchanged.
- Supersession vectors: a corrected response supersedes its original under RFC-035, with the original remaining readable and the correction chain intact.

### Rollout

1. Capture first, consequence later: supervision records are written alongside approvals in observation mode, with no gate condition attached, so the record's shape can be validated against real reviewing before anything depends on it.
2. RFC-040's verdict is then enabled in advisory mode over the accumulated records (see its rollout), and only after that may a policy profile make completeness a release condition via RFC-044.
3. Profiles with existing strong review practice (RFC-017 drafting) are the first adopters; the record's question derivation is tuned per profile from observed gaps, under RFC-019's phase discipline.

### Non-goals

- **No scoring, banding, or ranking of reviewers.** This record contains no competence score, no weighted evidence score, and no per-person quality measure, and none may be derived from it within this series except through RFC-046's aggregate, non-attributed signals. The source's per-reviewer competence bands and `weighted_evidence_score_at_approval` are not adopted (ninth review amendment 5).
- The record does not judge whether supervision was *good* — that evaluation is RFC-040's verdict over the record's completeness, and even that verdict judges the record, not the reviewer's ability.
- No engagement theatre is mandated: this RFC does not require a minimum number of edits or questions for its own sake. Required questions arise from gaps; a clean draft with no gaps legitimately produces a short record. Manufacturing activity to fill the record is the failure mode RFC-042 watches for, not a compliance strategy.

### Open questions

- How should question derivation handle gaps the reviewer legitimately cannot resolve (e.g. a source that does not exist)? A "gap acknowledged, unresolvable" response class is implied by the fifth review's treatment of unresolvable flags, but its exact semantics — and whether it satisfies completeness — need pilot evidence.
- Should edit deltas capture *rejected* machine text (what the reviewer removed and why) with the same rationale requirement as modifications, or is removal adequately evidenced by the delta hash pair alone?
- What retention and access rules should apply to supervision records in behavioural-health matters under RFC-024, where the record's content may itself be sensitive?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
