# AOPA — Aletheia Organizational Portfolio Algorithm: Stage 4 Research Programme

**Surface:** research layer only. This programme is not part of the
demonstration storefront, is not a product, and manages no assets.

**Register state (recorded, not applied by this document):** CR-031 —
Designed at the EX-2 baseline (2026-12-25). The transition this
programme proposes is recorded in the landing record for this set;
register transitions are recorded, never applied, by a build.

## 1. What AOPA is

AOPA is a research environment (directive §14) for measuring
whether organizational information adds anything to conventional
financial portfolio models. It compares three model portfolios
over synthetic data:

- **Model A** — conventional financial variables only
  (equal-weight baseline).
- **Model B** — financial variables plus existing (third-party
  style) governance information, as a tilt on inverse-variance
  weights.
- **Model C** — financial variables plus the organizational
  indicator values produced by the OII research programme
  (`oii-research/1`), as the same form of tilt.

The research question is the deep-dive question of record: whether
Model C provides incremental value after accounting for costs,
conventional risk factors, and existing governance information.
AOPA was reinstated 2026-12-24 at Stage 4 under the guardrails in
§2, on the path the 2026-12-17 AOPA stop report recorded as
Option C: an OII-class research methodology authorized first as a
bounded research instrument, after which AOPA is specified on top
of it. The Dec 17 stop rested on the then-governing
interventions-only line; the Dec 24 reinstatement superseded that
line for these two programmes only, under the guardrails below.
AODA's interventions-only rule (CR-030) is unchanged.

## 2. Guardrails (binding; enforced in the artefact, §4)

1. **Research only.** AOPA runs are research records. The module
   has no execution, order, account, or custody surface of any
   kind.
2. **No live client capital.** Inputs must declare a synthetic
   dataset; any field asserting live or client capital is refused
   in validation, and every result carries `liveCapital: false`
   as a constant of the method, not a caller-supplied flag.
3. **No superiority claims without demonstrated research value.**
   A run's outcome is a verdict from a fixed enumeration —
   `incremental_value_demonstrated`, `not_demonstrated`, or
   `inconclusive` — computed by the stated rule in §3. The record
   contains no superiority claim field and no free-text claim
   slot; `validateResearchClaimText` refuses claim text asserting
   investment superiority for programme outputs.
4. **Synthetic data only.** Series are synthetic, generated from a
   recorded seed; no real security, issuer, or institution is
   identified by an instrument (instruments carry synthetic labels
   only).
5. **M0 quarantine untouched.** No quarantined construct is
   computed, shown, or exported.

## 3. Method (as specified for the build)

- Point-in-time discipline: weights for each out-of-sample period
  are computed only from the training window ending before that
  period. Walk-forward validation: an expanding training window,
  rebalanced one period at a time over the out-of-sample span.
- Transaction costs: 10 basis points of turnover deducted at each
  rebalance, identical for all three models.
- Survivorship discipline: the instrument set is fixed at dataset
  creation for the whole run; no instrument may be added or
  removed mid-run (the input shape has no such operation), and the
  dataset descriptor records the full set.
- Reported per model, over the out-of-sample span: total return
  (basis points), volatility (basis points), maximum drawdown
  (basis points), and a risk-adjusted figure (mean period return
  per unit volatility, scaled ×1000, integer).
- Verdict rule (deterministic, stated in advance): incremental
  value is `incremental_value_demonstrated` only if Model C's mean
  paired per-period difference against Model B is positive, Model
  C beats Model B in at least 60% of out-of-sample periods, and
  Model C's risk-adjusted figure exceeds Model B's. Fewer than
  four out-of-sample periods is `inconclusive`. Anything else is
  `not_demonstrated`. All three verdicts are publishable results
  (§5).
- Regime analysis and formal statistical-significance testing are
  **not** in method v1; the verdict rule is a stated decision rule,
  not a significance test, and is never described as one. This is
  a limitation of the method, recorded in §6.

## 4. How each guardrail is enforced in the artefact itself

| Guardrail | Enforcement in the code (`src/server/domain/research/aopa.ts`) |
|---|---|
| Research only | The module exposes one pure computation over recorded inputs. It has no network, account, order, or execution function; its result type is a research record. |
| No live client capital | Dataset must declare `datasetKind: "synthetic"` (`AOPA_DATASET_NOT_SYNTHETIC`); unknown fields — including any capital or account field — are refused (`AOPA_FIELD_UNKNOWN`); `liveCapital: false` and `researchOnly: true` are constants in the result. |
| No superiority claims | The result's only evaluative field is the verdict enumeration computed by the §3 rule. There is no claim string in the result shape, and `validateResearchClaimText` (shared research-claim guard) refuses superiority phrasing for programme outputs. A `not_demonstrated` verdict is a first-class result, tested as such. |
| Synthetic only | As above; instrument labels are synthetic identifiers and the dataset descriptor carries the generation seed. |
| M0 quarantine | No quarantined construct appears in inputs, computation, or outputs; a unit test sweeps exported names and result keys against the quarantine list. |

## 5. Results reporting, including negative and null results

A run whose verdict is `not_demonstrated` or `inconclusive` is a
result of this programme and is published alongside any
`incremental_value_demonstrated` run. Reporting only favourable
verdicts would be a superiority claim by selection, which §2.3
forbids. No run has been executed yet: at this stage the
programme's result set is **empty**, and this document claims no
results and no research value.

## 6. Limitations

- Synthetic series generated from a seed demonstrate the machinery
  and nothing about real markets; a demonstrated verdict on
  synthetic data is not evidence of investment value.
- The verdict rule is a pre-stated decision rule, not a
  statistical-significance test (§3); regime analysis is out of
  method v1.
- Model C's inputs are OII research values, which are themselves
  unvalidated (see the OII programme's limitations); AOPA results
  inherit that status.
- The three-model reading (A conventional, B + existing governance
  information, C + Aletheia organizational methodology) is the
  reading recorded in the 2026-12-17 AOPA stop report §7.1; the
  directive does not label Models A and B explicitly.
- No deployment involving actual client capital is authorized by
  this programme at any verdict.
