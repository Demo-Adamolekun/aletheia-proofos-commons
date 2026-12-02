# RFC-035 — Correction by Supersession for Finalized Records


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a finished case record goes out, and a week later someone spots that a date in it is wrong. The worst response would be to quietly fix the file: afterwards nobody could tell which version a decision was based on. This document proposes the opposite rule. A finished record is never edited. Instead, a correction is a new record that openly replaces the old one, stating what was wrong, how much of the record is affected, who made the correction, and why. The old record stays exactly as it was, clearly marked as replaced, so anyone can see both what was originally said and what stands now. A checker following the records always lands on the current one, and can always walk back through the whole history. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, staff correcting records, and auditors tracing them, would use it.

### Summary

This proposes that a finished record is never edited. A mistake is corrected by a new signed record that replaces the old one and states the reason, the scope of the change, and who corrected it. The old record stays readable and is marked as replaced. Checkers resolve the current version automatically and can walk the whole chain of corrections back to the original.

### Source concept

The eighth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Aletheia ProofOS Unified Schema Canon** — states the rule in four words (§CCXXX): "Never edit finalized proof." Its mechanism is supersession: corrections are issued as a `CorrectionEvent` plus superseding artefacts — a superseding verification manifest, a superseding export receipt, a superseding finalized record, a superseding replay result — each carrying `supersedesId`, `correctionReason`, `correctedBy`, and `correctedAt`. The canon's worked material includes a correction scoped to receipt metadata, with the service required to load the prior record and preserve it. This series already applies the same pattern piecemeal — RFC-009 plans are amended only by superseding versions, RFC-005 forecasts are corrected by new forecasts, RFC-012 opinions supersede explicitly — but has no general protocol for the finalized artefacts themselves: manifests, receipts, and finalized matter records. This RFC generalises the pattern into one correction protocol for everything the system finalizes.

### Problem

Finalized records are the system's output, and outputs contain mistakes: a wrong date in a receipt's metadata, a manifest computed against a superseded clause version, a finalized record whose summary misstates a count. Today the series offers two bad options — leave the error standing with no recorded correction, or fix it by editing, which destroys the property the whole system exists for: that a record relied on yesterday is the record that can be produced today. The piecemeal supersession rules in RFC-005, RFC-009, and RFC-012 prove the pattern works but leave each artefact class to reinvent it, with no shared answer to the questions every correction raises: who may correct, how much may change under the name "correction", what happens to attestations and listings that pointed at the old version, and how a checker knows which version is current. Per RFC-031's novelty test, the target is a **coherence and reliability improvement**: one correction semantics for all finalized artefacts, so an error in any of them is handled the same auditable way.

### Proposal

Adopt a single rule and a single mechanism for correcting finalized records.

- **The rule: finalized artefacts are immutable.** Once an artefact is finalized — a verification manifest, an export receipt, a finalized matter record, a replay result, and any artefact class the series later marks final — it is never edited, patched, or deleted. There is no administrative exception and no repair tool.
- **The mechanism: supersession.** A correction creates a new artefact of the same class, carrying: `supersedesId` (the artefact it replaces), `correctionReason` (what was wrong, in plain terms), `correctionScope` (what class of content changed — for example `receipt_metadata`, `summary_count`, `clause_reference` — from a fixed list per artefact class), `correctedBy`, and `correctedAt`. The new artefact passes through the same gate and approval path as an original of its class; a correction is a release-class act, not an edit.
- **Scope limits.** A correction may fix the record; it may not rewrite history. Changes to underlying events are out of scope by construction — the chain is append-only beneath the artefacts. Where the "correction" would change a decision rather than its record (a different approval outcome, a different released content), it is not a correction: it is a new decision, taken through the normal path, and the correction mechanism refuses it.
- **Current-version resolution.** Every finalized artefact class has a deterministic resolution rule: following `supersedesId` links from any version reaches the current head; the head is the only version consumers may rely on, and every non-head version reports itself as superseded, by whom, and why. Resolution is computable offline from the chain by both verifiers.
- **Dependents are re-pointed explicitly, never silently.** Artefacts that referenced the corrected one — witness attestations (RFC-034) bound to its hash, binder entries (RFC-032), availability listings (RFC-036) — keep their original references and are *reported* as referencing a superseded version until re-issued or re-affirmed against the new head. A correction therefore makes its own blast radius visible instead of hiding it.
- **Supersession authorises nothing.** Creating a corrected artefact requires the same gate decision and human approval as creating the original; the mechanism confers no power to alter, withdraw, or replace anything by itself.

### Data model / schema

```jsonc
// CorrectionEvent — signed chain event, emitted with every supersession;
// the corrected artefact itself carries the supersedesId fields
{
  "type": "correction_event",
  "correctionId": "correction_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "artefactClass": "string",             // verification_manifest | export_receipt |
                                         // finalized_record | replay_result | ...
  "supersededArtefactId": "string",
  "supersededArtefactHash": "sha256:<hex>",
  "newArtefactId": "string",
  "newArtefactHash": "sha256:<hex>",
  "correctionReason": "string",          // plain-language statement of the error
  "correctionScope": "string",           // from the class's fixed scope list
  "correctedBy": "actor_<uuid>",
  "correctedAt": "RFC3339",
  "approvalRef": "string"                // the gate/approval record for the correction
}
```

Invariants:

- Supersession links form a chain, never a branch: an artefact has at most one direct successor. Two corrections issued against the same version are a conflict the gate must refuse until one is withdrawn through its own recorded act.
- The superseded artefact remains fully verifiable as history: its signatures, chain position, and original verification results are unchanged and reproducible. "Superseded" is a status *about* the artefact, recorded in the correction event — never a modification *of* it.
- `correctionScope` values come from a fixed, versioned list per artefact class (configuration under RFC-015); a correction whose actual content change exceeds its declared scope is non-conformant and detectable by diffing the two versions, which both verifiers can do.
- A correction event without a resolving `approvalRef` is invalid: corrections are approved acts, and an unapproved supersession does not move the head.

### Gate & Proof Spine integration

- Correction events and corrected artefacts are Ed25519-signed (signed using Ed25519, a digital signature method) chain events, committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); the original artefact's chain position is untouched.
- The gate evaluates a correction as it evaluates an original of the class, with one addition: it checks the declared `correctionScope` against the computed difference between versions, and refuses where the change exceeds the scope — the mechanical guard against a "correction" that is really a substitution.
- RFC-002's release conditions apply to corrected releases unchanged, including consent bound to content hash (RFC-033): a corrected artefact whose content changed needs consent and attestations evaluated against the new hash, not inherited from the old.
- The offline JavaScript and Python verifiers gain head-resolution: given any version of a finalized artefact, return the current head, the full supersession chain, and each link's reason and scope — the same answer from either verifier, from the chain alone.

### API sketch

```
POST   /api/v1/artefacts/{artefactId}/corrections       -> 201 CorrectionEvent + new artefact
                                                              (gate-mediated; supersedes set)
GET    /api/v1/artefacts/{artefactId}/current           -> 200 Current head + supersession
                                                              chain with reasons and scopes
GET    /api/v1/artefacts/{artefactId}                   -> 200 The artefact as issued, with its
                                                              supersession status (never edited)
```

There is deliberately no update or delete endpoint for finalized artefacts, in this RFC or any it depends on.

### Security & threat considerations

- **Correction as laundering:** replacing an embarrassing record with a cleaned one and hoping the original is forgotten. Mitigation: the original is never deleted, the correction is a public-in-chain act with a named corrector and a stated reason, and consumers resolving the artefact see the chain — laundering requires leaving exactly the evidence that exposes it.
- **Scope understatement:** declaring `receipt_metadata` while changing released content. Mitigation: the gate's scope-versus-diff check; a mismatch refuses, and a scope list per class is fixed configuration, not free text.
- **Head confusion:** two consumers relying on different versions. Mitigation: deterministic head resolution in both verifiers; interfaces must show supersession status wherever a non-head version is displayed (RFC-036's listings withdraw or re-issue on supersession).
- **Correction flooding:** issuing corrections to bury the original under noise. Mitigation: every correction needs its own approval; the chain of corrections is itself a visible, countable record that reviewers can weigh.

### Tests & conformance

- Evidence v2 conformance vectors: a receipt corrected for a metadata error (head resolves to the correction; original verifies as history; scope check passes); a "correction" whose diff changes released content under a metadata scope (gate refuses); two corrections against the same version (second refuses as a branch).
- Resolution tests: given the first, middle, and head versions of a thrice-corrected artefact, both verifiers return the identical chain and head.
- Dependent tests: an attestation bound to a superseded version is reported as superseded (RFC-034); a binder entry referencing it recomputes visibly (RFC-032); an availability listing resting on it is withdrawn or re-issued (RFC-036).

### Rollout

1. Supersession fields and head-resolution specified for the two artefact classes with the most visible error surface: export receipts and verification manifests.
2. Gate scope-versus-diff checking enabled; correction flows for finalized matter records follow, with their stricter approval path.
3. Verifier head-resolution added to the evidence v2 conformance suite so independent implementations are held to the same semantics.

### Non-goals

- Corrections never reach the event chain: events are history, and a wrong event is answered by later events, not corrected. This RFC governs finalized *artefacts* only.
- A correction is not a retraction of reliance: parties who acted on the original version did so on a record that was current then, and this RFC does not rewrite that fact — it makes it provable.
- No bulk or silent migration path: converting stored artefacts to a new format is a release act per artefact under the normal gate, not a correction sweep.

### Open questions

- Who may correct — the original issuer only, any authorised role, or a named records role — and should the original approver be notified as a matter of protocol?
- Should repeated corrections of the same artefact (a threshold number) automatically raise an integrity flag under RFC-006 for human review of the underlying process?
- For artefacts already held by external parties, what notification does a correction owe them beyond listing withdrawal and head resolution?

---

### Implementation note — 2026-12-02

The core of this RFC is implemented in `src/server/learning/post-release-learning.ts`, with tests in `tests/unit/post-release-learning.test.ts`. Landed: finalized artefacts as deeply frozen, hash-bound records; refusal of any in-place edit; supersession as a new artefact plus a CorrectionEvent carrying supersedesId, correctionReason, correctionScope (from the fixed per-class list), correctedBy, correctedAt, and a required approvalRef; refusal of branching supersessions, of no-op corrections, of changes whose computed difference exceeds the declared scope, and of corrections that touch decision-bearing fields (those are new decisions, not corrections); deterministic head resolution from any version; and dependents reported as referencing a superseded version rather than silently re-pointed. Canon Appendix C test 20 (post-release learning must not mutate historical proof objects) is an automated test: after three successive supersessions the original artefact is byte-for-byte unchanged and still verifies. Not yet landed: persistence, the HTTP (Hypertext Transfer Protocol) endpoints in the API sketch, signing of correction events into the transparency log, and verifier head-resolution in the evidence package format — supersession records are server-side records today and do not change what the standalone verifiers accept, so no verifier change was required in this step.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
