# RFC-084 — Recipient-Bound Release Profiles and Channels

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 9 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S9 (2026-12-04). The gate already checks recipient kind (RECIPIENT_KINDS) and binds a hash of the intended recipient; profiles formalize the per-kind rule sets those checks draw from. Consumed by RFC-079 (preflight), RFC-083 (recipe defaults), and RFC-108 (audience profiles).

### In plain words

"Release" is not one act. Sending a draft to internal review, delivering to a client, filing with an agency, and publishing metadata are different acts with different rules. A profile names the act: who it goes to, through which channel, with which approvals, which redaction, which checks — and the receipt records which profile the release actually ran under.

### Summary

A named profile per release kind declaring required approval scopes, required redaction profile, required gate checks, release channel, and whether public verification metadata may be emitted. A release evaluates against exactly one profile, recorded in its receipt together with a hash of the intended recipient.

### Problem

- Per-kind release rules are currently implicit in gate configuration and reviewer practice; they cannot be shown, diffed, or ratified as objects (RFC-089 needs them as objects).
- Profile switching after approval is a real attack and error surface: approve under a lax profile, release under a strict-sounding one. This RFC makes the binding explicit (see also RFC-088).

### Proposal

- **Profile object** as sketched below; a small closed starter set ships (internal review, client delivery, agency submission, court filing, public metadata).
- **Single-profile evaluation:** a release evaluates against exactly one profile; the receipt binds the profile id and the recipient hash.
- **Switch invalidation:** changing the profile after approval invalidates the approval (staleness machinery, RFC-088).

### Data model / schema

```jsonc
{
  "profileId": "profile_<uuid>",
  "name": "string",
  "recipientKind": "client | third_party | agency",   // aligns with RECIPIENT_KINDS
  "channel": "string",
  "requiredApprovalScopes": ["string"],
  "requiredRedactionProfile": "string",
  "requiredGateChecks": ["string"],
  "publicMetadataAllowed": true
}
```

### Invariants and fail-closed behaviour

- No profile ⇒ no release path.
- A release under a profile whose required checks were not all evaluated is a gate failure, not a partial release.
- Profile changes are governance events (RFC-089) where they weaken a blocking requirement.

### Verifier implications

The profile identifier is evidence-package material if receipts carry it. Carrying it is an evidence-format change: both verifiers in the same commit, tests in both suites, v1/v2 fixtures verifying unchanged.

### Surface and programme slot

Core; profiles are Enterprise configuration content, with the generic starter set in the public demo. Programme slot: **Batch 7 (kernel cluster)**. Mobile: none beyond package contents.

### Demonstration (synthetic data only)

The same synthetic draft passes under the internal-review profile and blocks under the public-metadata profile for missing redaction — same matter, same draft, different named act.

### Risks and constraints

Profile proliferation. The closed starter set is the constraint; new profiles are ratified configuration (RFC-089), not free creation.
