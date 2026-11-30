# RFC-058 — Manual Path & Degraded-Mode Operation


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine the clinic's software helpers — the tools that draft, summarise, and check case material — stop working for a day: an outside service fails, or the clinic switches them off on purpose. The cases cannot simply stop, because deadlines are real. Today there is no agreed way to keep working by hand inside the system, so the risk is that work happens on paper and in email, outside the record, and is written up later from memory. This document proposes a governed manual path: a signed declaration of what is unavailable and why, a per-case record of the human plan and the sources every hand-made item rests on, and a later reconciliation of what was done by hand and what checks were skipped. The approval gate, consent, and privacy checks apply exactly as usual — working by hand changes who prepares the work, never who authorises it. This is a proposal on paper, not something the software does today. If it were built, caseworkers, reviewers, and anyone later checking a case worked through an outage would use it.

### Summary

This proposes a governed manual path for when the advisory helpers are unavailable: a declaration of what is down and why, a per-case record of the human plan and the sources each hand-made item rests on, and a later reconciliation of what was done by hand. The approval gate, consent, and privacy checks apply as usual — working by hand changes who prepares the work, never who authorises it.

### Source concept

The twelfth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — the **Ademola ProofOS ProSE / Parliamentary Cognitive Architecture Integrated Canon** — devotes a short section (§26, "Degraded mode and manual path") to working when the Brain is unavailable: "Aletheia ProofOS must remain useful when the Brain is unavailable. This is more than resilience. It proves that AI is optional rather than sovereign." Its workflow is eight steps: create the matter and register consent; ingest and hash artifacts; build timeline and evidence manually where necessary; create a **ManualPathSelection** with rationale and source references if policy permits; obtain the required human approvals; run redaction and consent controls; generate manifest and receipt only if deterministic gates pass; finalize the record and replay through the normal Proof Spine. Its two rules are adopted as this RFC's centre: "Manual path without source references fails," and "Manual path does not mean ungoverned path. It means human planning under the same proof controls." The canon states the workflow in eight lines and leaves the records, the declaration machinery, and the reconciliation unspecified; this RFC supplies them.

### Problem

Every mechanism in this series quietly assumes the advisory layer is up. The planner drafts, the summariser summarises, the shadow reviewer reviews — and the records those activities produce are inputs that reviewers, verdicts, and (under strict profiles) the gate itself rely on. That assumption fails in ordinary ways: a model provider outage, a failed deployment, a security incident that takes advisory services offline, or an institution's deliberate decision to suspend AI assistance pending investigation. When it fails, the institution has three bad options. It can halt deadline-driven work entirely. It can let staff work outside the system — paper, email, memory — and reconstruct the record afterwards, which manufactures exactly the unverifiable history the Proof Spine exists to prevent. Or it can improvise exceptions at the gate, which is an authority breach wearing an operational excuse. The series has specifications for verifier disagreement (RFC-003), for autonomy reduction (RFC-021), and for heightened scrutiny of a troubled matter (RFC-056), but nothing that says how work proceeds, on the record, when the Brain itself is down — RFC-056's risk mode governs a troubled matter while the machinery runs; this RFC governs the machinery's absence. A manual path that is not specified in advance will be invented under pressure, and it will be invented badly.

### Proposal

Specify **Manual Path & Degraded-Mode Operation**: a declared mode, a per-matter selection record, gate invariance, and a mandatory reconciliation.

- **Degraded-mode declaration.** When advisory components become unavailable, an authorised human role records a signed **DegradedModeDeclaration**: the scope (a tenant, or a named set of matters), the unavailable components by name (planner, drafting, summarisation, simulation, shadow review), a cause class from a closed set (provider outage, service failure, security incident, institutional suspension, scheduled maintenance), the declaring stage identity (RFC-004), and a review-by time. The declaration is a fact on the record. It changes no permission, widens no scope, and waives no check; it states the conditions under which manual work is expected, so that manual work outside a declaration is visible as an anomaly rather than absorbed as normal.
- **ManualPathSelection.** For each matter worked manually under a declaration, a signed selection record states: the human planners by stage identity; the rationale; which preparation steps are manual (evidence assembly, timeline construction, drafting, summarisation, clause mapping); and **source references for every class of hand-made artefact** — the documents, records, or testimony each rests on. A selection whose source references are missing for a step it declares manual is invalid, and artefacts produced under it are inadmissible until the references are supplied: the source's rule, enforced as a schema-and-gate condition, not a guideline. Selections attach to the matter's RFC-032 Binder, so the working packet shows which of its contents are hand-made and on what basis.
- **Gate invariance (the load-bearing rule).** The manual path changes who prepares work and nothing else. Release, export, and closure still require the server-side gate, on the same conditions, including consent controls (RFC-033), redaction, witness requirements (RFC-034), and — under strict profiles — the RFC-044 Release Quality Verdict. If a gate input cannot be produced because an advisory component is down, the gate's existing missing-input behaviour applies; degraded mode creates no substitute input and no provisional release. The deterministic services — signed chain, gate, timestamping, Merkle log — are the Proof Spine, not the Brain, and are never part of what is degraded: **if the Spine itself is unavailable, work may be prepared and queued, but nothing finalizes.** Degraded mode is Brain-down operation; Spine-down is a stop.
- **Manual provenance.** Hand-made artefacts enter the chain as first-class signed events, authored by the human stage identities who made them, hashed at ingest, and marked with a manual origin. RFC-011's provenance discipline extends by amendment (recorded with this round) to a manual-origin class: the record states who made the artefact, under which selection, resting on which source references — the human analogue of model and prompt, with the same rule that the artefact's origin is never left blank.
- **Reconciliation on exit.** A declaration ends with a signed exit record. For every matter under it, a **ReconciliationRecord** then states: which manual steps were actually taken; which advisory steps were skipped and remain skipped (a skipped shadow review is recorded as skipped, permanently — it is not retroactively performed and described as timely); whether the resumed planner has since reviewed the manual work in an advisory capacity, with any divergences raised as RFC-007 contradictions in the ordinary way; and the reconciling identity. Reconciliation records what happened; it does not launder it. A matter whose reconciliation is outstanding is listed as such wherever its state is shown, until a human closes it.
- **Drills.** Because a path first used in a real outage will be used badly, degraded mode is exercised in scheduled drills on synthetic matters (RFC-029's scenarios are the vehicle): a drill declaration is marked as a drill, attaches only to synthetic matters, and produces the same records, so the institution's first complete declaration–selection–reconciliation cycle is a rehearsal, not an incident.

### Data model / schema

```jsonc
// DegradedModeDeclaration — signed chain event, scope-level
{
  "type": "degraded_mode_declaration",
  "declarationId": "dmd_<uuid>",
  "tenantId": "tenant_<uuid>",
  "scope": { "kind": "tenant", "matterIds": [] },   // or kind: "matters"
  "unavailableComponents": ["planner"],  // closed set: planner | drafting |
                        // summarisation | simulation | shadow_review |
                        // advisory_council
  "causeClass": "provider_outage",       // provider_outage | service_failure |
                        // security_incident | institutional_suspension |
                        // scheduled_maintenance | drill
  "declaredByStage": "stage identity (RFC-004)",
  "rationale": "string",
  "declaredAt": "RFC3339",
  "reviewBy": "RFC3339",
  "status": "active"                     // active | exited (by exitRef)
}

// ManualPathSelection — signed chain event, per matter
{
  "type": "manual_path_selection",
  "selectionId": "mps_<uuid>",
  "matterId": "matter_<uuid>",
  "declarationRef": "dmd_<uuid>",
  "plannerStages": ["stage identity (RFC-004)"],
  "rationale": "string",
  "manualSteps": ["evidence_assembly"],  // closed set: evidence_assembly |
                        // timeline_construction | drafting | summarisation |
                        // clause_mapping | review_preparation
  "sourceReferences": [
    { "step": "evidence_assembly",
      "references": ["artefact or record reference"] }  // REQUIRED, non-empty
  ],                                             // for every declared step
  "createdByStage": "stage identity (RFC-004)",
  "createdAt": "RFC3339"
}

// ReconciliationRecord — signed chain event, per matter, at exit
{
  "type": "manual_path_reconciliation",
  "reconciliationId": "mpr_<uuid>",
  "matterId": "matter_<uuid>",
  "declarationRef": "dmd_<uuid>",
  "selectionRef": "mps_<uuid>",
  "manualStepsTaken": ["evidence_assembly"],
  "advisoryStepsSkipped": ["shadow_review"],   // recorded as skipped,
                                               // never backdated
  "retrospectiveReviewRef": "string | null",   // advisory only, if performed
  "divergences": ["contradiction reference (RFC-007)"],
  "reconciledByStage": "stage identity (RFC-004)",
  "reconciledAt": "RFC3339"
}
```

Invariants:

- A `ManualPathSelection` with an empty `sourceReferences` entry for any step in `manualSteps` is invalid; artefacts citing it fail verification in both offline verifiers.
- No object in this RFC alters a gate condition, a consent state, a redaction state, or an autonomy envelope (RFC-021). A declaration that purported to do so would be a malformed record, not a powerful one.
- Manual artefacts are distinguishable from machine-made ones in every view and export that shows origin at all; the manual origin mark is part of the signed record and cannot be removed by reconciliation.
- Every matter listed in a declaration's scope that was worked manually has exactly one reconciliation record after exit; the declaration cannot be shown as fully exited while reconciliations are outstanding — it is exited-with-exceptions, and the exceptions are enumerated.

### Gate & Proof Spine integration

- The gate may require, for any artefact whose provenance origin is manual, a valid ManualPathSelection under an active declaration covering the matter; artefacts without one are inadmissible where policy demands provenance — the same posture RFC-011 takes toward unprovenanced machine output.
- Under strict profiles, an outstanding reconciliation is a recorded fact the gate's policy may treat as it treats other outstanding obligations; this RFC does not instruct the gate to block on it, and it does not instruct the gate to ignore it. The choice belongs to signed profile configuration, stated in advance — not to the incident.
- Declarations, selections, and reconciliations are Ed25519-signed chain events in canonical JSON, timestamped via the RFC 3161 CMS/X.509 path, committed to the RFC 9162 Merkle log with the matter's other events, and added to the evidence v2 conformance suite so both offline verifiers check manual-path records from an export without trusting the server.
- RFC-019 phase reviews receive declaration and reconciliation summaries as standing evidence: how often the institution worked by hand, for how long, and what was skipped is pilot knowledge, not incident trivia.

### API sketch

```
POST   /api/v1/degraded-mode/declarations            -> 201 Declaration recorded
                                                      (authorised role only)
POST   /api/v1/degraded-mode/declarations/{id}/exit  -> 200 Exit recorded;
                                                      outstanding reconciliations
                                                      enumerated in the response
GET    /api/v1/degraded-mode/declarations?status=…   -> 200 Declarations and
                                                      their reconciliation state
POST   /api/v1/matters/{matterId}/manual-path/selection
                                                     -> 201 Selection recorded
                                                      (400 if any declared step
                                                      lacks source references)
POST   /api/v1/matters/{matterId}/manual-path/reconciliation
                                                     -> 201 Reconciliation recorded
GET    /api/v1/matters/{matterId}/manual-path        -> 200 Selection,
                                                      reconciliation, and the
                                                      matter's manual artefacts
```

### Security & threat considerations

- **Degraded mode as a bypass.** The obvious attack: declare an outage to escape an advisory check that keeps blocking — shadow review (RFC-016), rubber-stamp friction (RFC-042), a quality verdict (RFC-044). Mitigations are structural: the declaration is a signed act by a named role, time-bounded by its review-by; it waives nothing, because gate conditions are invariant and a check that is a gate input under the matter's profile still blocks in its absence; every skipped step is permanently recorded as skipped; and reconciliation is mandatory and visible. An institution that declares outages to dodge checks produces a signed, countable record of doing so — RFC-046's learning signals are exactly the surface where that pattern would surface.
- **Fabricated source references.** A selection could cite references that do not support the hand-made artefact. Mitigation: references must resolve to chain artefacts or registered sources, verifiers check resolvability, and the retrospective review plus RFC-007 contradiction machinery covers substantive mismatch — the same exposure, and the same answer, as a machine artefact citing inputs it did not use (RFC-011).
- **Declaration forgery or scope creep.** A declaration for one matter quietly treated as covering a tenant. Mitigation: scope is an enumerated field of the signed record; the gate and verifiers check coverage per matter; work under an out-of-scope declaration is unprovenanced work.
- **Permanent second-class records.** Manual matters stigmatised long after reconciliation. Mitigation: the record states facts (what was manual, what was skipped, what reconciliation found) and nothing else; whether those facts matter to a later reader is that reader's judgement, and this RFC defines no score, flag, or downgrade derived from manual origin.

### Tests & conformance

- Selection vectors: a selection missing source references for a declared step (rejected at submission and in both verifiers); a complete selection (accepted); a selection citing an unresolvable reference (fails verification).
- Gate-invariance vectors: a manual-path matter meeting all gate conditions (release verifies end-to-end in both offline verifiers); the same matter missing a strict-profile gate input because a component is down (gate blocks — degraded mode supplies no substitute); a purported declaration record carrying a gate-condition change (malformed, rejected).
- Spine-down vectors: with chain/gate services unavailable, finalization attempts produce no finalized record and queued work shows as queued on recovery — nothing is found finalized that was not finalized through the gate.
- Reconciliation vectors: a declaration exited with one matter unreconciled (state shows exited-with-exceptions, exception enumerated); a reconciliation claiming a skipped step was performed (contradiction with the selection and timeline — rejected); retrospective review raising a divergence (RFC-007 contradiction opened, manual record unchanged).
- Drill vectors: a drill declaration attaching to a non-synthetic matter (rejected); a drill cycle producing the full record set on a synthetic matter (accepted).

### Rollout

1. Records in observe-only mode: declarations and selections are recorded during real incidents, while manual work itself remains an exceptional, locally-managed act — the institution learns its true incident rate and step distribution before the path becomes load-bearing.
2. Drill programme: scheduled degraded-mode drills on RFC-029 synthetic matters, at a cadence set by profile, with drill reconciliations reviewed like real ones.
3. Load-bearing use: manual provenance becomes a gate-checked condition where policy demands provenance, per profile; strict profiles adopt the outstanding-reconciliation treatment they have chosen in configuration, in advance, as this RFC requires.

### Non-goals

- **No offline or Spine-down release.** This RFC does not create any way to finalize, export, or release while the deterministic services are unavailable — not an emergency key, not a post-dated approval, not a paper signature later "recognised" as a gate decision. Queued is queued.
- **No waiver market.** Nothing here suspends, substitutes, or backdates any gate condition, consent control, redaction requirement, witness requirement, or quality verdict. A future proposal to waive a named check under declared conditions would have to amend this RFC in the open and carry its own burden of proof.
- **Not a disaster-recovery specification.** Backup, restore, infrastructure failover, and provider redundancy are operations concerns that decide whether the Brain goes down; this RFC governs the work while it is down, and the record afterwards. (Point-in-time recovery for the baseline's own data is a baseline concern, separately tracked.)
- **No retroactive machine-checking.** Reconciliation and retrospective review never convert manual work into machine-checked work, and no view may present a retrospectively reviewed manual artefact as if it had passed the skipped check at the time.

### Open questions

- What maximum declaration duration, per cause class, should trigger mandatory escalation to a wider scope of reviewers — and should a second declaration for the same component within a short window be treated as a pattern for RFC-046 rather than a fresh incident?
- Should retrospective planner review of manual work be mandatory under high-sensitivity profiles (RFC-024's class), or is the recorded option sufficient?
- How should the manual-origin provenance class be named in RFC-011's taxonomy so that exports state it plainly to external readers — "prepared by hand under a declared manual path" — without implying a quality judgement in either direction?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
