# RFC-067 — Retrieval Snapshot: The Recorded Inputs of an Advisory Run


### Status

Proposal. Tier 2 — build under the 2026-12-02 build program, alongside RFC-064. **Directed to build — 2026-12-02 (founder direction: nothing shelved). The implementation lands with this document; the record remains a Proposal in the registry, as the substrate never raises maturity (RFC-031).**

### Provenance

Sources: the Ademola ProofOS ProSE + Parliamentary Cognitive Architecture (PCA) Integrated Architecture Canon (pasted by the founder in chat, 2026-12-01 and again 2026-12-02; unverified lineage — a pasted document, not a verified original), §§15, 18 and 21 and Appendix C test 2; and the corpus-mining abstraction analysis of 2026-12-02 (`abstraction-analysis-2026-12-02.md`, candidate A4), which checked the canon's claims against the current codebase. The canon names a RetrievalSnapshot as one of its governed-memory objects and makes it a link in the release chain wherever advisory planning was used. This Request for Comments (RFC) translates that object into the current codebase's terms. It imports no code, schema, or claim from any source document.

### In plain words

When the system's adviser — a template, or an artificial intelligence (AI) model — makes a recommendation today, it is handed a bundle of material about the matter: documents, extracts, earlier records. Afterwards, nobody can say exactly what was in that bundle. The recommendation survives; the reading list does not. That is a supervision problem: a reviewer who wants to ask "did it even see the letter that contradicts this?" has nothing to check against, and an adviser that was never shown a crucial document looks exactly like one that saw it and weighed it. This document proposes a snapshot: for every advisory run, the system writes down the exact set of material the adviser was shown — what was included, what was deliberately left out and why, and which duplicates were folded together — seals the list with a fingerprint (a hash: a short code that changes if anything in the list changes), and attaches it to the recommendation it fed. The snapshot decides nothing and approves nothing. It is the input-side companion to RFC-064's Deliberation Trace, which records the reasoning: RFC-064 shows the working, this snapshot shows the reading. A proposal on paper until built — directed to build on 2026-12-02.

### Summary

This proposes a Retrieval Snapshot: a persisted, hash-bound record of the exact bounded retrieval set used by an advisory run — included sources, excluded sources with reasons, and a deduplication trace — cited by hash from the recommendation it fed, so a reviewer can establish precisely what the adviser was and was not shown.

### Source concept

The canon's governed-memory model (§15) defines the RetrievalSnapshot as the "exact bounded retrieval result used by a planner call, including excluded sources and deduplication trace," and its supervised drafting workflow (§18) persists one before any planning or drafting step runs. Its release chain (§21) then requires that "RetrievalSnapshot and PlannerOutput lineage exist where advisory planning was used," and its acceptance constitution (Appendix C, test 2) states that a planner output without a snapshot must fail where policy requires planning to be snapshot-first. The current codebase has none of this in the advisory path: the mining analysis found exactly one occurrence of the term in the whole tree, in `docs/VERSION_HISTORY.md`, describing a lineage design the shipped system does not implement. The shipped adviser receives matter context assembled at request time (`AdvisorMatter` in the advisor contract) and the assembly is not recorded.

### Problem

- **The adviser's inputs are unrecorded.** A recommendation can be replayed as an artefact, but the material it was derived from cannot. Two runs over the same matter a week apart may have seen different material; nothing in the record distinguishes them.
- **Exclusion is invisible.** Material is left out of an advisory bundle for good reasons (superseded, out of scope, privileged) and bad ones (retrieval simply missed it). Today both look the same: absent. A reviewer cannot ask the most useful supervision question — *what was it not shown, and who decided that?*
- **RFC-064's trace has nothing firm to cite against.** The Deliberation Trace (RFC-064) requires steps to cite sources the run was actually shown, and calls a citation outside the run's snapshots non-conformant. Without a snapshot record in the advisor path, that conformance rule has no object to check against.

### Proposal

Specify a **Retrieval Snapshot** as a first-class advisory record, produced by every advisory run that produces a recommendation (and, once RFC-068 lands, every run that produces candidate paths), and bound by hash into the recommendation.

- **Included sources.** Every item handed to the adviser: a record or artifact reference, its content hash, and — where the item is extracted text — the exact ranges used, as RFC-052 source-lineage anchors.
- **Excluded sources, with reasons.** Every item the retrieval step considered and left out, with a reason from a closed set: `out_of_scope`, `superseded`, `duplicate_of` (naming the surviving item), `privilege_excluded`, `stale` (naming the staleness rule applied), `over_limit` (naming the limit). An exclusion with no reason is non-conformant. Exclusion is a recorded decision, not an accident of the plumbing.
- **Deduplication trace.** Where several items were folded into one, the snapshot records the group and which item survived, so "the adviser saw one copy" is distinguishable from "the adviser saw one item."
- **Hash commitment.** The snapshot is canonical JSON, hashed; the recommendation record carries the hash beside its RFC-011 provenance and its RFC-064 trace hash. A recommendation whose snapshot hash does not recompute is non-conformant on its face.
- **Record first, gate later.** At build time the snapshot is a record and a supervision surface; it is not a release condition. A later policy decision — per verification profile (RFC-042) — may adopt the canon's §21 rule (no snapshot, no release, where advisory planning was used), which is what makes Appendix C test 2 enforceable. This RFC builds the object that rule needs; it does not itself switch the rule on.

### Relationship to RFC-061 and RFC-047

RFC-061 specifies retrieval snapshots in this series' planning lineage, and RFC-047 specifies focus snapshots; RFC-064 already cites both as the governed inputs of an advisory run. This RFC does not duplicate them. It specifies the snapshot as it must exist in the **shipped advisor path** — persisted per run, hash-bound to the recommendation, carrying the exclusion and deduplication records the canon requires and the earlier specifications do not spell out. If RFC-061 is built, its snapshot is the natural parent object and this record is its advisor-call form; the build must reconcile the two into one snapshot type rather than run two. Until then, this RFC is the operative specification for the advisor path.

### Data model / schema

```jsonc
// RetrievalSnapshot — one per advisory run; immutable once written;
// cited by hash from the recommendation it fed
{
  "type": "retrieval_snapshot",
  "snapshotId": "snapshot_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "advisorKind": "anthropic",        // template | anthropic | human
  "provenanceRef": "string",         // RFC-011 provenance record
  "includedSources": [
    {
      "ref": "record_<uuid>",        // record / artifact / anchor reference
      "contentHash": "sha256:<hex>",
      "anchorRanges": ["anchor_<uuid>"]  // RFC-052, where extracted text
    }
  ],
  "excludedSources": [
    {
      "ref": "record_<uuid>",
      "reason": "superseded",        // out_of_scope | superseded |
                                     // duplicate_of | privilege_excluded |
                                     // stale | over_limit
      "reasonRef": "string | null"   // surviving item, rule, or limit
    }
  ],
  "dedupGroups": [
    {
      "survivingRef": "record_<uuid>",
      "foldedRefs": ["record_<uuid>"]
    }
  ],
  "snapshotHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}
```

Invariants:

- The hash covers the full included list, the full excluded list with reasons, and the deduplication groups; adding, removing, or re-reasoning any entry is a different snapshot.
- Every `duplicate_of` exclusion names a surviving item that appears in `includedSources` or in a deduplication group; a `stale` exclusion names the rule applied.
- The recommendation record carries `snapshotHash`; a recommendation with no snapshot is permitted only for advisor kinds a profile explicitly exempts, and the exemption is visible in the record (the same exemption discipline as RFC-064).

### Gate & Proof Spine integration

- The gate does not read snapshots at build time. A complete snapshot cannot rescue a recommendation the records do not support, and a missing snapshot cannot block a release the records do support — until a verification profile adopts the canon §21 precondition as policy, at which point the gate reads the snapshot's *existence and hash*, never its contents' quality.
- Both offline verifiers gain the recomputation check only: the snapshot hash recomputes, cited references resolve within the package, and the recommendation's cited `snapshotHash` matches.
- The snapshot is advisory-side evidence about an advisory run. It is not matter evidence, and it never enters an evidence package as proof of anything except what the adviser was shown for that recommendation at that time.

### API sketch

```
POST   /api/v1/matters/{matterId}/recommendations/{recId}/snapshot
                                   -> 201 Snapshot recorded (advisor path
                                        only; written with the recommendation)
GET    /api/v1/matters/{matterId}/recommendations/{recId}/snapshot
                                   -> 200 Snapshot, hash
GET    /api/v1/snapshots/{snapshotId}
                                   -> 200 Snapshot by id (verifier path)
```

### Security & threat considerations

- **The exclusion list is itself sensitive.** It names material that exists but was withheld from the adviser, including privilege-excluded items. Mitigation: the snapshot records references and reasons, never content; privilege-excluded entries carry the reference only, and snapshot access follows the matter's existing access controls.
- **Snapshot stuffing:** an adviser (or a compromised retrieval step) includes everything, making the snapshot useless as a supervision surface. Mitigation: the snapshot records what was *retrieved for the run*, and `over_limit` exclusions make the bound visible; a run whose snapshot is the whole matter file is a supervision finding under RFC-039, not a conformance failure — the record's job is to make it visible, which it does.
- **Retroactive editing:** a snapshot quietly amended after a bad recommendation surfaces. Mitigation: immutability plus hash binding into the recommendation, on the same discipline as RFC-064's trace.

### Tests & conformance

- Hash vectors: a snapshot whose hash recomputes (accepted); an included entry removed (hash mismatch, non-conformant); an exclusion reason altered (hash mismatch).
- Exclusion vectors: each reason in the closed set recorded correctly (accepted); an exclusion with no reason (non-conformant); a `duplicate_of` naming an item that survives nowhere (non-conformant).
- Binding vectors: a recommendation citing the snapshot's hash (accepted); a recommendation citing a source absent from `includedSources` (non-conformant, naming the source — this is the check RFC-064's citation rule depends on).
- Policy vector (Appendix C test 2, active only where a profile adopts the §21 precondition): an advisory output produced with no snapshot fails the profile's conformance.
- Uniformity vectors: a template-advisor run producing a conformant snapshot of its own retrieval.

### Rollout

1. Snapshots recorded for all advisory runs in one pilot scope; reviewers see the reading list beside each recommendation; nothing depends on snapshots yet.
2. Hash binding enforced in both verifiers; new recommendations carry `snapshotHash`; RFC-064 trace citations checked against snapshots.
3. Per-profile policy decision: whether the canon §21 precondition (snapshot required where planning was used) switches on, and for which profiles — a recorded decision, not a default.

### Non-goals

- This RFC does not change what retrieval returns, how sources are ranked, or what the adviser should have been shown. It records the set; judging the set is supervision's work (RFC-039).
- No quality scoring of snapshots, retrievals, or advisors follows from it: inclusion counts and exclusion counts are records, not grades (RFC-026).
- The snapshot is not a general retrieval audit log for non-advisory queries; it exists per advisory run, bound to the recommendation it fed.

### Open questions

- How much of the exclusion record survives into an exported evidence package? The hash and the counts plainly should; whether excluded references themselves travel with the package is a disclosure question that interacts with RFC-071 and should be settled with it.
- Should a human advisor's run produce a snapshot of the material they opened? The same question RFC-064 leaves open for traces; the two should be answered together so the supervision surface stays uniform.

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — not implemented. Directed to build by the founder on 2026-12-02; staged privately; publication is a separate, recorded decision.
