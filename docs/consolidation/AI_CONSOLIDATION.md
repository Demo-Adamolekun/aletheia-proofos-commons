# CN-AI (26C) — AI Capability Consolidation

## 1. Touchpoint inventory

The AI population of the product is small and known. The
inventory's job is to confirm it exhaustively rather than discover
it:

| Touchpoint | Substrate | Inputs | Outputs | Validator | Provenance labelling |
|---|---|---|---|---|---|
| Advisor interface (`src/server/advisor/types.ts`) — template implementation | Deterministic template advisor; `isAiModel: false`, honestly labelled as such on every surface it serves | Matter and record context per the advisor design | Recommendations in the advisor schema | Closed-schema validation | Substrate identity is a fact in every record, never a display choice |
| Advisor interface — Aletheia AI implementation | Anthropic-backed, through the provider-independent advisor adapter; live on the production deployment per the advisor go-live record | Same interface | Same schema | Same closed validators | Provider request id recorded on the contribution/recommendation record's provenance where the model substrate produced it |
| Parliamentary Cognitive Architecture — six typed roles | The single advisor substrate, through the orchestrator — one integration, six role definitions, not six integrations | Matter records admitted by the advisory airlock's rules | Sealed contributions (`aletheia.advisory-contribution/v1`) and deliberations (`aletheia.deliberation/v1`); dissent preserved verbatim | Closed validators: a contribution schema has no field that can express approval, authorization, consent, or clearance, and the validator refuses any such field | Substrate and role recorded per contribution |
| RFC-077 action proposals | Advisory origin in a deliberation | Deliberation records | Action proposals | Gate evaluation, unchanged — a proposal has no standing until the gate evaluates the action it proposes | Origin cited as advisory |

No other AI touchpoint was found by the consolidation staging's
corpus inspection. A tree-level import sweep for provider SDKs is
part of the outstanding tree passes listed in INVENTORY.md §4;
until it runs, this inventory's completeness claim is scoped to
the advisor substrate and its consumers, which is where every
known touchpoint lives.

## 2. The deterministic-vs-AI determination framework

A capability is assigned to AI only if it passes all three tests;
otherwise it is deterministic or it is not built:

1. **Judgement test** — the task requires interpretation of
   unstructured material, not computation over structured records.
2. **Failure test** — an incorrect output is caught by a downstream
   deterministic check (closed-schema validation, gate evaluation)
   before it can affect a record that matters.
3. **Substitution test** — no deterministic method of comparable
   quality exists. AOCA detection, AODA evaluation mathematics,
   gate evaluation, obligation deadline computation, and every
   metric in the dictionary fail this test for AI — they are and
   remain deterministic.

## 3. The consistent model interface

Language models are reached only through provider-independent
adapters; the advisor interface is the existing instance, and any
future integration uses the same pattern — never a provider SDK
wired into a domain module. Structured-output validation is the
closed-validator discipline: any extra field, including forged
approval or authorization fields, refuses the whole output. Cost
controls: per-call accounting recorded on the record's provenance;
programme-level cost posture is a configuration source in the
inventory. Evaluation: no AI capability ships a quality claim
without an evaluation record (the PCA evaluation items PE-1/PE-2
are the standing method for the deliberation layer). Failure
handling: advisor failure degrades to *no recommendation*, with
the failure recorded — never to a fabricated or template-filled
answer presented as model output.

## 4. The standing invariant, and where it is enforced

**AI-generated information establishes neither factual truth nor
execution authority.** Enforced today by: the closed validators
(no field can express approval or authorization); the advisory
airlock (contributions, deliberations, and syntheses are not
inputs to the gate, the dispatcher, Governed Execution
authorization, or the Constitution Engine evaluator — covered by
the `advisory-airlock` test suite); and gate invariance (gate
snapshot and verdict byte-identical before and after a
deliberation, proven in the PCA build).

**Where it must be extended:** every future AI touchpoint enters
through the same airlock pattern or it does not enter. The
Decision Compiler's interpretation step binds generated content as
untrusted until validated; Policy as Code's AI-proposed rule
translation requires recorded human validation before activation —
the same invariant, further consumers.

## 5. Status of this increment

This document lands the touchpoint inventory, the determination
framework, and the interface discipline. **The airlock-coverage
audit as an executed test run, and the cost-accounting
confirmation as a code check, require processing the tree** and
are staged as a build with its own approval text in the
consolidation run record. No AI capability's behaviour was changed
by this document. No per-person scoring of any kind is introduced
or endorsed by anything in this set; evaluation mathematics in
this product scores interventions and records, never people.
