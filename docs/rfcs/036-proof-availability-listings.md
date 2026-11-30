# RFC-036 — External Proof Availability Listings & Revocation


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a funder wants to check that a clinic's finished case record is genuine, without being handed the whole private file. This document proposes a public listing for each finished record: a small card saying the record exists, what state it is in, and a few safe facts about it — never the contents. The listing can be withdrawn: if consent is taken back, if a mistake is found in the record, or if a court order restricts it, the card comes down and the lookup says so, instead of quietly showing nothing. The words the lookup may use are fixed in advance, so it can say "the record's checks pass" but never "this is legally true" or "approved by a regulator." This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, funders, regulators, and auditors checking records from outside would use it.

### Summary

This proposes a small public listing for each finished record: proof that it exists, its current state, and a few safe facts — never its contents. Listings are withdrawn when consent is revoked, a record is corrected or disputed, or a legal restriction applies, and the lookup says it was withdrawn. The wording a lookup may use is fixed, so it can report checks but never claim legal truth.

### Source concept

The eighth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Aletheia ProofOS Unified Schema Canon** — specifies an external verifier surface in unusual detail (its "Patch Four" sections): a **Proof Availability Listing** per proof object, with availability states — available, revoked, expired, disputed, suspended (§CCIV) — a revocation rule naming its triggers and a twenty-four-hour timeliness expectation (§CCV), a metadata rule whose default exposure is `metadata_only`, with named role access, expiry, and public limitations carried on the listing (§CCVI), five verifier rules including "no listing, no metadata" and "revoked means revoked" (§§CCCXVII–CCCXXX area), a list of things the verifier must never say (§CCCXLIX), and acceptance criteria requiring that unavailable proofs leak nothing and that no private document, draft text, client name, prompt, or market figure ever appears (§CCCL). This RFC adopts that surface as the concrete lookup layer beneath RFC-025's verification-and-disclosure interface. The canon's token lookup is **not** adopted: listings concern proof records, and no token, price, or market object exists anywhere in the design.

### Problem

RFC-025 established that outsiders may verify packets they hold and receive aggregates under a Sharing Policy. It left open the prior question an outsider actually starts with: *does a proof of this exist, and is it still standing?* Without a listing layer, that question is answered by email, by screenshots, or by handing over the packet itself — each worse than the last. And when a proof stops standing — consent revoked, record corrected, dispute opened — there is no defined way for its public face to come down: silence is ambiguous between "never existed," "withdrawn," and "system error," and ambiguity at exactly the moment of withdrawal is where trust is lost. Per RFC-031's novelty test, the target is a **capability improvement with a security bound**: a minimal, revocable, language-disciplined public surface for proof existence — designed so that its most important property is how little it can say.

### Proposal

Adopt **Proof Availability Listings**: one listing per finalized record, exposed to authorised verifier roles through a lookup interface.

- **Listing content is minimal and fixed.** A listing carries only: the record's identifier and hash (a short code that changes if the contents change), its artefact class, its availability state, its redaction profile (`metadata_only` by default; `summary_only` or `approved_packet` only where a policy explicitly allows), the roles it is available to, its expiry if any, its **public limitations** (plain statements of what the record does not show), and safe counts — gate status, manifest status, receipt status, replay status, and witness count (RFC-034). Nothing else. No document content, no draft text, no names beyond what the listing's policy authorises, no prompts, no figures beyond the named statuses and counts.
- **Availability states.** `available` (metadata may be accessed by authorised roles), `revoked` (withdrawn — the listing says so, with the withdrawal time), `expired` (its window ended), `disputed` (the record is under challenge or review), `suspended` (temporarily disabled pending verification, incident review, or policy update). State changes are signed events; the listing's history is auditable like everything else in the chain.
- **Revocation triggers and timeliness.** A listing must be withdrawn — moved to `revoked`, or to `disputed`/`suspended` where the trigger is a challenge rather than a withdrawal — when any of these occurs: the consent it rests on is revoked or expires (RFC-033); a redaction problem is discovered in the underlying record; a dispute is filed; a manifest or replay mismatch becomes blocking; a legal hold or restriction applies; the record is superseded in a way that changes what the listing states (RFC-035); or the tenant disables external verification. The canon's expectation is withdrawal within twenty-four hours of the trigger; in this series that figure is adopted as a **service target recorded on the listing policy**, measured and reported, not asserted as met before it is measured.
- **"No listing, no metadata."** A lookup for a record with no listing returns the same safe not-found response as a lookup for a record that does not exist. Existence is disclosed only by listing, never by differential error behaviour.
- **Verifier language is fixed.** Lookup responses use a controlled vocabulary — *metadata available, gate status, manifest status, receipt status, replay status, witness count, redaction profile, public limitation, availability state, verification record*. They must never say or imply: verified legal truth, court admissible, regulator approved, guaranteed compliant, proof of innocence or liability, final legal conclusion, or any investment or value claim. This is RFC-026's claims discipline applied to a machine surface: the interface's wording is part of its conformance.
- **A listing authorises nothing.** It discloses existence and state. It grants no access to content, no reliance right, and no decision; verification of the record itself remains the offline verifiers' and RFC-018's verify-before-dependence flow.

### Data model / schema

```jsonc
// ProofAvailabilityListing — signed chain artefact, one per finalized record
{
  "type": "proof_availability_listing",
  "listingId": "listing_<uuid>",
  "tenantId": "tenant_<uuid>",
  "artefactRef": {
    "artefactId": "string",
    "artefactHash": "sha256:<hex>",
    "artefactClass": "string"            // finalized_record | export_receipt | ...
  },
  "consentRef": "string | null",         // RFC-033 record the listing rests on
  "availabilityState": "available",      // available | revoked | expired |
                                         // disputed | suspended
  "redactionProfile": "metadata_only",   // metadata_only | summary_only |
                                         // approved_packet | custom (policy-named)
  "availableToRoles": ["string"],
  "publicLimitations": ["string"],       // always shown, never empty by default
  "statusSummary": {
    "gateStatus": "string",
    "manifestStatus": "string",
    "receiptStatus": "string | null",
    "replayStatus": "string",
    "witnessCount": 0
  },
  "expiresAt": "RFC3339 | null",
  "revokedAt": "RFC3339 | null",
  "revocationReason": "string | null",   // trigger class, from a fixed list
  "policyRef": "string"                  // listing policy (roles, target times, profile)
}
```

Invariants:

- A listing in `available` state whose consent reference (RFC-033) is revoked or expired, or whose artefact has been superseded (RFC-035), is non-conformant on its face: conformance checks scan for exactly this, so a listing that outlives its basis is a detectable defect, not a matter of someone remembering to remove it.
- `publicLimitations` is mandatory and rendered in every response, including error and not-found-adjacent responses where a listing exists.
- The status summary is derived from the record's current head: after a supersession, the listing must be withdrawn or re-issued against the new head; it may never silently re-point.
- Lookup responses for unlisted, nonexistent, and unauthorised-role queries are indistinguishable in content and timing class.

### Gate & Proof Spine integration

- Listing creation is a release-class act: it passes the server-decides gate under a signed **listing policy** (which artefact classes may be listed, to which roles, at which redaction profile, resting on which consent), and RFC-002's conditions apply where the listing accompanies a release. Creating a listing is a disclosure decision by named humans, recorded as such.
- Listing state changes are Ed25519-signed (signed using Ed25519, a digital signature method) chain events committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show), so "when did this come down, and why" is answerable from the record — the property that distinguishes withdrawal from disappearance.
- The lookup itself is read-only and outside the gate: it decides nothing, and its responses are renderings of chain state under RFC-018's verify-before-dependence discipline.
- RFC-025's Sharing Policies govern aggregate disclosure; listings govern existence and state. A party needing content follows RFC-025 or holds the packet itself; the listing is never a side channel around either.

### API sketch

```
POST   /api/v1/listings                              -> 201 ProofAvailabilityListing
                                                           (gate-mediated, policy-bound)
POST   /api/v1/listings/{listingId}/state            -> 200 Listing with new state
                                                           (revoke | dispute | suspend |
                                                           reinstate — signed, reasoned)
GET    /api/v1/verify/lookup/{artefactId}            -> 200 Listing view in controlled
                                                           vocabulary, or the safe
                                                           not-found response
GET    /api/v1/listings/{listingId}                  -> 200 Listing + state history
                                                           (authorised roles)
```

### Security & threat considerations

- **Metadata leakage:** even safe-looking fields can identify a matter (timing, counts, class). Mitigation: the field set is fixed and minimal, the default profile is `metadata_only`, roles are named in policy, and the acceptance bar is the canon's: no private documents, draft text, client names, prompts, or internal traces in any response, tested as conformance, not intention.
- **Enumeration:** an outsider probing identifiers to map what exists. Mitigation: indistinguishable not-found responses, role-gated access, and rate behaviour set by the listing policy; existence is a disclosure, and it is budgeted like one.
- **Zombie listings:** a listing left `available` after its basis is gone. Mitigation: the invariant scan above, plus revocation triggers wired to the events themselves (consent revocation, supersession, blocking mismatch) rather than to a human remembering.
- **Language drift:** interface copy slowly upgrading "checks pass" into "verified true." Mitigation: the controlled vocabulary is part of the artefact — response templates are versioned configuration, and conformance tests scan live responses for prohibited claims, in the spirit of RFC-031's language discipline.

### Tests & conformance

- Evidence v2 conformance vectors, following the canon's acceptance criteria: an available listing returns hash, statuses, witness count, and limitations, and nothing else; a revoked listing returns the revoked state and time; an unlisted record and a nonexistent record return indistinguishable responses; a listing whose consent was revoked is withdrawn by the trigger path and fails conformance if still shown available.
- Language tests: every response template is scanned against the prohibited-claims list; a template containing one fails the build of the surface, not just review.
- Leakage tests: synthetic matters with distinctive names, draft text, and prompts are run through every lookup path; none of the distinctive strings may appear in any response.

### Rollout

1. Listings enabled behind a feature flag for one artefact class (finalized records of one pilot scope), `metadata_only` profile only, with the invariant scan running and reported.
2. Trigger wiring proven in operation — consent revocation and supersession exercised in drills — before `summary_only` profiles are considered for any class.
3. Lookup opened to named external roles under signed listing policies; revocation timeliness measured against the policy target and published in the pilot's RFC-010 export, as a measured figure or not at all.

### Non-goals

- No content access: a listing is not a download, a preview, or a key. Nothing in this RFC moves a single byte of any record to anyone.
- No token or market surface: the canon's token lookup is excluded, as tokens have been throughout this series (RFC-008); there is no price, yield, trading, or value field anywhere in the listing schema, and none may be added by profile.
- A listing is not an endorsement: `available` means the record exists and stands in the chain — not that its contents are true, lawful, or approved by anyone, and the controlled vocabulary exists to keep that distinction mechanical.

### Open questions

- Should `disputed` and `suspended` listings show their reason class publicly, or only the state — where is the line between transparency about withdrawal and prejudice to an unresolved challenge?
- Is twenty-four hours the right revocation target for all trigger classes, or should consent revocation be immediate-effect (state change at the revocation event, with the window applying only to cache and display layers)?
- Who may file the dispute that moves a listing to `disputed` — any authorised role, or only parties named in the listing policy?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
