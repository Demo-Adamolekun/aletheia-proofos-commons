# RFC-015 — Determinism Boundary & Model/Tool Policy


### Status

Proposal. Tier 1 — build next.

### In plain words

Suppose a member of staff asks a model to summarise a case file, and the summary's wording slowly creeps into a figure the office relies on. Or a small wording change to a prompt quietly alters what a checking step outputs. Step by step, a decision that must be exact starts to depend on a tool whose answers vary, and nobody wrote down where that line was crossed.

This document proposes a signed, numbered list that sorts every task in the system into two groups. Sums, limit checks, pass-or-fail rule checks and flag rules must always give the same result from the same facts. Models may still help with summaries, drafts and conversation, as advice only. Moving a task between groups needs a new signed version with reasons recorded.

This is a proposal on paper, not something the software does today. The list itself approves and authorises nothing; people approve any change to it.

If built, it would bind the people who build and run the system, and protect anyone whose case depends on a decision being repeatable and checkable.

### Summary

Publishes a signed, versioned list sorting every system task into two groups: ones that must always give the same result from the same facts, and ones a model may only help with as advice. Limit checks, the gate itself, pass-or-fail legal and policy checks, calculations, and flag raising and clearing must stay in the first group, so no approval quietly rests on a model's changing output.

### Source concept

The Phoenix Kernel **model and tool policy** (§5.3 of the Santa Barbara Legal Clinic's proprietary ChessmanOS Integrity Engine specification): large language models are used where flexible semantic reasoning is needed, retrieval and graph reasoning where determinism (always getting the same result from the same facts) and structural guarantees are essential — and a named set of functions "must remain deterministic, auditable, and explainable": risk threshold checks and gating, hit-or-miss evaluation against explicit legal or policy requirements, basic metric calculations, and flag triggering and decay logic.

### Problem

The governing principle — *Brain may improve; Proof Spine must authorize* — is currently a discipline, not a mechanism. Nothing in the system records which computations are allowed to be model-generated and which must be deterministic, so the boundary can drift silently: a summariser's phrasing creeps into a metric, a model is asked to "check" a threshold, a prompt tweak changes what a gate-path component outputs. Each individual step looks harmless; the cumulative effect is that an authorisation decision becomes partly a function of a non-deterministic component that cannot be replayed, audited, or conformance-tested (checked against the agreed test examples). For a system whose verifiers promise bit-for-bit reproducibility of decisions, an unrecorded determinism boundary is an unkept promise waiting to be discovered by someone else.

### Proposal

Publish a **Determinism Boundary Policy**: a versioned, signed configuration document, held as a chain event, that classifies every computation in the system into exactly one of two lists.

**(a) MUST be deterministic, auditable, and explainable:**

- release-gate checks and the gate's decision function itself,
- EADR evaluation (the check defined in RFC-002) and the Release Mint Guard's threshold, observation-period, and quorum (the required number of people agreeing) checks,
- metric calculations under the shared definitions (RFC-005/RFC-006 metric set, RFC-009 threshold comparisons, RFC-006 flag half-life computation),
- Shadow Flag triggering and decay (RFC-006),
- hit-or-miss compliance evaluation against explicit rules (policy-as-code checks with a definite pass/fail),
- plan-verdict computation (RFC-009), divergence computation (RFC-003), and contradiction propagation (RFC-007).

**(b) MAY be model-generated — always as advisory input:**

- summarisation of case files, policies, and evidence,
- draft proposals, including legal drafts under RFC-017,
- Resolution Path synthesis (candidate generation for RFC-001),
- conversational assistance to operators and reviewers.

Model-generated output enters the record only under RFC-011 provenance (a record of which model produced the output and what it was given) and takes effect only through RFC-012 human commit; it is never an input to a list-(a) computation except as data whose hashes and bindings the deterministic computation checks.

**Boundary changes are spec changes.** Moving any computation between lists, or adding a computation to either list, requires a new signed policy version with a recorded rationale. It can never be effected by a prompt change, a model swap, or a configuration tweak outside the policy document. The policy version in force is cited in every gate decision record, so any historical decision can be checked against the boundary that governed it.

### Data model / schema

```jsonc
// DeterminismBoundaryPolicy — canonical JSON, signed chain event
{
  "type": "determinism_boundary_policy",
  "policyId": "dbp_<uuid>",
  "version": 1,
  "supersedesPolicyId": "dbp_<uuid> | null",
  "deterministic": [
    {
      "computationId": "gate.decide",
      "description": "Release gate decision function",
      "implementationRef": "string",       // module + version that implements it
      "conformanceSuiteRef": "string"      // vectors that pin its behaviour
    }
    // gate.eadr_evaluate, metrics.*, flags.trigger, flags.decay,
    // compliance.hit_miss, plan.verdict, divergence.compute, propagation.walk, ...
  ],
  "modelGenerated": [
    {
      "computationId": "draft.propose",
      "description": "Draft proposal generation",
      "provenanceRequired": true,          // RFC-011 record mandatory
      "commitPath": "rfc012_human_commit"  // the only route to effect
    }
    // summarise.*, resolutionpath.synthesise, assist.converse, ...
  ],
  "changeRationale": "string",           // required when superseding
  "approvedBy": ["actor_<uuid>"],        // human approvers of this policy version
  "signedAt": "RFC3339",
  "policyHash": "sha256:<hex>"
}

// GateDecisionRecord gains one field under this RFC:
//   "boundaryPolicy": { "policyId": "dbp_<uuid>", "version": 1, "policyHash": "sha256:<hex>" }
```

Invariants:

- Every computation reachable from a gate decision appears in exactly one list of the policy version in force; an unlisted computation in the gate path is a conformance failure, not a gap to be interpreted.
- A computation listed as deterministic must be reproducible by both offline verifiers from the recorded inputs; if it cannot be, it is misclassified by definition.
- Policy versions are immutable and totally ordered; decisions cite the version that governed them.

### Gate & Proof Spine integration

- The policy is itself a Proof Spine object: an Ed25519-signed (signed with a digital signature method that makes later changes detectable) chain event in canonical JSON, hash-committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show), so the boundary's own history is as auditable as the decisions it governs.
- The gate refuses to decide under a policy version it cannot load and verify; there is no fallback boundary.
- The offline JavaScript and Python verifiers check, for any decision record, that the cited policy version exists, that its hash (the short code identifying that exact version) matches, and that every computation the decision claims was performed deterministically appears on that version's deterministic list.
- The policy authorises nothing and computes nothing: it is a classification record the gate and the verifiers enforce. Changing it changes what the system is *allowed* to do, through the normal human approval recorded in the policy event — never through the Brain.

### API sketch

```
GET    /api/v1/determinism-policy/current            -> 200 DeterminismBoundaryPolicy (version in force)
GET    /api/v1/determinism-policy/versions           -> 200 [DeterminismBoundaryPolicy] (full history)
POST   /api/v1/determinism-policy/versions           -> 201 DeterminismBoundaryPolicy (new signed version;
                                                          requires recorded human approvals)
GET    /api/v1/determinism-policy/check/{computationId} -> 200 { classification, policyVersion }
```

### Security & threat considerations

- **Boundary erosion by convenience:** a developer routes one gate-path check through a model "temporarily." Mitigation: the registry conformance test (below) enumerates gate-path computations and fails CI if any is unlisted or model-classified; the temporary route cannot merge green.
- **Policy forgery or rollback:** substituting an older, looser policy version. Mitigation: versions are signed, hash-chained by supersession, and decisions cite hash as well as version; a rollback is a new signed version with a rationale, visible to every reviewer.
- **Model output laundering:** model text passed through a deterministic-looking wrapper (e.g. a hash of model output treated as a "calculation"). Mitigation: provenance is checked by data flow, not by naming — any value derived from model output carries RFC-011 provenance, and list-(a) computations may consume such values only as checked data (hashes, bindings, counts), never as judgements.
- **Ambiguous classification:** a hybrid computation (model proposes, deterministic code disposes). Mitigation: hybrids are decomposed in the registry — the model step is listed under (b), the disposing step under (a); a computation that cannot be decomposed cannot be classified and cannot enter the gate path.

### Tests & conformance

- **Registry test (required):** enumerate every computation reachable from the gate decision path in the built system and assert each appears on the deterministic list of the policy version in force; fail on any unlisted or model-classified entry.
- Evidence v2 conformance vectors: a decision record citing a non-existent policy version (rejected by both verifiers); a decision citing a superseded version whose hash does not match (rejected); a decision whose claimed deterministic computation is model-classified in the cited version (rejected).
- Reproducibility test: for fixture decisions, both offline verifiers recompute every list-(a) result from recorded inputs and match the recorded outputs exactly.
- Change-control test: an attempted policy change submitted as a configuration edit without a new signed version is rejected and leaves the version in force unchanged.

### Rollout

1. Policy v1 published, classifying the baseline's existing computations (the baseline gate path is already deterministic; v1 records that fact rather than changing behaviour).
2. Registry test enabled in CI in report-only mode; discrepancies triaged.
3. Registry test becomes blocking; all new features (RFC-009 onwards) must register their computations before merge.

### Non-goals

- No restriction on model use outside the gate path: drafting, summarisation, and assistance remain model-generated by design, under provenance.
- No claim that deterministic means correct: the boundary guarantees reproducibility and auditability of a computation, not the wisdom of its rules — rule quality is governed by the RFCs that define each computation.
- The policy does not select models, prompts, or vendors; those are RFC-011 provenance concerns.

### Open questions

- Should the deterministic list also pin implementation versions, so a code change to a listed computation requires a policy note even when classification is unchanged?
- How are computations in Tier 2 feature-flagged code classified before the flag is enabled — listed provisionally, or only on enablement?
- Should policy approval require a quorum (as in RFC-002), or is a single accountable approver sufficient given full version history?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
