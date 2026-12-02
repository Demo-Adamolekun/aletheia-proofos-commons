# RFC-072 — Advisor Output Grounding Check: Claims Bound to Sources, or Marked Missing


### Status

Proposal. Tier 2 — build under the 2026-12-02 build program, assessed and sequenced with RFC-067 and RFC-068 (it binds against the snapshot RFC-067 records). **Directed to build — 2026-12-02 (founder direction: nothing shelved). The implementation lands with this document; the record remains a Proposal in the registry, as the substrate never raises maturity (RFC-031).**

### Provenance

Sources: the uploaded SolomonAI Liaison Mirror Patch specification (§VII — a citation binder, a grounding verifier, and an uncertainty auditor; written against a code line that was never shipped; unverified lineage); the Ademola ProofOS ProSE + Parliamentary Cognitive Architecture (PCA) Integrated Architecture Canon (§8 — the belief state is an advisory uncertainty model, "never a fact substitute"; pasted 2026-12-01 and 2026-12-02; unverified lineage); and the corpus-mining abstraction analysis of 2026-12-02 (candidate B5), which verified the gap in the shipped advisor contract. **This RFC adopts the source's requirement and explicitly rejects its implementation**: the source's citation binder works by matching anchor phrases as substrings of the output text. That heuristic is not carried over, in any form — see Proposal and Non-goals. This RFC imports no code from any source document.

### In plain words

When the adviser writes "the deadline was extended in March," where did that come from? Today, nobody can tell from the record. The adviser's output is prose — a summary, a rationale, a list of risks — and a sentence grounded in a document the adviser was shown looks exactly like a sentence it produced from nothing. The project already refuses to tolerate this in drafts: RFC-017 binds a draft's claims to their sources, deterministically. Recommendations have no equivalent. This document proposes one: the adviser's output contract gains a list of its material claims, and each claim must either point to a specific source in the recorded set the adviser was shown — the retrieval snapshot of RFC-067 — or be honestly marked as unsupported. A deterministic check then verifies that every pointer actually resolves: the source exists, it was in the snapshot, the cited passage is where the pointer says it is. Claims that fail are not deleted and do not block anything; they are labelled **missing** on the reviewer's screen, so the human sees exactly which parts of the advice stand on a document and which stand on air. The check verifies binding, not truth — whether the cited document actually *proves* the claim remains the reviewer's judgement, as it should. A proposal on paper until built — directed to build on 2026-12-02.

### Summary

This proposes a grounding discipline for advisory output: the advisor contract carries its material claims as a list, each claim bound to a resolvable source reference inside the run's retrieval snapshot (RFC-067) or explicitly marked unsupported; a deterministic check verifies resolution and produces a grounding map — claim by claim, bound or missing — displayed to supervisors, gating nothing.

### Source concept

The Liaison Mirror Patch (§VII) places three components beside its planner: a citation binder that attaches citations to advisory claims, a grounding verifier that checks them, and an uncertainty auditor. The requirement underneath — advisory claims should carry their sources or admit they have none — is sound, is the advisor-side analogue of RFC-017's draft discipline, and matches the canon's §8 rule that an adviser's belief state is never a fact substitute. The shipped gap is verified: in the current code, "citation" appears in `src/` only in the RFC registry; the advisor output contract (a summary, a rationale, risks) has no claim or source binding at all; and RFC-064's trace records reasoning steps without verifying them against sources. The source's *mechanism*, however, is an anchor-phrase substring match — it treats a claim as grounded if the claim's text contains a phrase associated with a source. That is not binding; it is resemblance, and it fails in both directions (a true claim phrased differently reads as ungrounded; an invented claim quoting a phrase reads as grounded). The requirement is adopted; the mechanism is specified fresh below.

### Problem

- **Unsupported advice is indistinguishable from supported advice.** The failure mode RFC-017 exists to prevent in drafts — a confident citation to nothing — is currently unguarded in recommendations, which are the artefacts supervisors act on first.
- **Reviewers check claims by hand, from memory.** A supervisor who wants to verify a recommendation's key sentence must reconstruct what the adviser saw and hunt through it. Most will not, and the supervision record (RFC-039) then certifies a review that could not have happened in the depth it claims.
- **RFC-064 traces can be fluently ungrounded.** A trace step may cite a source in form while the recommendation's actual claims float free of every source. Trace conformance checks citations on steps; nothing checks the claims a reader will rely on.

### Proposal

Specify a **grounding check** over advisory output, in three parts:

- **Claims in the contract.** The advisor contract (including RFC-068's path sets, where produced) carries a claims list: each material claim — a statement of fact about the matter that the output relies on — is its own entry, with either `sourceRefs` (references into the run's RFC-067 snapshot, at RFC-052 anchor granularity where the source is extracted text) or the explicit marker `unsupported`. Opinions, recommendations, and predictions are not claims and are not forced into the list; the contract defines a material claim as a factual assertion about the matter's records, parties, dates, or governing rules. An output whose factual assertions appear in prose but not in the claims list is a contract violation, detectable in review and — for template advisors — by construction.
- **The check is resolution, not resemblance.** A deterministic pass verifies, for each claim: every reference resolves; the referenced source is inside the run's snapshot (a claim bound to a source the adviser was never shown is non-conformant, on the same rule as RFC-064's citations); and the anchor, where present, resolves to the recorded range. The check does **not** parse the claim's text looking for source-like phrases, does **not** score similarity, and does **not** judge whether the source proves the claim. Binding and resolution are mechanical; support is a judgement, and it stays with humans.
- **The grounding map.** The check's output is a map, stored with the recommendation: each claim labelled `bound` or `missing` (unsupported marker, unresolvable reference, or out-of-snapshot reference, with the failure named). The console displays the map with the recommendation — missing claims visibly missing, in place, not filtered out and not collapsed into a percentage. A recommendation with missing claims is still a recommendation; it is simply one whose weak points are labelled, which is the entire purpose.

### Data model / schema

```jsonc
// GroundingMap — produced by the deterministic check over an advisory
// output; stored with the recommendation; advisory-side only
{
  "type": "grounding_map",
  "mapId": "gmap_<uuid>",
  "recommendationRef": "record_<uuid>",
  "snapshotRef": "snapshot_<uuid>",  // RFC-067 — the set claims bind to
  "claims": [
    {
      "claimId": "claim_<uuid>",
      "statement": "string",         // the material claim as made
      "sourceRefs": ["anchor_<uuid>"],   // empty when unsupported
      "marker": "string | null",     // "unsupported" — the honest value
      "verdict": "bound",            // bound | missing
      "failure": "string | null"     // unresolvable_ref |
                                     // outside_snapshot | unsupported
    }
  ],
  "mapHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}
```

Invariants:

- A claim with neither a source reference nor the `unsupported` marker is a contract violation, reported as such — distinct from a `missing` verdict, which is an honest state.
- A claim whose text merely *contains* a phrase associated with a source, without a reference, is `unsupported` — resemblance is never upgraded to binding (this is a conformance rule, tested below, not a hope).
- The map contains no aggregate score: no percentage-grounded figure is computed or stored. Counts of claims are records; a groundedness grade is exactly the kind of number RFC-026 forbids deriving from them.

### Gate & Proof Spine integration

- The gate never reads grounding maps. A fully bound recommendation is still advice; a recommendation full of missing claims is still advice. Grounding is a labelling discipline for supervisors, not a release condition in either direction — a profile that wanted to require human acknowledgement of missing claims before acting on a recommendation would be adding a supervision rule under RFC-039, and would do so as a recorded policy, not through this check.
- Supervision records (RFC-039) may cite the map — "the reviewer noticed claim 3 was missing and proceeded because…" — which is where the map earns its keep: it gives the reviewer's judgement something specific to be *about*, including the judgement to proceed anyway, recorded with the gap visible.
- Advisor quality governance (RFC-050) may sample maps for binding accuracy — a claim bound to an anchor that does not support it is a finding against the advisor, filed under RFC-069 — because the check verifies resolution, not support, and sampling is how support gets audited without pretending a machine did it.

### API sketch

```
POST   /api/v1/matters/{matterId}/recommendations/{recId}/grounding
                                   -> 201 Grounding map produced (check
                                        runs with the recommendation)
GET    /api/v1/matters/{matterId}/recommendations/{recId}/grounding
                                   -> 200 Grounding map, claim by claim
```

### Security & threat considerations

- **Binding theatre:** claims bound to real anchors that do not support them, producing a fully "bound" map over invented advice. Mitigation: the map claims binding, not support, and says so on its face; RFC-050 sampling exists precisely to catch advisors whose bindings do not survive reading, and a pattern of false binding is a finding against the advisor, not a statistic.
- **Claim starvation:** an advisor avoiding the discipline by making no factual claims — all recommendation, no assertions. Mitigation: the contract requires the claims the output *relies on*; an output whose prose asserts facts absent from its claims list is a contract violation, and supervision training treats a suspiciously empty claims list the way it treats a suspiciously empty uncertainty record under RFC-064 — as a pattern to flag, not a pass.
- **The substring temptation, returning:** pressure during build to "also accept" phrase-matching as a fallback for advisors that cannot emit references. Mitigation: this RFC names that mechanism a non-goal with a conformance test against it (below). An advisor that cannot bind its claims produces `unsupported` markers — honest, visible, and improvable — rather than simulated binding.

### Tests & conformance

- Binding vectors: a claim bound to an anchor inside the snapshot (verdict `bound`); a claim bound to an anchor outside the snapshot (verdict `missing`, failure `outside_snapshot`); a claim with an unresolvable reference (`missing`, `unresolvable_ref`); a claim with the `unsupported` marker (`missing`, `unsupported` — an honest pass, not an error).
- Contract vectors: a factual assertion in prose with no claims-list entry (contract violation, reported distinctly from `missing`); a claim with neither reference nor marker (contract violation).
- **Anti-heuristic vector:** a claim whose text contains an anchor phrase verbatim but carries no reference (verdict must be `missing`/`unsupported` — if any build makes this `bound`, the build has reintroduced the rejected heuristic and fails conformance).
- Map vectors: a map whose hash recomputes; a map storing an aggregate groundedness percentage (non-conformant by construction — the field does not exist).

### Rollout

1. Claims list and check land with RFC-067's snapshot in one pilot scope; maps displayed in observation mode; supervisors report whether the labels change how they read advice.
2. RFC-068 path sets carry claims per path; RFC-064 traces and maps cross-cite.
3. RFC-050 sampling of binding accuracy begins, on step 1's evidence, with findings filed under RFC-069.

### Non-goals

- **The substring heuristic is rejected, by name.** Matching anchor phrases inside claim text is not binding, not a fallback, and not a stepping stone; it manufactures the appearance of grounding, which is worse than its admitted absence.
- No semantic truth verification: the check does not decide whether a source proves a claim, and no component of this design should be described as doing so.
- No groundedness scores, percentages, or advisor grades derived from maps (RFC-026). The map is claim-by-claim or it is nothing.
- Drafts are out of scope: RFC-017 already governs draft citation binding, more strongly. This RFC covers advisory output only and must not be used to dilute RFC-017's draft discipline into parity with the weaker advisory one.

### Open questions

- Who decomposes an advisor's prose into the claims list when the advisor is a model — the model itself, in the same run (self-report, governed as presented reasoning), or a deterministic extractor? Self-report is the workable answer and matches RFC-064's honesty rule, but the contract-violation detection for unlisted assertions is weaker under self-report; the question is recorded so rollout step 1 measures it rather than assuming it.
- Should a `missing` verdict on a claim the recommendation *depends on* be visually stronger than one on a peripheral claim? Dependency is itself a judgement; the map currently treats claims flatly, and any weighting must avoid becoming the forbidden aggregate score by the back door.

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — implementation lands with this document under the 2026-12-02 build program.
