# CN-UX (19A) — Unified Customer Experience: Seven Functions, One Workspace

The consolidation of the customer experience is an experience
model, not a stack merger. The clinic site and the console remain
separate applications with separate authentication (see
ARCHITECTURE.md, Workspace and User rows); what consolidation
unifies is the navigation logic, the terminology, the error
contract, and the hand-off points — and it states the boundary
honestly where a hand-off crosses applications.

## 1. The seven functions and where they live

| Function | Where it lives today | Console surfaces (from the 21-page enumeration in INVENTORY.md) |
|---|---|---|
| Discover | Guided demo journey; website demonstration; sandbox exploration | Guide |
| Understand | Matter pages, Integrity Graph, AOCA findings, dashboard pages | Matters, Matter, Graph, Portfolio, Readiness, ComplianceWorkspace |
| Deliberate | PCA deliberation on the Matter page; Resolution Book comparison | Matter, Policy |
| Authorize | Action page gate preview and approval flow; Governed Execution authorization | Action |
| Execute | Governed Execution orders | Action, Controls |
| Verify | Verify page, verification lab, Decision Receipt, Verification Center (website) | Verify, Audit, Lineage, Specs |
| Improve | Learning page signals; improvement proposals; obligation dashboard (staged) | Learning, Constitution, Security, Admin, Grants |

The remaining pages (Demo, PasswordReset) are entry and account
surfaces, not function surfaces.

## 2. The seams, honestly

The lifecycle is completable today only inside the console, and
even there the user crosses page boundaries with no single
workspace frame; the guided demo exists precisely because the raw
console does not explain itself. The website, the pilot portal,
the evaluator environment, and the Trust Center are separate
surfaces on a separate stack that refer to the console but do not
share its navigation, terminology, or session. The intake is a
third surface family. Nothing about this is a defect of any single
surface — it is the accumulated shape of building capability
first.

## 3. What consolidation changes

- **One navigation model for the console**: the seven functions
  become the console's principal navigation; the existing pages
  are grouped under them per §1. Pages are not rewritten; they are
  *placed*. Architectural names (Proof Spine, Parliamentary
  Cognitive Architecture, AOCA) appear as section labels inside
  their function, not as top-level navigation — ordinary workflows
  speak of authorizing and verifying, not of spines and
  architectures.
- **One terminology table**: ARCHITECTURE.md §5 publishes the
  customer-facing word for each entity; website, portal,
  evaluator, and console copy all draw from it. The claims
  registers enforce it on the website side; this increment extends
  the check to console copy.
- **One error contract**: FI-4's six-part error contract is the
  single error-handling standard. Consolidation's job is to
  confirm no surface keeps a private error vocabulary — codes
  whose meaning lives only in staging documents are the defect
  class this closes.
- **Typography and design**: the website's W1 design system is the
  visual source; the console adopts its tokens where the console's
  framework allows, recorded as an alignment, not a redesign.

## 4. Status of this increment

This document lands the mapping, the terminology discipline, and
the error-contract standard — the definitional half of CN-UX.
**The console navigation change itself is code** (`web/src/`
navigation components, with client-coverage implications) and was
not executed through the documentation route; it is staged as a
build with its own approval text in the consolidation run record.
No page was moved, renamed, or regrouped by this document, and no
surface should be described as carrying the seven-function
navigation until that build lands and is verified in the demo.

## 5. The navigation build — executed 2026-12-27

The build landed the same day, under the project owner's approval
for the consolidation clone:

- **The model is code.** `web/src/navigation.ts` records the
  seven functions in lifecycle order, the top-level links under
  each (with the permission rule each link already carried), and
  every page component's placement — including the subroute
  surfaces with no top-level link (the Action page, reached
  through a matter; the Authorize group's top-level entry is
  therefore the matters list, where the matter whose action is
  to be authorized is picked). Demo and password-reset remain
  entry surfaces, outside the functions, as §1 records.
- **The top bar renders the model.** `App.tsx`'s Nav groups its
  links under the seven function labels (new `nav.fn.*` strings,
  English and Spanish, with the mobile locale artefacts
  regenerated from the same sources). No page was moved, renamed,
  or regrouped in its routing; every link keeps the href and
  label it had, and the permission visibility rules are the ones
  the flat list carried (including Audit's audit-or-jobs rule and
  Admin's three-permission rule).
- **Terminology.** Navigation labels are the customer-facing
  words of §1 and the ARCHITECTURE.md §5 table; a test asserts no
  navigation label uses architectural vocabulary (Proof Spine,
  Parliamentary, AOCA) — those names remain section labels inside
  their function, as §3 prescribes.
- **Error contract, confirmed on the wire.**
  `tests/integration/error-contract.test.ts` drives the
  representative error classes over HTTP — unauthenticated,
  unknown route, permission refusal, validation refusal, CSRF
  refusal — and asserts the single contract shape
  (`{ error: { code, message, details, requestId } }` with the
  HTTP status) for each. No surface in the set keeps a private
  error vocabulary.
- **Pinning.** `tests/unit/navigation.test.ts` pins the model to
  the tree: every page-level component exported from
  `web/src/pages/` is placed, every navigation href is a route
  `App.tsx` dispatches, and every label key exists in both string
  tables. The full test suite and client coverage run in CI on
  the build's pull request.
- **Landing note (same day).** The build was based on a tree that
  predated GS-1; on the combined tree two consistency items were
  resolved inside this build's pull request. The GS-1 grievance
  guide page — the guided demo's second scenario, dispatched on
  its own public route and reached from the guide surface — is
  placed in the model's entry set alongside the demo page. And
  the CN-INV navigation sweep (`scripts/consolidation-inventory
  .mjs`) now also reads the model's `href:` entries as inbound
  navigation links, since the model is where the tree keeps the
  top-bar links; the sweep reports zero unreachable routes on
  the combined tree.

Merged + blob-verified on the repository is the standard for
this build; no statement here claims the seven-function
navigation is live on any deployment until a republish carries
it.
