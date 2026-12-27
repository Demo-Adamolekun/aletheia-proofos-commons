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
