# RFC-065 — Operational Readiness Mirror


### Status

Proposal. Tier 2 — prototype behind a feature flag. **Directed to build 2026-12-02 (superseding the Hold logged in Annex B, 2026-12-01); implemented in the change that adds this document to the published series.**

### Provenance

Source: the pasted "ALETHEIA PROOFOS v16.0.0 — Definitive GitHub Codespaces Build and Verification Guide" (prepared 4 November 2026; pasted 2026-12-01; unverified lineage — a reconstruction source, not verified original source code). The guide's hierarchy includes **LiquidIT**, an "internal operational readiness mirror" whose authority ceiling is `READY_TO_REQUEST_PROOF_SPINE_EVALUATION` — it may say the platform is ready to *ask*, never that anything is approved. This Request for Comments (RFC) adopts that function and ceiling, under a neutral name. It does **not** adopt the guide's "LiquidIT by ChessmanDEX" branding: ChessmanOS psyche material is framing only under the Pilot 001 design dispositions, and nothing in this RFC scores people or matters.

### In plain words

The system keeps meticulous records of the *work* — every approval, every release, every check. It keeps far looser records of *itself*: whether backups were actually restored lately to prove they work, whether the failover drill passed, whether the monitoring is awake. Those things are done — there are drill scripts and alert rules — but their results live in terminal output and habit, not in the record. So when an institution asks the most ordinary operational question — "is this platform, today, in a fit state to be relied on?" — the honest answer is a shrug assembled from memory. This document proposes a readiness record: a signed, expiring statement, computed from the actual results of the platform's own drills and checks, whose possible states run from "not ready" up to exactly one flattering word — "ready to request evaluation." It can never say "approved," "safe," or "compliant," because readiness is not authority: a ready platform still needs the Proof Spine for every single release, exactly as an unready one does. The record's job is narrower and more useful: to make operational fitness a checkable fact with an expiry date, instead of a feeling. The change that publishes this document also implements it, with three recorded choices: the routes follow the codebase's existing convention (/api/readiness, /api/readiness/history, /api/readiness/recompute) rather than the sketch's /api/v1 prefix; checks evaluate the evidence available in the deployment — drill and probe runs recorded on the system chain (restore drill, failover drill, timestamp-authority pair, observability), the transparency log's latest signed tree head, the release signer's own key list, and the current signed revocation list — and the live-state checks cannot be recorded by an operator's assertion, only the recorded-evidence kinds can; and both offline verifiers recompute the record independently (signature, hash, the closed vocabulary, and the state derived at computation time and at any later read time), so the mirror's arithmetic is checkable by the institution, not just by the platform. Signing uses the production release signer path — the key service in production — never a file signer.

### Summary

This proposes an Operational Readiness Mirror: a signed, expiring record computed from the platform's own operational checks — restore drills, failover drills, observability, key-service health, anchoring heartbeat — whose highest attainable state is "ready to request Proof Spine evaluation," and which authorises nothing, blocks nothing by itself, and is never a score of any person or matter.

### Source concept

The guide places LiquidIT in the platform hierarchy as an *internal mirror*: it reflects operational readiness to the institution itself, and its ceiling is written into its definition — at most `READY_TO_REQUEST_PROOF_SPINE_EVALUATION`. That ceiling is the idea worth keeping. Readiness mirrors fail in two directions in most systems: they become dashboards nobody signs (so nobody is answerable for the reflection), or they become gates (so "ready" quietly becomes a permission). The guide's design refuses both: a record, with a ceiling. What the series already owns, and this RFC does not duplicate: RFC-041's Proof Readiness Index and RFC-048's Proof Formation Signals measure the readiness of a *matter's file*; RFC-058 governs degraded-mode operation when things are already wrong; the pilot's Supervision Quality capture (RFC-039/040) measures the human layer. None of them records the *platform's* operational fitness as a signed, expiring artefact. That is this RFC's whole territory.

### Problem

- **Operational evidence evaporates.** Restore drills, failover drills, lease drills and observability checks exist as scripts (`scripts/restore-drill.mjs`, `scripts/failover-drill.mjs`, `scripts/ops-observability-check.mjs` and siblings). Their results are console output. A drill that passed in March is indistinguishable, in June, from a drill nobody ran.
- **Fitness questions get answered from the wrong records.** Auditors and pilot institutions ask about operational fitness and are shown matter-level proof machinery — which is excellent, and also not the question. The platform's own state has no artefact to point at.
- **No expiry on confidence.** Even when a check was run and passed, nothing records when its result stops being current. Confidence in a restore drill does not decay in any record; it just silently ages.

### Proposal

Specify an **Operational Readiness Record**: a signed, expiring, periodically recomputed statement of platform operational fitness.

- **Named checks, binary results.** The record lists a fixed set of operational checks, each with a pass/fail result and the evidence reference behind it (the drill run's own recorded output, anchored in the chain): backup restore drill within its interval; failover drill within its interval; transparency-log anchoring heartbeat current (Phase 2 machinery); key-service reachable and signing; timestamp-authority pair reachable; observability pipeline ingesting (metrics and alerts live); revocation state current. A check is pass or fail — there is no partial credit and no weighting.
- **Three states, hard ceiling.** The record's state is derived by fixed rule: `not_ready` (any check failed or expired), `ready` (all checks pass and current) — where "ready" is defined, in the record itself and in every interface that shows it, as **ready to request Proof Spine evaluation**. There is no higher state. The vocabulary is closed: no interface may render the state as "approved," "certified," "safe," or any synonym a profile has not enumerated.
- **Expiry is intrinsic.** Each check carries a maximum age; the record's state is computed from check currency at read time, not asserted at write time. A record whose restore drill ages out degrades to `not_ready` by computation, without anyone editing it.
- **The mirror authorises nothing and blocks nothing by itself.** Releases proceed or fail on the gate's records exactly as today, whether the mirror says ready or not. A deployment profile *may* require a current `ready` record before enabling new pilot provisioning (RFC-058's degraded-mode discipline is the model), and that requirement, where adopted, is a profile decision recorded as such — never a property the mirror claims for itself.

### Data model / schema

```jsonc
// OperationalReadinessRecord — recomputed on a schedule and on any
// check's expiry; each computation is a new signed record
{
  "type": "operational_readiness_record",
  "recordId": "readiness_<uuid>",
  "scope": "deployment",             // one deployment / institution instance
  "computedAt": "RFC3339",
  "checks": [
    {
      "checkId": "restore_drill",    // restore_drill | failover_drill |
                                     // anchoring_heartbeat | key_service |
                                     // tsa_pair | observability |
                                     // revocation_currency
      "result": "pass",              // pass | fail
      "evidenceRef": "string",       // the drill/check run's chain record
      "checkedAt": "RFC3339",
      "maxAgeSeconds": 2592000
    }
  ],
  "state": "ready",                  // not_ready | ready
                                     // "ready" means, by definition:
                                     // ready to request Proof Spine
                                     // evaluation — and nothing more
  "recordHash": "sha256:<hex>",
  "signature": "ed25519"
}
```

Invariants:

- State is a pure function of the checks and the current time: any verifier recomputing from the same checks at the same time gets the same state.
- A check with no evidence reference, or an evidence reference that does not resolve to a recorded run, is a failed check.
- The state vocabulary is closed at two values; adding a state is an amendment to this RFC, not a configuration change.

### Gate & Proof Spine integration

- The gate never reads readiness records. Readiness is about the platform's fitness to *ask*; the gate decides each *answer* on matter records alone.
- Readiness records are chain events in the baseline style, so an institution's operational history — including every `not_ready` period — is replayable and cannot be quietly rewritten before an audit.
- RFC-058 degraded-mode declarations may cite a readiness record as their evidence basis; RFC-046 learning signals may consume check-failure patterns at aggregate level, under that RFC's non-attribution rules.

### API sketch

```
GET    /api/v1/readiness                 -> 200 Current record, state
                                              recomputed at read time
GET    /api/v1/readiness/history         -> 200 Past records for the scope,
                                              including not_ready periods
POST   /api/v1/readiness/recompute       -> 200 New record from current
                                              check evidence (operator act,
                                              signed)
```

### Security & threat considerations

- **Readiness as marketing:** "ready" quoted without its definition, as if it were an approval. Mitigation: the definition travels with the state — interfaces must render the ceiling phrase with the state (RFC-026 claims discipline applies to this record by name), and exports carry the definition in the record itself.
- **Drill theatre:** checks gamed by running drills against unrepresentative restores. Mitigation: the evidence reference points at the drill's own recorded output, including what was restored and verified; the check is the drill's recorded result, not an operator's assertion.
- **Suppressed degradation:** recomputation quietly not run during a bad week, leaving an old "ready" on display. Mitigation: state is recomputed at read time from check currency — a stale record degrades itself; there is no stored "ready" to hide behind.

### Tests & conformance

- Derivation vectors: all checks pass and current (`ready`); one check failed (`not_ready`); one check past its maximum age (`not_ready`); identical checks and time in both verifiers' recomputation (identical state).
- Evidence vectors: a check citing an unresolvable evidence reference (treated as fail); a drill record altered after the fact (chain verification fails before readiness is even computed).
- Vocabulary vectors: an interface payload rendering the state with a non-enumerated synonym (non-conformant under the claims register).

### Rollout

1. Records computed and visible internally in observation mode: the mirror is watched against operators' own knowledge for one pilot cycle, and discrepancies (checks the operators know are hollow, checks missing entirely) are recorded as findings.
2. Readiness history becomes part of the pilot evidence pack an institution receives — including the `not_ready` periods, unedited.
3. Per profile only, a current `ready` record may be required before new pilot provisioning; the requirement is adopted per institution, on step 1–2 evidence, never globally by default.

### Non-goals

- Not a score: there is no percentage, no weighted index, and no trend grade. Two states, derived from named binary checks — anything richer re-enters the territory the series' measurement discipline (RFC-026, RFC-031) reserves.
- Not a monitoring system: the mirror consumes the outputs of the existing observability and drill machinery; it builds none.
- Not about people or matters: no check measures a person, a team, or a case, and no readiness state may be cited in any decision about one.

### Open questions

- What maximum ages are honest for each check? A restore drill monthly and a heartbeat in minutes are different species sharing one record; the per-check ages are configuration, but the series may owe adopters defensible defaults.
- Should `not_ready` periods be disclosable to pilot institutions by default (as rollout step 2 proposes), or is operational history the institution's own business until an auditor asks? The transparency instinct and the security instinct genuinely conflict here.

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — implemented 2026-12-02 in the change that publishes it. Staged privately per the standing practice of 2026-11-30; publication directed by the owner on 2026-12-02.
