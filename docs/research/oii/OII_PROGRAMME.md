# OII — Organizational Integrity Index: Stage 4 Research Programme

**Surface:** research layer only. This programme is not part of the
demonstration storefront, is not in the advisor's operating path, and
makes no claim about any real institution.

**Register state (recorded, not applied by this document):** CR-032 —
Designed at the EX-2 baseline (2026-12-25). The transition this
programme proposes is recorded in the landing record for this set;
register transitions are recorded, never applied, by a build.

## 1. What OII is

OII is a versioned quantitative research methodology for measuring
institutional governance and organizational risk (directive §15),
reinstated 2026-12-24 at Stage 4 under the guardrails in §2. It
computes, over **synthetic organizations only**, a weighted score
across seven dimensions drawn from directive §15:

| Dimension | Experimental weight (programme v1) |
|---|---|
| Governance accountability | 18 |
| Compliance performance | 18 |
| Control effectiveness | 16 |
| Evidence reliability | 16 |
| Incentive alignment | 10 |
| Remediation effectiveness | 12 |
| Organizational adaptability | 10 |

The directive names the dimensions as potential dimensions and
directs that initial weights and models be treated as experimental;
it states no numeric weights. The weights above are therefore set
by this programme specification (version `oii-research/1`), are
labelled experimental wherever the score is reported, and are a
recorded programme decision — not a quotation of the directive.

## 2. Guardrails (binding; enforced in the artefact, §4)

1. **Evidence coverage and uncertainty are reported with any
   score.** No OII output exists in a form that separates the score
   from its coverage and uncertainty figures; they are fields of
   the same record.
2. **No moral or psychological worth.** OII measures organizational
   constructs recorded as human-supplied values about a synthetic
   organization. It assigns no worth — moral, psychological, or
   otherwise — to any person or institution, and it computes no
   per-person score of any kind.
3. **No creditworthiness claims without validation.** The method is
   unvalidated. Every output carries `validationStatus:
   "unvalidated"` and a claim scope of research only. No output may
   be described as establishing, estimating, or implying the
   creditworthiness of any organization.
4. **Synthetic data only.** The subject of an assessment must
   declare `subjectKind: "synthetic_organization"`; any other
   subject kind is refused in validation.
5. **M0 quarantine untouched.** The quarantined constructs are
   never computed, shown, or exported by this programme; the
   2026-12-24 reinstatement does not lift the quarantine and
   neither does this programme.

## 3. Method (as specified for the build)

- Inputs are human-supplied, recorded values per dimension:
  an integer value 0–100, the number of evidence items observed,
  and the number expected. No input is inferred from records about
  a person.
- Coverage per dimension is observed ÷ expected (capped at 1);
  overall coverage is total observed ÷ total expected, reported in
  permille (integer, floor).
- If overall coverage is below 500 permille, the assessment
  **abstains**: the outcome is `abstained_evidence_inadequate` and
  no score is produced. An abstention is a result, and is published
  alongside scored results (§5).
- The score is the weight-renormalized mean over dimensions with
  evidence (coverage > 0), computed in integers and reproducible
  from the record alone.
- Uncertainty is reported as a half-width on the score:
  `5 + round((1 − coverage) × 35)`, capped at 45, with the
  resulting interval. This is an experimental heuristic expressing
  measurement incompleteness; it is not a statistical confidence
  interval and is never described as one.
- Every result decomposes: the record carries each dimension's
  value, weight, coverage, and contribution, so the score can be
  re-derived by hand.

## 4. How each guardrail is enforced in the artefact itself

| Guardrail | Enforcement in the code (`src/server/domain/research/oii.ts`) |
|---|---|
| Coverage + uncertainty with any score | `OiiResult` has no score-only form: `score`, `uncertainty`, and `evidenceCoverage` are sibling fields of one result object; the abstention path returns `score: null` with coverage still reported. A unit test asserts no result object exists with a score and without coverage/uncertainty. |
| No moral/psychological worth | The input shape admits only organizational dimension values for a synthetic organization; unknown fields are refused (`OII_FIELD_UNKNOWN`), and a person subject kind is refused (`OII_SUBJECT_FORBIDDEN`). `validateResearchClaimText` refuses claim text asserting worth of a person or institution. |
| No creditworthiness claims | `validationStatus` is the constant `"unvalidated"` and `claimScope` the constant `"research_only"` in the method module — not caller-supplied. `validateResearchClaimText` refuses text asserting creditworthiness. |
| Synthetic only | `subjectKind` must be exactly `"synthetic_organization"` (`OII_SUBJECT_NOT_SYNTHETIC`). |
| M0 quarantine | The module contains no quarantined construct, computes none, and exports no field for one; a unit test sweeps the module's exported names and result keys against the quarantine list. |

## 5. Results reporting, including negative and null results

Every executed run — scored, abstained, or refused — is a
publishable research result of this programme. Abstentions and
below-threshold coverage are reported with the same prominence as
scores; a run set that reports only scored assessments misstates
the method's behaviour. No run has been executed yet: at this
stage the programme's result set is **empty**, and this document
claims no results.

## 6. Limitations

- The method is unvalidated: reliability, construct validity, and
  incremental predictive value are untested. Independent evaluation
  of those three is the programme's completion requirement
  (component register, row 13).
- Dimension values are human judgments recorded as integers; the
  arithmetic is exact, the judgments are not measurements.
- The uncertainty half-width is an experimental heuristic (§3),
  not a confidence interval.
- Weights are programme-set experimental values (§1); score
  sensitivity to the weights is untested until a sensitivity run
  is executed and recorded.
- Nothing in this programme describes any real institution, and no
  score may be quoted outside the research layer with its coverage,
  uncertainty, and validation status attached.
