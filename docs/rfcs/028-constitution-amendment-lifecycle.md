# RFC-028 — Constitution Amendment Lifecycle


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a clinic wants to change its rule for how quickly new cases are accepted. Today someone might edit the rule document, and later nobody could say who agreed, who disagreed, or what should happen if the change caused harm. This document proposes that every rule change follow set steps: it is proposed with the old and new wording side by side, checked before use, and chosen by a named person. Any disagreement, and the conditions for undoing the change, must be written down at that moment. The rule itself changes only after a trial period, once the results have been checked. If the undoing conditions are met, the change is reversed, and the full history stays readable. This document is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were ever built, the institution's staff, its decision-makers, and the people its rules affect would use it or be affected by it.

### Summary

This proposes a step-by-step process for changing an institution's own rules. A change would be proposed, checked, and chosen by a named person, with any disagreement and any conditions for undoing it written down. The rule would change only after the results were checked. A change that failed would be undone, and the old wording would never be edited in place.

### Source concept

The sixth body of Santa Barbara Legal Clinic's proprietary ChessmanOS source material: §5.1's **Constitution Entry** object (entryId, clauseId, version, changeReason, associatedResolutionId, changeDate) and §6's worked flows, in which a successful Resolution Path is "canonized" — written into the institution's constitution as a new clause version — and a failed one is rolled back under a rollback condition stored on the path itself, with dissent recorded at decision time. RFC-014 already defines clause supersession (a new versioned node with lineage, never an in-place edit) and RFC-023 defines the loop states including CANONIZED and ROLLED_BACK, but no RFC connects them into a lifecycle for the institution's own rules. This RFC does.

### Problem

The system's most consequential output is not a draft or a dashboard — it is a change to the rules the institution runs under. Today that change has no governed path of its own. RFC-001 records that a path was chosen; RFC-014 records that a clause node was superseded; nothing requires that the clause change *passed through* commitment, verification, and the gate before taking effect, nothing stores the dissent and rollback conditions where the change itself lives, and nothing distinguishes "the path executed" from "the rule actually changed." An implementer could wire path execution straight to clause supersession and the record would look identical to the governed version — until an auditor asks why rule 4.1 changed, who dissented, what the rollback condition was, and whether the promised effect was ever verified, and the chain cannot answer. The source's flows assume the disciplined version (canonization after Verify, rollback under a stored condition); this RFC makes that discipline the only version the record permits.

### Proposal

Adopt a **Constitution Amendment Lifecycle** for every clause or policy change, mapped onto RFC-023 loop states so an amendment *is* a loop with a clause diff attached:

1. **PROPOSED** (loop state PATH_PROPOSED). The amendment enters as a ResolutionPath (RFC-001) carrying the clause diff: clause id, current version, proposed text, change reason, predicted metric deltas (RFC-005). A diff with no path does not exist as a proposal.
2. **SHADOW_REVIEWED** (loop state SHADOW_REVIEWED). RFC-016 pre-execution shadow review completes, including the legality/consistency pass against the clauses the diff touches and the packet-binding check that the diff's evidence set is adequate (RFC-027 band composition included).
3. **COMMITTED** (loop state COMMITTED). A signed human Commit (RFC-012) selects the amendment. **Dissent and rollback conditions are stored on the ResolutionPath record itself** at this moment: who dissented and on what grounds, and the explicit conditions under which the amendment must be rolled back (metric thresholds, harm indicators, time bounds). A Commit for an amendment that records no rollback condition is incomplete and invalid.
4. **CANONIZED** (loop state CANONIZED). Reachable **only** from VERIFYING, after the amendment's window closes and the forecast-vs-realized comparison (RFC-005) passes the gate. Only now is a **Constitution Entry** written and the clause version superseded in the RFC-014 graph. Canonization is the single moment at which a rule changes.
5. **SUPERSEDED.** A later canonized entry for the same clause supersedes this one, per RFC-014 lineage: the new entry's `lineage_parent` names this entry, and this entry remains fully readable forever.
6. **ROLLED_BACK** (loop state ROLLED_BACK). If a stored rollback condition fires, or a human decision rolls the amendment back, the loop takes RFC-023's first-class rollback transition and the Constitution Entry is **marked rolled back by its own packet** — recording what was restored, what could not be restored, and which condition fired. The entry is never deleted and the clause history is never rewritten; the graph shows the clause as it actually lived, including the interval under the rolled-back version.

Hard rules:

- **No clause takes effect from a path that has not canonized.** Execution of a path (new scripts, new routing, new reminders) is a pilot of the change inside its window; the *rule* changes only at canonization. Systems that treat the underlying policy documents must read the effective clause version from Constitution Entries, not from path records.
- **Emergency changes follow the same lifecycle.** The only permitted variation is a shortened observation window before Verify, and only where governance policy — signed, versioned configuration in the manner of RFC-015/RFC-021 envelopes — pre-authorises the shorter window for that clause class. The shortening, the authorising policy version, and the reason are recorded on the path; an unrecorded shortening is a conformance failure (a failure to follow the rules in this document), and "emergency" asserted in prose changes nothing.
- **Every Constitution Entry is exportable in a Proof Pack (RFC-010)** together with its full lineage — proposal, shadow review, Commit with dissent and rollback conditions, verification comparison, canonization packet — so an external reviewer can replay *why the institution's rules changed*, not merely *that* they changed.
- **This lifecycle never authorises anything itself.** It sequences and records amendment; commitment remains a human act under RFC-012 and canonization remains the server-decides gate's decision on verified evidence.

### Data model / schema

```jsonc
// Constitution Entry — written exactly once, at canonization; afterwards only
// superseded-by links and a rolled-back marker may be appended, each by packet
{
  "entry_id": "CE_...",
  "tenant_id": "TEN_001",
  "clause_id": "CL_417",
  "version": 3,
  "prior_version": 2,
  "lineage_parent": "CE_...",           // RFC-014 supersession: entry for v2
  "text_hash": "sha256:...",            // hash of the clause text as canonized
  "change_reason": "string",
  "resolution_path_id": "RP_...",       // RFC-001 path that carried the diff
  "commit_ref": "PKT_...",              // RFC-012 signed human Commit
  "dissent": [                          // copied from the path record at Commit
    { "actor_ref": "ACTREF_...", "grounds": "string" }
  ],
  "rollback_conditions": [              // copied from the path record at Commit
    { "kind": "metric_threshold | harm_indicator | time_bound",
      "detail": "string" }
  ],
  "verification_ref": "PKT_...",        // RFC-005 forecast-vs-realized comparison
  "effective_from": "RFC3339",
  "effective_to": "RFC3339 | null",     // set by supersession or rollback packet
  "signers": ["ACTREF_..."],
  "witnesses": ["ACTREF_..."],
  "canonization_packet": "PKT_...",
  "rolled_back": null                   // or { "packet": "PKT_...",
                                        //   "condition_fired": "string",
                                        //   "restored": ["..."],
                                        //   "not_restored": ["..."] }
}
```

Invariants:

- At most one entry per clause is effective at any moment; the effective version is a pure function of the entry chain, recomputable by the offline verifiers.
- `dissent` and `rollback_conditions` on the entry are byte-identical to those on the ResolutionPath at Commit time; an entry whose copies differ from the path record is invalid.
- A rolled-back entry's `effective_to` and `rolled_back` marker are written by the rollback packet and by nothing else.

### Gate & Proof Spine integration

- Every lifecycle transition is an RFC-023 transition: a signed chain event citing its Proof Packet, anchored in the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show), with RFC 3161 CMS/X.509 timestamps on Commit, canonization, and rollback.
- The gate enforces the canonization precondition mechanically: a request to write a Constitution Entry is refused unless the loop's chain shows SHADOW_REVIEWED → COMMITTED (valid RFC-012 Commit, rollback conditions present) → VERIFYING → a passing RFC-005 comparison for the amendment's window.
- The offline JavaScript and Python verifiers replay a clause's entry chain and agree on the effective version at any historical moment, on whether each canonization was preceded by a valid Commit and verification, and on whether any rolled-back interval is correctly marked.
- Constitution Entry and amendment-transition types are added to the evidence v2 conformance suite.

### API sketch

```
GET    /api/v1/clauses/{clauseId}/entries        -> 200 [Constitution Entry]
                                                     (full lineage, oldest first)
GET    /api/v1/clauses/{clauseId}/effective      -> 200 Entry effective now
                                                     (+ entry effective at ?at=...)
POST   /api/v1/amendments                        -> 201 ResolutionPath carrying a
                                                     clause diff (PROPOSED)
POST   /api/v1/amendments/{pathId}/canonize      -> 201 Constitution Entry (gate
                                                     validates the full lifecycle;
                                                     refuses otherwise, with reasons)
POST   /api/v1/amendments/{pathId}/rollback      -> 201 Rollback packet (records
                                                     condition fired or human
                                                     decision; marks the entry)
```

### Security & threat considerations

- **Effect-before-canonization:** an operational system starts enforcing a proposed clause during its pilot window and never stops, making canonization a formality. Mitigation: consumers of policy must read effective versions from entries; a discrepancy between enforced behaviour and the effective entry is exactly what RFC-007 contradiction propagation and Verify exist to surface, and the pilot window's scope is bounded by the path record.
- **Retroactive dissent removal:** pressure to clean up the record after a controversial change. Mitigation: dissent is copied onto the entry at Commit and hash-bound (tied to a short code made from the contents, so any change shows) to the path record; the chain is append-only, so removal is detectable as a mismatch, not merely discouraged.
- **Rollback-condition vagueness:** conditions written so loosely ("if problems arise") that rollback never objectively fires. Mitigation: shadow review (RFC-016) checks rollback conditions for evaluability — a condition that names no metric, indicator, or bound fails review, in the same way an unmeasurable acceptance test fails RFC-009.
- **Emergency-window abuse:** routine changes routed through the shortened window. Mitigation: the shortening requires a pre-authorising signed policy for the clause class, is recorded per amendment, and is itself a metric the register (RFC-026) can report on; a scope whose amendments are mostly "emergencies" is visible in its own record.
- **History rewriting by re-canonization:** rolling back and quietly re-canonizing the same text to erase the failure. Mitigation: the re-canonization is a new path and a new entry with lineage through the rolled-back one; the failure remains in the chain and in the forecast-vs-realized record.

### Tests & conformance

- Evidence v2 vectors: an amendment completing the full lifecycle canonizes; canonization attempted without a valid Commit, without rollback conditions on the path, or without a passing RFC-005 comparison is refused on each ground separately.
- Lineage vectors: a three-version clause history (canonized, superseded, rolled back) replays to the correct effective version at sampled timestamps in both verifiers.
- Emergency vector: a shortened window under a citing, in-force authorising policy is accepted and recorded; the same shortening with no policy citation, or an expired one, is refused.
- Export test: a Proof Pack (RFC-010) for an entry contains the proposal, shadow review, Commit with dissent and rollback conditions, verification comparison, and canonization packet, and verifies offline end-to-end.

### Rollout

1. Constitution Entry schema and lifecycle transitions published; conformance vectors added.
2. Clause reads switched to entry-derived effective versions behind a feature flag for one pilot scope; discrepancies against any existing policy store are logged as defects in the store.
3. Gate canonization enforcement enabled; amendment-via-any-other-route becomes a conformance failure rather than a legacy path.

### Non-goals

- No automatic canonization: canonization is never triggered by a score, a timer, or a model. The gate acts on a recorded verification comparison and the lifecycle's preconditions — and the Commit that started the amendment was a human's.
- No token, mint, or market consequence attaches to canonization (RFC-002/RFC-008 non-goals are not reopened by giving the event a lifecycle).
- This RFC does not define the institution's substantive rules for which clauses *should* change; it governs how a change becomes a rule, not which changes are wise.
- Deleting or rewriting clause history is not a feature this lifecycle will grow; retention and legal-hold questions are deployment policy, answered outside the chain's semantics.

### Open questions

- Should a rolled-back amendment impose a cooling-off period before the same clause can be amended again, and if so, is that period governance policy or part of this lifecycle?
- Do multi-clause amendments (one path, several diffs) canonize atomically, or may some clauses canonize while others roll back — and what does the entry set look like in the partial case?
- Should the effective-version API be permitted to answer for future dates (scheduled effect), or is effect strictly a canonization-time fact?

### Implementation note (2026-12-02)

The record core of this lifecycle is implemented in `src/server/domain/constitution.ts`, with conformance tests in `tests/unit/constitution-lifecycle.test.ts`. What landed: the three records — ConstitutionalPatchProposal, HumanRatificationEvent, and ConstitutionVersion (this document's Constitution Entry) — with the lifecycle transitions enforced in order (proposed, shadow reviewed, committed with dissent and rollback conditions stored on the proposal, verification recorded, then ratified). A proposal is inert until ratified; ratification is refused separately on each missing precondition (no shadow review, no human Commit, no rollback conditions, no passing verification comparison, a rollback condition that names no measurable bound), and only an authorised human can ratify — an automated, stage, service, or advisory identity is refused, as is self-ratification by the proposer. The Human Ratification Event is recorded in the ledger's supervision-record section (the Human Ratification Record's home under RFC-039, which has no separate code surface in this tree), and the proposal's advisory origin — including the RFC-012 debate record, referenced by identifier only — is preserved onto the version unchanged: ratification records who ratified, separately from where the proposal came from, and does not convert advisory origin into authority. Versions form an append-only lineage: supersession and rollback are recorded on the entries, entries are never deleted, and the effective version at any moment recomputes from the chain, with a rolled-back version's predecessor restored. Emergency shortening is accepted only with a citing authorising policy reference, recorded on the proposal. For RFC-062's Rule Template Registry, `resolveRatifiedAmendment` resolves a ConstitutionVersion identifier to the citable ratified-amendment record (entry, clause, version, ratification event, proposal); a proposal identifier never resolves.

What has not landed, and remains as rollout work: persistence of these records in the PostgreSQL store and the HTTP routes sketched above; Proof Pack (RFC-010) export of an entry with its full lineage; offline-verifier replay of clause entry chains in the JavaScript and Python verifiers; and the evidence v2 conformance vectors. The standalone verifiers are untouched by this change because these records are not yet part of any evidence package the verifiers check.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
