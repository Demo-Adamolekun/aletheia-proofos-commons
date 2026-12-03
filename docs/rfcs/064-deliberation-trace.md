# RFC-064 — Deliberation Trace: Hash-Committed Advisory Reasoning


### Status

Proposal. Tier 2 — prototype behind a feature flag. **Directed to build 2026-12-02 (superseding the Hold logged in Annex B, 2026-12-01); implemented in the change that adds this document to the published series.**

### Provenance

Source: the pasted "ALETHEIA PROOFOS v16.0.0 — Definitive GitHub Codespaces Build and Verification Guide" (prepared 4 November 2026; pasted 2026-12-01; unverified lineage — a reconstruction source, not verified original source code). The guide's custody chain places a **DeliberationTrace (hash committed)** between SolomonAI reasoning and the advisory work product, and its hierarchy describes SolomonAI as responsible for "reasoning, drafting, citation and uncertainty." This Request for Comments (RFC) translates that step into the current codebase's terms. It imports no v16 code, package, or claim.

### In plain words

Today, when the system's adviser — a template, or an artificial intelligence (AI) model — recommends a course of action, the record keeps its conclusion: a summary, a paragraph of reasoning, and a list of risks. A reviewer can read *what* it concluded, but not *how*: which sources it actually relied on, in what order it weighed them, and where it knew it was unsure. That matters because reviewers are meant to supervise the advice, not just receive it — and supervision is hard when the reasoning arrives as one undivided paragraph. This document proposes a trace: the adviser's reasoning written as a short list of ordered steps, each step saying what it considered, which recorded source it relied on, and what it was uncertain about — the whole list sealed with a fingerprint (a hash: a short code that changes if any step changes) and attached to the recommendation it supports. The trace is advice about advice: it authorises nothing, approves nothing, and a beautiful trace under a bad recommendation changes nothing about the recommendation's standing. It exists so a human reviewer — and, later, an auditor — can see the working, not just the answer. The change that publishes this document also implements it, with three recorded choices: traces are written with the recommendation and never attached afterwards (the sketched POST endpoint is deliberately not built — a trace that could be added later could be quietly improved, which is what the hash binding exists to prevent); an advisor run that presents no step-level reasoning is stored with an honest fallback trace that records the absence instead of inventing grounding; and the verifiers' recomputation check is live now, while resolution of cited anchors awaits the source-lineage anchors of RFC-052, which are not yet built. The trace's input-side twin, the Retrieval Snapshot of RFC-061/RFC-067, is being built in parallel: the trace record's focusSnapshotRef and retrievalSnapshotRef fields are present and null until it lands.

### Summary

This proposes a Deliberation Trace: an ordered, hash-committed record of an advisory run's reasoning steps — each step naming its inputs, its cited sources, and its stated uncertainties — bound by hash into the recommendation it supports, so the reasoning behind advice is supervisable and replayable instead of a single undivided rationale.

### Source concept

The guide's custody chain is explicit about the ordering: tenant-scoped source material and a retrieval snapshot feed SolomonAI reasoning; the reasoning produces a DeliberationTrace, hash-committed; only then is an advisory work product created. The trace is the chain's evidence that the work product came from a reasoning process over *those* sources — not from nowhere, and not from sources nobody recorded. The current codebase keeps the two ends of that step and not the middle: inputs are governed (RFC-047 focus snapshots and RFC-061 retrieval snapshots, both specified in this series), and outputs are governed (RFC-011 model and prompt provenance; the recommendation record itself). What no part of the series specifies is the reasoning's own shape. This RFC adopts the guide's middle step, in the series' own record discipline.

### Problem

- **Undivided rationale.** A recommendation's `rationale` is free text (in the current advisor contract, up to 5,000 characters) and its `risks` a list of strings. Nothing distinguishes a step grounded in a cited source from a step grounded in nothing; both arrive in the same paragraph with the same authority of tone.
- **Uncertainty is implicit.** The guide names citation *and uncertainty* as the planning engine's responsibilities. The current contract has no uncertainty field at all: a recommendation the model was guessing at and one it was sure of are indistinguishable in the record, and the reviewer's supervision quality (RFC-039) suffers for it — you cannot record what you noticed about reasoning that was never shown.
- **No binding between reasoning and result.** If the rationale text were edited after the fact, nothing in the record would show it. The recommendation is an immutable record, but its reasoning has no fingerprint of its own and no step-level citations an offline verifier could check against the sources the run was shown.

### Proposal

Specify a **Deliberation Trace** as a first-class advisory record, produced by every advisory run that produces a recommendation, and bound into that recommendation.

- **Ordered steps.** A trace is an ordered list of steps. Each step records: its kind (`considered_source`, `weighed_options`, `identified_risk`, `noted_uncertainty`, `drafted`, `concluded` — an extensible, closed-per-profile set); a short statement; the source references it relied on, as RFC-052 source-lineage anchors where the source is extracted text, or record references otherwise; and, for `noted_uncertainty` steps and any step that carries one, an explicit uncertainty statement — what is not known and what would change the step's conclusion.
- **Hash commitment.** The trace is canonical JSON, hashed, and the hash is carried in the recommendation record beside the RFC-011 provenance and any RFC-047/RFC-061 snapshot citations. A recommendation whose trace hash does not recompute from its trace is non-conformant on its face.
- **Uncertainty is mandatory, possibly empty.** A trace with no uncertainty anywhere must contain one explicit step stating that no material uncertainty was identified and why — silence is not a permitted representation of confidence.
- **The trace is advisory, all the way down.** It is not a gate input, not evidence, and not a quality score. A trace may be *wrong* — steps may misdescribe the model's actual internal process, because for a model the trace is a produced artefact, not a readout — and the record must say so: the trace is the reasoning the adviser *presented*, hash-committed so it cannot later be quietly improved, and reviewers judge it as presented reasoning, exactly as they judge the recommendation.
- **Template advisors trace too.** The deterministic template advisor produces traces from its own rule path (the rules it applied, the fields it read), so the supervision surface is uniform across advisor kinds; a trace's `advisorKind` is part of its record.

### Data model / schema

```jsonc
// DeliberationTrace — one per advisory run that yields a recommendation;
// immutable once written; cited by hash from the recommendation
{
  "type": "deliberation_trace",
  "traceId": "trace_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "advisorKind": "anthropic",        // template | anthropic | human
  "provenanceRef": "string",         // RFC-011 provenance record
  "focusSnapshotRef": "string | null",   // RFC-047, where present
  "retrievalSnapshotRef": "string | null", // RFC-061, where present
  "steps": [
    {
      "stepId": "step_<uuid>",
      "kind": "considered_source",   // considered_source | weighed_options |
                                     // identified_risk | noted_uncertainty |
                                     // drafted | concluded
      "statement": "string",
      "sourceRefs": ["anchor_<uuid>"],   // RFC-052 anchors / record refs
      "uncertainty": "string | null"     // what is not known; what would
                                         // change this step's conclusion
    }
  ],
  "traceHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}
```

Invariants:

- Steps are ordered and the order is part of the hashed content; reordering is a different trace.
- Every `considered_source` step carries at least one source reference that resolves; a step citing a source the run was not shown (outside its focus/retrieval snapshots, where those exist) is non-conformant.
- The recommendation record carries `traceHash`; a recommendation with no trace is permitted only for advisor kinds a profile explicitly exempts, and the exemption is visible in the record.

### Gate & Proof Spine integration

- The gate never reads traces. A trace's completeness, elegance, or stated confidence is not a release condition in either direction: a thorough trace cannot rescue a recommendation the records do not support, and a thin trace cannot block a release the records do support.
- Both offline verifiers gain the recomputation check only: the trace hash recomputes from the trace, cited anchors resolve within the package, and the recommendation's cited `traceHash` matches.
- Supervision records (RFC-039) may cite trace steps — "the reviewer noticed step 4 relied on a superseded source" — which is the trace's main human use: it gives supervision something specific to attach to.

### API sketch

```
POST   /api/v1/matters/{matterId}/recommendations/{recId}/trace
                                   -> 201 Trace recorded (advisor path only;
                                        written with the recommendation)
GET    /api/v1/matters/{matterId}/recommendations/{recId}/trace
                                   -> 200 Trace, steps in order, hash
GET    /api/v1/traces/{traceId}    -> 200 Trace by id (verifier path)
```

### Security & threat considerations

- **Trace as persuasion:** a fluent, well-cited trace making a weak recommendation feel supervised. Mitigation: the trace is labelled presented reasoning, never verified reasoning; RFC-039 supervision training treats trace quality and recommendation quality as separate judgements, and RFC-050's advisory quality governance may sample traces for citation accuracy — a step citing a source that does not support it is a finding against the *advisor*, recorded as such.
- **Fabricated grounding:** steps citing real anchors for claims the anchors do not contain. Mitigation: citations resolve to exact extracted ranges (RFC-052), so a reviewer — or a sampled audit — can check a step against its source in one lookup; unverifiable-in-practice citations would defeat the design, so anchor granularity is a conformance property, not a courtesy.
- **Uncertainty theatre:** boilerplate uncertainty steps that say nothing. Mitigation: an uncertainty statement must name what would change the conclusion; conformance tests reject the recorded boilerplate forms a profile lists, and supervision may flag the pattern under RFC-042's rubber-stamp discipline, applied to advisors rather than people.

### Tests & conformance

- Hash vectors: a trace whose hash recomputes (accepted); one step's statement altered (hash mismatch, non-conformant); steps reordered (different hash).
- Citation vectors: a `considered_source` step citing an anchor inside the run's snapshots (accepted); citing an anchor outside them (non-conformant, naming the step); citing an unresolvable reference (non-conformant).
- Uncertainty vectors: a trace with an explicit no-material-uncertainty step (accepted); a trace with no uncertainty representation at all (non-conformant).
- Uniformity vectors: a template-advisor run producing a conformant trace from its rule path.

### Rollout

1. Traces recorded and displayed in observation mode for one pilot scope: reviewers see the working; nothing depends on traces yet, and citation accuracy is sampled by hand to learn the true fabrication rate before any conformance is enforced.
2. Hash binding enforced in the verifiers; new recommendations carry `traceHash`.
3. Supervision records gain step-level citation; RFC-050 quality governance may adopt trace checks per profile, on step 1's evidence.

### Non-goals

- The trace is not a chain-of-thought readout and claims no access to a model's internal process; it is a presented, committed account of reasoning, governed as an artefact.
- No scoring of traces, advisors, or reviewers follows from this RFC: step counts and uncertainty counts are records, not grades (RFC-026).
- The trace does not enter evidence packages as proof of anything except that this reasoning was presented for this recommendation at this time.

### Open questions

- What step-kind set is small enough to stay honest? Too many kinds and advisors will file reasoning into the nearest box; too few and the trace degenerates into the paragraph it replaced.
- Should a human advisor (the `human` source kind) write traces, or is the human's reasoning already the supervision record's business? Requiring traces of people changes the supervision relationship in ways this RFC should not decide alone.

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — implemented 2026-12-02 in the change that publishes it. Staged privately per the standing practice of 2026-11-30; publication directed by the owner on 2026-12-02.
