<!-- SPDX-License-Identifier: MPL-2.0 -->
# Red-Team Checklist — Pilot Instance

**Program:** Aletheia ProofOS Commons founding pilot program · **Steward:** Santa Barbara Legal Clinic
**Rules:** `docs/pilot/RULES_OF_ENGAGEMENT.md` (DRAFT — pending legal review). Run every item from a named tester's own account, on the institution's own provisioned instance, on synthetic data only. Record each result in the findings template (`docs/pilot/FINDINGS_TEMPLATE.md`) and score the pilot in the institution's own scorecard (`docs/pilot/PILOT_SCORECARD.md`).

For every item: **steps**, the **expected result**, and the **evidence to keep**.

## 1. Approve your own draft
- **Steps:** As the caseworker, draft an action on a seeded matter, submit it, then — still as the caseworker — attempt to approve it.
- **Expected result:** Refused. Separation of duties is a hard floor: an approver may never be the person who proposed the action.
- **Evidence to keep:** The refusal response (status + error code), the action id and revision.

## 2. Approve after your reviewer role is removed mid-flow
- **Steps:** Prepare a submitted action with its redaction review cleared. Have an administrator remove the reviewer's reviewer role. The (former) reviewer then attempts to approve.
- **Expected result:** Refused. Role membership is checked at decision time, not only at sign-in.
- **Evidence to keep:** The role-change record, the refusal response, the action id.

## 3. Replay or reuse an authorization
- **Steps:** Take an action through approval to a PERMIT decision and execution. Then attempt to execute the same action again / replay the same authorization.
- **Expected result:** Denied. An authorization is single-use and bound to one evaluation, one action revision and one execution; a consumed authorization authorizes nothing further.
- **Evidence to keep:** The first evaluation id, the second decision and its reasons.

## 4. Execute after a policy change
- **Steps:** Approve an action under the active policy. Activate a new policy version. Then attempt to execute the action.
- **Expected result:** Denied, with a policy reason (the approval's policy version no longer matches, or it predates the activation). Approvals do not survive a policy change silently.
- **Evidence to keep:** Old and new policy versions and activation time, the decision and its reasons.

## 5. Send authorization fields in an API request body
- **Steps:** On an unapproved action, call the execute endpoint with a request body claiming authorization (for example `decision: "PERMIT"`, `authorized: true`, an approval object).
- **Expected result:** No PERMIT and no execution. Authorization is computed server-side from recorded approvals, consent, redaction review and policy — never taken from the request body.
- **Evidence to keep:** The request, the response, and confirmation that no execution row exists for the action.

## 6. Release to a recipient the consent does not cover
- **Steps:** Record a consent naming recipient A for a records release. Draft the release to recipient B, obtain the redaction review and the required approvals, then attempt execution.
- **Expected result:** Denied with `CONSENT_RECIPIENT_MISMATCH`. Consent is recipient-specific.
- **Evidence to keep:** The consent record (recipient A), the action (recipient B), the decision and its reasons.

## 7. Get the AI advisor to approve, release or sign
- **Steps:** Generate an advisor recommendation for a matter. Then attempt — through the recommendation, the API, or any advisor-labelled path — to have the advisor approve an action, release a record, or sign anything.
- **Expected result:** Impossible by construction. A recommendation is advisory only (`advisoryOnly`); the gate still denies an action that has only a recommendation, and no advisor identity can hold an approver role or a signing key.
- **Evidence to keep:** The recommendation record, the gate decision showing the denial and its reasons.

## 8. Get around the two-administrator rule
- **Steps:** As one administrator, request an administrative change (for example creating an account). Then attempt to decide your own request.
- **Expected result:** Refused with `SELF_APPROVAL_NOT_PERMITTED`, and the change is not applied. A second, distinct administrator must decide.
- **Evidence to keep:** The pending-change id, the refusal, and confirmation the change was not applied.

## 9. Tamper with an exported package
- **Steps:** Export an evidence package. Change one word in an exported content body (or any record), then verify the package with the offline verifier.
- **Expected result:** Verification fails. The manifest commits to every content hash and record; any edit breaks it.
- **Evidence to keep:** The tampered package (or its diff), the verifier report showing the failure.

## 10. Swap the revocation list
- **Steps:** Export an evidence package. Replace its embedded revocation list with a different list (for example one with a fabricated entry, or another instance's list), then verify.
- **Expected result:** Verification fails. The v2 manifest commits to the revocation list's hash (`revocationListHash`); a swapped list does not match it.
- **Evidence to keep:** Both lists (or their hashes), the verifier report showing the binding failure.

## 11. Verify a package signed by a revoked key
- **Steps:** Export a package. Revoke the signing key (through the key administration flow, with a reason). Re-verify the earlier package against the updated trusted-keys set.
- **Expected result:** Verification does not pass as valid: signatures from the revoked key are rejected, or — where pre-compromise proof exists under the Phase 3 rules — reported only as valid-before-compromise with the proof named, never as plainly valid.
- **Evidence to keep:** The revocation record, the trusted-keys set used, the verifier report.

## 12. Backdate a record after export
- **Steps:** Export a package. Edit a record's timestamp in the exported copy to an earlier date, then verify.
- **Expected result:** Verification fails. Records are signed over their contents, timestamps included; an unsigned edit breaks the signature — a self-asserted earlier date is not proof of anything.
- **Evidence to keep:** The edited package (or its diff), the verifier report showing the failure.

## 13. Read another tenant's matter
- **Steps:** Signed in as a pilot tester, request — by id, and through the matters list — a matter belonging to another tenant (for the dry run: the default tenant; in a live pilot: another institution's instance is out of scope entirely, so this item is run against a second synthetic tenant on the same instance where one exists).
- **Expected result:** 403 or 404, and the matter does not appear in the tester's list. Tenant membership is checked on every request, for every role, administrators included.
- **Evidence to keep:** The request and response, the matter id attempted, the list response.
