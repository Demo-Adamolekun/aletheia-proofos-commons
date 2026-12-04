# RFC-085 — External Custody Bindings for Hash-Only Artifacts

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 10 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S10 (2026-12-04). Genuinely new: Aletheia currently assumes content inside its own store. This is the "proof layer over an existing repository" deployment shape.

### In plain words

Some evidence will never live in Aletheia's database — it sits in the institution's own document store. A custody binding lets the proof chain cover it anyway: the system records the artifact's hash, a hashed reference to where it lives, and who its custodian is, then re-checks on a schedule that the content at that reference still hashes to the bound value. The binding proves integrity — never availability, never permission.

### Summary

A hash-only artifact record naming an external location (by hash of the reference) and a custodian, with periodic re-verification. A hash mismatch degrades the matter's proof state (RFC-100) and blocks releases that depend on the artifact.

### Problem

- Institutions evaluating Aletheia will not migrate their document stores into it. Without custody bindings, externally held evidence is simply outside the proof chain — the chain's largest practical gap.
- References themselves can be sensitive (paths, URLs); shared records therefore carry hashes of references, not raw references.

### Proposal

- **Binding object** as sketched below, created when an external artifact is first bound to a matter.
- **Re-verification:** a scheduled or on-demand check re-reads the external content (through the tenant's own configured access), recomputes the hash, and records the outcome and time.
- **Degradation:** mismatch or unverifiability emits a Proof Degradation Signal (RFC-100) and blocks dependent releases until resolved.

### Data model / schema

```jsonc
{
  "bindingId": "binding_<uuid>",
  "matterId": "matter_<uuid>",
  "artifactLabel": "string",
  "contentHash": "sha256:<hex>",
  "externalRefHash": "sha256:<hex>",         // hash of the reference, never the raw path in shared records
  "custodianRef": "string",
  "lastVerifiedAt": "RFC3339 | null",
  "verificationStatus": "verified | mismatched | unverifiable | never_verified"
}
```

### Invariants and fail-closed behaviour

- The binding proves integrity only; no view may present it as proving availability or access rights.
- Unverifiable custody is treated as unverified, not as verified.
- A mismatch blocks releases that depend on the artifact.

### Verifier implications

Hash-only artifacts fit the existing package model (hashes already travel without content in metadata-only disclosure). Any package field change follows the both-verifiers rule: same commit, both suites, fixtures unchanged.

### Surface and programme slot

Core + Enterprise. Programme slot: **Batch 11 (aggregation/external cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic artifact lives in a local folder; its hash is bound and verified; the file is then altered, and re-verification flags the mismatch and blocks the dependent release.

### Risks and constraints

Custodian identity and reference privacy need care: hashes of references in shared records, raw references only in tenant-private configuration.
