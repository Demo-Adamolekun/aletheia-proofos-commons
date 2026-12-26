# RFC-063 — Source Manifest and Code-Bound Evidence


### Status

Proposal. Tier 1 — build next. **Directed to build 2026-12-02 (superseding the Hold logged in Annex B, 2026-12-01); implemented in the change that adds this document to the published series.**

### Provenance

Source: the pasted "ALETHEIA PROOFOS v16.0.0 — Definitive GitHub Codespaces Build and Verification Guide" (prepared 4 November 2026; pasted 2026-12-01; unverified lineage — a reconstruction source, not verified original source code). The guide's acceptance criterion 9 requires that Continuous Integration (CI) fail "if a source manifest no longer matches committed files," and its Work Package 01 (WP01) requires a provenance manifest over the source baseline. This Request for Comments (RFC) translates that requirement into the current single-package codebase's terms. It does not import the v16 monorepo, its codeseed file format, or any v16 claim about file counts or migrations.

### In plain words

When an institution releases a document through this system, the evidence package proves who approved it, on what evidence, under which policy. It does not yet prove *which exact version of the software* produced it. If the software is later fixed — or later found to have had a fault — nobody can say with certainty which releases were made by the faulty version and which were not. This document proposes closing that gap in two steps. First, the project keeps one signed list of every source file and its fingerprint (a hash: a short code that changes if the file changes by even one character), and the build checks that list on every run, so the source that was reviewed is provably the source that was built. Second, every evidence package carries the fingerprint of that list, so a finished release names the exact code that produced it, and anyone checking the package years later can match it against the list. The list decides nothing and approves nothing: it is a record of what the software *was*, kept to the same standard as the records of what the software *did*. The change that publishes this document also implements it, with two recorded choices: the committed manifest file carries no signature of its own — no private key is ever held in the repository — so the signed statements are the ones the system already makes: the manifest's hash is cited inside the release-signed VerificationManifest of every evidence package, and the running build serves the manifest inside an envelope signed by the release signer; and the drift check runs in the test suite (the regeneration comparison), which is part of the same Continuous Integration (CI) gate as every other check.

### Summary

This proposes a signed Source Manifest — one record listing the hash of every file in the release source tree — verified in CI on every build, and bound by hash into every VerificationManifest, so each evidence package identifies the exact source tree that produced it and both offline verifiers can check that binding.

### Source concept

The v16 lineage worked from a "codeseed": a single document carrying every source file with its byte count and hash in a header, so the source could be checked against its own manifest without trusting the channel it arrived by. The Santa Barbara Legal Clinic's own audit of that codeseed (before the current codebase was written) verified 609 of 609 files against their header hashes — the manifest idea worked, and it worked precisely because it did not depend on a repository, a host, or a vendor's attestation. The current codebase has partial successors: a deterministic double build in CI, a build-provenance attestation issued by the hosting platform, and root-signed checksums for the two standalone verifier files. None of them is a manifest of the *whole source tree* that the project itself signs and that travels with the evidence. This RFC adopts the codeseed's one good property — a self-checkable, project-signed statement of exactly what the source was — and leaves its format and its monorepo behind.

### Problem

Three gaps, each small, compound:

- **Review-to-build drift is checked only indirectly.** CI builds twice and compares the outputs, and the hosting platform attests the build. But there is no committed artefact that says "the release source is exactly these files with these hashes," signed by the project's own root, that a third party can check without the platform.
- **Evidence packages do not name their producing code.** A VerificationManifest lists the hash of every item in the package and the chain head — but not the source tree. Two packages produced by different code versions are distinguishable only by a version string, which is a label, not a proof.
- **Retrospective questions become unanswerable.** When a defect is found in a past version, the institution's real question is "which of our releases did that version touch?" Today that is reconstructed from deployment memory. It should be a lookup.

### Proposal

Specify a **Source Manifest** and bind it into the evidence the system already produces.

- **One manifest per release source state.** The manifest is a canonical-JSON record listing, for every file in the release source tree (source, migrations, configuration-as-code, and the verifier sources; excluding generated output, dependencies, and evidence artefacts): its repository-relative path and its SHA-256 hash. The manifest itself is hashed and signed under the release-purpose key domain (Phase 1 purpose separation), and committed to the repository like any other signed configuration artefact.
- **CI regeneration check.** CI regenerates the manifest from the committed tree and fails the build if the regenerated manifest differs from the committed one — the guide's criterion 9, second half. A source change that does not update the manifest is a build failure, not a review comment.
- **Binding into evidence.** Every VerificationManifest gains a `sourceManifestHash` field: the hash of the manifest of the source tree that built the running code. Both offline verifiers check that the field is present and well-formed, and — when given the manifest — that the signature over it verifies under the pinned root and the manifest's own file hashes recompute.
- **The manifest authorises nothing.** It is not a gate input, not a release condition, and not a quality judgement. A release made by unmanifested code is a *finding about the deployment*, recorded as such; the manifest never blocks, permits, or grades the work itself.

### Data model / schema

```jsonc
// SourceManifest — one per release source state; committed, signed,
// append-only by supersession
{
  "type": "source_manifest",
  "manifestId": "srcmanifest_<uuid>",
  "version": "string",              // the release version it describes
  "files": [
    { "path": "src/server/app.ts", "sha256": "<hex>" }
    // … one entry per file, sorted by path
  ],
  "fileCount": 0,
  "manifestHash": "sha256:<hex>",   // hash of the canonical form above
  "supersedesRef": "string | null",
  "createdAt": "RFC3339",
  "signature": "ed25519"            // release-purpose domain
}
```

Invariants:

- The file list is sorted by path and complete for its declared scope; a manifest whose regenerated form differs in any entry is a different manifest, and the difference is the finding.
- The manifest hash is computed once, over the canonical form; verifiers recompute it, never trust it.
- Historical manifests are never edited or deleted; a new source state is a new manifest superseding the old, so "which code produced this package" is answerable for every past release.

### Gate & Proof Spine integration

- The gate neither reads the manifest nor treats it as a condition of release. The binding is one-way: the VerificationManifest *cites* the source manifest hash, the way it cites the chain head.
- Both offline verifiers gain the citation check only: presence, well-formedness, and — with the manifest supplied — signature and recomputation. Verification of a package without the manifest still succeeds on the package's own terms and reports the code binding as *unchecked*, never as failed or as passed.
- Manifest signing uses the existing purpose-separated release domain; no new key, no new authority.

### API sketch

```
GET    /api/v1/source-manifest            -> 200 The running build's manifest
                                               (hash + file list)
GET    /api/v1/source-manifest/{hash}     -> 200 A historical manifest by hash
POST   /api/v1/source-manifest/verify     -> 200 Recompute + signature report
                                               for a supplied manifest
                                               (verifier path)
```

### Security & threat considerations

- **Manifest as theatre:** a manifest faithfully signed over source that was never reviewed. Mitigation: the manifest proves identity of source, not quality of source; documents and interfaces must describe it as exactly that (RFC-026 claims discipline).
- **Scope gaming:** excluding an embarrassing file class from the manifest's scope. Mitigation: the scope is declared in the manifest's own conformance tests — the regeneration check enumerates the tree by rule, and a file present in the tree but absent from the manifest fails CI.
- **Platform substitution:** treating the hosting platform's build attestation as sufficient and letting the project-signed manifest lapse. Mitigation: the two are independent by design; the package binding cites the project manifest, which the verifiers can check with no platform account.

### Tests & conformance

- Regeneration vectors: a tree matching its manifest (accepted); one file changed by one byte (CI regeneration differs, build fails); one file added but not manifested (fails).
- Binding vectors: a package whose VerificationManifest cites a manifest hash (citation resolves, signature verifies); a package citing a superseded manifest (verifies, reported as superseded, with the successor named); a package with the field absent (reported unchecked under the standard profile, non-conformant under the strict profile once this RFC is adopted there).
- Determinism vectors: the same tree produces the identical manifest hash in both verifiers' recomputation.

### Rollout

1. Manifest generated and committed in observation mode: CI regenerates and *reports* drift without failing, for one release cycle, so the declared scope is proven complete against the real tree.
2. CI regeneration check enforced; `sourceManifestHash` added to newly produced VerificationManifests.
3. Strict verifier profile requires the binding; historical packages remain verifiable under the profiles they were produced under.

### Non-goals

- No new build system, package layout, or repository topology: the manifest describes the tree as it is.
- The manifest is not a software bill of materials (SBOM) replacement: dependency provenance stays with the existing SBOM and provenance workflows; the manifest covers the project's own source.
- No scoring follows from a manifest: file counts, change frequency, and drift findings are records, not grades (RFC-026).

### Open questions

- Should the manifest cover the RFC documents and site content, or only executable source, migrations, and configuration-as-code? The codeseed covered everything; the cost of everything is a noisier drift signal.
- Should deployment (not just release) require a manifest — i.e., should a running instance refuse to serve evidence exports when its own source state has no manifest, or is recording the absence in the package sufficient?

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — implemented 2026-12-02 in the change that publishes it. Staged privately per the standing practice of 2026-11-30; publication directed by the owner on 2026-12-02.
