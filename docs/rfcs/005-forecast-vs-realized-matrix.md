# RFC-005 — Forecast-vs-Realized Matrix


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

A clinic pilot might promise that cases will move ten percent faster in fourteen days. Without a record made in advance, staff could later pick a kinder starting point or measure and claim success anyway. This document proposes that every such promise be signed and written down before work starts. It must state the measure, the starting value and where it came from, the predicted value, how it will be measured, the deadline, and which work stages should move it. When the deadline passes, a real measurement is taken in the same way. The server, not the person who made the promise, marks it supported, missed, or unclear. There is no league table and no automatic reward or penalty. This is a proposal on paper, not something the software does today, and nothing in it can approve anything by itself. Pilot partners and clinic staff running pilots would use it if built.

### Summary

Every claim about results must be written down in advance as a signed forecast tied to a decision record. It states the measure, the starting value and where it came from, the predicted value, how it will be measured, the deadline, and which stages should move it. Later, the server compares it with a measurement and marks it supported, missed, or unclear — never the person who made the claim.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **Predictive KPI (a key performance measure) × SCLF (stage helpers, one for each stage of work) matrix** in the Resolution Path Studio: outcomes are forecast per stage/function before action, then compared with realised results, so predicted and actual performance sit in one matrix.

### Problem

Pilot claims are easy to make and hard to audit. A pilot engagement may promise, for example, "≥10% KPI movement in 14 days" (the Cathedral Key pilot framing in the source material), but unless the claim, its baseline, its measurement method, and its deadline are fixed *before* the work starts, any later report can select favourable baselines and metrics after the fact. ProofOS's purpose is to make institutional claims checkable; at present it can prove records and decisions (RFC-001), but not whether a *prediction about outcomes* was borne out.

### Proposal

Every pilot KPI claim is registered in advance as a **signed forecast** bound to a ResolutionPath (RFC-001): metric, baseline value and its source snapshot, predicted value or delta, measurement method, horizon, and the stage(s) (RFC-004) expected to move it. When the horizon expires, a **realized measurement** is recorded from a later signed snapshot using the registered method. The system computes forecast-vs-realized per claim and renders the matrix: rows are forecasts, columns are stage attributions, cells show predicted vs. realized and the variance. A claim is *supported*, *missed*, or *indeterminate* (measurement impossible as specified) — computed by the server from signed inputs, never asserted by the claimant.

Primary use: the three founding institutional pilot partners. Each pilot's claims become falsifiable artefacts that the partner and the Santa Barbara Legal Clinic can both verify from the export, using the offline verifiers.

### Data model / schema

```jsonc
// Forecast — signed chain event, normally created with its ResolutionPath
{
  "type": "forecast",
  "forecastId": "fc_<uuid>",
  "resolutionPathId": "rp_<uuid>",
  "matterId": "matter_<uuid>",
  "partnerRef": "string",              // pilot partner identifier (pseudonymous in exports if required)
  "metric": "string",                  // e.g. "median_days_intake_to_file"
  "unit": "string",
  "baseline": {
    "value": 0,
    "snapshotId": "snap_<uuid>",       // baseline must come from a signed snapshot
    "measuredAt": "RFC3339"
  },
  "prediction": {
    "kind": "delta_percent",           // delta_percent | delta_absolute | threshold
    "value": -10,                      // e.g. -10 (%)
    "direction": "decrease"
  },
  "measurementMethod": "string",       // named, versioned method identifier — not free text alone
  "horizonDays": 14,
  "stageAttribution": ["observe", "act"],
  "registeredBy": "actor_<uuid>",
  "registeredAt": "RFC3339",
  "tsaTokenRef": "string | null"
}

// RealizedMeasurement + ForecastOutcome
{
  "type": "realized_measurement",
  "measurementId": "rm_<uuid>",
  "forecastId": "fc_<uuid>",
  "value": 0,
  "snapshotId": "snap_<uuid>",         // must post-date forecast registration + horizon
  "methodUsed": "string",              // must equal forecast.measurementMethod to be comparable
  "measuredAt": "RFC3339"
}

{
  "type": "forecast_outcome",           // computed by the server, recorded as a signed event
  "forecastId": "fc_<uuid>",
  "outcome": "indeterminate",          // supported | missed | indeterminate
  "predictedValue": 0,
  "realizedValue": 0,
  "variancePercent": 0,
  "reason": "string"                   // required when outcome == "indeterminate"
}
```

Invariants:

- A forecast cannot be registered with a baseline snapshot created after the forecast's registration time, and cannot be edited after registration; a corrected claim is a new forecast referencing the one it supersedes.
- A realized measurement whose `methodUsed` differs from the registered method yields `indeterminate`, not a quietly incomparable number.
- Outcomes are computed only after the horizon has elapsed, against a snapshot that post-dates registration plus horizon.

### Gate & Proof Spine integration

- **Forecasts authorise nothing and certify nothing.** A `supported` outcome is a computed comparison of two signed measurements; it is not a gate decision and confers no status on a partner, a release, or the system.
- Forecasts, measurements, and outcomes are Ed25519-signed (signed using Ed25519, a digital signature method) chain events; registration and measurement times are anchored with RFC 3161 CMS/X.509 tokens so "registered in advance" is provable, not asserted. The baseline and realized snapshots are Merkle-committed (added to a sealed list where later changes show) as usual.
- The offline verifiers gain a forecast check: from an export they can confirm the forecast predates its horizon, the baseline snapshot predates registration, the realized snapshot post-dates the horizon, the methods match, and the arithmetic of the outcome is correct.

### API sketch

```
POST   /api/v1/resolution-paths/{id}/forecasts        -> 201 Forecast
GET    /api/v1/matters/{id}/forecasts                 -> 200 [Forecast + latest outcome]
POST   /api/v1/forecasts/{id}/measurements            -> 201 RealizedMeasurement
GET    /api/v1/pilots/{partnerRef}/matrix             -> 200 forecast-vs-realized matrix (rows × stage columns)
GET    /api/v1/forecasts/{id}/outcome                 -> 200 ForecastOutcome
```

Feature flag: `forecast_matrix_enabled`, default off outside pilot matters.

### Security & threat considerations

- **Baseline shopping:** mitigated structurally — the baseline must be a signed snapshot predating registration, and the snapshot ID is fixed in the forecast. A claimant can still choose a favourable *metric*; the matrix shows all registered forecasts for a pilot, including missed ones, so selective registration is visible by its gaps only if registration is mandatory per pilot agreement — an operational requirement, noted here because software alone cannot enforce it.
- **Method drift:** method identifiers are versioned; a silent method change produces `indeterminate`, which is the safe failure.
- **Partner confidentiality:** exports use `partnerRef`; whether a partner is named in a public artefact is a publication decision outside this RFC, and the schema does not require a legal name.
- **Goodhart risk:** once a metric is a pilot target it will be optimised; the matrix mitigates by keeping the raw baseline/realized values and snapshots inspectable, not just the headline variance.

### Tests & conformance

- Evidence v2 conformance vectors (standard test cases that check the rules are followed): forecast registered, horizon elapsed, matching method, prediction met (supported); prediction unmet (missed); method mismatch (indeterminate); realized snapshot predating horizon end (outcome computation must refuse); baseline snapshot created after registration (registration must refuse).
- Adversarial tests: edit a registered forecast's prediction in the store (signature verification must fail); backdate a forecast without a TSA token (verifiers must flag registration time as unanchored); submit a realized measurement from an unsigned snapshot (must refuse).
- Arithmetic property tests: outcome computation over randomised predicted/realized pairs matches an independent implementation.

### Rollout

1. Schema and registration API behind the flag, for pilot matters only.
2. Outcome computation job and matrix endpoint; console matrix view read-only.
3. Verifier forecast checks merged with the conformance vectors.
4. After the first pilot cycle, review `indeterminate` rate — a high rate indicates method specifications are too loose — before any wider enablement.

### Non-goals

- No public leaderboard or cross-partner ranking.
- No automatic consequences from outcomes: a missed forecast triggers review by humans, not penalties, score changes (RFC-008), or gate effects.
- No forecasting by AI models in this RFC: forecasts are human-registered claims. Model-generated forecasts, if ever proposed, need their own RFC and RFC-003 divergence handling.

### Open questions

- What minimum set of metrics should every pilot register, so matrices are comparable across the three founding partners?
- Should forecasts be visible to the partner in real time, or only at horizon end, to avoid mid-pilot metric management?
- Who may register a realized measurement — operator, partner, or both with countersignature?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
