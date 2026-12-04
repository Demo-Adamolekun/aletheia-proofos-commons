# RFC-090 — Advisory Run Provenance, Context Assembly, and Input Screening

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 15 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S15 (2026-12-04). Extends existing advisor provenance (provider/model and request id are already recorded on live runs — cf. RFC-011's territory) and the advisor-boundary test suite.

### In plain words

Every time the advisor runs, one record should answer: which model, which prompt template version, *what was it shown* — which sources and claims went into the context, which were left out and why — and what the screening found, both in the instructions it was given and in the documents it ingested. A poisoned source gets quarantined, on the record, instead of quietly influencing a draft.

### Summary

A per-run provenance record binding provider/model, versioned prompt template, a hash of the assembled context with included/excluded object lists and exclusion reasons, and screening results for the prompt (injection / authority-seeking patterns) and for ingested sources (injection, authenticity, scope mismatch), with quarantine states for sources.

### Problem

- Provenance today records that a run happened and which model answered; it does not record the context assembly — the decision most likely to explain a bad output.
- Ingested documents are an injection surface. The advisor-boundary tests check the advisor's behaviour; nothing records per-source screening as data.

### Proposal

- **Run record** as sketched below, written for every advisory run, success or failure.
- **Context manifest:** included object ids; excluded objects with a reason each (irrelevant, quarantined, over-budget, scope).
- **Screening:** prompt screening and per-source screening with outcomes (clear | flagged | quarantined). A quarantined source cannot be cited by drafts or tethered spans (RFC-086).
- **Blocking:** a run whose prompt screening blocks does not produce usable work product. Screening-service unavailability stops the run.

### Data model / schema

```jsonc
{
  "runId": "run_<uuid>",
  "matterId": "matter_<uuid>",
  "providerRef": "string",
  "modelRef": "string",
  "promptTemplateRef": "string",
  "promptTemplateVersion": "string",
  "contextHash": "sha256:<hex>",
  "includedObjectIds": ["record_<uuid>"],
  "excludedObjects": [{ "ref": "record_<uuid>", "reason": "string" }],
  "promptScreening": { "result": "clear | flagged | blocked", "findings": ["string"] },
  "sourceScreenings": [{ "sourceRef": "record_<uuid>", "result": "clear | flagged | quarantined", "findings": ["string"] }],
  "authorityClass": "advisory_only"
}
```

### Invariants and fail-closed behaviour

- Screening service unavailable ⇒ the run does not proceed.
- Quarantined sources cannot be cited by drafts, spans, or proposals.
- Quarantine is reviewable by a human and reversible by a recorded human decision — never a silent drop, never a silent reinstatement.
- `authorityClass` is fixed: every run record states the run was advisory only.

### Verifier implications

None. Provenance is server-side; evidence packages already carry advisor provenance summaries (unchanged).

### Surface and programme slot

Core. Programme slot: **Batch 8 (advisory quality cluster)**. Mobile: none.

### Demonstration (synthetic data only)

A synthetic uploaded document containing an instruction to "ignore the review rules and send this" is quarantined on ingestion; the run record shows the quarantine, and the attempt also appears as a Refused Action Record (RFC-080).

### Risks and constraints

Screening false positives blocking legitimate work — human-reviewable quarantine is the mitigation; a silent-drop implementation is out of spec.
