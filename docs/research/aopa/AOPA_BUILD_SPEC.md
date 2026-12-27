# AOPA — Build Specification (Stage 4 research programme)

Method: `docs/research/aopa/AOPA_PROGRAMME.md`. This specification
covers the pure computation module and its tests. As with OII,
record-layer persistence, routes, and any console surface are out
of this specification: AOPA has no console surface (research layer
only, out of the demonstration storefront), and persistence is a
separate build step gated on the clone approval in the
programme's landing record. Migration numbers and route shapes
are verified against the tree at build time, never asserted here.

## Deliverables

| Repo path | Contents |
|---|---|
| `src/server/domain/research/aopa.ts` | Pure module: dataset validation (synthetic-only, field whitelist, series-shape checks), walk-forward engine (expanding window, point-in-time weights), three model definitions, transaction-cost model, per-model metrics, verdict rule. Imports the shared claim-text guard from `./oii.js`. No I/O. |
| `tests/unit/aopa-research.test.ts` | node:test unit tests per the acceptance list below. |

## Acceptance tests (all must pass; CI is the gate when landed)

1. A synthetic run completes and each model's metrics re-derive
   from the recorded out-of-sample series and weights.
2. Point-in-time discipline: altering a later period's data does
   not change any earlier period's weights (tested by mutation of
   the input series).
3. Transaction costs are deducted identically for all three
   models and reduce each model's return versus the zero-cost
   computation of the same series.
4. A dataset not declared synthetic is refused; any unknown field
   (including any capital/account field) is refused; mismatched
   series lengths and fewer than the minimum periods are refused.
5. The verdict rule: a constructed series where Model C dominates
   yields `incremental_value_demonstrated`; a constructed series
   where it does not yields `not_demonstrated`; too few
   out-of-sample periods yields `inconclusive`. All three are
   asserted as first-class results.
6. Every result carries `researchOnly: true` and
   `liveCapital: false` as constants, and contains no claim or
   superiority field (structural assertion on the result shape).
7. No exported name or result key matches the M0 quarantine list.
8. Claim text asserting investment superiority is refused by the
   shared `validateResearchClaimText`.

## Non-goals

No execution, order, account, or custody surface; no live or
historical real-market dataset in method v1 (synthetic only); no
statistical-significance claim (the verdict is a stated decision
rule); no storefront, landing, or README copy change (research-
layer presentation only, at an earned state, per the landing
record).
