# RFC-071 — Selective Disclosure for Evidence Packages: Revealing One Entry, Proving the Rest


### Status

Proposal. Tier 2 — build under the 2026-12-02 build program; cryptographic care and the both-verifiers rule apply (see Proposal). **Directed to build — 2026-12-02 (founder direction: nothing shelved). The implementation lands with this document; the record remains a Proposal in the registry, as the substrate never raises maturity (RFC-031).**

### Provenance

Sources: the uploaded V3.2 cryptography continuation material (a partial-reveal disclosure module over Merkle commitments; uploaded 2026-12-02 as part of a chat-transcript export, not a specification; unverified lineage); the Ademola ProofOS ProSE + Parliamentary Cognitive Architecture (PCA) Integrated Architecture Canon (§22, replay and public verification without content exposure; pasted 2026-12-01 and 2026-12-02; unverified lineage); and the corpus-mining abstraction analysis of 2026-12-02 (candidate A9), which verified what already exists in the shipped code. This Request for Comments (RFC) specifies a protocol over primitives the product already ships. It imports no cryptography, code, or claim from any source document.

### In plain words

An evidence package today is all-or-nothing. To prove one record to a regulator, a court, or a partner, the holder hands over the whole package — every record in it, including the ones that are nobody else's business — or proves nothing at all. The cryptography to do better is already in the product: each package commits to its records individually, with the commitments sealed into a signed checkpoint, and redacted items are already represented by salted commitments (a commitment is a fingerprint made with a secret random ingredient — a "salt" — so the fingerprint proves the item exists without letting anyone guess its contents from the fingerprint alone). What is missing is the reveal: a way for the holder to show one entry, prove cryptographically that it belongs to that exact sealed package, and show nothing about the other entries beyond what the package already shows. This document specifies that reveal protocol, for both verifiers at once, under the verification profiles that govern what counts as acceptable evidence. A reveal is something the holder chooses to do; it releases nothing and changes no status. A proposal on paper until built — directed to build on 2026-12-02.

### Summary

This proposes a selective-disclosure reveal protocol for evidence packages: the holder reveals a single entry with a Merkle inclusion proof tying it to the package's signed manifest and checkpoint, while unrevealed entries remain salted commitments — giving verifiers entry-level proof at entry-level exposure, built entirely on the commitment and inclusion-proof primitives already shipped in the export code.

### Source concept

The uploaded cryptography material implements partial reveal over a Merkle tree: disclose one leaf, prove membership, keep the rest committed. Canon §22 states the governing need from the verification side: public and third-party verification must expose status and allowlisted metadata without exposing source bodies or confidential matter facts. The mining analysis verified the shipped position precisely: the export code (version 2) already carries per-record Merkle inclusion proofs to a signed checkpoint in the C2SP format (the Certificate Transparency-style checkpoint format the product uses), and salted commitments for redacted items; both verifiers already enforce allowlisted verification profiles (RFC-042). What does not exist is a verifier-facing selective-reveal protocol built on those commitments. This RFC is that protocol — and only that protocol.

### Problem

- **Disclosure granularity is the whole package.** Real requests are entry-sized: a regulator asking for the one consent record, a partner verifying the one receipt. Answering them with a full package over-discloses by design, and answering them with a screenshot or an extract under-discloses proof — the recipient gets content with no cryptographic tie to the sealed package.
- **Redacted commitments are currently dead ends.** A redacted item's salted commitment proves it exists in the package, but there is no governed way for the holder to later reveal *that item alone* to a specific verifier — for example when consent is later granted — without reissuing material.
- **Ad hoc reveals would diverge.** Without a specified protocol, any reveal mechanism invented per-deployment will differ across holders and verifiers, and a reveal one verifier accepts another cannot check. Disclosure is exactly the kind of thing that must be boring and identical everywhere.

### Proposal

Specify a **Reveal** artefact and its verification, implemented in both offline verifiers in the same change (the standing both-verifiers rule), under verification-profile governance:

- **What a reveal contains.** The package reference and the manifest hash; the checkpoint the manifest is sealed in; the single entry being revealed (its reference and its content, or its content hash where the verifier already holds the content); the entry's Merkle inclusion proof from its leaf to the manifest root; and, for a redacted item, the salt for *that item only*. Nothing else: no other entries, no other salts, no additional metadata beyond what the package's public surface already exposes.
- **What the verifier checks.** The inclusion proof recomputes to the manifest root; the manifest hash matches the manifest sealed in the cited checkpoint; the checkpoint signature verifies under the profile's trust rules; for a redacted item, the revealed content plus its salt recomputes the salted commitment recorded in the package. Any failure is a failed reveal, reported as such — there is no partial credit.
- **What a reveal is not.** A reveal is a disclosure act by the holder, directed to a verifier. It is not a release: the release gate is not involved, no record's status changes, and a verified reveal does not upgrade the package's verification status or the revealed entry's standing — it proves membership and content, nothing more. An entry that was blocked, superseded, or contradicted inside the matter remains exactly that; the reveal proves it was *in the package*, not that it was *right*.
- **Profile governance.** Whether a reveal is acceptable evidence for a given purpose is a verification-profile question (RFC-042): profiles state which entry classes may be accepted by reveal and what a reveal may be relied on for. The protocol makes reveals checkable; profiles make them meaningful.
- **Holder-side generation.** The holder generates a reveal from the package and the salts they hold. Salt custody is the holder's existing key-management problem, unchanged: a holder who has lost an item's salt cannot reveal that item, and the protocol says so plainly rather than offering a recovery path that would weaken the commitment.

### Data model / schema

```jsonc
// Reveal — holder-generated, verifier-checked; not a release artefact
{
  "type": "selective_reveal",
  "packageRef": "package_<uuid>",
  "manifestHash": "sha256:<hex>",
  "checkpointRef": "string",         // signed checkpoint sealing the
                                     // manifest (C2SP format)
  "entry": {
    "entryRef": "record_<uuid>",
    "content": "bytes | object",     // or contentHash where the verifier
    "contentHash": "sha256:<hex>",   // already holds the content
    "salt": "string | null"          // only for a salted (redacted) entry;
  },                                 // only ever this entry's salt
  "inclusionProof": {
    "leafHash": "sha256:<hex>",
    "path": ["sha256:<hex>"],        // Merkle path to the manifest root
    "rootHash": "sha256:<hex>"
  },
  "revealedBy": "string",            // holder identity as recorded in the
                                     // package's own provenance
  "createdAt": "RFC3339"
}
```

Invariants:

- The inclusion path recomputes from the entry's leaf to the manifest root named in the reveal; a path to any other root is a failed reveal.
- A reveal carries at most one entry's salt; a reveal artefact containing salts for unrevealed entries is malformed on its face.
- Verification of a reveal writes nothing to any ledger and changes no record's state; verifiers remain read-only.

### Gate & Proof Spine integration

- None, deliberately. The release chain (gate, manifest, receipt, ledger) is untouched: reveals operate on packages that already exist, after release, at the holder's initiative. No gate reads reveals; no reveal satisfies any release condition.
- The public verifier is unchanged: it continues to expose allowlisted metadata and status only (canon §22). Reveals are holder-to-verifier and directed — they are not a public surface, and building them must not widen what the public verifier shows.

### API sketch

```
aletheia reveal --package <packageRef> --entry <entryRef>
                [--salt-file <path>] --out <revealFile>
                                   (holder side; local operation on the
                                    holder's package and salts)

# Verifier side (both verifiers, same change):
aletheia-verify reveal <revealFile> --profile <profileName>
                                   -> verdict: verified | failed, with the
                                      failed check named
```

### Security & threat considerations

- **Metadata leakage through reveals.** Even a perfect reveal shows that an entry exists, its position, and the package's shape. Mitigation: that shape is already what the package itself commits to publicly; the reveal adds the entry's content and nothing else. A holder deciding whether to reveal is making a disclosure decision with that understanding, stated in the tooling's output before generation.
- **Salt handling.** A salt revealed for one entry must never be reusable against others — guaranteed by construction (per-item salts, already shipped) and by the malformed-on-its-face rule for multi-salt reveals. The generation tool must never emit a salt the operator did not explicitly scope to the named entry.
- **Reveal forgery and replay.** A reveal copied and re-presented to a different verifier out of context. Mitigation: a reveal proves membership in a sealed package — a fact that does not change with the audience — so replay is not forgery; what a reveal may be *relied on for* is the profile's business (above), and profiles may require reveals to be generated for a stated purpose and window, recorded in the artefact, without pretending the cryptography enforces the purpose.
- **Verifier divergence.** The two verifiers disagreeing on a reveal would be worse than no protocol. Mitigation: the both-verifiers-same-change rule, shared conformance vectors (below), and divergence treated as a finding under RFC-003 and filed under RFC-069.

### Tests & conformance

- Positive vectors, in both verifiers: an ordinary entry revealed and verified; a redacted entry revealed with its salt and verified against its salted commitment.
- Negative vectors, in both verifiers: an entry not in the manifest (failed, naming the inclusion check); a tampered inclusion path (failed); a correct entry against the wrong checkpoint (failed); a redacted entry with another entry's salt (failed); a reveal carrying a second entry's salt (malformed, rejected before verification).
- Leakage vectors: a reveal artefact scanned field-by-field against an allowlist (no unrevealed content, no extra salts, no metadata beyond the package's public surface).
- Parity vectors: every vector above run through both verifiers with identical verdicts — divergence on any vector is a release-blocking defect for this feature, per the standing rule.

### Rollout

1. Protocol and both-verifier implementation land together, with the conformance vectors, behind a profile flag: profiles that do not name reveal acceptance treat reveals as unverifiable-by-policy, not as failures of the artefact.
2. Holder-side generation ships in the CLI; one pilot package exercises a real reveal to a cooperating verifier.
3. Profiles decide, on that evidence, which entry classes they accept by reveal — recorded per profile (RFC-042).

### Non-goals

- **No new cryptography.** No zero-knowledge proofs, no new commitment schemes, no new signature types. The protocol is an arrangement of the shipped Merkle commitments, salted commitments, and checkpoints — if a step seems to need new cryptographic machinery, the step is out of scope and the RFC should be amended, not the cryptography improvised.
- No change to what packages contain, how they are sealed, or how the public verifier behaves.
- No bulk or standing disclosure: a reveal is per-entry and per-occasion. A mechanism for revealing "everything matching a rule" is a different disclosure decision and is not this protocol.
- No recovery path for lost salts, and no escrow of salts by the system: either would convert a holder's commitment into the system's promise, which the design deliberately does not make.

### Open questions

- Should a reveal be recordable by the *recipient* into their own matter as evidence, and if so under what provenance label? A verified reveal is strong evidence of membership; the receiving side's record discipline is a real question this RFC leaves to the receiving system's profile, recorded here so the build does not improvise it.
- Retention of generated reveals by the holder: they are disclosure artefacts containing matter content, so they inherit the matter's retention class — but a deployment-level rule confirming that should be written before step 2 of rollout, not after the first reveal is generated.

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — implementation lands with this document under the 2026-12-02 build program.
