# RFC-011 — Model & Prompt Provenance


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine an AI tool drafts a summary for a client's case, and weeks later someone says the summary is wrong. Without a record of how it was made, staff cannot tell whether the problem came from a new version of the AI model, a changed instruction template, or different source material. This document proposes a signed record for every AI-made item that enters a case: which model and version made it, which instruction template was used, and what it was given, shown by fingerprints rather than private content, which stays hidden. That way, a disputed item can be traced, repeated, or blamed on the right change. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, clinic staff using AI help, reviewers checking their work, and clients whose cases include AI-made material would be affected.

### Summary

For every item made by AI that enters a case file, this plan requires a signed record saying which model and version made it, which prompt template was used, and what inputs it was given, with private input content hidden. If an output is later disputed, staff can work out whether a model, prompt, or input change caused it, or reproduce the result. Change without such a record cannot be checked.

### Source concept

The Santa Barbara Legal Clinic's proprietary ChessmanOS **Prompt Lineage viewer**: prompt and model lineage with redacted inputs and a full audit trail, listed among the day-one enablers — every AI-assisted output traceable to the model that produced it, the prompt template that shaped it, and the inputs it was given, without exposing the private content of those inputs.

### Problem

AI-generated text already enters matters in the baseline world — drafts, summaries, extracted clauses, suggested classifications — and the signed chain records *that* an artefact was submitted, but not *how it was produced*. When a generated draft is later disputed, there is no record of which model, in which version, working from which prompt template and which inputs, produced it. That gap cuts both ways: a good output cannot be reproduced or defended, and a bad output cannot be attributed to a model change, a prompt change, or an input change. Under the governing principle, the Brain is allowed to improve — models will be swapped and prompts revised — but improvement without provenance is unauditable change.

### Proposal

Require a **signed provenance record** (provenance means a record of where something came from and how it was made) for every AI-generated artefact that enters a matter. The record states:

- the **model provider, model ID, and model version** that produced the output,
- the **prompt template hash** — the hash of the template used, not the raw prompt by default,
- **hashes of the input references** the model was given, each with its **redaction state** (unredacted reference, redacted reference, withheld),
- the **output hash** of the generated artefact,
- the **timestamp**, anchored as other chain events are,
- the **requesting stage identity** under RFC-004, so provenance attributes generation to the stage that requested it, within that stage's scope.

The provenance record is an Ed25519-signed (Ed25519 is a widely used digital-signature method) chain event linked to the artefact's own chain entry. **Raw prompts and raw inputs are never written to the chain** — hashes and redacted references only. Where a deployment keeps raw prompts in a separate, access-controlled store, the record may carry a reference to that store entry; the chain itself holds only the hash.

### Data model / schema

```jsonc
// ModelProvenance — canonical JSON, signed chain event
{
  "type": "model_provenance",
  "provenanceId": "prov_<uuid>",
  "artefactRef": "string",             // chain entry of the generated artefact
  "matterId": "matter_<uuid>",
  "model": {
    "provider": "string",
    "modelId": "string",
    "modelVersion": "string"
  },
  "prompt": {
    "templateId": "string",
    "templateHash": "sha256:<hex>",    // hash of the template, not the rendered prompt
    "renderedPromptHash": "sha256:<hex> | null",  // hash only; raw text never on chain
    "rawPromptStoreRef": "string | null"          // off-chain, access-controlled, if retained at all
  },
  "inputs": [
    {
      "inputRef": "string",            // reference to the input artefact or source
      "inputHash": "sha256:<hex>",
      "redactionState": "unredacted"   // unredacted | redacted | withheld
    }
  ],
  "outputHash": "sha256:<hex>",
  "requestedByStage": "stage identity (RFC-004)",
  "generatedAt": "RFC3339",
  "tsaTokenRef": "string | null"
}
```

Invariants:

- A provenance record whose `outputHash` does not match the artefact it names is invalid.
- No field of the record may contain raw prompt text or raw input content; the schema has no such field.
- Provenance is append-only: if an artefact is regenerated, the new output is a new artefact with its own provenance record, linked to its predecessor — the original record is never rewritten.

### Gate & Proof Spine integration

- Provenance is a **precondition the gate may enforce**, never a source of authority: the gate may require a valid provenance record for AI-derived inputs to a decision or release, and must **reject AI artefacts with missing or unverifiable provenance where policy demands it**. The provenance record itself authorises nothing; it makes an input admissible for the gate to consider.
- Records are Ed25519-signed chain events in canonical JSON, timestamped via the RFC 3161 CMS/X.509 path where timing matters, and committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show) with the matter's other events, so the offline JavaScript and Python verifiers can check provenance from an export without trusting the server.
- Both verifiers gain a provenance check: for each AI-derived artefact in a packet, confirm a provenance record exists, its hashes match the artefact and the named template, and its stage identity was in scope (RFC-004) at generation time.
- RFC-012 advisory opinions and RFC-003 AI-summariser outputs are AI-generated artefacts for the purposes of this RFC and carry provenance records like any other.

### API sketch

```
POST   /api/v1/matters/{matterId}/ai-artefacts                 -> 201 artefact + ModelProvenance (both required)
GET    /api/v1/artefacts/{artefactId}/provenance               -> 200 ModelProvenance
GET    /api/v1/matters/{matterId}/provenance                   -> 200 [ModelProvenance] for the matter
POST   /api/v1/proof-packets/{packetId}/provenance-check       -> 200 per-artefact provenance report (verifier path)
```

### Security & threat considerations

- **Privacy leakage through the record itself:** hashes of short or predictable inputs can be dictionary-attacked. Mitigation: inputs are hashed over their canonical content with matter-scoped context, redaction state is explicit, and `withheld` inputs are represented by reference and hash of the redacted form only. Deployments handling sensitive inputs should treat input hashes as sensitive metadata.
- **Provenance forgery:** a client could submit a hand-written artefact with a fabricated provenance record naming a reputable model. Mitigation: provenance records are created by the generating service identity (RFC-004 stage keys), not by the submitting user; a record signed by a non-generating identity is invalid.
- **Model/version misstatement:** the record is only as honest as the generating service. Mitigation: generation happens inside the service boundary that holds the stage key; external or user-side generation cannot self-certify and is labelled by its requesting stage accordingly.
- **Prompt secrecy vs. auditability:** publishing template hashes lets a reviewer confirm *which* template was used and detect template changes, without disclosing the template. Where a template itself is disclosable, its hash lets any holder verify they have the same template.

### Tests & conformance

- Evidence v2 conformance vectors: artefact with complete provenance (must verify); artefact with missing provenance where policy requires it (gate must reject); provenance whose `outputHash` does not match the artefact (must fail in both verifiers); provenance signed by a non-generating identity (must fail); regenerated artefact (chain must show two provenance records, original intact).
- Adversarial tests: raw prompt text smuggled into a provenance field (schema validation must reject); input entry with no redaction state (must reject); provenance record backdated relative to the artefact's chain position (must fail).
- Property test: for randomised matters, every AI-derived artefact accepted by the gate has a provenance record that both offline verifiers validate.

### Rollout

1. Provenance records emitted for AI artefacts in observe-only mode: recorded and exported, not yet gate-enforced.
2. Gate enforcement enabled per policy for designated input classes (initially: AI-derived text submitted as decision inputs).
3. Provenance check added to packet verification defaults in both offline verifiers.

### Non-goals

- No raw prompts or raw inputs on chain, ever — this RFC specifies hashes and redacted references only.
- No judgement of output quality: provenance records how an artefact was produced, not whether it is good, correct, or safe to rely on.
- No model approval list is created here; which models a deployment may use is a policy decision recorded elsewhere, enforced by the gate referencing this provenance.

### Open questions

- Should `renderedPromptHash` be mandatory, given some providers cannot return the exact rendered prompt?
- How are artefacts from human–AI collaborative editing classified — generated, assisted, or human — and who attests the classification?
- What retention applies to off-chain raw prompt store entries referenced by provenance records?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
