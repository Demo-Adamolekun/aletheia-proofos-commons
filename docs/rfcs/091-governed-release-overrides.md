# RFC-091 — Governed Release Overrides with Non-Overridable Checks

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 16 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

**⚠ Designed constraints — these may not be weakened in build, in configuration, or in any later amendment without a new founder direction recorded on the record:**
1. **The non-overridable set is closed and code-level:** consent checks, redaction-for-public checks, and manifest-ordering checks can never be overridden, by anyone, under any configuration.
2. **Override status is verifier-visible:** an evidence package released under an override must verify in BOTH verifiers as "released with override" — never as a clean pass. This is an evidence-format change and lands in `core/verify-core.js` AND `verifier/python/aletheia_verify.py` in the same commit, with tests in both suites and the v1/v2 fixtures verifying unchanged.
3. **Every override forces post-release review,** and an override whose post-release review is not completed escalates automatically.
4. **Sequencing:** this RFC ships **last among the gate-touching candidates** in its batch, after the record-layer candidates it depends on (RFC-080, RFC-082) are live.

### Provenance

Abstraction analysis candidate S16 (2026-12-04). Nothing like this exists in the shipped system; the gate is currently absolute. Institutions will ask for an override path; this RFC is the only form in which one may exist here.

### In plain words

Sometimes a deadline is real and a non-critical check is unmet. Today the answer is simply no — the gate is absolute. This RFC creates the narrow, honest alternative: a named senior human may override *named, overridable* checks, in the open, with the override signed into the evidence package itself, so anyone verifying the package later sees "released with override" rather than a clean pass that was not earned. The checks that protect people — consent, redaction, the integrity of the record's ordering — can never be overridden at all.

### Summary

A signed override record bound into the evidence package: the gate evaluation it overrides, the exact checks overridden (from the overridable set only), the reason, the authorizing human and their authority basis, an optional second approver, and a mandatory post-release review.

### Problem

- An absolute gate pushes real institutional pressure into informal channels — shared credentials, out-of-system sends — which are worse than a governed override in every way.
- An ungoverned override is worse than both. The design problem is to make the override *more visible than the clean path*, not less.

### Proposal

- **Override record** as sketched below, created only against a completed gate evaluation (RFC-079 preflights cannot be overridden — there is nothing to override in a rehearsal).
- **Overridable set:** enumerated per release profile (RFC-084) from the checks the code marks overridable; the non-overridable set (constraint 1) is excluded in code, not configuration.
- **Package binding:** the override record's hash is bound into the signed manifest; verifiers report the override distinctly (constraint 2).
- **Post-release review:** mandatory, time-boxed by profile; non-completion escalates to a Proof Degradation Signal (RFC-100) and a Refused/Override-class audit entry.

### Data model / schema

```jsonc
{
  "overrideId": "override_<uuid>",
  "matterId": "matter_<uuid>",
  "gateEvaluationRef": "record_<uuid>",
  "overriddenCheckIds": ["string"],            // subset of the overridable set only
  "reason": "string",
  "authorizedBy": "user_<uuid>",
  "authorityBasis": "string",
  "secondApproverRef": "user_<uuid> | null",
  "postReleaseReviewRequired": true,           // always true; not configurable
  "postReleaseReviewRef": "record_<uuid> | null",
  "overrideHash": "sha256:<hex>"               // bound into the signed manifest
}
```

### Invariants and fail-closed behaviour

- Any missing override field ⇒ the override is void and the gate result stands.
- An attempted override of a non-overridable check is refused and written as a Refused Action Record (RFC-080).
- An override is part of the signed record, never a side channel, a flag in a config file, or an admin note.
- Overrides do not chain: an override cannot authorize a further override.

### Verifier implications

**Evidence-format change — the both-verifiers rule applies in full.** Both verifiers must (a) verify packages carrying overrides, reporting "released with override" as a distinct outcome; (b) refuse a package whose override record is missing, malformed, or claims an override of a non-overridable check. Tests in both suites; v1/v2 fixtures verify unchanged; new fixtures cover override-carrying packages, including tampered override records.

### Surface and programme slot

Core + Enterprise policy configuration. Programme slot: **Batch 7 (kernel cluster) — last among gate-touching candidates.** Public demo: the mechanism may be demonstrated on synthetic matters; it is never enabled silently — demo copy must label it. Mobile: verifies override-carrying packages per the format change.

### Demonstration (synthetic data only)

On a synthetic matter, a deadline-driven override of a non-critical check produces a package both verifiers report as override-released; an attempted override of the redaction check is refused and recorded (RFC-080).

### Risks and constraints

The highest risk in the 35-candidate set: an override path is the classic route around a fail-closed design. The constraints at the head of this RFC are the mitigation, and they are not negotiable in build.
