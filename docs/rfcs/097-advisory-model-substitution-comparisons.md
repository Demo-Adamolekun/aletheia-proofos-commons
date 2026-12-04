# RFC-097 — Advisory Model Substitution Comparisons

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 22 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S22 (2026-12-04). New. Relevant because the advisor is provider-backed (Aletheia AI via Anthropic) and providers and models change under the institution's feet.

### In plain words

When the model behind the advisor changes, the institution should find out what changed in its behaviour *before* the new model touches real work — by running the same bounded task under both, on synthetic matters, and recording whether the outputs differ in ways that matter: different claim sets, different flags, different routes. A material difference means a human reviews before cutover. No similarity score; set differences, named.

### Summary

A comparison record per (task, model pair): the two run references (RFC-090 records), a material-difference determination computed as claim/flag/route set differences, a difference summary, and a human-review requirement flag.

### Problem

- Provider cutovers today are configuration changes; their behavioural consequences are discovered in production.
- "Material difference" needs a deterministic definition, or the comparison becomes a vibe with a dashboard.

### Proposal

- **Comparison object** as sketched below, run on synthetic matters by default (consented matters only under explicit tenant configuration).
- **Materiality definition:** any difference in the extracted claim set, the raised flag set, or the routing outcome for the same bounded task is material. Textual similarity is not computed.
- **Cutover discipline:** a material difference blocks silent cutover for that task type; an unrun comparison leaves the cutover recorded as *unassessed*, labelled as such wherever the model configuration is shown.

### Data model / schema

```jsonc
{
  "comparisonId": "comparison_<uuid>",
  "matterId": "matter_<uuid> | null",        // synthetic by default
  "taskRef": "string",
  "runA": "run_<uuid>",                      // RFC-090 records
  "runB": "run_<uuid>",
  "materialDifference": true,
  "differenceSummary": "string",             // set differences, named
  "requiresHumanReview": true
}
```

### Invariants and fail-closed behaviour

- Comparisons run on synthetic matters by default.
- A material difference blocks silent provider cutover for that task type.
- An unrun comparison ⇒ cutover recorded as unassessed and labelled as such; it is never presented as assessed-clean.

### Verifier implications

None.

### Surface and programme slot

Core + Enterprise configuration (model administration). Programme slot: **Batch 8 (advisory quality cluster)**. Mobile: none.

### Demonstration (synthetic data only)

The same synthetic intake run under two model versions yields different claim sets; the difference is flagged for review before the new model is adopted.

### Risks and constraints

A similarity-score implementation would invite false confidence and is out of spec; set-difference materiality is the design.
