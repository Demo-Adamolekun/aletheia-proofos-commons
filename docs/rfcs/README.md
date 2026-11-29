# Aletheia ProofOS Commons — ChessmanOS-Derived RFCs 001–008

Built by Santa Barbara Legal Clinic

- **Baseline:** Aletheia ProofOS Commons v22
- **License:** MPL-2.0
- **Classification:** C — development-only / pilot, not production-ready
- **Baseline score:** 8.39 (unchanged by this document)
- **Baseline verification state:** GitHub CI runs #54 and #56 green, 11/11 jobs
- **Governing principle:** *Brain may improve; Proof Spine must authorize.*

## Introduction

### Purpose

This document proposes eight additions to Aletheia ProofOS Commons, numbered RFC-001 through RFC-008. Each RFC specifies a problem, a proposal, a concrete data model, its integration with the existing Proof Spine, an API sketch, security considerations, tests, a rollout path, non-goals, and open questions. The RFCs are written so that an implementer can build from them and a reviewer can reject them on technical grounds; they are design documents, not announcements.

### Source of these proposals

The eight proposals derive from the ChessmanOS brainstorm material — a body of conceptual work covering a self-driving organisational "psyche OS", an OODA/PDSA decision loop (Observe–Orient–Decide–Act–Verify), an integrity-weighted proof ledger and graph, stage-specific co-pilot functions, forecast-versus-realised performance tracking, dual-AI safety with a human tiebreaker, and integrity-weighted organisational and market mechanisms.

That material is conceptual, psychological, technological, and operational in roughly equal measure. Not all of it belongs in a legal proof system. These RFCs therefore do two things at once:

1. They translate the concepts that map onto existing ProofOS primitives — signed chains, the server-decides release gate, the RFC 9162 Merkle log, RFC 3161 timestamps verified as CMS/X.509 tokens, and the independent offline JavaScript and Python verifiers — into buildable specifications.
2. They explicitly bound or exclude the concepts that do not map, in the Non-goals section of each RFC.

Psychological constructs in the source material (personality typings, archetypes, internal-parts models) are **not** carried into any RFC as profiling of clients, users, or staff. Where a psychological idea has an operational analogue — for example, an unresolved "shadow flag" becoming an unresolved risk flag with a measurable half-life (RFC-006) — only the operational analogue is specified.

### Tiering

- **Tier 1 — Build next (RFC-001 to RFC-004).** Each maps directly onto an existing Proof Spine primitive, needs no new external dependency, and strengthens authorisation, audit, or least-privilege properties the system already claims.
- **Tier 2 — Prototype behind a feature flag (RFC-005 to RFC-007).** Each is implementable on current primitives but introduces new metrics, surfaces, or graph behaviour whose semantics need pilot evidence before they become defaults.
- **Tier 3 — Specification only, do not build in core (RFC-008).** The useful part is specified; the remainder is placed outside the core repository by design.

### Status of this document — read first

**All eight RFCs are proposals. None of them is implemented in v22.** No code, schema, API, test, or metric described here exists in the baseline unless a section explicitly says it already exists (for example, the two offline verifiers referenced by RFC-003, or the key-service separation extended by RFC-004).

This document does **not** change:

- the v22 classification (Classification C, development-only / pilot),
- the v22 score (8.39),
- any production-readiness claim — there is none, and these RFCs do not create one.

Implementation of any RFC changes the classification or score only through the normal route: code merged, tests and conformance evidence produced, CI green, and the validation record updated on the strength of that evidence.

### The authorisation rule that binds every RFC

Every feature proposed here is part of the "Brain" side of the governing principle. Accordingly, for all eight RFCs:

- The **server-side gate decides** release, export, and closure. A client, an agent, a score, a forecast, or a model output never authorises anything.
- Decisions and state changes are recorded as **Ed25519-signed events in the signed chain**, with canonical JSON serialisation, so the existing offline verifiers can check them without trusting the server.
- Where a timestamp matters, it is anchored with an **RFC 3161 timestamp token, verified as a CMS/X.509 object**, using the verification path already in the baseline.
- Where a set of records must be tamper-evident as a whole, it is committed to the **RFC 9162 Merkle log**.
- New event and object types are added to the **evidence v2 conformance suite** so that the JavaScript and Python verifiers are exercised against identical vectors.

---


## The RFCs

- [RFC-001 — ResolutionPath Ledger](001-resolution-path-ledger.md)
- [RFC-002 — Release Mint Guard](002-release-mint-guard.md)
- [RFC-003 — Dual-Verifier Divergence Gate](003-dual-verifier-divergence-gate.md)
- [RFC-004 — Stage-Scoped Agents (SCLF)](004-stage-scoped-agents-sclf.md)
- [RFC-005 — Forecast-vs-Realized Matrix](005-forecast-vs-realized-matrix.md)
- [RFC-006 — Risk Flag Half-Life](006-risk-flag-half-life.md)
- [RFC-007 — Contradiction Propagation](007-contradiction-propagation.md)
- [RFC-008 — Integrity Score Snapshot](008-integrity-score-snapshot.md)
## Summary

| RFC | Title | Tier | Depends on |
|---|---|---|---|
| RFC-001 | ResolutionPath Ledger | Tier 1 — build next | Baseline ProofPacket, signed chain |
| RFC-002 | Release Mint Guard | Tier 1 — build next | Baseline gate; 20-repeat validation discipline |
| RFC-003 | Dual-Verifier Divergence Gate | Tier 1 — build next | Existing offline JS and Python verifiers |
| RFC-004 | Stage-Scoped Agents (SCLF) | Tier 1 — build next | Baseline key-service separation |
| RFC-005 | Forecast-vs-Realized Matrix | Tier 2 — prototype behind a feature flag | RFC-001, RFC-004 |
| RFC-006 | Risk Flag Half-Life | Tier 2 — prototype behind a feature flag | RFC-001 (resolution by closure) |
| RFC-007 | Contradiction Propagation | Tier 2 — prototype behind a feature flag | RFC-006; baseline Merkle log and TSA verification |
| RFC-008 | Integrity Score Snapshot | Tier 3 — specification only, do not build in core | Inputs from RFC-002, RFC-003, RFC-005, RFC-006 where enabled |

## Recommended implementation order

1. **RFC-001 — ResolutionPath Ledger.** It creates the decision record that RFC-005 forecasts attach to and that RFC-006 flags resolve through. Building it first gives every later RFC its anchor object.
2. **RFC-002 — Release Mint Guard.** It hardens the release path the project already depends on, converts the existing 20-repeat validation discipline into an enforced gate condition, and adds the human consent quorum while release volumes are small and habits are still forming.
3. **RFC-003 — Dual-Verifier Divergence Gate.** The two verifiers already exist; formalising their divergence handling is mostly procedure plus gate integration, and it makes every subsequent feature safer to ship because disagreements halt instead of passing silently.
4. **RFC-004 — Stage-Scoped Agents.** Next, because RFC-003's verdict identities and RFC-005's stage attribution both build on stage identities, and least-privilege decomposition is easier before Tier 2 features add more service behaviour.
5. **RFC-005, RFC-006, RFC-007** in that order, each behind its feature flag, each evaluated on pilot evidence before becoming a default.
6. **RFC-008** remains a specification. It is reconsidered only after the Tier 2 inputs it depends on have produced real pilot data — and its hard non-goals are not reconsidered at all within the core repository.

## What this does not change

- **v22 status.** Aletheia ProofOS Commons v22 remains exactly as validated: Classification C, development-only / pilot, score 8.39, CI runs #54 and #56 green at 11/11. This document adds no code, no tests, and no evidence to the baseline.
- **No production claim.** Nothing here makes the system production-ready, and no RFC may be cited as evidence of production readiness. Several RFCs (notably RFC-002) exist precisely to make unearned confidence harder, not to license it.
- **No implementation is implied.** All eight RFCs are proposals. Tier 1 means "build next, if accepted" — it does not mean built, started, or scheduled.
- **No institution has been contacted.** The references to three founding institutional pilot partners describe the intended primary use of RFC-005 and the pilot context for the Tier 2 RFCs. No partner has been approached, committed, or promised anything by this document, and no pilot exists by virtue of being described here.
- **No external commitment.** This document creates no obligation to Mozilla, to any fellowship or grant programme, to any challenge or competition, or to any third party. Deadlines, submissions, and partner outreach are separate decisions made elsewhere.
- **Attribution and licence unchanged.** The project remains an MPL-2.0 work built by Santa Barbara Legal Clinic. If any RFC is implemented, its code and documentation carry the same licence and attribution.

---

*End of RFCs 001–008. Comments and dissent are welcome — and, per RFC-001, will be recorded rather than deleted.*
