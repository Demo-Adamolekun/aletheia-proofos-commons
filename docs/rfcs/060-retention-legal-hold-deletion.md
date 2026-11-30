# RFC-060 — Retention, Legal Hold & Deletion Governance

### Status

Proposal. Tier 1 — build next.

### In plain words

A clinic's case files do not live forever, and they should not. Some material must be kept for years; some should be deleted on schedule, because keeping people's sensitive records longer than needed is itself a risk. And sometimes a court order or an investigation means nothing may be deleted at all until it is lifted. Today the system has no record of any of this: nothing says how long a file is kept, who decided it could be deleted, or what is supposed to survive deletion.

This specification adds three records. A retention record for each case file states how long the raw material and the proof records are kept. A legal hold record freezes deletion for a file — while granting nobody any new power over it. And deletion itself happens only through a deletion decision that is a signed record, checking three things: no hold is active, the retention period has run out, and a named person authorised it. Deleting raw material never deletes the proof that it existed: what remains is enough to re-check (replay) the release history, with the missing content clearly labelled as removed on purpose, by decision — not lost.

What it does not do: it does not say how long anything should be kept. Those periods are the institution's own policy, set with its own lawyers; this specification governs how the decision is made, recorded, and proven — never what the period should be.

### Summary

How records end their life, governed like everything else in the system: a retention record for each case file stating how long raw material and proof records are kept, legal holds that freeze deletion while granting no release power, and a deletion decision that is itself a signed record. Deleting raw material never deletes the proof it existed — what remains still replays.

### Source concept

v12 Apex Integrated Architecture Canon (dump 13, doc B) §20 production trust posture table (LegalHoldRecord; DataDeletionDecisionRecord and the metadata tombstone); the InfraR&D / Aletheia Technical Constitution (dump 13, doc D), appendix CK (MatterRetentionPolicy, with retention statuses active / closed / legal_hold / scheduled_for_deletion / purged_metadata_only and replay metadata retained), appendix HY (LegalHoldRecord: scope, reason taxonomy, and the literal semantics blocksDeletion true / grantsReleaseAuthority false), appendix HZ (DataDeletionDecisionRecord: deletion is allowed only when no legal hold is active, retention is satisfied, and authorisation is recorded), and appendix IL (data minimisation policy); and the InfraR&D Cloud L7 material (dump 13, doc C), whose Vault retention document specifies LegalHold, RetentionPolicy, and RetentionEligibility types with the invariant "legal hold blocks retention deletion" and lists a legal hold registry among its implemented protections — while its own security document lists adding retention and legal hold policies as hardening still required. The objects are typed in the sources; what no source or earlier RFC provides is their governance, which is what this RFC specifies.

### Problem

The series governs records from creation (RFC-027) through release (RFC-002 / RFC-054), correction (RFC-035), and public listing (RFC-036) — and then stops. Nothing governs how long records live, what may be deleted, or who may decide.

Both failure modes are live. Over-retention: raw protected content kept forever because deleting it feels unsafe, multiplying the harm when storage is breached — the opposite failure of a privacy-respecting system. Unaccountable deletion: material deleted ad hoc, breaking replay (the re-checking of a release from its records: a finalized release whose sources have vanished can no longer be fully verified) or violating a legal hold nobody recorded. RFC-036 already names "a legal hold or restriction applies" as a listing-revocation trigger, and RFC-024's profile presupposes retention duties — but no RFC specifies the hold, the retention state, or the deletion decision those references point at. In a proof system, deletion is an institutional act with consequences for every proof that cites the deleted material. It must be governed like one.

### Proposal

Retention, holds, and deletion are specified as signed records, and deletion is specified as a decision before it is an act. None of these records authorises a release, an export, or a correction: Brain may improve; Proof Spine must authorize — and a hold, notably, does not even constrain the gate. It constrains deletion only.

1. **Retention record.** Each matter carries a retention record: a status from a closed set (`active`, `closed`, `legal_hold`, `scheduled_for_deletion`, `purged_metadata_only`), how long raw objects are retained, how long proof metadata is retained, whether the proof metadata needed to replay the release chain is retained, and the hash of the policy version the periods come from. Periods come from signed policy configuration per profile and institution; the record's author states them, never invents them.
2. **Legal holds.** A hold record names its scope (`tenant`, `matter`, or `object` — object scope names the object type and identifier), a reason from a closed set (`litigation`, `regulatory_inquiry`, `customer_request`, `security_incident`, `internal_investigation`), the named actor who placed it, and two fixed literal semantics: it blocks deletion, and it grants no release authority. A hold preserves; it does not conceal anything from authorised readers, and it does not block a release, an export, or a correction. Releasing a hold is its own signed record citing the placement; holds are never silently dropped. While any applicable hold is active, every deletion decision for in-scope material must come out blocked.
3. **Deletion decision.** Deletion of any governed object happens only through a recorded decision evaluating three predicates: no active legal hold covers the target; the retention period for the target's class has expired under the cited policy version; and a named human holding the deletion role authorised it. The decision — `delete_allowed` or `delete_blocked`, with reason codes such as `LEGAL_HOLD_ACTIVE` and `RETENTION_NOT_SATISFIED` — is computed deterministically from the records, never asserted by the requester, and a blocked decision is as much a record as an allowed one. Institution policy, recorded as signed configuration, may add predicates (for example, no open delivery dispute under RFC-059), which appear as further reason codes.
4. **What deletion means.** Deletion removes raw objects: source material, draft content, protected payloads. It never removes proof metadata — fingerprints (hashes), chain events, manifests, receipts, and the retention, hold, and deletion records themselves are outside deletion's reach by class. A deleted object is replaced in views by a tombstone stating the object class, its hash, the deletion decision that removed it, and the date. Replay after deletion verifies the release chain against the hashes and reports the content as absent by governed deletion — a state verifiers distinguish from corruption or unexplained loss, which they report differently and more seriously. The end state of a fully processed matter is `purged_metadata_only`: the raw material is gone, the proof remains checkable.
5. **Finalized artefacts are never targets.** RFC-035's immutability rule is untouched: finalized artefacts are proof metadata. Retention governs raw objects and non-final working material, and the storage layer beneath them.

### Data model / schema

```jsonc
// MatterRetentionRecord — one per matter, updated by signed successor records.
{
  "recordId": "uuid",
  "matterId": "uuid",
  "status": "active | closed | legal_hold | scheduled_for_deletion | purged_metadata_only",
  "retainRawObjectsUntil": "date",
  "retainProofMetadataUntil": "date",
  "replayMetadataRetained": true,     // must be true before raw deletion is permitted
  "policyVersionHash": "sha256",       // the signed policy the periods come from
  "recordedByRef": "string",
  "prevHash": "sha256",
  "hash": "sha256",
  "signature": "ed25519"
}
```

```jsonc
// LegalHoldRecord — preserves and blocks deletion; authorises nothing.
{
  "recordId": "uuid",
  "scope": "tenant | matter | object",
  "matterId": "uuid | null",
  "objectType": "string | null",       // required when scope is object
  "objectId": "string | null",         // required when scope is object
  "reason": "litigation | regulatory_inquiry | customer_request | security_incident | internal_investigation",
  "reasonHash": "sha256",              // detail held under the matter's access rules
  "placedByRef": "string",             // a named human
  "blocksDeletion": true,              // fixed literal
  "grantsReleaseAuthority": false,     // fixed literal
  "status": "active | released",
  "hash": "sha256",
  "signature": "ed25519"
}
// Hold release is a separate signed record citing the placement record's hash.
```

```jsonc
// DataDeletionDecisionRecord — the decision is the record; execution cites it.
{
  "recordId": "uuid",
  "targetObjectType": "string",
  "targetObjectHash": "sha256",
  "matterId": "uuid",
  "noLegalHold": "evaluated: no active hold covers the target",
  "retentionSatisfied": "evaluated against policyVersionHash and the retention record",
  "authorizationRecorded": "evaluated: a named human with the deletion role authorised",
  "policyVersionHash": "sha256",
  "decision": "delete_allowed | delete_blocked",   // derived from the three evaluations
  "reasonCodes": ["LEGAL_HOLD_ACTIVE | RETENTION_NOT_SATISFIED | ..."],
  "decidedByStageId": "string",
  "hash": "sha256",
  "signature": "ed25519"
}
```

Invariants:

- A `delete_allowed` decision coexisting with an applicable active hold is invalid by construction: both offline verifiers recompute the decision from the hold registry, the retention record, and the cited policy version, and a mismatch fails verification.
- Deletion may be executed only against a `delete_allowed` decision record; the execution cites the decision's hash, and the tombstone cites both.
- An object absent with no deletion decision record is reported by verifiers as unexplained absence — never as governed deletion.
- `replayMetadataRetained` false is not a permitted state for a matter with finalized artefacts; raw-object deletion for such a matter cannot be decided `delete_allowed`.
- A hold record claiming release authority, or any value other than the fixed literals, is malformed and rejected at schema validation.

### Gate & Proof Spine integration

- Hold placement, hold release, and deletion authorisation are human acts recorded through the application service. Advisory components may recommend — flagging a matter approaching its retention deadline, for example — as advisory records only; a recommendation places no hold and permits no deletion.
- The release gate is unchanged. Retention meets the rest of the system at recorded points: RFC-036 consumes the hold as its listing-revocation trigger (now with an object behind it); RFC-010 exports of a matter whose raw objects are purged label absent content as governed-deleted rather than missing; RFC-059's disputes are among the restrictions institution policy may add as a deletion predicate.
- Profile policies supply retention parameters through the same signed-configuration mechanism: RFC-024's clinical profile, for instance, sets its floors as policy, and the decision machinery evaluates them identically.
- All records are canonical-JSON, signed chain events, timestamped with RFC 3161 tokens where a deadline is evaluated, committed to the Merkle transparency log, and covered by evidence v2 conformance vectors. Both offline verifiers recompute deletion decisions and tombstone states from an export package without the server.

### API sketch

```text
POST /api/v1/matters/{matterId}/retention                 → 201 retention record recorded
GET  /api/v1/matters/{matterId}/retention                 → 200 retention state, holds, deletion history
POST /api/v1/legal-holds                                  → 201 hold placed
POST /api/v1/legal-holds/{holdId}/release                 → 201 hold released (cites the placement)
POST /api/v1/deletion-decisions                           → 201 decision computed and recorded (allowed or blocked)
POST /api/v1/deletion-decisions/{decisionId}/execute      → 200 deletion executed; tombstone reference returned
```

### Security & threat considerations

- **Deletion as evidence destruction.** The gravest threat: source material behind a disputed release quietly deleted. The defences are structural — deletion requires the recorded three-predicate decision, proof metadata is undeletable by class, every deletion leaves a decision and a tombstone, and verifiers treat absence without a decision as the alarming case, so silent destruction announces itself.
- **Hold abuse.** Holds placed to obstruct legitimate privacy deletion indefinitely, or released quietly to enable a deletion. Placement and release are both signed acts by identified roles with stated reasons; hold counts and ages are visible patterns under RFC-046; a hold's existence is visible to authorised readers — it preserves, it does not conceal.
- **Retention-clock manipulation.** Backdating a retention record to make material deletable early. Retention records are timestamped chain events; the decision cites the policy version and is recomputed against the chain, so a rewritten clock fails verification.
- **Deletion of the wrong scope.** Object-scope and matter-scope confusion could purge material another matter's proofs cite. Decisions name the target by hash, and shared-source interactions are an open question below rather than a silent behaviour.
- **Over-retention by default.** If no retention record exists for a matter, deletion is not permitted — fail-closed for deletion. That default protects evidence and can entrench over-retention if institutions never record policies; the rollout therefore records retention at matter closure, and the default itself is an open question.

### Tests & conformance

- Decision vectors: active hold over the target (blocked, `LEGAL_HOLD_ACTIVE`); retention unexpired (blocked, `RETENTION_NOT_SATISFIED`); all predicates satisfied (allowed); a forged allowed decision under an active hold (fails recomputation in both verifiers).
- Hold vectors: an object-scope hold blocks that object and not its siblings; hold release restores deletability subject to the other predicates; a hold record with non-literal authority fields (malformed, rejected).
- Deletion and tombstone vectors: after governed deletion, replay verifies the chain and reports content absent-by-deletion; an object missing with no decision record reports unexplained absence — a distinct verifier result.
- Class vectors: a deletion decision targeting a finalized artefact class is refused by class, not evaluated by predicates.
- Retention vectors: `purged_metadata_only` is reachable only through `scheduled_for_deletion` with an executed allowed decision; `replayMetadataRetained` false on a matter with finalized artefacts is rejected.

### Rollout

1. Retention and hold records in observe-only mode: recorded at matter closure and on hold events in pilot scopes; deletion decisions computed and recorded but not executed, so the institution learns its true hold and expiry distribution before anything is deleted.
2. Deletion execution enabled per profile for raw-object classes, with tombstones live in the console and in verifier output.
3. The RFC-036 hold-trigger interplay and RFC-010 export labelling enabled; deletion-decision recomputation on by default in both offline verifiers.

The order matters: records first, execution last. A deletion executed before the decision machinery is trusted would be exactly the failure this RFC exists to prevent.

### Non-goals

- No retention periods. How long anything is kept is institutional policy, set by the institution with its own counsel and recorded as signed configuration; this RFC governs how the decision is made and proven, never what the period should be.
- No deletion of proof metadata, ever. Chain events, hashes, manifests, receipts, and governance records are outside deletion's reach by class.
- No hold as a release tool. A hold cannot block, delay, or condition a release, an export, or a correction; it constrains deletion only.
- Not a backup or archival system. Retention governs records in the live system; backup and restore are operations concerns, whose one proof-specific interaction — a restore must reproduce the chain before anything may depend on it — is recorded as an amendment to RFC-018 with this round.

### Open questions

- Should placing a tenant-scope hold (the widest reach) require a second confirming role, in the manner of RFC-054's two-person patterns?
- When a matter closes with no retention record, should profile policy assign one automatically at closure, or is a recorded human choice required?
- For raw objects cited by other matters' proofs (shared sources), must those matters' owners be notified — or their consent recorded — before a deletion decision executes?

Status: Proposal — not implemented in v22.
