# RFC-053 — Claim Burden of Support


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a letter about to go out with twelve statements in it. Eleven rest on solid documents. One — the most damaging one — rests on nothing at all: nobody can find where it came from. In most systems the letter looks uniform, and the weak statement rides out hidden among the strong ones. This document proposes that every statement in a case carries a stated burden: what kinds of support it needs before it may be released (a source document, a legal authority, a witness, a timestamp), how many, and what happens if the support is not there — a warning, or a block. The system tracks what support has actually been attached and shows each statement's standing: burden met, partly met, not met, or *overstated* — claiming more than its support carries. A person still decides what goes out; this only makes it impossible for an unsupported statement to look exactly like a supported one. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, drafters, reviewers, and approvers would use it.

### Summary

This proposes a stated burden for every claim in a case: the kinds of support it needs before release — source, authority, witness, timestamp — how many of each, and the consequence of falling short, a warning or a block. Attached support is tracked against the burden, and each claim shows its standing: met, partly met, not met, or overstated. Weak claims stop looking like strong ones.

### Source concept

The eleventh body of material — the **InfraR&D Cloud / Source Schema** canon — specifies a **ClaimBurden** (schema 7) beside its **Claim** (schema 6): for each claim, a list of required support (`source | authority | timestamp | witness | expert | agency_record`, each with a minimum count and a required flag), the support actually attached, a computed burden status (`not_met | partially_met | met | overstated`), and a release impact (`none | warn | block`). The canon's release gate policy (schema 28) already consumes it as a boolean (`requireClaimBurdenMet`); this RFC specifies the per-claim object the boolean summarises. Two boundaries are set in adoption. First, the burden is stated per claim *type and matter profile*, not improvised per claim by the drafter who benefits from a low one — the source leaves the burden's author unspecified, and this RFC assigns it to signed profile configuration. Second, the `overstated` status is adopted exactly as the source's quiet insight: a claim can fail not only by lacking support but by asserting more than its support says, and that is a different failure from absence, with a different remedy.

### Problem

The series evaluates evidence at the level of the packet and the release: RFC-002's Evidence Adequacy Ratio asks whether a packet's evidence is adequate overall, RFC-032's Binder tracks whether a working packet is complete, and RFC-052's anchors prove where extracted text came from. None of them asks the per-claim question a reviewer actually faces: *this* statement — what should it rest on, what does it rest on, and what follows from the gap? Adequacy averaged over a packet hides exactly the case that matters, the single unsupported assertion inside an otherwise thorough file. And the failure mode is asymmetric: drafters experience support-gathering as friction applied to the whole document, so the pressure is to waive it wholesale, rather than to see the one claim that needs a witness and the ten that need nothing more than the source already in the file. A per-claim burden makes the requirement proportionate, visible, and arguable — a reviewer can accept a stated risk on one claim (on the record, under RFC-039) instead of the file silently treating all claims alike.

### Proposal

Specify **Claim Burdens of Support**: a burden record for each claim, evaluated mechanically against attached support, consumed by the release gate as one input among its conditions.

- **Burden statement.** Each burden names: the claim; required support entries (support type, minimum count, required or advisory); and a release impact for an unmet required burden (`warn` or `block`). Burdens are instantiated from the matter's profile — a table, in signed configuration, from claim type and release type to required support — so two matters under the same profile state the same burdens for the same claim types. A burden may be strengthened for a specific claim by a reviewer; weakening one is a signed act with a stated reason, visible wherever the claim is shown.
- **Support attachment.** Support attaches by reference: sources and authorities by their anchors (RFC-052) and citation bundles (RFC-037), witnesses by attestation (RFC-034), timestamps by RFC 3161 tokens in the baseline chain. An attachment asserts "this is offered as support of the required kind"; whether it actually supports the claim remains a human judgement, sampled by supervision (RFC-039) — the burden machinery counts kinds and counts, it does not read for relevance.
- **Burden status.** Computed deterministically from the burden and its attachments: `met` (all required entries satisfied), `partially_met`, `not_met`, and `overstated` — the last set not by the computation but by a reviewer's recorded finding that the claim as worded exceeds what its attached support states (a narrower date, a stronger verb, a wider class). Overstated claims return to `partially_met` only by rewording the claim or by a superseding finding; they never age out.
- **Gate consumption.** RFC-002's gate reads burden statuses for the claims inside a release candidate: a `block`-impact claim not met (or overstated) fails the corresponding gate condition; a `warn`-impact gap is recorded in the evaluation and must be affirmatively accepted by the approver, whose acceptance lands in their RFC-039 supervision record as accepted uncertainty. The burden proposes consequences; the gate and the approver dispose.
- **The burden authorises nothing.** A met burden does not make a claim true, supported in substance, or releasable; it records that the stated kinds of support are attached. Release remains the gate's decision on all of its conditions, and truth remains nobody's mechanical output.

### Data model / schema

```jsonc
// ClaimBurden — one per claim, instantiated from profile configuration
{
  "type": "claim_burden",
  "burdenId": "burden_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "claimId": "claim_<uuid>",
  "profileRef": { "profileId": "profile_<uuid>", "version": 0 },
  "requiredSupport": [
    { "supportType": "source",     // source | authority | timestamp |
      "minimumCount": 1,           // witness | expert | agency_record
      "required": true }
  ],
  "releaseImpact": "block",        // none | warn | block (for unmet required)
  "attachedSupportIds": ["anchor_<uuid>", "attestation_<uuid>"],
  "burdenStatus": "partially_met", // not_met | partially_met | met |
                                   // overstated (reviewer finding only)
  "statusBasis": { "computedAt": "string",
                   "overstatedByApprovalId": null },
  "packetId": "packet_<uuid>"
}
```

Invariants:

- Burden status, except `overstated`, is a deterministic function of the burden and its attachments (RFC-015): two implementations compute the same status from the same records.
- `overstated` is set and cleared only by recorded human findings; no computation sets it, and no computation clears it.
- Weakening a burden (removing a required entry, lowering a count, dropping `block` to `warn`) is a signed configuration or review act with a reason; the prior burden remains in the record and evaluations cite the burden version they used.
- Attachments are references to records that exist in the chain; an attachment to a withdrawn or superseded support object counts as absent and says why.

### Gate & Proof Spine integration

- The gate (RFC-002) consumes burden statuses exactly as it consumes RFC-044 verdicts: as input objects under profile control, never as a second gate. The Evidence Adequacy Ratio remains the packet-level measure; burdens are the claim-level complement, and a release evaluation cites both without either absorbing the other.
- RFC-052 anchors are the normal way source support is attached, so burden evaluation inherits anchor verification: support whose anchor fails verification does not count until re-anchored.
- RFC-039 supervision records cite burden gaps an approver accepted under `warn`, making accepted evidential risk a first-class part of the supervision evidence rather than a conversation.
- Burden profiles are signed, versioned configuration under the same discipline as RFC-043's caps and RFC-041's weights — and, like them, registered under RFC-026: a profile's support table is a claim about what a claim type needs, eligible to be wrong, and revisable only on evidence.

### API sketch

```
POST   /api/v1/matters/{matterId}/claims/{claimId}/burden
                                                   -> 201 Burden instantiated
                                                      from the matter profile
GET    /api/v1/matters/{matterId}/burdens?status=… -> 200 Burdens with computed
                                                      statuses for the matter
POST   /api/v1/burdens/{burdenId}/attachments      -> 201 Support attached by
                                                      reference (anchor,
                                                      attestation, bundle)
POST   /api/v1/burdens/{burdenId}/findings         -> 201 Reviewer finding:
                                                      overstated set or cleared
                                                      (signed, with reason)
```

### Security & threat considerations

- **Support stuffing:** attaching many irrelevant objects to satisfy counts. Mitigation: the machinery counts kinds, and says so — relevance is sampled by supervision, and a pattern of stuffing is exactly what RFC-046's correction-cluster and overreach signals exist to surface at cohort level.
- **Profile capture:** a profile quietly written so burdens are trivial for the claims that matter. Mitigation: profiles are signed, versioned, and registered (RFC-026); a burden evaluation cites its profile version, so a release made under a weakened profile is permanently labelled with it.
- **Overstated-finding suppression:** pressure not to record overstatement. Mitigation: the finding is cheap to make and expensive to hide — clearing requires a superseding finding or a reworded claim, both on the record; the absence of any overstated findings across a high-volume profile is itself a signal RFC-046 can report.
- **Burden as truth theatre:** a wall of green "met" badges read as verification. Mitigation: surfaces must show what "met" means — the required kinds and counts — beside the status (RFC-026's claims discipline applied to presentation), and exports carry statuses only within RFC-010's redaction rules.

### Tests & conformance

- Status vectors: burdens with known attachment sets computing each of `not_met`, `partially_met`, `met`; an attachment to superseded support counting as absent.
- Overstated vectors: a reviewer finding setting `overstated`; attempted clearing by attachment alone (rejected); clearing by reworded claim (accepted, with the claim's supersession chain intact).
- Gate vectors: a `block`-impact unmet burden failing the gate condition while other conditions pass; a `warn`-impact gap passing only with a recorded approver acceptance, and failing without one.
- Determinism vectors: identical burden and attachment records yielding identical statuses across implementations (RFC-015), including identical treatment of withdrawn support.

### Rollout

1. Burdens computed and displayed in pilot scopes in observation mode: statuses visible, gate impact `none` everywhere, while profiles are calibrated against what reviewers judge the burdens should have been.
2. `warn` impacts enabled per profile; approver acceptances begin landing in supervision records.
3. `block` impacts enabled per claim type only where observation showed the burden table was right — a block that fires wrongly teaches drafters to route around the system, which is worse than the gap it was meant to close.

### Non-goals

- The burden machinery does not judge whether attached support actually supports the claim; that judgement is human, and pretending otherwise would convert a counting mechanism into a false proof.
- No aggregate "support score" for a matter, a drafter, or a profile is defined here; statuses are per claim, and any roll-up is RFC-030/RFC-046 territory under their non-attribution rules.
- Burdens do not replace RFC-002's packet-level adequacy evaluation; a packet can satisfy every claim burden and still fail adequacy, and the record keeps the two verdicts distinct.

### Open questions

- Who owns the burden profile table for a matter type — the institution, the profile's regulator, or the series by amendment — and how are conflicts between an institution's table and a regulator's expectations recorded?
- Should `expert` and `agency_record` support kinds require their own provenance objects (an expert's engagement record; an agency record's retrieval record) before they can count, or is the anchor discipline sufficient?
- What observation-period evidence should be required before a claim type's impact may move from `warn` to `block` — a fixed count of correctly-firing warnings, or a pre-registered evaluation under RFC-009?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
