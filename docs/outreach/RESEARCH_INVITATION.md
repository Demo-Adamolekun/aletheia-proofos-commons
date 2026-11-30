# Research Invitation — Aletheia ProofOS Commons v22

**For universities, research centers, and independent researchers. Draft — not sent to any organization.**

## Honest limits

An early development version — development-only / pilot with synthetic (made-up example) data only. Not approved for production. Weighted score 8.39. CI green twice (runs #31 and #37, 10/10). 573/574 tests, mutation 55/55, server coverage 95.15%/85.11%, client coverage 86.9% branch locally (not CI-verified). No independent penetration test, no human screen-reader audit, no separate human authorization/cryptography review. No pilot partners exist. No hosted live demo app exists.

## The research question

Can a small organization verify, afterwards and without trusting the original system, that an AI-assisted consequential action was authorized by a human, on stated evidence, under a stated policy?

That is the whole question. It is narrower than "is AI trustworthy?" and more testable than "is this system safe?" The project offers a working mechanism — a release gate, signed evidence records, and two independent verifiers — and invites researchers to test whether the mechanism answers the question, and where it fails.

## What the system offers as a research object

- **A complete, runnable implementation** (MPL-2.0, public on GitHub, release v22.0.0), not a paper design: PostgreSQL 16 system of record, PG-only release gate, explicit authorization state machine with single-use consumption, tenant binding, Ed25519-signed evidence, Merkle transparency log, and evidence format v2 with 100 signed conformance vectors verified 100/100 by both the JavaScript and Python verifiers.
- **A falsifiable claim:** a recorded gate decision follows deterministically from its recorded inputs, and a tampered package is rejected by both verifiers. The tamper demo steps are in `docs/REVIEWER_FAST_PATH.md`.
- **A documented set of limits** (`docs/KNOWN_LIMITATIONS.md`, `docs/LIMITATIONS.md`) that state what was not verified, including simulated Keycloak/KMS/Anthropic/production-TSA dependencies, plaintext `contents` rows alongside envelope encryption, and file keystores as the default production signing backend.
- **A lineage** (v1–v22) with per-version reports, so a researcher can see what changed, what was fixed, and what was left open.

## Research directions we would welcome

1. **Verification semantics.** What does the verifier actually establish, and what do users think it establishes? Where does the gap between the two create risk?
2. **Usability of verification.** Can a non-specialist in a small organization run the verifier and understand its verdict? What does the verdict need to say?
3. **Threat modeling.** Try to break the evidence package: backdated signatures, swapped revocation lists, a compromised host or key. What survives, and what does not?
4. **Governance design.** Is a release gate the right institutional mechanism, or does it move the trust problem rather than solve it? What governance arrangement would be better?
5. **Evaluation benchmarks.** How should a system like this be benchmarked — against JusticeBench-style legal-help evaluation, against AI-assurance frameworks, or against something else?
6. **Comparative work.** How does authorization-bound proof compare with privacy-preserving audit (for example, OpenMined-style external scrutiny) and with algorithmic impact assessment (for example, AI Now / Data & Society methods)?

## What we offer researchers

- Full access to the code, the evidence packages, the audit reports, and the verification logs we hold.
- A named contact for technical questions, and a willingness to answer "we don't know" honestly.
- Co-authorship on any joint publication, on normal academic terms, if the researcher wishes it — and no claim on a researcher's independent critique. A published finding that the mechanism fails is a successful outcome for us.
- No fee, no data-sharing agreement involving client information (all work uses synthetic data), and no restriction on publishing negative results, subject only to responsible disclosure for any live security vulnerability found (we ask for a chance to fix it before publication, as is standard).

## What we ask of researchers

- A written verdict, however short, at the end of an agreed period: what holds up, what does not, and what would have to change.
- Honesty about the limits of your own evaluation — what you tested, what you did not, and what you could not test.
- No endorsement. A research collaboration is not an endorsement, and neither side will present it as one.

## How to begin

Reply to the introductory email with a short note on which research direction interests you, and we will arrange a 30-minute call and share the Technical Overview and the repository. A fellowship or visiting-researcher arrangement is possible in principle but is not promised and would need separate discussion with the owner.

*Prepared 2026-11-29. Research and drafting only. No organization has been invited yet.*
