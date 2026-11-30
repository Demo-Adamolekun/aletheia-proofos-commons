# RFC-059 — Delivery, Custody & Dispute Records

### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

A legal clinic finalises a record packet and sends it to a funder. Three weeks later the funder says it never arrived — or that the file they opened is not the file the clinic approved. Today the clinic's proof chain ends at the moment of export: it can prove exactly what was released and that the release was authorised, but not who took the packet afterwards, whether the recipient received the same bytes, or what was decided when the recipient objected.

This specification adds records for the life of a packet after it leaves: a delivery record tied to the export receipt, a record of each hand-off in between, the recipient's acknowledgment, and a log of every access to the delivered copy. If the recipient disputes the delivery, the dispute and the human decision that resolves it are records as well — and if the same packet has to be sent again, that re-sending is recorded as another delivery of the same release, never as a second release.

What it does not do: it does not build the delivery channels themselves (email, portals, couriers stay the institution's existing tools), and an acknowledgment proves a signed claim of receipt tied to the packet's fingerprint — it does not prove the recipient read or understood the packet. Institutions are affected because "we sent it" and "we never got it" stop being arguments from memory: both sides' claims become checkable records.

### Summary

Records for what happens after a release leaves the system: a delivery record bound to the export receipt, each custody hand-off, the recipient's acknowledgment, and every access to the delivered copy. If a recipient disputes delivery or the payload's integrity, the dispute and its human resolution are records too — and sending the same payload again is delivery, never a second release.

### Source concept

v12 Apex Integrated Architecture Canon (dump 13, doc B) §19.3, which names the delivery dispute as a distinct proof object; and the InfraR&D / Aletheia Technical Constitution (dump 13, doc D), appendices JF (Authorized Delivery Receipt), JE (Chain-of-Custody Transfer Record), JN (Recipient Acknowledgment Record), JG (Secure Delivery Service), JI (Authorized Download Token), JJ (Download Access Log), and JO / JP / JQ (delivery dispute, dispute resolution, and redelivery records). The constitution's delivery state compiler (appendix JT) is the deterministic derivation of delivery state from these records and is counted once here, in the Data model invariants.

### Problem

The Proof Spine proves what was released and that the release verified. It does not prove the released payload (the exact bytes that were approved) reached its recipient intact, who held it in between, or what happened when the recipient said otherwise. Institutions resolve "we sent it / we never got it" from inboxes and memory — outside the proof system, precisely where the stakes are highest.

The series already presupposes the missing objects. RFC-036's availability listings carry a `disputed` state and name "a dispute is filed" as a revocation trigger, but no RFC specifies what a delivery dispute is, who may file one, or what resolves it. RFC-010 ends at the export receipt. And redelivery is an open confusion: staff re-send a packet and, in re-sending, sometimes send changed bytes under the original release — a new release in fact, with no gate decision behind it.

### Proposal

Delivery, custody, acknowledgment, access, dispute, resolution, and redelivery are specified as signed records in the matter's chain. A delivery record authorises nothing: it proves handoff claims about a release that already happened, and it is invalid unless it cites a finalized export receipt. Brain may improve; Proof Spine must authorize — and delivery records sit entirely on the evidence side of that line.

1. **Delivery record.** Created at handoff, it binds the RFC-010 export receipt hash, the payload hash, the delivery channel class, the intended recipient's identity reference, and the delivering stage identity. It is a chain event about a release, not a release artefact.
2. **Custody transfers.** Each change of custody (system → delivery service → recipient system) is a transfer record citing the previous transfer, or the delivery record for the first hop. The chain must be continuous; a gap is a visible custody state (`broken`), never a silent one.
3. **Recipient acknowledgment.** The recipient side records an acknowledgment binding the delivery hash and the payload hash as received. Absence of an acknowledgment is a state (`unacknowledged`), never presented as receipt. Where the recipient is outside the system and cannot produce records, an acknowledgment may be recorded by the delivering stage citing the external evidence (for example a signed receipt reference), with the evidence class stated on the record so a reader can weigh it.
4. **Access log.** Accesses to the delivered copy under the delivery's scope are log records bound to the delivery. The access credential the source calls a download token is specified here as what it is: a scoped, expiring, single-delivery access credential. It is not a transferable asset, carries no value, and creates no rights beyond the access it scopes.
5. **Delivery disputes.** A dispute record carries a type from a closed set — `recipient_denies_receipt`, `payload_integrity_disputed`, `recipient_identity_disputed`, `delivery_authorization_disputed`, `delivery_timing_disputed`, `access_denied_disputed`, `other` — and binds the delivery receipt hash, the custody chain hash where one exists, the hashes of the relevant access log entries, and a hash of the dispute summary. Protected content is never included; the record's content-inclusion flag is fixed false.
6. **Resolution.** A dispute is closed by a separate signed resolution record from a named human resolver, never by editing the delivery event. The resolution binds the dispute hash, the hashes of the evidence considered, and a rationale hash, and states a decision from a closed set (`delivery_confirmed`, `delivery_not_confirmed`, `payload_integrity_confirmed`, `payload_integrity_not_confirmed`, `recipient_identity_confirmed`, `recipient_identity_not_confirmed`, `requires_correction`, `requires_redelivery`, `inconclusive`). Two flags are derived from the decision, not asserted: correction is required when the decision is `requires_correction` or `payload_integrity_not_confirmed`; redelivery is required when the decision is `requires_redelivery` or `delivery_not_confirmed`.
7. **The redelivery invariant.** Redelivery of the same payload under the same export receipt is a delivery record only — never a new release. If the payload has changed, a new release chain through the gate is required, and the delivery path refuses to carry changed bytes under the original receipt. A resolution that requires correction routes to RFC-035's supersession; nothing in this RFC corrects a finalized artefact itself.
8. **Effect on listings.** Opening a dispute moves the record's RFC-036 listing to `disputed`; the resolution is the input RFC-036's rules consume when restoring, suspending, or revoking the listing. This RFC supplies the object behind the trigger RFC-036 already names.

### Data model / schema

```jsonc
// DeliveryRecord — chain event; invalid without a finalized export receipt.
{
  "recordId": "uuid",
  "matterId": "uuid",
  "exportReceiptHash": "sha256",       // RFC-010 receipt for the finalized release
  "payloadHash": "sha256",
  "channelClass": "portal | email | courier | in_person | other",
  "recipientIdentityRef": "string",    // scoped identifier, never protected content
  "deliveredByStageId": "string",
  "custodyState": "intact | broken | not_applicable",
  "acknowledgmentState": "acknowledged | unacknowledged | external_evidence",
  "prevHash": "sha256",
  "hash": "sha256",
  "signature": "ed25519"
}
```

```jsonc
// CustodyTransferRecord — one hop; cites the previous hop or the delivery.
{
  "recordId": "uuid",
  "deliveryRecordHash": "sha256",
  "priorCustodyHash": "sha256",        // previous transfer, or the delivery record
  "fromCustodianRef": "string",
  "toCustodianRef": "string",
  "transferredAt": "RFC 3161 timestamp token",
  "hash": "sha256",
  "signature": "ed25519"               // signed by the relinquishing custodian
}
```

```jsonc
// DeliveryDisputeRecord and DeliveryDisputeResolutionRecord.
{
  "recordId": "uuid",
  "deliveryRecordHash": "sha256",
  "custodyChainHash": "sha256 | null",
  "accessLogHashes": ["sha256"],       // sorted
  "disputeType": "recipient_denies_receipt | payload_integrity_disputed | recipient_identity_disputed | delivery_authorization_disputed | delivery_timing_disputed | access_denied_disputed | other",
  "disputeSummaryHash": "sha256",      // the summary itself is held under the matter's access rules
  "protectedContentIncluded": false,   // fixed literal
  "status": "opened | investigating | resolved | superseded | closed_no_action",
  "hash": "sha256",
  "signature": "ed25519"
}
// Resolution (separate record; appends, never overwrites):
{
  "recordId": "uuid",
  "disputeRecordHash": "sha256",
  "evidenceHashes": ["sha256"],
  "resolverRef": "string",             // a named human
  "decision": "delivery_confirmed | delivery_not_confirmed | payload_integrity_confirmed | payload_integrity_not_confirmed | recipient_identity_confirmed | recipient_identity_not_confirmed | requires_correction | requires_redelivery | inconclusive",
  "rationaleHash": "sha256",
  "correctionRequired": "derived: decision is requires_correction or payload_integrity_not_confirmed",
  "redeliveryRequired": "derived: decision is requires_redelivery or delivery_not_confirmed",
  "hash": "sha256",
  "signature": "ed25519"
}
```

```jsonc
// RedeliveryRequestRecord — delivery metadata only.
{
  "recordId": "uuid",
  "originalDeliveryRecordHash": "sha256",
  "exportReceiptHash": "sha256",       // must equal the original delivery's receipt
  "payloadHash": "sha256",             // must equal the original payload hash
  "payloadChanged": false,             // if true, this record type cannot be used
  "requiresNewReleaseChain": false,    // derived: true exactly when payloadChanged
  "requestedByRef": "string",
  "reasonHash": "sha256",
  "hash": "sha256",
  "signature": "ed25519"
}
```

Invariants:

- A delivery record whose export receipt does not resolve to a finalized RFC-010 receipt is invalid, in the application service and in both offline verifiers.
- Custody continuity is derivable from the records alone; any gap or any transfer signed by a non-custodian sets the delivery's custody state to `broken` wherever delivery state is shown.
- A redelivery record whose payload hash differs from the original delivery's, while claiming no new release chain is required, is rejected by schema and by both verifiers.
- Dispute and resolution records contain no protected content; a dispute record with content present fails schema validation.
- No view may present an `unacknowledged` delivery as received.

### Gate & Proof Spine integration

- Delivery is post-gate. The release gate (the server-side check that decides whether a release may happen, RFC-002 / RFC-054) never reads delivery records; delivery records cite gate artefacts as their precondition instead.
- Dispute outcomes reach the rest of the system only through existing mechanisms: corrections through RFC-035 supersession, changed payloads through a new release chain, listing changes through RFC-036's states.
- Delivery state is working state for the Binder (RFC-032). Listings under RFC-036 expose only the availability states RFC-036 defines; recipient identity references and access logs are never listing content.
- All records are canonical-JSON (one standard byte form, so a fingerprint means the same thing everywhere), signed, timestamped with RFC 3161 tokens (independent timestamp proofs) where timing is disputed-relevant, committed to the Merkle transparency log (the append-only public record), and covered by evidence v2 conformance vectors. Both offline verifiers check a delivery chain from an export: receipt binding, custody continuity, dispute / resolution linkage, and the redelivery invariant.

### API sketch

```text
POST /api/v1/matters/{matterId}/deliveries                          → 201 delivery record
POST /api/v1/deliveries/{deliveryId}/custody-transfers               → 201 transfer record
POST /api/v1/deliveries/{deliveryId}/acknowledgment                  → 201 acknowledgment recorded
POST /api/v1/deliveries/{deliveryId}/access-log                      → 201 access entry appended
GET  /api/v1/matters/{matterId}/deliveries                           → 200 delivery states for the matter
POST /api/v1/delivery-disputes                                       → 201 dispute opened; listing moves to disputed
POST /api/v1/delivery-disputes/{disputeId}/resolution                → 201 resolution appended
POST /api/v1/deliveries/{deliveryId}/redeliveries                    → 201 redelivery record (same payload only)
```

### Security & threat considerations

- **Impersonated acknowledgment.** An acknowledgment is only as strong as the identity behind it. Recipient-system acknowledgments must be signed by the recipient-side identity; external-evidence acknowledgments carry their evidence class on the record and are weaker by label, not by silence.
- **Redelivery substitution.** The serious attack — and the common accident — is changed bytes travelling under the original receipt. The payload-hash binding makes the substitution detectable by any verifier, and the delivery path refuses the changed-payload case outright.
- **Dispute flooding.** Disputes are cheap to file and expensive to resolve. Filing is an identified act by an authorised role or the recorded recipient; frivolous disputes still close by record, and dispute rates are an institutional learning signal under RFC-046, never a gate input.
- **Access-log privacy.** Logs record access events and hashes, not content. Delivery records inherit the matter's redaction profile for any external view, consistent with RFC-036's metadata-only discipline.
- **Custody forgery.** Transfers are signed by the relinquishing custodian's stage identity; a transfer signed by anyone else is invalid, and the break is surfaced as the custody state rather than hidden.

### Tests & conformance

- Delivery vectors: a delivery citing a non-finalized receipt (invalid in both verifiers); a complete delivery with acknowledgment (verifies end to end).
- Custody vectors: a continuous chain (verifies); a gap and a forged transfer (custody state `broken`, reported as such).
- Dispute vectors: a dispute record carrying protected content (schema rejects); a dispute opening moves the RFC-036 listing to `disputed`.
- Resolution vectors: `payload_integrity_not_confirmed` derives correction required; `delivery_not_confirmed` derives redelivery required; any attempt to modify the original delivery event (no such operation exists; rejected).
- Redelivery vectors: same-payload redelivery produces delivery records and no new release artefacts; changed-payload redelivery recorded as delivery is rejected in the application service and in both offline verifiers.

### Rollout

1. Records in observe-only mode for deliveries made through the console: delivery and access records kept, acknowledgment requested, its absence not yet surfaced as a state.
2. Acknowledgment and custody states surfaced in the Binder; dispute filing opened to recipient-side roles in pilot scopes.
3. The dispute-to-listing integration with RFC-036 enabled per profile, and the redelivery invariant enforced by the delivery service from the first pilot channel — retrofitting it under deliveries already made informally is the trap this ordering avoids.

### Non-goals

- No delivery channels. This RFC does not build email, portal, or transport integrations; it specifies the records any channel must produce.
- No claim beyond the record. An acknowledgment proves a signed claim of receipt bound to a payload fingerprint; whether the human at the other end read or understood the packet is outside the record, and no surface may overstate it.
- No new release path. Redelivery, dispute resolution, and correction never become ways to release changed content without the gate.
- The access credential is not an asset. It is scoped to one delivery, expires, and creates no transferable rights — it is not the token material the series excludes.

### Open questions

- For recipients outside the system (a clerk's inbox, a funder's portal), which evidence classes for acknowledgment are acceptable per profile, and how should they be labelled so a reader can weigh them?
- Should an unacknowledged delivery past a policy deadline open a dispute automatically, or raise a flag for a human decision?
- Do delivery access logs follow the matter's retention policy (RFC-060) even where the payload itself now lives outside the system?

Status: Proposal — not implemented in v22.
