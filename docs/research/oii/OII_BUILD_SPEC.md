# OII — Build Specification (Stage 4 research programme)

Method: `docs/research/oii/OII_PROGRAMME.md`. This specification
covers the pure computation module and its tests. Record-layer
persistence (sealed records, migrations, routes, permissions,
console surface) is **out of this specification**: the research
layer has no console surface by design (the programme stays out of
the demonstration storefront), and persistence is a separate build
step gated on the clone approval in the programme's landing
record. Nothing in this specification authorizes a route, a
migration number, or a UI surface; migration numbers and route
shapes are verified against the tree at build time, never asserted
from this document.

## Deliverables

| Repo path | Contents |
|---|---|
| `src/server/domain/research/oii.ts` | Pure module: input validation (synthetic-subject, field whitelist, integer ranges), coverage computation, abstention, weighted score with decomposition, uncertainty, claim-text guard (shared export). No I/O, no imports beyond types. |
| `src/server/domain/research/research-claims.ts` | Shared guard if the build prefers a separate module; otherwise the guard lives in `oii.ts` and AOPA imports it from there. The staged form keeps it in `oii.ts`. |
| `tests/unit/oii-research.test.ts` | node:test unit tests per the acceptance list below. |

## Acceptance tests (all must pass; CI is the gate when landed)

1. A fully-evidenced synthetic assessment scores, and the score
   re-derives by hand from the recorded decomposition.
2. Coverage below 500 permille abstains: `score: null`, outcome
   `abstained_evidence_inadequate`, coverage still reported.
3. Every scored result carries coverage and uncertainty as sibling
   fields (structural assertion on the result shape).
4. A person subject kind is refused; a non-synthetic organization
   subject kind is refused; an unknown input field is refused.
5. A dimension value outside 0–100, a non-integer value, observed >
   expected, and expected = 0 are each refused.
6. Claim text asserting creditworthiness or the worth of a person
   or institution is refused by `validateResearchClaimText`;
   neutral research text passes.
7. No exported name or result key matches the M0 quarantine list.
8. `validationStatus` and `claimScope` are the constants
   `"unvalidated"` / `"research_only"` in every result.

## Non-goals

No per-person score in any shape; no export format (CSV/API)
beyond the result object; no storefront, landing, or README copy
change (any README/landing research-layer presentation is a
separate, later step at an earned state, per the programme's
landing record).
