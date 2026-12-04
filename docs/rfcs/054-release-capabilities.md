# RFC-054 — Release Capabilities: Single-Use Authority Credentials


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a senior lawyer is allowed to approve releases. That standing permission is broad: it lasts all year, covers every case, and if her login is ever misused, the permission is misused with it. This document proposes something narrower for the most consequential acts — releasing a packet, exporting it, finalising the record. Instead of relying only on who someone is, the system issues a one-time pass for a specific act on a specific case: it names what may be done, on which case, by whom, and when it expires; it works once; and it can be cancelled. Machine helpers and software agents can never be given one at all. The pass does not replace the careful checking that happens before a release — it is what the release machinery demands to see before it will act, so that authority is specific, brief, and on the record instead of general and permanent. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself — the pass is evidence that authority was granted; the release still happens only through the usual gate. If it were built, approvers, administrators, and auditors would use it.

### Summary

This proposes a one-time pass for each consequential act — releasing, exporting, finalising a case record. The pass names the act, the case, the person, and its expiry; it is used once, can be cancelled, and can never be issued to a machine helper or software agent. Authority becomes specific and brief instead of general and permanent, and every pass is on the record.

### Source concept

The eleventh body of material — the **InfraR&D Cloud / Source Schema** canon — specifies a **ReleaseCapability** (schema 30): an authority object for release-class actions (`authorize_release | export | issue_receipt | finalize_ledger`) with a lifecycle (`requested | granted | consumed | expired | revoked`), a granting actor, an expiry, and — the field this RFC adopts as its centre — `excludedActorTypes: ["model", "agent"]`, a structural statement that some actors may never hold one. The second source, the implementation dump, corroborates the boundary from the other side: its advisory-airlock audit fails the build if advisory code so much as names the capability type, which is the source's own recognition that the capability must be unreachable from the Brain side, not merely unused by it. Two adoption boundaries. First, the name: this is a capability in the computer-science sense — an unforgeable, scoped permission object — and has nothing to do with the token economies this series excludes (RFC-008); it is never transferable, never traded, and carries no value outside the single act it names. Second, the capability is issued *after* the release gate's evaluation, as the gate outcome's enforcement form — the source lists it among gate-adjacent objects without fixing the order, and this RFC fixes it: evaluation first, capability second, act third, so the capability can never become a way to skip the evaluation.

### Problem

The baseline and RFC-002's gate decide releases on conditions, and RFC-004 scopes what stage agents may do. But the authority to perform the release-class acts themselves is currently a standing property of a role: anyone authenticated in the right role, at any time, on any matter, can invoke the act, and the gate's conditions are the only check. Standing authority has three known weaknesses. It is broader than any single decision — a role that exists to release one matter a week also releases, potentially, every matter in the tenant. It is durable — it survives the context that justified it (the approver who has changed teams keeps the role until someone remembers). And it blurs the record: the chain shows who acted, but not under what specific grant — the difference between "she was generally allowed" and "she was given authority for this act on this matter on Tuesday" is the difference an auditor, or a court, actually cares about. The series already made consent (RFC-033) and witnessing (RFC-034) specific, per-matter records rather than ambient conditions; release authority is the remaining ambient condition, and it is the most consequential one.

### Proposal

Specify **Release Capabilities**: signed, single-use, expiring authority objects that the release machinery requires for release-class acts.

- **Scope.** A capability names exactly: one act (`authorize_release`, `export`, `issue_receipt`, `finalize_ledger`), one matter, one holder (a named person), the gate evaluation it follows (for release-class acts, the RFC-002 evaluation that passed, by reference), an issuance time, and an expiry. There is no wildcard: a capability for a different matter, act, or person is a different capability, and a request for one is a new record.
- **Lifecycle.** `requested → granted → consumed`, with `expired` and `revoked` as terminal alternatives. Consumption happens atomically with the act it authorises: the act and the consumption are one transaction (RFC-027's transaction discipline as amended in this round), so there is no state in which the act happened but the capability remains live, or the capability was consumed but the act did not occur. A second presentation of a consumed, expired, or revoked capability is refused and the refusal is recorded.
- **Granting.** A capability is granted by a person holding the corresponding granting authority under the matter's profile, or — for `authorize_release` — issued by the system as the enforcement form of a passed gate evaluation, under a profile that says so. Granting is a signed act; the grantor cannot be the holder for the most consequential acts where the profile requires separation (the profile states which; two-person rules from RFC-002's quorum discipline apply unchanged).
- **Structural exclusion.** Models and software agents cannot hold, be granted, request through delegation, or present a capability; the type system and the record schema make a non-person holder unrepresentable, following the source's `excludedActorTypes` and its airlock enforcement. A person also cannot delegate a capability: it names its holder, and presentation by anyone else is a refusal and a record.
- **The capability authorises nothing by itself.** It is the *form* authority takes, not a source of it: granting follows the institution's existing authority (roles, profiles, the gate), and a capability presented for an act whose other conditions have since failed — consent revoked (RFC-033), a superseding correction (RFC-035), a risk-mode change (RFC-056) — does not carry the act. The release machinery re-checks standing conditions at presentation; the capability answers "under what grant", never "whether, all things considered".

### Data model / schema

```jsonc
// ReleaseCapability — one act, one matter, one person, one use
{
  "type": "release_capability",
  "capabilityId": "capability_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "act": "authorize_release",      // authorize_release | export |
                                   // issue_receipt | finalize_ledger
  "holderActorId": "actor_<uuid>", // a person; models/agents unrepresentable
  "grantedByActorId": "actor_<uuid>",
  "gateEvaluationId": "evaluation_<uuid>", // the passed evaluation it
                                           // follows, where the act
                                           // requires one
  "status": "granted",             // requested | granted | consumed |
                                   // expired | revoked
  "issuedAt": "string",
  "expiresAt": "string",
  "consumedByRecordId": null,      // the act's record, set at consumption
  "packetId": "packet_<uuid>"
}
```

Invariants:

- A capability is consumed at most once; consumption and the authorised act commit or fail together.
- Expiry is mandatory and profile-bounded (a profile sets a maximum lifetime per act); a capability without an expiry is unrepresentable.
- Revocation is effective from its record time and is itself a signed record; acts already consumed are not retroactively invalidated — revocation governs the future, and the record shows both.
- The set of capabilities requested, granted, refused, expired unused, and revoked per matter is fully enumerable from the chain: authority that was sought but not exercised is part of the record, not an absence in it.

### Gate & Proof Spine integration

- The gate (RFC-002) remains the decider: its evaluation establishes that conditions hold; the capability is how a passed evaluation (or a profile's standing grant for non-gate acts like export) is carried to the machinery that performs the act. RFC-010's export profiles consume capabilities for export; RFC-032's Binder finalisation consumes `finalize_ledger`.
- RFC-004's stage scoping is the complement, not a rival: stage scoping bounds what advisory and service components may do at all; capabilities bound what a named person may do once, on one matter. Neither substitutes for the other.
- Refusals (expired, consumed, revoked, wrong holder) are first-class records feeding RFC-046's aggregate signals at cohort level — a pattern of expired-unused capabilities is process evidence about over-broad requesting, visible only in aggregate under that RFC's non-attribution rules.
- Presentation-time re-checks compose with RFC-056: a matter in heightened-scrutiny mode may require capabilities of a shorter maximum lifetime, or disallow certain acts outright, per its mode policy.

### API sketch

```
POST   /api/v1/matters/{matterId}/capabilities        -> 201 Capability
                                                          requested (or granted,
                                                          per profile)
POST   /api/v1/capabilities/{capabilityId}/grant      -> 200 Granted (signed
                                                          grantor act)
POST   /api/v1/capabilities/{capabilityId}/revoke     -> 200 Revoked (signed,
                                                          with reason)
POST   /api/v1/capabilities/{capabilityId}/present    -> 200 Consumed, bound to
                                                          the act's record —
                                                          or 403 with the refusal
                                                          recorded
GET    /api/v1/matters/{matterId}/capabilities        -> 200 Full lifecycle for
                                                          the matter, incl.
                                                          expired and refused
```

### Security & threat considerations

- **Capability theft:** a live capability presented by someone other than its holder. Mitigation: the holder is named and presentation requires the holder's authenticated session and signing key; the capability object itself is not a bearer secret — possessing its identifier grants nothing.
- **Grant flooding:** requesting capabilities broadly so that one is always live, recreating standing authority in practice. Mitigation: lifetimes are short and profile-bounded, requests are on the record, and aggregate patterns are visible under RFC-046; a profile may cap concurrent live capabilities per holder and matter.
- **Rubber-stamp granting:** grantors approving requests without evaluation. Mitigation: for gate-following acts the capability cites the passed evaluation, so the grant's basis is checkable; grantor behaviour is supervision evidence under RFC-039's discipline — about the grant act, as a record, under the series' non-scoring rules for persons.
- **Expiry pressure:** short lifetimes rushing holders into hasty acts. Mitigation: expiry is a refusal, not a penalty — requesting again is cheap and normal, and the record treats expired-unused as a neutral, expected outcome, so no one is incentivised to use a capability before its conditions are truly ready.

### Tests & conformance

- Lifecycle vectors: grant → present → consumed; second presentation refused and recorded; presentation after expiry refused; revocation between grant and presentation refused.
- Atomicity vectors: act failure leaving the capability unconsumed (and the failure recorded); no reachable state with the act committed and the capability live.
- Exclusion vectors: a grant naming a model or agent holder (unrepresentable at schema level); presentation by a non-holder refused.
- Scope vectors: a capability for matter A presented for matter B; an `export` capability presented for `finalize_ledger` — both refused, both recorded.
- Re-check vectors: consent revoked after grant causing presentation refusal despite a live capability.

### Rollout

1. Capabilities required for `finalize_ledger` in pilot scopes first — the least frequent, most consequential act — with lifetimes generous enough to learn the operational friction honestly.
2. Extended to `export` and `issue_receipt`, then to `authorize_release` as the gate's enforcement form, per profile, on the evidence of step 1's refusal and expiry patterns.
3. Standing role authority for these acts is retired per profile only after capabilities have carried the act without incident for a full pilot phase (RFC-019); until then both paths exist and the record shows which path each act took.

### Non-goals

- This is not a token in any economic sense: capabilities are non-transferable, non-tradable, carry no value, and exist only as records in the matter's chain. The series' exclusion of token mechanics (RFC-008) is untouched.
- Capabilities do not replace authentication, roles, or RFC-004 stage scoping; they narrow what those broader grants can do at the moment of a consequential act.
- No delegation, no capability chains, no standing capabilities: any design that lets authority flow from holder to holder, or persist, recreates the ambient authority this RFC exists to retire, and is non-conformant.

### Open questions

- What maximum lifetimes per act should the series recommend as defaults, and should lifetime be measured in wall-clock time, in matter events, or both?
- Should a capability request itself require a stated reason, retained with the record, or does the cited gate evaluation carry sufficient basis for gate-following acts?
- How do capabilities compose with RFC-022 federation, where the acting institution and the matter's home institution differ — whose grantor, whose profile, whose chain?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
