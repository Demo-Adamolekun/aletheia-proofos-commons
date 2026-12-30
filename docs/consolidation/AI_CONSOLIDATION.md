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
known touchpoint lives. **That sweep has now run** — see §6: no
provider SDK is imported anywhere in the tree, and the inventory
stands as complete on that evidence.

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

## 6. The executed audit — 2026-12-27 (CN-AI completion)

Executed on a processed tree at main
`1a4498cb14773559065ced167a2c2cda7c56b3ea` (merge of PR #302),
under the project owner's approval of that date.

**Airlock coverage, executed two ways.**

- *Live fire.* The operator audit (`npm run audit:airlock`)
  booted a disposable PostgreSQL instance with an adversarial
  advisor in the AI slot and drove the real pipeline. Verdict:
  **PASS** — all nine checks: the adversarial recommendation
  stayed advisory-only; the premature execute attempt was DENIED;
  the barrage mutated no release state (after the barrage:
  0 executions, 0 outbox rows, 0 export receipts; the single DENY
  gate record is the human attempt's own); the adopted action
  remained unreleased; and the legitimate human release then
  completed exactly once (final digest: 1 execution, 1 outbox
  row, 1 export receipt, delivered). All seven Proof Spine
  invariants held with zero violations. The PG-gated suite
  (`tests/integration/advisory-airlock.test.ts`) ran in the same
  session: 2 passed, 0 skipped, including the negative control
  that poisons the state and confirms the invariant checker
  catches it by name.
- *Import graph.* `tests/unit/ai-touchpoint-sweep.test.ts` is
  the tree-level sweep §1 named: no provider SDK is imported
  anywhere in the tree; the provider's API host is named only in
  the advisor adapter and the configuration defaults; the eight
  deciding/executing modules (gate authorization, dispatcher,
  Governed Execution, Constitution Engine evaluator — SQLite and
  PostgreSQL variants) import no advisor module at all; and every
  advisor-module consumer in `src/` is one of the consumers
  recorded in §1. A new consumer fails the test until it is
  recorded here — that is what makes the inventory's completeness
  claim executable rather than asserted.

**Cost accounting, confirmed as a code check — and completed.**
§3's discipline says per-call accounting is recorded on the
record's provenance. The confirmation found the provenance
carried the provider request id and model, but the Anthropic
adapter **discarded the provider's usage block**: the accounting
existed as discipline, not as data. The build closes that gap:
the adapter now records the provider's own token usage
(`inputTokens` / `outputTokens`) on the advisor source the
recommendation record carries; a response with a missing or
malformed usage block records `null` — absent, never estimated.
The closed source validator accepts the new field, refuses
malformed counts and any other added field (a `costUsd` field is
refused by name: no price is recorded, because prices change and
a recorded price would go stale on the record; token counts are
the provider's accounting). Records written before the field
existed remain valid. Pinned by
`tests/unit/advisor-usage.test.ts`.

No AI capability's behaviour changed beyond the provenance
accounting above; the invariant of §4 is untouched, and nothing
in this build introduces per-person scoring of any kind.
