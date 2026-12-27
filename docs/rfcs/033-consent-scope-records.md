# RFC-033 — Consent Scope Records & Revocation


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a client agrees that a clinic may share her file with one named reviewer, for one stated purpose, until the end of the year. Today that agreement may live in a signed form in a drawer, while the software only knows that "consent" exists. This document proposes that consent be a proper record in the system: who agreed, what they agreed to, who may receive the material, what it may be used for, what it may never be used for, and when the agreement ends. The record can be narrowed, can expire, and can be withdrawn — and the moment it is withdrawn, sharing must stop and anything on public display because of it must come down. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, clients, caseworkers, and reviewers would rely on it.

### Summary

This proposes consent as a signed record with a defined scope: who agreed, who may receive material, for what purpose, which uses are forbidden, and when the agreement ends. Consent can be narrowed, expire, or be withdrawn. The release checks run against the record's exact terms, and withdrawal stops further sharing and triggers removal of anything displayed under it.

### Source concept

The eighth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Aletheia ProofOS Unified Schema Canon** — carries a **ConsentScope** schema (§VI): a consent record naming its scope description, authorised recipients, authorised purpose, restricted uses, effective and expiration dates, and a lifecycle of pending, valid, limited, expired, revoked. Consent is one leg of the canon's consent-and-redaction layer (its "Key Service" in the canon's internal naming), it appears in summarised form inside the finalized record, and consent revocation is the first-listed trigger in the canon's revocation rule (§CCV): when consent is revoked, external availability must be withdrawn within twenty-four hours. This RFC adopts the ConsentScope as a first-class record. It is distinct from RFC-002's consent quorum: that is *approvers* consenting to a release; this is the *subject's* consent — the client or data subject agreeing to a defined use of their material — which the gate must also honour and which no approver quorum can substitute for.

### Problem

The baseline gate checks that consent exists; the series so far treats consent as a condition, not as a record with terms. But real consent has terms, and the terms are where harm happens: material shared with a recipient the subject never named, used for a purpose adjacent to — but not inside — the one agreed, or still circulating after the subject withdrew. A boolean "consent: yes" cannot express any of that, cannot expire, and cannot be audited after the fact: when a subject asks "what did I agree to, and what was shared under it?", a system without consent records can only answer from memory and paperwork outside the proof system whose purpose is to make exactly such questions answerable. Per RFC-031's novelty test, the target is a **security and coherence improvement**: consent becomes a signed, scoped, revocable record that release decisions are evaluated against mechanically, and every disclosure can be traced to the exact terms in force when it happened.

### Proposal

Adopt **Consent Scope Records** as signed chain artefacts, evaluated by the gate on every release, export, and disclosure.

- **A consent record states its whole scope:** the subject (or their authorised representative), the matter, a plain description of what is consented to, the **authorised recipients** (named parties or named roles, not "partners" in general), the **authorised purpose**, the **restricted uses** that are excluded even within the purpose, and effective and expiration dates.
- **Lifecycle.** A record moves through `pending` (recorded, not yet effective), `valid`, `limited` (narrowed by a later signed amendment — a recipient removed, a purpose tightened), `expired` (its date passed), and `revoked` (withdrawn by the subject or representative). Every transition is a signed event; narrowing and revocation take effect from their chain position, and no transition edits a prior state — the record's history is the audit trail.
- **Gate evaluation.** A release, export, or RFC-025 disclosure naming a recipient and purpose is permitted only if a consent record exists that is `valid` (or `limited` covering the narrowed scope) at evaluation time, names that recipient, covers that purpose, and does not list the use among its restricted uses. The evaluation names the consent record and its version, so a later reviewer can re-run the exact decision.
- **Revocation propagates.** Revocation (and expiry) does three things by rule: it blocks all future releases under the record; it triggers withdrawal of any external availability listing (RFC-036) that rests on it, within the timeliness rule that RFC specifies; and it is surfaced in the matter's binder (RFC-032) as a blocking state for any in-flight preparation.
- **Consent authorises nothing by itself.** A valid consent record is a *necessary* condition for the disclosures it scopes, never a sufficient one: the server-decides gate, RFC-002's conditions, and human approval must still all pass. Consent permits the gate to consider a release; it does not instruct the gate to allow one.

### Data model / schema

```jsonc
// ConsentScopeRecord — signed chain artefact; state changes are new events
{
  "type": "consent_scope",
  "consentId": "consent_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "subjectRef": "string",                // subject or authorised representative,
                                         // recorded under the matter's privacy rules
  "scopeDescription": "string",          // plain-language statement of what is agreed
  "authorizedRecipients": ["string"],    // named parties or named roles
  "authorizedPurpose": "string",
  "restrictedUses": ["string"],          // excluded even inside the purpose
  "effectiveAt": "RFC3339",
  "expiresAt": "RFC3339 | null",
  "status": "valid",                     // pending | valid | limited | expired | revoked
  "version": 1,
  "supersedesConsentId": "consent_<uuid> | null",  // set on limitation amendments
  "history": [
    {
      "event": "granted",                // granted | limited | expired | revoked
      "at": "RFC3339",
      "by": "string",                    // actor recording the transition
      "reason": "string | null"          // required for limitation and revocation
    }
  ]
}
```

Invariants:

- A disclosure evaluation cites a `consentId` and `version`; an evaluation citing a version that was expired, revoked, or superseded at evaluation time is invalid, and both offline verifiers can detect it from the chain.
- Limitation only narrows: an amendment that widens recipients, purpose, or uses beyond the granted scope is not a limitation — it is a new grant, requiring a new record and a new act of consent.
- Revocation and expiry are never undone by editing: a subject who consents again creates a new record; the revoked record stays revoked in history.
- No consent record, no disclosure: artefact classes that carry subject material cannot be released, exported, or listed under any policy that lacks a covering consent record in force.

### Gate & Proof Spine integration

- Consent records are Ed25519-signed (signed using Ed25519, a digital signature method) chain events, committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); grant and revocation times can be anchored with RFC 3161 CMS/X.509 timestamps where the moment of withdrawal is disputed.
- The gate's release and export decisions (baseline gate, RFC-002) gain the consent-scope check as a named condition, recorded in the evaluation alongside the existing conditions — a refusal on consent grounds states which term failed (no record, recipient not named, purpose not covered, use restricted, expired, revoked).
- RFC-024's behavioural-health profile builds directly on this record: its consent machinery, currently described in profile terms, is this RFC's record under the profile's stricter defaults (highest classification, narrowest initial scope).
- RFC-036 availability listings cite the consent record they rest on; revocation of that record is a revocation trigger for the listing, so the public surface cannot outlive the consent that justified it.

### API sketch

```
POST   /api/v1/matters/{matterId}/consents              -> 201 ConsentScopeRecord (grant)
POST   /api/v1/consents/{consentId}/limit               -> 201 ConsentScopeRecord (narrowing
                                                              amendment; new version)
POST   /api/v1/consents/{consentId}/revoke              -> 200 ConsentScopeRecord (revoked;
                                                              propagation events emitted)
GET    /api/v1/consents/{consentId}                     -> 200 Record + full history
POST   /api/v1/consents/{consentId}/evaluate            -> 200 Evaluation for a named recipient
                                                              + purpose + use (verifier path)
```

### Security & threat considerations

- **Scope creep by interpretation:** a purpose written broadly ("for the case") read as covering any use. Mitigation: recipients and restricted uses are explicit lists evaluated mechanically; ambiguity resolves against disclosure, and the evaluation records the exact terms relied on.
- **Stale consent:** a release evaluated against a record revoked moments earlier in a part of the system the evaluator had not seen. Mitigation: evaluation is at gate time against chain state, as with RFC-032's binder; a revocation at an earlier chain position invalidates the evaluation.
- **Consent fabrication:** a record created without the subject's actual agreement. Mitigation: the grant event records who recorded it and under what authority, and under RFC-024-class profiles the grant requires the subject's or representative's own signed acknowledgement; a grant with no authority trail is a conformance failure.
- **Revocation without effect:** withdrawal recorded but copies already disclosed treated as unaffected. Mitigation: this RFC governs the system's own behaviour — future releases blocked, listings withdrawn, in-flight preparation blocked — and states plainly (Non-goals) that it cannot recall copies already outside; pretending otherwise would be a false claim.

### Tests & conformance

- Evidence v2 conformance vectors: a disclosure to a named recipient for the covered purpose under a valid record (permitted, evaluation cites record and version); the same disclosure after revocation (refused, consent condition named); a disclosure to an unnamed recipient (refused); a use listed under restricted uses (refused even though the purpose matches).
- Amendment tests: a limitation removing a recipient (later disclosures to that recipient refuse; earlier, in-force disclosures remain valid history); an amendment attempting to widen scope (rejected as a limitation; must be a new grant).
- Propagation tests: revocation emits the RFC-036 listing-withdrawal trigger and the RFC-032 binder blocking state; an evaluation citing a superseded version fails verification in both offline verifiers.

### Rollout

1. Consent records introduced for new matters in one scope (the Santa Barbara Legal Clinic's matters), with the gate check in observation mode: evaluations record what the consent check *would* have decided, alongside the existing decision, and divergences are reviewed.
2. Gate enforcement enabled: disclosures without a covering record refuse.
3. Existing matters migrated by recording consent from their existing signed agreements as chain records, marked as migrations with the paper record referenced; RFC-036 listings may not be created for a matter until its consent is on record.

### Non-goals

- This RFC does not define consent law: what makes consent legally valid in a jurisdiction is a legal question for the institution and its counsel. The record makes consent *checkable*; it does not make it *valid*.
- Revocation cannot recall material already disclosed outside the system. The RFC's propagation covers everything the system controls and says so, rather than claiming a recall it cannot perform.
- Consent records do not replace approver consent (RFC-002's quorum) or human approval: they are a separate, additional condition, and neither kind of consent can substitute for the other.

### Open questions

- How should subjects who cannot interact with the system directly (paper consent, representative consent) have grants recorded so the authority trail is as strong as a direct signature?
- Should expiry warn in advance — a binder-visible "consent expiring" state — and at what horizon, given RFC-006's flag machinery could carry it?
- Does a `limited` amendment need the subject's fresh acknowledgement in all cases, or only where the limitation follows a dispute?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
