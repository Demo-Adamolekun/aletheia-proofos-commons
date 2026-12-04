# Build specification — External Reviewer Access Grants with Receipted Access (RFC-076)

Status: built on branch `feat/reviewer-access-grants` (server record layer,
enforcement decision, exercised-access endpoint, console page, and tests).

Source specification: RFC-076 (programme staging,
`rfc-076-110-staging/docs/rfcs/076-external-reviewer-access-grants.md`).

## What ships

- `src/server/pilot/reviewer-grants.ts` — the grant record layer:
  issuance validation, the pure access decision (`evaluateAccess`),
  revocation, and the exercised-access enforcement function
  (`exerciseReviewerAccess`).
- Migrations SQLite 022 / PostgreSQL 027 — `reviewer_access_grants`,
  `reviewer_access_receipts` (append-only), `reviewer_access_refusals`
  (append-only). Numbering: the next pair above every claim in the
  migration claim map (main to 018/023, clause batches at 019–020 /
  024–025, RFC-075 programme at 021/026); the merge coordinator
  re-verifies at merge time.
- Permissions `grants.read` / `grants.manage`: administrators hold both;
  auditors hold `grants.read`. No other role changes.
- Routes:
  - `POST /api/reviewer-grants` (grants.manage) — issue.
  - `GET /api/reviewer-grants` (grants.read) — list for the caller's tenant.
  - `GET /api/reviewer-grants/:grantId` (grants.read) — grant with its
    receipts and refusals.
  - `POST /api/reviewer-grants/:grantId/revoke` (grants.manage).
  - `POST /api/reviewer-grants/:grantId/access` (any signed-in user) —
    the exercised enforcement path. Only the grant's named reviewer may
    exercise it; any other caller is refused and the refusal recorded.
- Console: `web/src/pages/Grants.tsx` (route `#/grants`, nav entry gated
  on `grants.read`) — grant list, issuance form (grants.manage), grant
  detail with receipts and refusals, revoke action, and the exercise
  form shown to the named reviewer. English and Spanish strings in
  `web/src/i18n.tsx`.

## Fail-closed rules (as specified, none weakened)

- Issuance refuses: an empty or unbounded matter scope; a missing,
  unparseable, or past expiry; an artifact scope outside the closed set
  (`metadata_only`, `redacted_bundle`, `specific_artifacts`); a reviewer
  who does not exist or does not belong to the tenant; a matter that does
  not exist in the tenant.
- The access decision is ordered — revocation, then expiry, then matter
  scope, then scope class — and the expiry boundary is exclusive: an
  exercise exactly at `expiresAt` is expired.
- An allowed exercise writes a receipt; a refused exercise writes a
  refusal record carrying the Refused Action Record fields (RFC-080):
  actor, actor class, attempted action, refusing policy, reasons. If the
  record cannot be written, the exercise fails — access never succeeds
  unrecorded.
- A grant confers read access only and can never satisfy an approval,
  consent, or gate requirement.

## Scope honesty

This build is the grant/receipt record layer, the enforcement decision,
and the exercised-access endpoint. Wiring `evaluateAccess` into every
existing artifact read path is a follow-on; this build does not claim
instance-wide enforcement on pre-existing read paths.

One specified issuance check is not yet enforced: pilot provisioning
requires multi-factor authentication for reviewers, and grant issuance
does not yet verify the named reviewer's MFA enrolment state. Recorded
here and in the programme state file as an open gap, not silently
dropped.

## Tests

- `tests/unit/reviewer-grants.test.ts` — the pure decision: positive
  (granted scope, narrower scope), negative (revoked, expired,
  out-of-scope matter, scope excess), boundary (exactly at expiry;
  one second before), adversarial (reason ordering under combined
  failures; empty scope allows nothing).
- `tests/integration/reviewer-grants-api.test.ts` — the lifecycle over
  HTTP: permission gating (anonymous 401; caseworker/reviewer/auditor
  issuance 403), issuance validation failures with exact error codes,
  receipted allowed access, recorded refusals for scope excess,
  out-of-scope matter, wrong reviewer, and post-expiry access,
  revocation (immediate, idempotent), and 404 behaviour for unknown
  grants.
