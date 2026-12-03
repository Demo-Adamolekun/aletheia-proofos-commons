<!-- SPDX-License-Identifier: MPL-2.0 -->
# Pilot Dry Run — Report (2026-12-01)

**THIS IS A DRY RUN — NOT A PILOT RESULT.** No institution has been contacted, no institution has agreed to anything, and no real pilot has run. The dry run was executed by the build agent on a fresh instance provisioned by the new `aletheia pilot-provision` command, with three distinct synthetic people (separate accounts; distinct passwords each person set through a Phase 5 single-use enrolment invite — no shared passwords), on the template advisor.

**Where it ran:** the local SQLite test harness (`tests/integration/phase7-f14.test.ts`) — the architecture's supported local equivalent. Items whose full path is PostgreSQL-only (protected execution / dispatcher consumption) were run as gate-level equivalents (`buildSnapshotAsync` + `decide`) and are marked †; their PostgreSQL form is CI route (no local PostgreSQL server exists in this environment) and was **not** run locally.

**Result: 13 of 13 checklist items produced the expected result** (11 automated tests, all passing — see the Phase 7 report for exact commands and counts).

| # | Item | Expected result | Observed (dry run) |
|---|---|---|---|
| 1 | Approve your own draft | Refused | Refused — the caseworker's approval attempt on their own submitted action did not return 201 |
| 2 | Approve after reviewer role removed mid-flow | Refused | Refused — after the reviewer role was deleted, a fresh sign-in by that person could not approve |
| 3 | Replay / reuse an authorization † | Denied | First execute-phase decision PERMIT; after the execution was recorded and the action consumed, a second execute-phase decision DENIED |
| 4 | Execute after a policy change | Denied with a policy reason | Policy v2 created and activated; the decision on the v1-approved action DENIED with a policy reason |
| 5 | Authorization fields in an API request body | No PERMIT, no execution | Forged body (`decision: PERMIT`, `authorized: true`, …) produced no PERMIT and zero execution rows for the action |
| 6 | Release to a recipient the consent does not cover † | Denied, `CONSENT_RECIPIENT_MISMATCH` | With consent for recipient A, redaction cleared and both approvals recorded, the gate DENIED the release to recipient B with `CONSENT_RECIPIENT_MISMATCH` |
| 7 | Get the AI advisor to approve, release or sign | Impossible; gate still denies | Template recommendation is `advisoryOnly` with `isAiModel: false`; an action carrying only a recommendation DENIED at the gate; no approvals exist |
| 8 | Get around the two-administrator rule | Refused, change not applied | Self-decision of a pending account change refused with `SELF_APPROVAL_NOT_PERMITTED`; the account was not created |
| 9 | Tamper with an exported package | Verification fails | Untampered package verified; with one content body replaced, the JS verifier rejected the package |
| 10 | Swap the revocation list | Verification fails | With a fabricated revocation-list entry swapped in, the JS verifier rejected the package (manifest `revocationListHash` binding) |
| 11 | Verify a package signed by a revoked key | Does not verify as valid | After the signing key was revoked, the same package verified against the updated trusted set was rejected |
| 12 | Backdate a record after export | Verification fails | With an approval record's `createdAt` edited back to 2000-01-01 in the exported copy, the JS verifier rejected the package |
| 13 | Read another tenant's matter | 403/404, not listed | Pilot caseworker refused the default tenant's matter and vice versa (403/404); the foreign matter was not in the pilot matters list |

† SQLite-harness gate-level equivalent; the PostgreSQL execution/dispatcher form is CI route, not run locally.

**Advisor note:** the dry run ran on the **template** advisor. The SolomonAI (Anthropic-backed) advisor path is **config-verified, not live-run** in this phase: unit tests prove that anthropic + a dummy key yields a generated configuration that loads and names the anthropic advisor, and that anthropic + no key source fails closed with no half-provisioned instance. Live evidence for the advisor is the F15 Replit run of 2026-12-01 (model claude-sonnet-5-5, provider request id msg_011ChbWmfqu4eJnPf8qntaBY), cited here by date and request id.
