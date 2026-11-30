# RFC-034 — Witness Attestations


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a reviewer later asks: "This record says the private details were removed before the file went out. Who actually saw that happen?" Today the system can show its own logs, but the checker and the checked are the same system. This document proposes witness statements as proper records: a named person, in a named role, signs a short statement tied to the exact record they witnessed — that they observed an action, reviewed a source, saw private details removed, or checked a figure. The statement cannot be edited afterwards, the witness cannot be the same person who approved the same release, and a later checker can count and verify the statements without seeing anything private. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, reviewers, auditors, and case staff would use it.

### Summary

This proposes witness statements as signed records: a named person in a named role attests, about one exact record, that they observed an action, reviewed a source, saw private details removed, or checked a figure. A witness cannot attest to their own approval. Statements are uneditable, countable by outside checkers, and carry weight only as evidence — never as permission.

### Source concept

The eighth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Aletheia ProofOS Unified Schema Canon** — defines a **WitnessAttestation** (§XI): a signed statement bound to a proof packet, naming the witness and their role, typed by what is attested — observed an action, reviewed a source, approved a release, verified a redaction, confirmed a metric, external validation — with a dedicated witness service (§XXXVII) and an attestation flow (§CCXXIII) behind it. Witnessing is already load-bearing elsewhere in the canon: ResolutionPaths name `requiredWitnesses` (§XVIII), witness counts are among the few facts the canon's external verifier is permitted to show (§CCCL), and witness signals feed its flag machinery. This series has the edges of witnessing without the record: RFC-014's graph has an `actor_witnessed_packet` edge with nothing behind it, and RFC-001's paths can require witnesses they cannot name as artefacts. This RFC adopts the attestation as the record those references point to. One canon type is **not** adopted: an attestation of "approved release" — in this series a witness attests to what they *observed*, and approval is a separate act recorded separately; merging the two in one record would blur exactly the line this RFC exists to draw.

### Problem

Several claims the system makes rest, today, on the system's own say-so. The chain proves a redaction receipt exists; it does not prove a person looked at the redacted output. A metric snapshot proves a figure was computed; it does not prove anyone checked it against its source. RFC-012's council records opinions about decisions, and RFC-002's quorum records approvals — but *observation* by an identified person, bound to the exact artefact observed, has no record type. The result is a gap a reviewer falls into precisely at the most sensitive points — redaction, figures, releases — where "the system recorded it" is weakest as assurance. Per RFC-031's novelty test, the target is a **capability improvement**: first-person observation becomes a signed, countable, verifiable artefact class, so assurance about sensitive steps no longer rests solely on the machine's own logs.

### Proposal

Adopt **Witness Attestations** as signed chain records with a deliberately narrow semantics: an attestation says *a named person observed a named thing*, and nothing more.

- **Typed statements.** Each attestation names its type from a fixed list: `observed_action` (the witness saw the action happen), `reviewed_source` (the witness compared a record against its source), `verified_redaction` (the witness inspected redacted output before release), `confirmed_metric` (the witness checked a figure against the records it was computed from), `external_validation` (an outside party's witness, recorded under RFC-025's interface rules). The statement text is short, factual, and written by the witness; templates may structure it, never pre-write its substance.
- **Bound to the exact artefact.** An attestation names the artefact it concerns by identifier and hash (a short code that changes if the contents change). An attestation about a packet does not transfer to a corrected or superseding packet (RFC-035): if the artefact changes, the witnessing must be redone or explicitly re-affirmed against the new hash.
- **Separation from approval.** The witness of an artefact may not be an approver of the same release that relies on it, and an attestation never counts toward RFC-002's consent quorum. Witnessing and approving are different acts by different people, recorded in different artefacts; a flow that lets one person do both for the same release is non-conformant.
- **Requirements can name witnesses.** Where a process needs observation — a ResolutionPath's `requiredWitnesses` (RFC-001), a profile's redaction check (RFC-017, RFC-024) — the requirement is satisfied only by attestation records that resolve, of the required type, bound to the current artefact hash, from witnesses other than the approver.
- **Attestations authorise nothing.** An attestation is evidence about an observation. It does not approve, release, verify in the machine sense, or substitute for any gate condition; a release with a hundred attestations and no gate pass is still not released.

### Data model / schema

```jsonc
// WitnessAttestation — signed chain event
{
  "type": "witness_attestation",
  "attestationId": "witness_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "artefactRef": {
    "artefactId": "string",              // packet, redaction receipt, snapshot, ...
    "artefactHash": "sha256:<hex>"      // the exact version witnessed
  },
  "witnessId": "actor_<uuid>",
  "witnessRole": "string",               // role held at witnessing time
  "attestationType": "observed_action",  // observed_action | reviewed_source |
                                         // verified_redaction | confirmed_metric |
                                         // external_validation
  "statement": "string",                 // the witness's own short factual statement
  "witnessedAt": "RFC3339",
  "signature": "string"                  // witness's Ed25519 signature over the record
}
```

Invariants:

- An attestation whose `artefactHash` differs from the artefact's current hash attests to a superseded version: verifiers report it as such, and requirements are not satisfied by it.
- The witness's identity and role are those recorded in the chain at `witnessedAt`; a later role change does not alter what the attestation says about the role then held.
- Attestations are append-only and uneditable. A witness who believes their statement was wrong records a *retraction attestation* referencing the original; both stand, and consumers must surface the retraction alongside the original.
- No attestation record contains the content it witnessed — only the reference and hash — so attestation sets can be counted and checked by parties with no right to see the underlying material (the property RFC-036's listings rely on).

### Gate & Proof Spine integration

- Attestations are Ed25519-signed (signed using Ed25519, a digital signature method) by the witness's own key — not by the server on the witness's behalf — and committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show). A server that could sign attestations itself would collapse the distinction this RFC exists to create.
- The gate treats attestations as *inputs to requirements*, never as decisions: where a flow requires witnessing, the gate checks that satisfying attestation records exist and resolve; the gate's decision remains its own, and the absence of a required attestation is a named failing condition, like any other.
- RFC-014's `actor_witnessed_packet` edge is emitted from attestation records, giving the graph's existing edge a real source.
- The offline JavaScript and Python verifiers check attestation signatures, hash bindings, and the separation rule (no witness of an artefact among the approvers of a release relying on it) from the chain alone.

### API sketch

```
POST   /api/v1/matters/{matterId}/attestations          -> 201 WitnessAttestation
                                                              (witness-signed)
POST   /api/v1/attestations/{attestationId}/retract     -> 201 WitnessAttestation
                                                              (retraction, same witness)
GET    /api/v1/artefacts/{artefactId}/attestations      -> 200 [WitnessAttestation] current +
                                                              superseded + retracted, labelled
POST   /api/v1/attestations/verify                      -> 200 Verification report for a set
                                                              (signatures, hash bindings,
                                                              separation) — verifier path
```

### Security & threat considerations

- **Attestation farming:** collecting statements from people who did not actually observe anything, to manufacture assurance. Mitigation: statements are personal, signed, and permanent — a false attestation is attributable evidence against its signer, which is the strongest deterrent a record system can provide; requirements also name *types* and roles, so a stack of generic statements does not satisfy a specific one.
- **Witness–approver collusion:** the same small group witnessing and approving each other's work in rotation. Mitigation: the separation rule is per-release and mechanically checked; patterns across releases are visible in the graph (RFC-014) for human review, though the RFC does not pretend software can judge collusion.
- **Coerced witnessing:** a witness pressed to sign. Mitigation: retraction exists and is itself protected record; an attestation retracted before a release is relied on cannot satisfy that release's requirement.
- **Hash confusion:** an attestation quietly re-pointed at a corrected artefact. Mitigation: the hash is inside the signed record; re-pointing invalidates the signature, and superseded-hash attestations are labelled, never silently upgraded.

### Tests & conformance

- Evidence v2 conformance vectors: an attestation bound to a packet's current hash satisfying a path's witness requirement; the same attestation after the packet is superseded (requirement no longer satisfied; attestation reported as superseded); an attestation from the release's approver (separation check fails in both verifiers).
- Retraction tests: a retracted attestation surfaces with its retraction in every consumer view; a requirement evaluated after retraction treats the attestation as absent.
- Signature tests: an attestation signed by a server key rather than the witness's (invalid); a statement altered after signing (signature fails).

### Rollout

1. Attestations introduced for one high-sensitivity step: `verified_redaction` witnessing on RFC-017 drafting releases, where the assurance gap is most concrete.
2. Witness requirements enabled on ResolutionPaths (RFC-001) for paths whose risk level names them.
3. `confirmed_metric` and `external_validation` types enabled as RFC-025/RFC-036 surfaces need them; witness counts become available to availability listings (RFC-036).

### Non-goals

- An attestation is not verification: the machine verifiers check artefacts; a witness attests that a *person observed*. Neither substitutes for the other, and interface language must not blur them (RFC-036's language rules apply).
- Witnessing creates no professional or legal status: it does not make a statement sworn testimony, a notarisation, or evidence in any external proceeding by virtue of being recorded here.
- No witness reputation score, ranking, or reliability metric is defined or permitted to be derived as a gate input: attestations are evidence about artefacts, not a scoring system for people.

### Open questions

- Which roles may witness which types — should `verified_redaction` require a role independent of the team that produced the redaction?
- Should high-stakes releases require witnesses from outside the producing team, or outside the institution (the `external_validation` type), and who decides the threshold?
- How long must a witness have been in role before their attestation counts — or is role-at-time recording sufficient?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
