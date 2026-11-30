# RFC-038 — Workflow Definitions & Compiled Requirement Binding


### Status

Proposal. Tier 3 — specification only. **Do not build in the core repository.** This RFC specifies the definition schema, the compilation discipline, and the hash binding that would let a workflow definition be trusted as a record; it does not adopt a workflow language, and no workflow engine is authorised by this document.

### In plain words

Imagine two offices handle the same kind of case. One insists a second person checks the private details were removed before anything goes out; the other forgot to write that step down, so it happens only when someone remembers. This document proposes that the steps for each kind of case be written down as a formal definition: the stages in order, who may act at each stage, what they may and may not do, what the case file must contain, and which checks must pass before anything leaves. The definition is turned into a fixed form with a code that identifies that exact version, and every case records which version it followed — so a checker can later prove whether the case was handled under the rules it claims. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were ever adopted, office managers, caseworkers, and auditors would use it.

### Summary

This proposes that the steps for each kind of case be written as a formal definition: stages in order, who may act, what they may never do, what the file must hold, and which checks must pass before release. Each definition is fixed in a standard form with a hash (a short code identifying that exact version), and every case records the version it followed, so handling can be checked against it.

### Source concept

The eighth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Aletheia ProofOS Unified Schema Canon** — defines its workflows in a governance language it calls **ChessScript** (§XXI): a workflow is a structured definition naming its matter type and jurisdiction, the binder requirements a case must satisfy, its stages in order — each stage naming its operator, the operator's authority boundary (what it may and may not do), its inputs, actions, and outputs, with forbidden actions stated per stage — and an export policy naming the gates a release must pass, whether a receipt is issued, whether the record is finalized, and whether replay is run. The definition is **compiled** into a fixed form whose hash the finalized record carries (`compiledWorkflowHash`, alongside binder, gate, and authority-policy requirement hashes, §XIV), and replay treats a workflow-hash mismatch as a named failure (§XV). This RFC adopts the *discipline* — definitions as versioned, compiled, hash-bound records — and deliberately not the language: no syntax is adopted, no ChessScript artefact becomes a core dependency, and the canon's operator names and stage mythology stay where the canon put them, as internal naming the series does not import.

### Problem

How a matter is handled — which stages it passes through, whose hands, under what limits — is currently spread across the kernel loop state machine (RFC-023), stage-scoped agent definitions (RFC-004), profile rules (RFC-017, RFC-024), and local practice. Each piece is recorded, but there is no single artefact that says, for *this kind of matter*, "these were the rules of handling in force," against which a finished case can be checked. The consequence appears at audit time: a reviewer can verify every event in a case and still be unable to answer whether the case was handled *as it was supposed to be*, because the "supposed to" was never one citable thing. Worse, handling rules drift by editing: a requirement quietly dropped from a checklist changes outcomes with no record that the standard changed. Per RFC-031's novelty test, this RFC declares itself a **coherence measure**: its target is that the rules of handling become a versioned, hash-identified record, so conformance of a case to its claimed procedure is checkable rather than arguable. It is placed at Tier 3 because adopting a definition *language* is an architectural commitment the project should make — if ever — with pilot experience of RFC-023 and RFC-028 in hand, not from a source document's say-so.

### Proposal

Specify **Workflow Definitions** as signed, versioned records, with compilation to a canonical form and hash binding into the artefacts that claim conformance.

- **Definition schema.** A workflow definition names: its identifier and version; the matter type (and jurisdiction, where relevant) it governs; its **binder requirements** (the artefact classes a case of this type must contain — the requirements list RFC-032's completeness derivation consumes); its **stages in order**, each naming the acting role or stage-agent (RFC-004), the authority boundary for that stage (the fixed boundary vocabulary: observe only, analysis only, recommend only, candidate only, explanation only, simulation only, internal review only, verification preparation only, external release requires human, no self-approval, no AI finalization), its required inputs and expected outputs, and its **forbidden actions**, stated per stage rather than assumed; and its **export policy**: which gate evaluations a release must pass, whether an export receipt is issued, whether finalization follows, and whether replay is run before finalization.
- **Compilation.** A definition is compiled to a canonical form — a deterministic normalisation under RFC-015 (same definition, same compiled form, byte for byte) — and the compiled form is hashed. The compiled hash, not the source text, is what other artefacts cite: two definitions that differ anywhere differ in hash, and a definition that differs only in comments or layout compiles identically or the normalisation is specified to say why not.
- **Binding.** A matter records the definition version and compiled hash it is handled under, at matter creation. The finalized record carries that hash; replay (RFC-013, RFC-018) recomputes the case against the cited definition and reports a workflow mismatch — the canon's `WORKFLOW_HASH_MISMATCH` — where events violate the definition they claim: a stage skipped, a forbidden action taken, an export made without a required gate evaluation.
- **Version discipline.** A definition is never edited in force. A change is a new version, adopted through RFC-028's amendment lifecycle where the definition functions as institutional rule, and matters in flight keep the version they began under unless a recorded migration moves them. Historical definitions remain readable forever, because a past case can only be judged against the version in force when it ran.
- **Definitions authorise nothing.** A workflow definition describes required handling; it grants no actor any power, and conformance to a definition is not approval of any act within it. The gate decides releases exactly as elsewhere; the definition is what the handling is checked *against*, never what permits it.

### Data model / schema

```jsonc
// WorkflowDefinition — signed, versioned configuration-class artefact
{
  "type": "workflow_definition",
  "workflowId": "workflow_<uuid>",
  "version": "string",
  "matterType": "string",
  "jurisdiction": "string | null",
  "objective": "string",
  "binderRequirements": {
    "require": ["string"],               // artefact classes a case must contain
    "allow": ["string"]                  // classes permitted but not required
  },
  "stages": [
    {
      "stageId": "string",
      "loopStage": "string",             // RFC-023 stage this maps to
      "actor": "string",                 // role or RFC-004 stage-agent identity
      "authorityBoundary": "candidate_only", // fixed boundary vocabulary (see Proposal)
      "inputs": ["string"],
      "outputs": [
        { "objectType": "string", "reviewRequired": true,
          "externalReleaseAllowed": false, "proofRequired": true }
      ],
      "forbidden": ["string"]            // actions forbidden at this stage, stated
    }
  ],
  "exportPolicy": {
    "requireGates": ["string"],          // gate evaluations a release must pass
    "issueReceipt": true,
    "finalizeRecord": true,
    "runReplay": true
  },
  "compiledHash": "sha256:<hex>",        // hash of the canonical compiled form
  "adoptedBy": "string",                 // RFC-028 lifecycle record, where applicable
  "status": "adopted"                    // draft | adopted | superseded
}
```

Invariants:

- Compilation is deterministic: the same definition source compiles to the same canonical form and hash in any conformant implementation, and the evidence v2 suite carries definition/compilation vector pairs to prove it.
- A matter's cited `compiledHash` must resolve to an adopted definition version; a case handled under a draft or superseded-at-start definition is non-conformant on its face.
- Forbidden actions are part of the compiled form: removing one changes the hash, so a loosened definition is a visibly new version, never a quiet edit.
- Replay's workflow check compares events against the *cited* definition only; a case is never failed against a definition it did not claim, and never passed against one it did.

### Gate & Proof Spine integration

- Definitions are configuration-class artefacts under RFC-015 and, where they function as institutional rules, RFC-028's lifecycle: signed, versioned, amended by recorded act, with historical versions retained.
- The gate does not execute definitions — there is no workflow engine in this RFC — but a release evaluation may cite the matter's definition hash as context, and RFC-032's binder requirements are *sourced from* the definition where one is adopted, giving completeness a single origin instead of a second, divergent list.
- Replay and the offline verifiers gain the definition check: given a case's events and its cited compiled definition, report stage, boundary, and export-policy violations — deterministically, from the record, in both verifiers.
- Nothing here changes RFC-023's state machine: definitions describe expected handling *over* the loop's stages; the loop's own transitions and event contract remain the runtime truth.

### API sketch

```
POST   /api/v1/workflow-definitions                    -> 201 WorkflowDefinition (draft;
                                                            compiled hash computed)
POST   /api/v1/workflow-definitions/{id}/adopt         -> 200 Definition (adopted via the
                                                            RFC-028 lifecycle record)
GET    /api/v1/workflow-definitions/{id}               -> 200 Definition + compiled form +
                                                            version history
POST   /api/v1/matters/{matterId}/workflow-check       -> 200 Conformance report: events vs.
                                                            cited definition (verifier path)
```

### Security & threat considerations

- **Definition as privilege escalation:** a definition version that widens a stage's authority boundary or drops a forbidden action, adopted quietly. Mitigation: adoption is a signed lifecycle act, boundary changes are visible in the compiled diff between versions, and verifiers report the boundary set a case actually ran under — widening is possible only in the open.
- **Hash substitution:** a case citing a weaker definition than the one it claims in prose. Mitigation: the hash is the citation; prose claims about "our standard workflow" resolve to whatever hash the record carries, and a mismatch between the institution's adopted definition and the case's cited one is a checkable finding.
- **Over-specification lock-in:** definitions so rigid that staff route around the system to get work done — the failure mode where the record becomes fiction. Mitigation: this RFC is Tier 3 precisely so the schema can be tested against pilot reality (RFC-019) before any adoption; a definition that cannot describe the exceptions a profile legitimately needs is a specification defect, recorded as such.
- **Retroactive judgement:** judging old cases by new definitions. Mitigation: checks run only against the cited version; index and reporting surfaces must name the version wherever a conformance result is shown.

### Tests & conformance

- Compilation vectors: definition sources with known canonical forms and hashes, including pairs differing only in layout (same hash, if the normalisation so specifies) and pairs differing in one forbidden action (different hash).
- Conformance vectors: a synthetic case handled exactly under its definition (check passes in both verifiers); a case skipping a required stage (mismatch reported, naming the stage); a case whose export lacks a gate evaluation its export policy requires (mismatch reported); a case cited against a superseded version it legitimately began under (passes against the cited version, with the version named in the report).
- Adoption tests: an in-force definition edited in place (rejected by construction — no such operation exists); a boundary widened between versions (compiled diff surfaces it in the adoption record).

### Rollout

1. This RFC is adopted as a specification only. No engine, no language, no migration of existing practice is authorised by it.
2. If a future amendment promotes it, the first step is descriptive: encode one existing, working handling pattern (a pilot's, under RFC-019) as a definition and run workflow checks in observation mode against completed cases, to test whether the schema describes reality.
3. Only if the descriptive step holds — definitions matching practice without forcing it — may a later RFC propose prescriptive use, and that proposal must cite the observation evidence.

### Non-goals

- No workflow language is adopted: not the canon's ChessScript, not any other. If a syntax is ever needed, it is chosen then, against this schema — the schema is the commitment, the syntax is not.
- No automation follows from a definition: stages do not execute themselves, actors gain no powers, and RFC-021's autonomy ladder is untouched — a definition saying a stage *may* act never makes that act authorised.
- Definitions do not replace profiles: RFC-017 and RFC-024 state domain rules (what a draft must satisfy, what a health profile forbids); a workflow definition states handling order and boundaries for a matter type. The two cite each other; neither absorbs the other.

### Open questions

- Should definition adoption sit under RFC-028's constitution lifecycle for all matter types, or only where the definition functions as institutional rule rather than local procedure?
- How are legitimate mid-case exceptions represented — a recorded deviation act against the definition, or a branch in the definition itself — without making deviation so easy that the definition stops binding?
- What granularity should stages have so that definitions stay stable across the small practice changes that should *not* force a new version?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
