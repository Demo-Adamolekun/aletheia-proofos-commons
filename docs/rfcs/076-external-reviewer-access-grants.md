# RFC-076 — External Reviewer Access Grants with Receipted Access

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme (2026-12-03 direction) and the 2026-12-04 integration instruction for the 35 schemas abstracted from the external product-development document. **Rank 1 of 35 (recommended first tranche). Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds. This specification's implementation is in build (PR #146); the document's standing here is unchanged by the build, as the substrate never raises maturity (RFC-031).**

### Provenance

Abstracted 2026-12-04 from an external product-development document (unverified source material; mechanisms only — no claim, code, or wording imported). The abstraction analysis of 2026-12-04 (candidate S1) assessed the source mechanism against the shipped code. The mechanism extends pilot provisioning (invite-issued named accounts, MFA for reviewers) already designed in the pilot programme; no grant/receipt object exists in the shipped code.

### In plain words

When an outside reviewer — a pilot evaluator, an independent technical reviewer — needs to look at a provisioned instance, access today is an account. This RFC makes access a *grant*: named, scoped to named material, expiring by default, and receipted, so the institution can later prove exactly who saw what, and the reviewer's own access can never quietly become approval power.

### Summary

A time-boxed, scope-limited access grant for a named outside reviewer, where every access under the grant is itself written as a receipt record, the grant expires by default, out-of-scope access is refused and the refusal recorded, and grants never confer approval capability.

### Problem

- Pilot provisioning issues named accounts with MFA, but there is no object that binds *this reviewer* to *this scope* for *this period* — access is ambient once the account exists.
- An independent review's credibility depends on showing what the reviewer actually saw. Without access receipts, "the reviewer examined the evidence" is an assertion, not a record.
- The first external review is already agreed (Brightfield, as pilot evaluator then independent technical reviewer). The grant object is the provisioning primitive that review will run under.

### Proposal

- **Grant object.** A grant is issued by a named administrator to a named reviewer identity, scoped to a matter set and an artifact scope class (specific artifacts | redacted bundle | metadata only), with a mandatory expiry.
- **Receipted access.** Every read performed under a grant writes an access receipt (grant, artifact, time, scope class exercised). Receipts are append-only and tenant-visible.
- **Refusals recorded.** Access attempted outside scope or after expiry is refused, and the refusal is written as a Refused Action Record (RFC-080) where that record type exists, otherwise to the audit trail with the same fields.
- **No authority bleed.** A grant confers read access only. It cannot approve, release, edit, or extend itself; renewal is a new grant issued by an administrator.

### Data model / schema

```jsonc
// ExternalReviewerAccessGrant — server-side record; not in evidence packages
{
  "grantId": "grant_<uuid>",
  "tenantId": "tenant_<uuid>",
  "reviewerIdentityRef": "user_<uuid>",     // named account, MFA required
  "matterScope": ["matter_<uuid>"],          // explicit set; never "all"
  "artifactScope": "specific_artifacts | redacted_bundle | metadata_only",
  "issuedBy": "user_<uuid>",
  "issuedAt": "RFC3339",
  "expiresAt": "RFC3339",                    // required; no perpetual grants
  "status": "active | expired | revoked",
  "accessReceiptIds": ["receipt_<uuid>"]
}
// AccessReceipt — append-only
{
  "receiptId": "receipt_<uuid>",
  "grantId": "grant_<uuid>",
  "artifactRef": "string",
  "scopeExercised": "specific_artifacts | redacted_bundle | metadata_only",
  "accessedAt": "RFC3339"
}
```

### Invariants and fail-closed behaviour

- No grant without an expiry; no grant with an unbounded matter scope.
- Expired, revoked, or out-of-scope access **denies**; the denial is recorded.
- A grant never satisfies any approval, consent, or gate requirement.
- Revocation takes effect immediately and is itself a recorded event.

### Verifier implications

None. Grants and receipts are server-side records and do not enter evidence packages. If a future change binds access receipts into an evidence package, that change is an evidence-format change and lands in `core/verify-core.js` AND `verifier/python/aletheia_verify.py` in the same commit, with tests in both suites and the v1/v2 fixtures verifying unchanged.

### Surface and programme slot

ProofOS core record + Enterprise configuration (provisioned instances); console surfacing is an admin view in the provisioning surface. Programme slot: **pilot provisioning — ahead of the numbered batches**; it serves the agreed first external review. Mobile: none (reviewers do not receive grants on the verify-only app).

### Demonstration (synthetic data only)

On a synthetic matter, a grant scoped to a redacted bundle expires mid-review: the access log shows in-scope reads receipted, and the post-expiry read refused and recorded. An attempt to open a specific artifact outside the redacted-bundle scope is refused and recorded.

### Risks and constraints

Low risk; chiefly account-lifecycle plumbing. The grant must not become a back door around tenant isolation: grant checks compose with, never replace, tenant and ACL checks.
