# RFC-098 — Control Libraries and Evidence Coverage Mapping

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 23 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S23 (2026-12-04). Extends the assurance programme's review categories (Institutional Credibility Framework / Master Directive, currently held) into a data object. **Sequencing recorded:** this RFC sequences with the credibility framework's resumption, not before it — Demo's order of 2026-12-03 (finish pre-framework work first) governs.

### In plain words

A control is a promise the institution makes about itself — "redaction is required before public release", "the advisory boundary is enforced". This RFC keeps the library of those promises and, per matter, computes which ones are actually evidenced by objects in the record and which are missing. Coverage is computed, never asserted — and the view says plainly that coverage of controls is not certification.

### Summary

A control library (named controls mapped to the object types that evidence them) plus a per-matter coverage projection listing satisfied and missing controls with their evidence hashes.

### Problem

- Assurance review categories exist as framework text; there is no object a reviewer can open that says "for this matter, here is the evidence for each control you care about — and here is what is missing."
- Asserted coverage is compliance theatre; computed coverage is a worklist.

### Proposal

- **Control object + coverage projection** as sketched below.
- **Computation only:** a control with no evidence objects in the matter is missing by construction; there is no manual "satisfied" flag.
- **Honest labelling:** every coverage view carries the standing line that coverage is not certification, endorsement, or a review finding.

### Data model / schema

```jsonc
{
  "controlId": "control_<uuid>",
  "name": "string",
  "description": "string",
  "evidenceObjectTypes": ["string"]
}
// Coverage — derived projection
{
  "matterId": "matter_<uuid>",
  "requiredControlIds": ["control_<uuid>"],
  "satisfied": [{ "controlId": "control_<uuid>", "evidenceHashes": ["sha256:<hex>"] }],
  "missing": ["control_<uuid>"]
}
```

### Invariants and fail-closed behaviour

- Coverage is computed from objects, never asserted; no write path sets a control satisfied.
- A control with no evidence objects is missing by construction.
- Coverage views must not present coverage as certification (copy constraint, enforced in review of the surfacing PR).

### Verifier implications

None.

### Surface and programme slot

Console + assurance surfaces. Programme slot: **credibility-framework resumption (assurance programme)** — held with that programme. Mobile: none.

### Demonstration (synthetic data only)

A synthetic matter's coverage view shows five of six controls evidenced, with the missing one's required object type named.

### Risks and constraints

Compliance-theatre drift — the computed-only rule and the not-certification labelling are the mitigations.
