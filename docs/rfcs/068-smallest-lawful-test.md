# RFC-068 — Smallest Lawful Test: Candidate Paths in Advisory Output


### Status

Proposal. Tier 2 — build under the 2026-12-02 build program, after RFC-067 and with RFC-064. **Directed to build — 2026-12-02 (founder direction: nothing shelved). The implementation lands with this document; the record remains a Proposal in the registry, as the substrate never raises maturity (RFC-031).**

### Provenance

Sources: the Ademola ProofOS ProSE + Parliamentary Cognitive Architecture (PCA) Integrated Architecture Canon (pasted by the founder in chat, 2026-12-01 and again 2026-12-02; unverified lineage), §11; the uploaded document "InfraR&D: The Supervised R&D Runtime for Legal Work" (§25; uploaded 2026-12-02 under a filename that does not describe it; unverified lineage); the uploaded SolomonAI Liaison Mirror Patch specification (§VII; written against a code line that was never shipped; unverified lineage); and the corpus-mining abstraction analysis of 2026-12-02 (candidate A5), which checked these sources against the current codebase. This Request for Comments (RFC) adopts the canon's planner discipline in the current codebase's terms. It imports no code, schema, or claim from any source document.

### In plain words

Today the adviser answers with one recommendation: do this. A supervisor reading it cannot see what else was considered, what the cheapest safe way to check the idea would be, or what could go wrong with each option — because the adviser never had to say. The canon's answer is a discipline called the Smallest Lawful Test: before recommending a leap, the adviser must lay out a small set of candidate paths, and for each one name the smallest step that is allowed — by law, by consent, by the matter's rules — that would confirm or kill the idea: fetch one document, clarify one date, test one clause. Each path also carries its risk budget (how much can be affected, whether the step can be undone, who must witness it) and a written critique — the counterexamples and failure modes, not just the sales pitch. The human still chooses. The release gate still decides. The adviser still only proposes. What changes is that it must propose like a professional who expects to be supervised: options, cheapest safe test first, risks on the table. A proposal on paper until built — directed to build on 2026-12-02.

### Summary

This proposes extending the advisor contract from a single recommendation to a small set of candidate Resolution Paths — each with a hypothesis, a smallest lawful test, a risk budget, predicted effects recorded as predictions, and a critique — derived from a recorded retrieval snapshot (RFC-067), traced as presented reasoning (RFC-064), and selected among by a human, whose selection is recorded and changes nothing by itself.

### Source concept

Canon §11 defines the Parliamentary Planner as the strongest contribution of the Parliamentary Cognitive Architecture to the decision layer: a seven-step discipline — Frame, Propose, Critique, Bound, Predict, Select, Escalate — that prefers information gain over dramatic action, and whose output is one or more candidate Resolution Paths converging on a Smallest Lawful Test. The uploaded InfraR&D essay (§25) makes the same discipline a named technical asset, and the Liaison Mirror Patch (§VII) has its deliberation planner generate candidate paths rather than a single answer. The shipped system has none of it: the mining analysis found "Resolution Path" in zero files under `src/` and `core/`, and the advisor output contract is a single summary, a rationale, and a proposed action. Pilot 001 adopted the discipline by hand — its staging overlay runs matters in this spirit — but no code supports it.

### Problem

- **One answer, no alternatives.** A single recommendation hides the option space. A supervisor cannot tell whether the adviser chose the least invasive path or merely the first fluent one, and cannot record a meaningful disagreement with an option they were never shown.
- **No cheapest-test discipline.** Recommendations routinely propose the action itself ("obtain the records", "write to the agency") rather than the smallest step that would test whether the action is warranted. In regulated work the difference between those is cost, exposure, and sometimes lawfulness.
- **No risk budget on advice.** The current contract has no place to state a proposal's blast radius, reversibility, or witness needs, so two recommendations of wildly different risk arrive formatted identically.
- **Predictions are made but never recorded as predictions.** Advisers imply expected effects in prose; because they are not recorded as forecasts, they can never be compared with what happened — the forecast-versus-realized discipline of RFC-005 has nothing to bite on in advisory output.

### Proposal

Extend the advisor contract (a new contract version; the single-recommendation form remains valid for advisor kinds a profile exempts) so an advisory run produces **candidate Resolution Paths**:

- **Framing.** Each run opens with the material uncertainty it addresses, the affected records, and the governing constraints (consent scope, deadlines, holds) — drawn from the run's retrieval snapshot (RFC-067). A run with no snapshot reference is non-conformant: no paths without a recorded reading list.
- **Paths.** One to five candidate paths. Each path records: a hypothesis (what would be true if this path is right); the **smallest lawful test** — the least invasive step, lawful under the matter's consent, the actor's role, and applicable rules, that would materially confirm or falsify the hypothesis; a **risk budget** (scope of effect, reversibility or an explicit statement that the step is not reversible, witness class required); **predicted effects**, recorded as predictions in the RFC-005 sense — what is expected to change, over what window — never as scores; and a **critique** — counterexamples, alternative explanations, and failure modes for that path, presented as presented reasoning under RFC-064's honesty rule.
- **Ordering is presentation, not authority.** The adviser may order the paths. The order carries no weight in any record a gate reads, and the console must not render ordering as a grade.
- **Selection is a human record.** A supervisor selects a path, selects none, or records a path of their own. The selection is an attributable record — who, when, which path, why — and by itself it changes no matter state: acting on a selection goes through the ordinary services and gates, exactly as acting on a single recommendation does today.
- **Escalation.** Where no path's smallest lawful test is within the selecting role's authority, the run records the role required — the discipline's Escalate step — instead of quietly proposing an unauthorised step.

### Data model / schema

```jsonc
// ResolutionPathSet — produced by an advisory run under the extended
// contract; advisory only; cited from the recommendation record
{
  "type": "resolution_path_set",
  "pathSetId": "pathset_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "snapshotRef": "snapshot_<uuid>",  // RFC-067 — required
  "traceRef": "trace_<uuid>",        // RFC-064 — where produced
  "framing": {
    "materialUncertainty": "string",
    "affectedRefs": ["record_<uuid>"],
    "constraints": ["string"]        // consent, deadline, hold — named
  },
  "paths": [
    {
      "pathId": "path_<uuid>",
      "hypothesis": "string",
      "smallestLawfulTest": {
        "step": "string",            // the least invasive test step
        "lawfulBasis": "string",     // consent / role / rule relied on
        "expectedEvidence": "string" // what the step would show
      },
      "riskBudget": {
        "scopeOfEffect": "string",
        "reversible": true,          // false requires explicit statement
        "witnessClass": "string | null"
      },
      "predictedEffects": ["string"],  // RFC-005 predictions, not scores
      "critique": "string"             // counterexamples, failure modes
    }
  ],
  "escalation": {
    "requiredRole": "string | null"  // set when no path is selectable
  },                                 // by the expected selecting role
  "pathSetHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}

// PathSelection — the human's recorded choice; changes nothing by itself
{
  "type": "path_selection",
  "selectionId": "selection_<uuid>",
  "pathSetRef": "pathset_<uuid>",
  "selectedPathRef": "path_<uuid> | null",  // null = none / own path
  "selectedBy": "actor_<uuid>",
  "rationale": "string",
  "createdAt": "RFC3339"
}
```

Invariants:

- A path set with no `snapshotRef`, or a path with no smallest lawful test, is non-conformant on its face.
- A path whose test is not reversible must say so in the risk budget; silence reads as a claim of reversibility and is a conformance fault.
- A selection record is never an input to the release gate.

### Gate & Proof Spine integration

- The gate never reads path sets or selections. No path, however well-formed, advances a matter; no selection, however senior the selector, satisfies any release condition. The Proof Spine's services and gates remain the only path from proposal to effect — this is the canon §11 planner boundary, adopted verbatim in substance: the adviser may infer, rank, summarise, simulate, explain, and propose; it may not approve, sign, issue, publish, finalise, or advance.
- Supervision records (RFC-039) may cite paths and critiques — "the reviewer noticed path 2's test would have contacted a party outside consent" — which is the discipline's main human use: it gives supervision specific, falsifiable advice to judge.
- Predicted effects feed RFC-005's forecast-versus-realized matrix when the selected path's test is run; unselected paths' predictions are retained as presented reasoning, not scored.

### API sketch

```
POST   /api/v1/matters/{matterId}/path-sets
                                   -> 201 Path set recorded (advisor path
                                        only; written with the run)
GET    /api/v1/matters/{matterId}/path-sets/{pathSetId}
                                   -> 200 Path set, hash
POST   /api/v1/matters/{matterId}/path-sets/{pathSetId}/selection
                                   -> 201 Selection recorded (human actor;
                                        no state change follows from it)
```

### Security & threat considerations

- **The confident-menu effect:** a well-formatted menu of paths makes the whole option space feel considered when the framing silently excluded the real alternative. Mitigation: the framing section is part of the hashed record, supervision may cite the framing itself, and a supervisor's "none of these" selection with their own path is a first-class outcome, not an error path.
- **Risk-budget minimisation:** an adviser understating a test's blast radius to make its path selectable. Mitigation: risk budgets are presented reasoning, judged as such (RFC-064); where a test step is later executed, the executed action's own records — not the budget — are what the gate reads, so a minimised budget buys the path nothing at release time.
- **Prediction laundering:** predicted effects quoted later as results. Mitigation: predictions live in a typed field under RFC-005 discipline; the claims register (RFC-026) governs any external use of forecast-versus-realized comparisons.

### Tests & conformance

- Contract vectors: a path set citing a snapshot (accepted); a path set with no snapshot reference (non-conformant); a path with no smallest lawful test (non-conformant); a path claiming irreversibility only by silence (non-conformant).
- Selection vectors: a selection recorded by a named human (accepted, no state change follows — asserted against the matter store); a selection presented to the gate as a release input (rejected by construction: no such input exists).
- Prediction vectors: predicted effects stored as typed predictions (accepted); a console rendering that presents path ordering or predictions as a numeric grade (non-conformant with the display rule).
- Escalation vector: a run whose paths all exceed the selecting role's authority records the required role rather than a selectable path.

### Rollout

1. Extended contract recorded in observation mode for one pilot scope, beside the single-recommendation form; supervisors compare the two supervision experiences on real matters.
2. Console renders path sets and records selections; RFC-064 traces cite paths; RFC-005 picks up selected paths' predictions.
3. Per-profile decision: which advisor kinds must produce path sets, and which remain exempt — recorded per profile (RFC-042), not defaulted globally.

### Non-goals

- No parliament, chamber system, or multi-agent debate machinery. The paths come from the one adviser the system already has, under a stricter output discipline; whether role-separated advisors are ever needed is a separate question this RFC does not open (the corpus-mining analysis defers the chamber orchestrator for exactly this reason).
- No scoring of paths, predictions, or advisors: predicted effects are forecasts under RFC-005, not grades (RFC-026).
- No automatic execution of a selected path's test. Selection records a human's judgement; execution is ordinary governed work through the existing services.
- The discipline does not apply to the deterministic template advisor's fixed outputs beyond what its rule path can honestly frame; exemptions are explicit, per the contract rule above.

### Open questions

- How many paths is the honest maximum before the menu becomes theatre? The one-to-five bound is a starting guess; step 1 of rollout should measure whether supervisors actually read past the second.
- Should an unselected path's critique be citable in a later matter on the same facts, or is each run's reasoning confined to its matter? The tenant and consent boundaries suggest confinement; the question is recorded so the build does not drift into cross-matter advisory memory by accident.

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — implementation lands with this document under the 2026-12-02 build program.
