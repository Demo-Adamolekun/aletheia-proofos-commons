# RFC-109 — Time-Bounded Emergency Release Protocols (Disabled by Default)

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 34 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

**⚠ Designed constraints — these may not be weakened in build, in configuration, or in any later amendment without a new founder direction recorded on the record:**
1. **Disabled by default.** The protocol ships disabled in every tenant, including the public demo (where it is never enabled). A tenant enables it only by a ratified governance action (RFC-089), or not at all.
2. **Enterprise configuration only.** The protocol exists only in provisioned Enterprise instances; it is not a public-demo feature and must not be described in public copy as a Commons capability in use.
3. **A floor that is never zero.** The minimum check set always includes consent, redaction-for-channel, and at least one human approval. No configuration may reduce the set below that floor.
4. **Verifier-visible.** Packages released under the protocol must verify in BOTH verifiers as emergency-protocol releases — an evidence-format change landing in `core/verify-core.js` AND `verifier/python/aletheia_verify.py` in the same commit, tests in both suites, v1/v2 fixtures verifying unchanged.
5. **Sequencing:** build only after RFC-091 (Governed Release Overrides) has operated without incident, if at all. An institution that has not needed RFC-091 does not need this RFC.

### Provenance

Abstraction analysis candidate S34 (2026-12-04). New. Distinct from RFC-091: RFC-091 is a per-release override of named checks by a named human; this is a *standing protocol* — which is precisely why it ranks near the bottom and carries the constraints above. The source document's silent-bypass variants were deliberately not imported (analysis §3); only this disclosed, receipted, minimum-set form survives.

### In plain words

A courthouse deadline does not move because a check is unmet. Institutions will, eventually, face a release that is genuinely urgent. This protocol is the pre-agreed, pre-ratified answer: a reduced but enumerated check set — never below the floor of consent, channel redaction, and one human approval — activated by a named human with a recorded reason, expiring on its own, and forcing a post-release review. Its existence is disclosed in every package it ever produces.

### Summary

A tenant-ratified, time-bounded protocol object: the minimum check set (floor-constrained), activation by a named human with a reason, automatic expiry, mandatory post-release review, and full audit visibility of every activation.

### Problem

- Without a protocol, true emergencies are handled by improvisation — the worst-governed path of all.
- With a careless protocol, "emergency" becomes the normal path. The constraints above exist because the second failure is more likely than the first is common.

### Proposal

- **Protocol object** as sketched below, configured (if at all) per tenant under RFC-089 ratification.
- **Activation:** a named human, a recorded reason, a start and an automatic expiry; every activation is written as an override-class record (RFC-080 visibility) and disclosed in the resulting package.
- **Post-release review:** mandatory; non-completion escalates (RFC-100 signal) and blocks further activations until completed.

### Data model / schema

```jsonc
{
  "protocolId": "protocol_<uuid>",
  "tenantRef": "tenant_<uuid>",
  "enabled": false,                            // default; ratified change required to enable
  "minimumCheckSet": ["string"],               // always ⊇ {consent, redaction_for_channel, human_approval}
  "activatedBy": "user_<uuid> | null",
  "activationReason": "string | null",
  "activatedAt": "RFC3339 | null",
  "expiresAt": "RFC3339 | null",
  "postReleaseReviewRequired": true           // always true; not configurable
}
```

### Invariants and fail-closed behaviour

- Expired or unconfigured protocol ⇒ the standard gate applies, no exceptions.
- An activation attempt while disabled is refused and recorded (RFC-080).
- The minimum set is enforced in code against the floor (constraint 3); a configuration below the floor is invalid at write time.
- Deadlines (RFC-104) never invoke this protocol; activation is a human act with a reason, or it does not happen.

### Verifier implications

**Evidence-format change — the both-verifiers rule applies in full** (constraint 4). Packages released under the protocol verify as emergency-protocol releases in both verifiers, distinctly from clean passes and from RFC-091 override releases.

### Surface and programme slot

Enterprise configuration only; never the public demo's default and never enabled there. Programme slot: **Enterprise configuration — after RFC-091, if at all**. Mobile: verifies emergency-protocol packages per the format change.

### Demonstration (synthetic data only)

In a test tenant (never the public demo), an urgent synthetic filing under an enabled protocol releases with its reduced set disclosed in the package; the same attempt with the protocol disabled is refused and recorded.

### Risks and constraints

The single most abusable candidate in the 35. Included because institutions will ask; recommended only under the constraints above, and a decision *not* to build it remains available at its slot without disturbing any other item.
