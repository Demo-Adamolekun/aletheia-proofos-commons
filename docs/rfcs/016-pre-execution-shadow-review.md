# RFC-016 — Pre-Execution Shadow Review


### Status

Proposal. Tier 2 — prototype behind a feature flag.

**Implementation note (2026-12-02).** A first prototype of this specification has been built behind a feature flag (the `ALETHEIA_SHADOW_REVIEW_MODE` setting: off, warn, or block; off by default). It implements the record layer (the three ShadowReviewPass records and the ShadowEscalationResolution, with the citation and confidence-effect validity rules), the umbrella output record described in the naming note below, the escalation and version-binding invariants, divergence routing to RFC-003, and the gate enforcement point: the release gate refuses a Commit on a path version with an open escalation, in both the JavaScript (JavaScript) and Python gate simulations. It does not yet include the ResolutionPath store or the Commit endpoint — Requests for Comments (RFC) 001 and RFC-012 objects are not built in this codebase — so the HTTP (Hypertext Transfer Protocol) routes in the API sketch remain unbuilt, and simulation quality under RFC-050 is carried only as presentation and reliance governance, without any computed scores.

**Naming note (2026-12-02).** The built feature bears the professional product name **Pre-Execution Stress Testing**; its umbrella output record is the `StressTestRecord`, whose constituent records are this RFC's ShadowReviewPass records and any ShadowEscalationResolution. The source name "Glitchwright" survives only as provenance in the Source concept section below and in the published version history, which is a record of what earlier versions were called and is not rewritten.

### In plain words

Before a clinic acts on a plan — say, a new way of handling a client's matter — people may praise it and suggest improvements, but nobody's job is to try to break it. Yet the worst failures are the ones nobody looked for: the plan clashes with a promise already on record, a bad actor could use it as a weapon while the cost falls on the person least able to object, or it rests on data the model has never seen.

This document adds a rehearsal stage after a plan is drafted and before a person can approve it. Three separate passes try to find those faults, and each writes a signed note. A pass can clear the plan, record concerns, or raise a block that only a person can lift, with reasons recorded.

This is a proposal on paper, not something the software does today. The passes cannot reject, approve or authorise anything by themselves; the final decision stays with a person.

If built, it would be used by reviewers and the people who approve plans, and would affect anyone a plan touches.

### Summary

Adds a checking stage for a drafted plan, before a person can approve it. Three reviewers each try to break the plan: one looks for anything unlawful or at odds with earlier promises, one tests extreme cases, and one checks whether the data behind it has shifted over time or a model may fail. Each writes a signed advice note. Plans that pass then go to people to sign.

### Source concept

**Pre-Execution Stress Testing Shadow** (Pre-Execution Stress Testing Studio): the preconscious theatre where plans are rehearsed and broken before they go live. In the source's defence architecture, every plan must pass a shadow gauntlet — one agent tries to prove the plan unlawful, inconsistent, or misaligned with prior promises; one pushes it to extreme scenarios (the worst actor abusing the rule, the least powerful person bearing its cost); one models data drift and model failure — and only plans that survive go to human witnesses for signature.

### Problem

RFC-012's Advisory Council gives a ResolutionPath specialist opinions, and RFC-003 catches disagreement between verifiers, but nothing in the series requires an *adversarial* pass whose explicit job is to find the reasons a path should not proceed. Advisory review tends toward the constructive: rank the options, note the risks, suggest mitigations. The failure modes that matter most for a legal proof system are the ones nobody was assigned to look for — a path that contradicts a commitment already on record, a rule change whose worst user is an abuser and whose cost falls on the party with the least power to object, a forecast built on data the underlying model has never seen. These are findable before execution and expensive after it. A structured, recorded, adversarial review — run before the human Commit, not after the incident — is the missing step between advice and authorisation.

### Proposal

Add a **Pre-Execution Shadow Review** (a rehearsal stage that tries to break a plan before it can go ahead) stage to the ResolutionPath lifecycle. After a path is drafted (RFC-001) and before it can receive a human Commit (RFC-012), three structured adversarial passes run, each producing a signed advisory record:

1. **Legality & consistency pass.** Search the clause set, prior Proof Packets, and recorded commitments for unlawfulness, contradiction with governing clauses, or inconsistency with promises the institution has already made on record. Findings cite the specific clause, packet, or commitment in conflict.
2. **Adversarial impact pass.** Two forced perspectives: the *worst-actor* analysis (how the most motivated bad actor in the system could use this path as a weapon) and the *least-powerful-party* analysis (who bears the cost if the path is wrong, and whether that party had any route to object). Findings are stated as concrete misuse or burden scenarios, not general cautions.
3. **Drift & model-failure pass.** Assess whether the data and models supporting the path are in distribution: where training or reference data ends and this institution's reality begins, what the forecast's confidence rests on, and how that affects the EADR-relevant evidence quality (RFC-002). Findings state the out-of-distribution regions and their effect on confidence.

**Escalate, never veto.** A shadow pass may return `clear`, `findings` (recorded, path may proceed to Commit with findings attached), or `escalate` — which blocks progression to Commit pending human review of the escalation. Shadow reviewers cannot reject a path, cannot commit one, and cannot release anything: final authority remains the human committer under RFC-012 and the server-decides gate. An escalation is lifted only by a recorded human decision that names the escalation and the reason for proceeding or amending.

Where the three passes disagree materially — one clears what another escalates, or their findings contradict — the disagreement is a divergence and routes to RFC-003's handling rather than being averaged away.

### Data model / schema

```jsonc
// ShadowReviewPass — canonical JSON, signed chain event, one per pass per path version
{
  "type": "shadow_review_pass",
  "reviewId": "sr_<uuid>",
  "pathId": "rp_<uuid>",                 // RFC-001 ResolutionPath
  "pathVersion": 1,                      // review binds to an exact path version
  "pass": "legality_consistency",        // legality_consistency | adversarial_impact | drift_model_failure
  "reviewerIdentity": "stage_<uuid>",    // RFC-004 stage identity performing the pass
  "outcome": "findings",                 // clear | findings | escalate
  "findings": [
    {
      "findingId": "string",
      "severity": "high",                // low | medium | high
      "statement": "string",             // the concrete defect, misuse, or burden scenario
      "cites": ["clause_id | packet_id | commitment_ref"],  // required for legality findings
      "confidenceEffect": "string | null" // required for drift pass: effect on evidence confidence
    }
  ],
  "reviewedAt": "RFC3339",
  "signature": "ed25519:<...>"
}

// ShadowEscalationResolution — the only way an escalation is lifted
{
  "type": "shadow_escalation_resolution",
  "resolutionId": "ser_<uuid>",
  "reviewId": "sr_<uuid>",
  "decidedBy": "actor_<uuid>",           // a human; never a stage identity
  "decision": "proceed",                 // proceed | amend_path | abandon_path
  "rationale": "string",
  "decidedAt": "RFC3339",
  "signature": "ed25519:<...>"
}
```

Invariants:

- A path version with an unresolved `escalate` outcome on any pass cannot receive an RFC-012 Commit; the gate enforces this, not the reviewers.
- A review binds to an exact path version: amending the path invalidates prior passes and requires a fresh review of the amended version.
- Legality findings without citations are invalid records; drift findings without a stated confidence effect are invalid records.

### Gate & Proof Spine integration

- Shadow passes are **advisory records inside the existing authorisation flow**: Ed25519-signed (signed with a digital signature method that makes later changes detectable) chain events in canonical JSON, committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show), verifiable offline by the JavaScript and Python verifiers like every other series record.
- The gate — not any reviewer — enforces the progression rule: no Commit (RFC-012) on a path version with an open escalation, and no release (RFC-002) on a path whose shadow record is incomplete for its current version.
- Escalation resolutions are human-signed events; the verifiers check that the resolver is a human actor, that the resolution names the escalation it lifts, and that it post-dates the escalation.
- Pass classification under RFC-015: the *checks* a pass performs against explicit rules are deterministic (they always give the same result from the same records) where they are rule-based; the scenario generation in the impact and drift passes is model-generated advisory input under RFC-011 provenance (a record of which model produced the output and what it was given). Either way, a pass output is advice to the gate's human process — it authorises nothing itself.

### API sketch

```
POST   /api/v1/resolution-paths/{pathId}/shadow-review     -> 202 (runs the three passes for the current version)
GET    /api/v1/resolution-paths/{pathId}/shadow-review     -> 200 [ShadowReviewPass] + open escalations
POST   /api/v1/shadow-review/{reviewId}/resolve-escalation -> 201 ShadowEscalationResolution (human only)
GET    /api/v1/shadow-review/{reviewId}                    -> 200 ShadowReviewPass + resolution, if any
```

### Security & threat considerations

- **Rubber-stamp drift:** passes that habitually return `clear` become ceremony. Mitigation: pass outcomes and their later accuracy (did a cleared path produce the harm a pass exists to catch?) are recorded and reviewable; a pass with a long clear-streak against paths that later roll back is itself flagged for human review of the reviewer configuration.
- **Escalation as pocket veto:** a reviewer escalates everything, blocking work without accountability. Mitigation: escalation requires findings that meet the record's validity rules (citations, concrete scenarios, confidence effects), escalations and their resolutions are both on record, and the human resolution path is always available — the block is visible and attributable, never silent.
- **Adversarial-prompt leakage:** the impact pass necessarily describes misuse scenarios, which are sensitive. Mitigation: shadow records inherit the matter's sensitivity labelling (RFC-014); misuse scenarios are stored at the path's sensitivity level or stricter, and exports (RFC-010) redact them by default.
- **Reviewer capture:** the same identities that drafted a path reviewing it. Mitigation: passes run under RFC-004 stage identities distinct from the drafting stage, and the separation is recorded in the review record.

### Tests & conformance

- Evidence v2 conformance vectors (standard test examples the result must match): path with all passes `clear` (Commit permitted); path with an open escalation (Commit must be refused by the gate, reproduced by both verifiers' gate simulations); escalation lifted by a valid human resolution (Commit permitted); escalation "lifted" by a stage identity (invalid — rejected); path amended after review (prior passes invalid for the new version).
- Adversarial tests: legality finding with no citation (record rejected); drift finding with no confidence effect (record rejected); a Commit attempted against a superseded path version's clean review (rejected — review binds to version).
- Divergence test: passes returning `clear` and `escalate` on the same version produce an RFC-003 divergence record, not a merged outcome.

### Rollout

1. Feature-flagged for pilot scopes; passes run and are recorded, escalations warn but do not block Commit.
2. Escalation blocking enabled for pilot scopes; resolution workflow exercised.
3. Shadow record completeness becomes a standing precondition for RFC-012 Commit in all scopes where the flag is on; default-on decision taken on pilot evidence.

### Non-goals

- No automated veto: shadow review can delay and illuminate, never decide. Any design in which a pass outcome alone rejects a path is outside this RFC.
- No general-purpose red-teaming service: the three passes are scoped to ResolutionPaths and the three named perspectives; open-ended security penetration testing remains a separate, human activity.
- The passes do not re-litigate settled commitments: a prior human decision on record is a citation source for the legality pass, not a target for re-argument.

### Open questions

- Should a `findings` outcome at high severity require an explicit human acknowledgement (short of escalation) before Commit?
- How many path versions may be reviewed concurrently before review quality degrades, and should the system rate-limit resubmission of amended paths?
- Should pass configurations (prompts, rule sets, model versions) be published per scope, or held as internal configuration with provenance records only?

---

Part of the [Santa Barbara Legal Clinic's proprietary ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
