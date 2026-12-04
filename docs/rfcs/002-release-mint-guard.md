# RFC-002 — Release Mint Guard


### Status

Proposal. Tier 1 — build next.

### In plain words

Suppose a clinic is ready to send out a file. One quick check passing does not prove the evidence inside is strong, that the file has passed again and again, or that enough people agreed to release it. This document proposes a guard that checks all three before any release or export is created and sealed. At least four fifths of the claims must be checked and confirmed. The file must pass 20 clean checks in a row, with no change in between. The required number of people must also agree, each tied to that exact file. If any test fails, the guard refuses and signs a record saying why. The guard creates no coin or tradable token. This is a proposal on paper, not something the software does today, and nothing in it can approve anything by itself. Staff who prepare, check, and agree to releases would use it if it were built.

### Summary

This puts a guard in front of every release or export. The file is created and sealed — signed, time-stamped, and added to a sealed public list — only when three things hold at once: at least 0.8 — at least four fifths of the claims checked and confirmed, 20 clean checks in a row, and the required number of people agreeing. If any one fails, the guard refuses and signs a record of why.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **Chronos–Kairos Attractor**: an action is permitted only when a statistical threshold and a full observation period and community consent coincide — no "mint" without statistical *and* social consent. The threshold metric is the source material's **EADR** (Evidence Adequacy / decision-readiness ratio), adopted here as the Evidence Adequacy Ratio.

### Problem

In the baseline, a release or export is produced when the gate's existing checks pass at a single moment. That says nothing about whether the underlying evidence is *adequate* (how many of the claims in a packet are actually verified, as opposed to merely present), whether the build has demonstrated *stability over repeated runs*, or whether a *quorum of humans* has consented to this specific release. A single green run can therefore carry more confidence than it has earned — the exact failure mode the discipline behind v22’s honest development-only status exists to prevent.

### Proposal

Add a Release Mint Guard in front of every release/export action. A release is "minted" — created as a signed, timestamped, Merkle-committed (added to a sealed list where later changes show) artefact — only when **all three** conditions hold at mint time:

1. **Evidence Adequacy Ratio (EADR) ≥ 0.8** for the release's evidence set: verified claims divided by total claims, where "verified" means verified by the server-side verification path at evaluation time, not asserted by a client.
2. **Full observation period:** a recorded run of **20 consecutive clean verification repeats** of the release candidate (the 20-repeat discipline already used in v22 validation), with no intervening change to the candidate's content hash (a short fingerprint of the exact contents).
3. **Human consent quorum (the required number of people agreeing):** signed consent events from at least the configured quorum of authorised human approvers, each consent bound to the candidate's content hash.

If any condition fails, the guard refuses, and the refusal — with the failing conditions itemised — is recorded as a signed chain event.

### Data model / schema

```jsonc
// ReleaseCandidate + MintEvaluation — canonical JSON, signed chain events
{
  "type": "release_candidate",
  "candidateId": "rc_<uuid>",
  "kind": "export",              // export | release
  "matterId": "matter_<uuid> | null",
  "contentHash": "sha256:<hex>", // hash of the exact artefact candidate
  "evidenceSetRef": "string",    // identifies the claim set EADR is computed over
  "createdBy": "actor_<uuid>",
  "createdAt": "RFC3339"
}

{
  "type": "mint_evaluation",
  "evaluationId": "me_<uuid>",
  "candidateId": "rc_<uuid>",
  "contentHash": "sha256:<hex>",
  "eadr": {
    "verifiedClaims": 0,
    "totalClaims": 0,
    "ratio": 0.0,
    "threshold": 0.8,
    "pass": false,
    "evaluatedAt": "RFC3339",
    "claimResultsRef": "string"  // per-claim results, committed to the Merkle log
  },
  "observation": {
    "requiredRepeats": 20,
    "cleanRepeats": 0,
    "candidateHashUnchanged": true,
    "runRefs": ["string"],       // one ref per repeat run
    "pass": false
  },
  "consent": {
    "quorum": 2,
    "consents": [
      { "actorId": "actor_<uuid>", "signedEventId": "ev_<uuid>", "contentHash": "sha256:<hex>", "at": "RFC3339" }
    ],
    "pass": false
  },
  "decision": "refused",         // minted | refused — set only by the gate
  "failingConditions": ["eadr", "observation", "consent"],
  "mintedArtefactRef": null,     // set when decision == "minted"
  "tsaTokenRef": "string | null"
}
```

Invariants:

- Any change to the artefact produces a new `contentHash`, which invalidates prior observation runs and prior consents for minting purposes.
- A consent event that does not name the candidate's exact `contentHash` does not count toward quorum.
- `decision` is written only by the gate, as a signed event; clients can request an evaluation but cannot set its outcome.

### Gate & Proof Spine integration

- The guard is a **precondition inside the existing server-decides gate**, not a parallel authority: the gate consults the latest `mint_evaluation` and mints only on `decision: "minted"` for the exact content hash being released.
- EADR is computed by the server's verification path over the same claim verification the offline verifiers perform; the per-claim results are committed to the RFC 9162 Merkle log so a third party can recompute the ratio from an export.
- Consent events are Ed25519-signed (signed using Ed25519, a digital signature method) chain events. The mint event itself is signed, timestamped with an RFC 3161 CMS/X.509 token, and Merkle-committed.
- Offline verifiers gain a mint check: an exported release artefact is accompanied by its `mint_evaluation`; both verifiers recompute EADR from the included per-claim results, check the observation run refs and hash continuity, and verify quorum signatures.

### API sketch

```
POST   /api/v1/release-candidates                       -> 201 ReleaseCandidate
GET    /api/v1/release-candidates/{id}                  -> 200 ReleaseCandidate + latest MintEvaluation
POST   /api/v1/release-candidates/{id}/consents         -> 201 signed consent event
POST   /api/v1/release-candidates/{id}/mint-evaluations -> 200 MintEvaluation (gate-computed)
POST   /api/v1/release-candidates/{id}/mint             -> 200 minted artefact ref | 409 with failingConditions
```

### Security & threat considerations

- **Hash-shopping:** an operator could iterate artefact variants until one passes EADR. Mitigation: every evaluation, pass or fail, is a signed event; the full evaluation history for a matter is exportable, so selective presentation is visible.
- **Consent coercion / rubber-stamping:** quorum members must be distinct actors with distinct keys; consents are timestamped and bound to the hash, and a consent recorded before the final EADR evaluation is still valid only for that identical hash. Organisational coercion is out of scope for the software and is noted as such.
- **Observation gaming:** repeats must be runs of the project's verification suite against the unchanged candidate hash, recorded with run refs; a repeat recorded against a different hash resets the count to zero.
- **Threshold rigidity:** 0.8 is a floor, not a target to optimise against; claims must be enumerated in the evidence set *before* evaluation, and adding claims after a failed evaluation creates a new evidence set version, visible in the log.

### Tests & conformance

- Evidence v2 conformance vectors (standard test cases that check the rules are followed): mint at EADR exactly 0.8 with quorum and 20 clean repeats (must mint); EADR 0.79 (must refuse); 19 clean repeats (must refuse); consent for a previous hash (must not count); artefact modified after mint evaluation (mint must refuse on hash mismatch).
- Adversarial tests: forged consent signature; duplicate consent from one actor counted twice (must count once); observation run ref pointing at a run for a different hash (must reset/invalidate); direct artefact creation bypassing the guard (no valid mint event → verifiers reject the artefact as unminted).
- Property test: for randomised claim sets, server-computed EADR equals verifier-recomputed EADR.

### Rollout

1. Guard implemented in observe-only mode: evaluations computed and logged, minting not yet blocked; compare guard decisions with actual releases for one validation cycle.
2. Enforcement enabled for exports; refusals reviewed.
3. Enforcement enabled for releases; observe-only mode removed.

### Non-goals

- No token, coin, or tradable instrument of any kind is created. "Mint" here means only *creating a release artefact under guard*; see RFC-008 for the explicit exclusion of token economics from the core.
- No change to what counts as a "verified claim" — that definition stays with the existing verification path.
- No automatic minting: human consent is a hard requirement, by design.

### Open questions

- Should the EADR threshold or quorum size vary by artefact kind (export vs. release), and if so, who sets them and how are changes logged?
- Do observation repeats need to span a minimum wall-clock period as well as a count?
- Should a refused mint evaluation be visible to pilot partner reviewers, or only to operators?

---

### Naming note (2026-12-02)

The "Chronos–Kairos Attractor" language in this document's Source concept section is provenance only: the mechanism it named — a state that changes what the system may do when measured trouble and human consent coincide — is now carried as the **Matter Risk Mode** entry conditions specified in RFC-056 (Matter Risk Mode: Heightened-Scrutiny State & Stabilisation), where entry rests on recorded signals and a recorded human or policy act, and exit rests on a human stabilisation judgement. The Chronos and Kairos names are not adopted anywhere in the product, the code, or public copy; they survive in this document only as this provenance note and in the Source concept section it refers to. This document is not otherwise edited by this note.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
