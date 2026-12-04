# Build specification — Minimum Sufficient Action Proposals (RFC-077)

Status: built on branch `feat/minimum-sufficient-action-proposals`
(server record layer, pure creation/decision checks, matter-page
section, and tests).

Source specification: RFC-077 (programme staging,
`rfc-076-110-staging/docs/rfcs/077-minimum-sufficient-action-proposals.md`).

## What ships

- `src/server/domain/action-proposals.ts` — the proposal record layer:
  field validation, the pure creation check (`checkProposalCreation`),
  the pure decision check (`checkProposalDecision`), creation, the
  append-only decision write, and reads.
- Migrations SQLite 023 / PostgreSQL 028 — `action_proposals` and
  `action_proposal_decisions` (append-only). Numbering: the next pair
  above RFC-076's 022/027 in the migration claim map; the merge
  coordinator re-verifies at merge time.
- Permissions `proposals.read` / `proposals.create` / `proposals.decide`:
  administrators hold all three; caseworkers read and create; reviewers
  read and decide; auditors read. No other role changes.
- Routes:
  - `POST /api/matters/:matterId/proposals` (proposals.create).
  - `GET /api/matters/:matterId/proposals` (proposals.read).
  - `GET /api/proposals/:proposalId` (proposals.read) — the proposal
    with its decision records.
  - `POST /api/proposals/:proposalId/decide` (proposals.decide).
  Proposals are also carried in the matter detail payload.
- Console: a proposals section on the matter page (`web/src/pages/
  Matter.tsx`) — proposal list with the derived support label, a create
  form gated on `proposals.create`, and decision controls gated on
  `proposals.decide` with a reason field and, for unsupported
  proposals, the override checkbox. English and Spanish strings in
  `web/src/i18n.tsx`; the mobile locale files carry the same strings
  (the mobile app carries the strings only — no proposal screen in this
  build, stated here rather than implied).

## Fail-closed rules (as specified, none weakened)

- Creation refuses any proposal that names an action at all unless the
  action is advisory: a gate-governed `ActionType` (a send, release,
  filing, notice, or publication) is refused with
  `PROPOSAL_NAMES_GOVERNED_ACTION`, and an unknown type with
  `PROPOSAL_ACTION_TYPE_INVALID`. A proposal can never be a send.
- The support label is derived, never stored: an empty evidence basis
  means `unsupported`. Accepting an unsupported proposal is refused
  (`PROPOSAL_UNSUPPORTED_OVERRIDE_REQUIRED`) unless the decision
  records an explicit override, which is then carried on the decision
  record itself.
- A proposal is decided at most once. Every further decision attempt is
  refused with `PROPOSAL_ALREADY_DECIDED`, and that refusal is checked
  before the override rule so the refusal always names the strongest
  reason.
- Every decision requires a non-empty recorded reason and appends an
  immutable decision row; the proposal's `decidedBy`/`decisionRef`
  surface from the latest decision. There is no update or delete path.
- A proposal never authorizes anything: acceptance does not create an
  action, an approval, or a consent, and the release gate never reads
  proposals. RFC-095 (Adversarial Case Briefs) is generated from these
  proposals later, per the dependency of record.

## Scope honesty

This build is the proposal record layer, its API, and the matter-page
section. The append-only decisions table is the proposal audit record,
following the receipts/refusals precedent of RFC-076; the build does
not wire proposals into the sealed event log, the advisor generation
path (a human or the advisor UI records proposals through the same
create endpoint), or any gate input. Verifier implications: none —
proposals are advisory records outside the evidence package format, so
neither verifier changes and the v1/v2 fixtures verify unchanged.
