# RFC-013 — Counterfactual Replay & Compliance Drift


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a clinic changes its intake rules. A year later someone asks: would last year's cases have come out the same under the new rules? Today that is guesswork, because nobody can rebuild exactly what was decided or why. Practice can also drift: each small step away from the written rules looks harmless, until an audit finds a large gap.

This document proposes two measuring tools. The first re-runs a past case from its signed records under a different version of the rules and reports what would have changed. The second keeps a running total of the gap between what the rules say and what records show, and alerts people when the total passes a set limit.

This is a proposal on paper, not something the software does today. The tools only measure and report. They cannot change a past decision, change the rules, approve anything, or authorise anything by themselves. People must act through the existing approval process.

If built, the tools would be used by the people who run and check the system, and would affect anyone whose case records are re-examined.

### Summary

Adds two advice-only tools. The first re-runs past decisions from the recorded facts under a different version of the rules, and produces a signed report of what would have changed, changing no past decision. The second adds up the gap over time between what the rules prescribe and what records show happened, and alerts when that gap passes a set limit; it only measures and reports.

### Source concept

Two anchors from Santa Barbara Legal Clinic's proprietary ChessmanOS, simplified to what the baseline can honestly support: **Anastasis** — structural causal models and counterfactual simulation over historical records, back-tested against held-out periods — and the **PID control anchor** (God with Adam, Se↔Ti): detect the error between rule intent and action telemetry, and measure it over time. The replay half (re-running past decisions from their recorded facts) is adopted; the control half is adopted only as *measurement* — see Non-goals.

### Problem

Policy and gate rules change over a system's life, and two questions recur. First: *would this matter have been decided differently under the other policy version?* Today that question is answered by opinion, because the historical decision was produced by a live system whose inputs and rules can no longer be reconstructed exactly. Second: *is practice drifting away from policy intent?* Individual actions each look defensible, but the cumulative gap between what the policy says and what the telemetry shows grows unnoticed until it surfaces as an audit finding. The baseline's signed chains make the first question answerable in principle — every input to every decision is recorded — but nothing in the baseline performs the replay, and nothing accumulates the drift signal.

### Proposal

Add two advisory capabilities over the existing signed chains:

**(a) Counterfactual replay.** Take a matter's signed chain as the sole input. Re-run the gate's decision function over the recorded decision inputs, substituting an **alternate policy/gate version**, and produce a **decision diff**: for each recorded decision, the actual outcome, the counterfactual outcome under the alternate version, and the recorded inputs both were computed from. Replay is deterministic (the same records and rule version always give the same result) — the same chain and the same alternate version always produce the same diff — and is used for backtesting: replay over held-out historical periods to estimate a proposed policy version's effect *before* it is adopted. A replay result is a report, signed and stored as a chain event referencing its inputs; it changes no recorded decision.

**(b) Compliance-error integral.** Define, per policy rule, a signed error signal over action telemetry: the degree to which recorded actions in a window diverge from the action the rule prescribes for the recorded inputs. Accumulate the signal over time as an **integral** (area under the error curve), per scope and per rule. When a scope's integral crosses a configured threshold, the system raises a **drift alert** as a signed chain event, for humans to investigate. The integral is a measurement instrument: it detects and reports drift, and nothing in this RFC acts on it automatically.

### Data model / schema

```jsonc
// ReplayReport + DriftAlert — canonical JSON, signed chain events (reports, not decisions)
{
  "type": "replay_report",
  "replayId": "replay_<uuid>",
  "matterId": "matter_<uuid>",
  "chainHeadRef": "string",            // the chain state replayed; replay never reads live state
  "actualPolicyVersion": "string",
  "alternatePolicyVersion": "string",
  "decisionDiffs": [
    {
      "decisionRef": "string",         // the recorded decision being re-evaluated
      "inputsHash": "sha256:<hex>",    // recorded inputs both runs were computed from
      "actualOutcome": "string",
      "counterfactualOutcome": "string",
      "changed": true
    }
  ],
  "heldOutPeriod": { "from": "RFC3339", "to": "RFC3339" } , // where used for backtesting
  "computedBy": "stage identity (RFC-004)",
  "computedAt": "RFC3339"
}

{
  "type": "drift_alert",
  "alertId": "drift_<uuid>",
  "scopeId": "scope_<uuid>",
  "ruleRef": "string",                 // policy rule whose error integral crossed threshold
  "window": { "from": "RFC3339", "to": "RFC3339" },
  "errorIntegral": 0.0,                // accumulated signed error over the window
  "threshold": 0.0,
  "contributingRefs": ["string"],      // telemetry / action events contributing to the integral
  "raisedAt": "RFC3339"
}
```

Invariants:

- Replay reads only the signed chain at a named head. It must be possible to reproduce a replay report byte-for-byte from the chain, the two policy versions, and the decision function version — all three are named or hashed (a hash is a short code that changes if the content changes) in the report.
- A replay report never alters the chain it replays; its diffs are statements *about* recorded decisions, not new decisions.
- A drift alert is raised by computation over recorded events and is itself recorded; alerts are never silently cleared — resolution is a subsequent human-recorded event (typically an RFC-001 ResolutionPath).

### Gate & Proof Spine integration

- Both capabilities are **read-only over the Proof Spine and advisory in effect**. The gate does not consult replay results or drift integrals when deciding, and neither capability can modify a policy, a gate parameter, or a recorded decision. As with every RFC in this series, **these features authorise nothing; they inform humans, who act through the existing gate and RFC-001 paths.**
- Replay is possible *because* of the Proof Spine: decision inputs are Ed25519-signed (signed with a digital signature method that makes later changes detectable) chain events, policy versions are recorded artefacts, and the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show) fixes the chain state replayed. Timestamps relevant to held-out periods are those anchored by RFC 3161 CMS/X.509 tokens.
- The offline JavaScript and Python verifiers gain a replay check: given a chain export and a replay report, re-run the replay and confirm the diff matches — the same determinism discipline the baseline already applies to verification, extended to counterfactuals.
- Drift computation runs as an RFC-004 stage identity scoped to reading telemetry for its scope; it holds no key capable of changing policy or gate state.

### API sketch

```
POST   /api/v1/matters/{matterId}/replays                 -> 201 ReplayReport (body names alternatePolicyVersion)
GET    /api/v1/replays/{replayId}                         -> 200 ReplayReport
GET    /api/v1/scopes/{scopeId}/drift                     -> 200 per-rule error integrals over a window
GET    /api/v1/scopes/{scopeId}/drift-alerts              -> 200 [DriftAlert]
POST   /api/v1/replays/{replayId}/verify                  -> 200 recomputation report (verifier path)
```

### Security & threat considerations

- **Counterfactual overclaim:** a diff showing "the other policy would have decided differently" invites the inference that the other outcome was *correct*. Mitigation: reports state outcomes only, name both policy versions and the decision function version, and carry no correctness claim; correctness remains a human judgement recorded through RFC-001.
- **Cherry-picked replays:** replaying only matters that flatter a proposed policy change. Mitigation: replay reports are chain events over named chain heads; a scope's replay history is enumerable, and backtests must declare their held-out period in the report.
- **Drift gaming:** once an integral is watched, behaviour may optimise for the metric rather than the policy. Mitigation: the integral is computed per rule from recorded telemetry by a read-only stage; the contributing events are listed in every alert, so the computation is auditable rather than a black-box score.
- **Threshold tampering:** quietly raising a drift threshold to suppress alerts. Mitigation: thresholds are configuration recorded as signed events; a threshold change is visible in the chain and applies prospectively only.

### Tests & conformance

- Evidence v2 conformance vectors (standard test examples the result must match): a chain whose decisions are identical under both policy versions (diff must show no changes); a chain with a decision that flips under the alternate version (diff must show exactly that flip, with matching `inputsHash`); a replay report with a tampered diff entry (verifier recomputation must fail); telemetry with accumulating rule divergence (alert must raise at the configured threshold crossing, and not before).
- Adversarial tests: replay requested against live state instead of a named chain head (must be refused); a drift alert with contributing refs outside its window (must fail verification); threshold change applied retroactively to suppress an existing alert (alert must stand).
- Property tests: replay determinism — repeated replays of the same chain and versions produce identical reports; integral monotonicity — adding only error-contributing events in a window never decreases the integral's magnitude for that rule.

### Rollout

1. Replay available behind a feature flag for closed matters in pilot scopes; reports reviewed by operators for usefulness before any wider use.
2. Drift integrals computed and displayed in observe-only mode; alert thresholds set from observed pilot values, recorded as signed configuration.
3. Drift alerts enabled for pilot scopes; both features remain advisory regardless of rollout stage.

### Non-goals

- **No live PID control loop on the gate.** The source material's control-theory anchor is adopted as error *measurement* only. The system never auto-adjusts policy text, gate parameters, thresholds of the gate itself, or decision behaviour in response to drift or replay results. Any change those reports motivate is made by humans, through the normal policy-change and gate processes, and is recorded as such.
- Replay does not reopen, appeal, or amend recorded decisions; a counterfactual outcome has no standing in the matter it describes.
- No causal claim beyond the diff: replay compares two rule versions over recorded inputs; it does not model unrecorded causes, and reports must not be presented as causal proof.

### Open questions

- Which decision functions in the baseline are deterministic enough today for exact replay, and what work is needed for the rest?
- How should policy versions be archived so that any historical version remains replayable indefinitely?
- What default windows and thresholds make drift alerts signal rather than noise in a small pilot scope?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
