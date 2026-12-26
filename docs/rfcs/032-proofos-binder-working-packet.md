# RFC-032 — ProofOS Binder: Working Packet & Completeness State


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a caseworker preparing a case for a decision. The documents are in one folder, the consent form in another, the approvals in an email thread, and nobody can say for certain what is still missing. This document proposes a single working packet for each case — a binder — that gathers everything as the work goes along: documents, consent, drafts, approvals, checks. The binder always shows what a finished case requires and which of those pieces are still missing, and it is sealed with a code that changes if anything inside changes. When the case is finished, the final record points back to the exact binder that was approved. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, caseworkers, reviewers, and anyone later checking a finished case would use it.

### Summary

This proposes one working packet per case that gathers documents, consent, drafts, approvals and checks as work proceeds. The packet always lists what a finished case requires and what is still missing, and it is sealed with a hash (a short code that changes if the contents change). The final record names the exact packet that was approved, so nothing can be swapped in afterwards.

### Source concept

The eighth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Aletheia ProofOS Unified Schema Canon** — defines the **ProofOS Binder** (§V) as the working packet of a matter, in its own words: "The Binder is active. The MatterLedgerRecord is final." The Binder aggregates the matter's consent scope, documents and their file hashes, timeline, claims and evidence links, clause nodes, integrity flags, drafts and redline turns, regulatory maps, approvals, witness attestations, redaction records and receipts, gate evaluations, and proof packets, under a lifecycle — assembling, review-ready, blocked, approved for manifest, released, ledger-finalized — with `requiredFieldsSatisfied` / `requiredFieldsMissing` computed continuously and a `binderHash` over the whole. Its hashing rule (§CXCVI) and its relationship to the release gate (§CCLVI) are stated separately in the canon. This RFC adopts the Binder as the series' working-assembly artefact. It does **not** adopt the canon's MatterLedgerRecord as a second record type: in this series the finalized record remains the baseline's finalized matter record and its Proof Packets, and "MatterLedgerRecord" is recorded in the index amendments as the canon's name for that finalized state, not a parallel object.

### Problem

The baseline has strong artefacts at the two ends of a matter's life — inputs arrive as signed chain events, and outcomes leave as Proof Packets — but no single artefact that represents *the case as it currently stands, while it is being worked*. Completeness today is a judgement a reviewer forms by inspecting the chain: which documents have arrived, whether consent covers this release, whether the required approvals exist, whether redaction has been receipted. That judgement is exactly where matters go wrong quietly — a release prepared against a case that was missing a document nobody noticed, or a packet assembled from a state that had already moved on. Per RFC-031's novelty test, this RFC's target is a **capability and coherence improvement**: completeness becomes a computed, recorded, checkable property of a named artefact, instead of an impression formed at review time, and the artefact the gate evaluated becomes the artefact the final record cites — closing the gap between "what was checked" and "what was released."

### Proposal

Adopt the **ProofOS Binder**: a per-matter working packet with a computed completeness state.

- **One binder per matter.** The binder references — never copies mutably — the matter's current artefacts: consent scope (RFC-033), documents and file hashes, timeline events, claims and evidence links, integrity flags (RFC-006/RFC-007), drafts and redline turns (RFC-017), regulatory maps (RFC-037), approvals, witness attestations (RFC-034), redaction records and receipts, gate evaluations (RFC-002), and Proof Packets. A binder entry is a reference to a signed chain artefact by its identifier and hash; an entry whose referenced hash no longer matches is a binder integrity failure, not a silent update.
- **Completeness is computed, not asserted.** Each matter type carries a signed, versioned **requirements list**: the artefact classes a finished case of that type must contain. The binder continuously derives `requiredFieldsSatisfied` and `requiredFieldsMissing` from the chain state under that list. The derivation is a deterministic computation (RFC-015 list (a)) over recorded artefacts; no actor — human or agent — can mark a field satisfied by declaration.
- **Lifecycle.** The binder moves through states — `assembling`, `review_ready`, `blocked`, `approved_for_manifest`, `released`, `ledger_finalized` — as chain events occur. State is derived from the underlying artefacts (a binder is `blocked` while any required artefact is in a blocking state, `review_ready` when nothing required is missing), not set by a user interface action.
- **The binder hash.** A canonical hash over the binder's artefact references, in reference order, recomputed whenever the referenced set changes. The release gate's evaluation (RFC-002) names the binder hash it evaluated; the finalized record cites that same hash. A release whose cited binder hash differs from the evaluated one is invalid by construction.
- **The binder authorises nothing.** A complete binder is eligible to be *presented* to the gate; completeness is not approval, and the binder grants no release, export, or closure. Authorisation remains the server-decides gate's and the human approvers', exactly as elsewhere in this series.

### Data model / schema

```jsonc
// ProofOSBinder — a derived working packet; its state is computed from the
// signed chain, and its snapshots are signed chain events
{
  "type": "proofos_binder",
  "binderId": "binder_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "requirementsRef": "string",           // signed requirements list (id + version)
  "requirementsHash": "sha256:<hex>",    // the exact list completeness was computed under
  "entries": [
    {
      "artefactClass": "string",         // consent | document | draft | approval |
                                         // attestation | redaction_receipt |
                                         // gate_evaluation | proof_packet | ...
      "artefactId": "string",
      "artefactHash": "sha256:<hex>"     // hash of the referenced artefact as entered
    }
  ],
  "requiredFieldsSatisfied": ["string"], // derived, never declared
  "requiredFieldsMissing": ["string"],   // derived, never declared
  "binderStatus": "assembling",          // assembling | review_ready | blocked |
                                         // approved_for_manifest | released |
                                         // ledger_finalized — derived from entries
  "binderHash": "sha256:<hex>",          // canonical hash over entries + requirementsHash
  "snapshotAt": "RFC3339"                // chain position this binder state was computed at
}
```

Invariants:

- Every entry resolves to a signed chain artefact whose current hash equals the entry's recorded `artefactHash`. A mismatch invalidates the binder snapshot until recomputed; the mismatch itself is recorded.
- `requiredFieldsSatisfied` and `requiredFieldsMissing` are outputs of the deterministic derivation under the named requirements list. A binder snapshot whose lists disagree with a recomputation from the same chain position is non-conformant, and both offline verifiers can perform that recomputation.
- The requirements list is configuration under RFC-015 discipline: versioned, signed, and changed only by recorded amendment. Completeness computed under different list versions is never compared without naming both versions.
- A finalized matter's record cites exactly one binder hash — the hash named in the gate evaluation that authorised finalization (RFC-002). No finalization path exists that skips the citation.

### Gate & Proof Spine integration

- The gate reads the binder, it does not trust it: a release evaluation (RFC-002) recomputes binder completeness from the chain at evaluation time and refuses where `requiredFieldsMissing` is non-empty for that release class, recording the evaluated `binderHash` in the evaluation.
- Binder snapshots are Ed25519-signed chain events, committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show), so the state of preparation at any past moment is reconstructable — a reviewer can ask not only "was the case complete at release?" but "what did the binder show when the approver signed?"
- The offline JavaScript and Python verifiers gain a binder check: given a matter's chain segment and a binder snapshot, recompute the entries, the completeness lists, and the binder hash; and given a finalized record, confirm its cited binder hash matches the gate evaluation's.
- RFC-018 read models may render binder state for consoles, under verify-before-dependence: a rendered binder that disagrees with a recomputation is a display defect, never a state change.

### API sketch

```
GET    /api/v1/matters/{matterId}/binder            -> 200 Current binder (derived state +
                                                          completeness lists + binderHash)
GET    /api/v1/matters/{matterId}/binder/snapshots  -> 200 [BinderSnapshot] signed snapshots
                                                          at recorded chain positions
POST   /api/v1/matters/{matterId}/binder/verify     -> 200 Recomputation report (entries,
                                                          completeness, hash) — verifier path
```

There is deliberately no `PUT` or `PATCH` binder endpoint: binder state is derived from chain events, and any API that let a caller set completeness or status directly would defeat the artefact's purpose.

### Security & threat considerations

- **Completeness theatre:** a requirements list quietly weakened so binders show complete. Mitigation: the list is signed, versioned configuration; the binder names the exact list hash it was computed under, and a finalized record therefore shows *which standard* the case was complete against.
- **Reference swapping:** an entry pointed at a different, more favourable artefact after review. Mitigation: entries carry the artefact's hash as entered; the gate recomputes from the chain, and a swapped reference changes the binder hash the final record must cite.
- **Stale-state release:** a release prepared from a binder snapshot taken before a blocking flag or a consent revocation (RFC-033) landed. Mitigation: evaluation is always at gate time against current chain state; snapshots are for reconstruction and display, never for authorisation.
- **Cross-matter leakage:** a binder entry referencing another matter's or tenant's artefact. Mitigation: entries resolve within the binder's tenant and matter scope; an out-of-scope reference fails verification in both verifiers.

### Tests & conformance

- Evidence v2 conformance vectors (standard test cases that check the rules are followed): a matter with all required artefacts present (binder derives `review_ready`, lists agree under both verifiers); a matter missing its consent scope (consent appears in `requiredFieldsMissing`; a release evaluation against it refuses); an entry whose referenced artefact is later corrected by supersession (RFC-035) (binder recomputes and the change is visible in the next snapshot).
- Adversarial tests: completeness lists edited in a snapshot without chain support (recomputation fails); a finalized record citing a binder hash no gate evaluation names (invalid); an entry referencing an artefact from another tenant (fails).
- Property test: for randomised matter chains, the derived completeness lists equal the lists computed independently by the JavaScript and Python verifiers from the same chain position.

### Rollout

1. Requirements lists defined for one matter type (the Santa Barbara Legal Clinic's drafting matters, under RFC-017) and binder derivation run in observation mode: computed and recorded, not yet gate-enforced, with divergences from reviewer judgement logged for evaluation.
2. Gate enforcement enabled for that matter type: RFC-002 evaluations name the binder hash and refuse on missing required fields.
3. Requirements lists extended to further matter types; finalized-record citation required for all finalizations in scope.

### Non-goals

- The binder is not a second record of record: the chain and the finalized record remain authoritative; the binder is their working view, and where a binder snapshot and the chain disagree, the chain wins and the snapshot is the defect.
- No new final-record type is created. The canon's MatterLedgerRecord is the finalized state this series already has, not an artefact this RFC adds.
- Completeness is not quality: a binder can be complete and the case still wrong. The binder proves presence and state of required artefacts; it says nothing about whether their contents are good.

### Open questions

- How granular should requirements lists be — artefact classes only, or named artefacts for high-stakes matter types — and who signs a list's first version for a new matter type?
- Should `blocked` distinguish *why* a binder is blocked (missing artefact vs. artefact in a blocking state) in the status itself, or is the missing-fields list sufficient?
- At what chain volume does continuous derivation need incremental computation, and does an incremental derivation remain deterministic under RFC-015?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
