# Claims Register — Aletheia ProofOS Commons

**Generated from `evidence/claims_register.json` — do not edit by hand.** Regenerate from the JSON; the JSON is the register of record (CR-1, extended to the Master Execution Directive §4 eleven-state taxonomy per reconciliation E-5).

Baseline: main `dc39821e63ddb20262ee28ee5455901de3b442b7` · package 22.0.1 · inspected 2026-12-25.

## Counts by status

| Status | Count |
|---|---|
| Proposed | 4 |
| Designed | 6 |
| Implemented | 6 |
| Internally tested | 16 |
| Deployed | 16 |
| Externally reproduced | 0 |
| Independently evaluated | 0 |
| Institutionally adopted | 0 |
| Commercially validated | 0 |
| Unsupported | 2 |
| Contradicted | 6 |
| **Total** | **56** |

No claim is classified Externally reproduced, Independently evaluated, Institutionally adopted, or Commercially validated: under the assurance register's authentication rule, external states require an authenticated external record in `docs/INDEPENDENT_ASSURANCE.md`, which carries no completed entries at baseline.

## Register

| ID | Claim | Surface | Status | Legacy status | Verified live |
|---|---|---|---|---|---|
| CR-001 | Aletheia ProofOS Commons is a working prototype under active development. It is not production-ready, and the public demo runs on synthetic data only. | README | Deployed | Implemented and demonstrated | yes |
| CR-002 | The current public validation record classifies the platform as development-only (classification C: development-only, pilot with synthetic data only, NO-GO for production). | Repository documentation | Internally tested | Implemented and internally tested | — |
| CR-003 | 573 of 574 tests pass on PostgreSQL (final full-suite run). | README | Internally tested | Implemented and internally tested | — |
| CR-004 | A 20-repeat run is clean. | README | Internally tested | Implemented and internally tested | — |
| CR-005 | Mutation testing kills 55 of 55 mutants. | README | Internally tested | Implemented and internally tested | — |
| CR-006 | Two verifiers — one in JavaScript, one in Python — agree on a 100-vector conformance corpus. | README | Internally tested | Implemented and internally tested | — |
| CR-007 | The reference implementation and all 68 Requests for Comments (RFCs) are public under the Mozilla Public License 2.0. | README | Implemented | Implemented and internally tested | — |
| CR-008 | Every consequential action within a governed workflow must satisfy applicable authorization requirements before execution: two-person approval where the policy requires it, no self-approval, fail-closed on any missing… | README | Deployed | Implemented and demonstrated | yes |
| CR-009 | An advisory PCA package attempting to create a manifest must fail (Appendix C #1). | Repository documentation | Internally tested | Implemented and internally tested | — |
| CR-010 | A high-confidence advisory result must remain externalReleaseAllowed false; its adopted action is still denied at the gate without approval (Appendix C #3). | Repository documentation | Internally tested | Implemented and internally tested | — |
| CR-011 | Brain outage must not disable deterministic Proof Spine completion where manual policy allows (Appendix C #15). | Repository documentation | Internally tested | Implemented and internally tested | — |
| CR-012 | A PCA dissent may be overridden only through an attributable human record where policy permits (Appendix C #18). | Repository documentation | Proposed | Proposed | — |
| CR-013 | A risk-mode recommendation must not change deterministic policy without an authorized configuration update (Appendix C #19). | Repository documentation | Designed | Proposed | — |
| CR-014 | Post-release learning must not mutate historical proof objects (Appendix C #20). | Repository documentation | Designed | Proposed | — |
| CR-015 | Exported evidence packages can be checked offline by either standalone verifier, with no server, no database, and no network (capability). | README | Internally tested | Implemented and internally tested | — |
| CR-016 | A first-time user can follow the README's five-minute path on the live demo today, including exporting an evidence package from a matter and verifying it (live path). | README / live demo | Contradicted | Unverified | no |
| CR-017 | The Verification Lab verifies its sample package in the browser, and a one-character tamper is rejected with the verifier's own reasons. | Live demo | Deployed | Implemented and demonstrated | yes |
| CR-018 | Both verifiers reject a record signed with a revoked key, under the documented revocation policy (Verdict Test T5). | Pilot materials | Internally tested | Implemented and internally tested | — |
| CR-019 | Six Verdict Tests are defined with pass conditions and verdict states (T1–T6). | README / pilot materials | Implemented | Implemented and internally tested | — |
| CR-020 | The Institutional Pilot Evaluator Program's founding cohort (three institutions) is currently forming and applications are open; no institution is listed as a participant before it has agreed in writing to be named. | README | Proposed | Proposed | — |
| CR-021 | PCA — six typed advisory roles (RFC-073) with structured rationale and advisor provenance recorded and dissent preserved; advisory only. (README component table status: 'Running'.) | README | Internally tested | Implemented and internally tested | — |
| CR-022 | Integrity Graph — organizational state as typed nodes/edges with temporal versioning and hash seals. (README status: 'Running'.) | README | Deployed | Implemented and demonstrated | yes |
| CR-023 | Resolution Book — interventions and their recorded outcomes. (README status: 'Running'.) | README | Deployed | Implemented and demonstrated | yes |
| CR-024 | Constitution Engine — 'Running in part: rule lifecycle live, recursive engine in build.' | README | Implemented | Implemented and internally tested | — |
| CR-025 | Governed Execution — request → second-person authorization → dispatch → receipt. (README table status word: 'Merging'.) | README | Deployed | Implemented and demonstrated | yes |
| CR-026 | Concordance — provenance, signed evidence packages, independent verifiers. (README status: 'Running'.) | README | Deployed | Implemented and demonstrated | yes |
| CR-027 | Lineage Packets — 'Live' (clinic website Design Lineage section). | Clinic website | Contradicted | Unverified | no |
| CR-028 | Learning Loop — 'Running in part: aggregate learning signals under a minimum-cohort rule.' | README | Internally tested | Implemented and internally tested | — |
| CR-029 | AOCA runs today: it detects contradictions across the Integrity Graph deterministically and records each finding for human disposition. | README | Deployed | Implemented and demonstrated | yes |
| CR-030 | AODA is merged and advisory-only: it scores interventions — never people, never organizations — from human-supplied, recorded inputs, with interpretable math. | README | Deployed | Implemented and demonstrated | yes |
| CR-031 | AOPA is a research programme, evaluated on synthetic data only: research only, no live client capital, no superiority claims. | README | Designed | Proposed | — |
| CR-032 | OII (Organizational Integrity Index) is a research programme: it reports evidence coverage and uncertainty alongside any score, and makes no claims about any real institution today. | README | Designed | Proposed | — |
| CR-033 | The platform computes no score of any person. | README | Internally tested | Implemented and internally tested | — |
| CR-034 | Aletheia Runtime is the proposed programmable environment for building applications on Aletheia infrastructure. | README | Proposed | Proposed | — |
| CR-035 | Aletheia Core is the computational engine: organizational modeling, compliance analysis, and decision support over the institution's own records. | README | Designed | Proposed | — |
| CR-036 | The system is built around Computational Organizational Psychology: a formal model of how organizations decide, computed over the institution's own records. | README | Designed | Proposed | — |
| CR-037 | The running advisor is a deterministic template advisor, labelled in-product as not an AI model, advisory only. | Live demo | Deployed | Implemented and demonstrated | yes |
| CR-038 | Deployments can enable Aletheia AI, an Anthropic-backed advisor (clinic website card 03). | Clinic website | Implemented | Implemented and internally tested | — |
| CR-039 | Aletheia Compliance Intelligence — the first complete commercial workflow: a synthetic financial-compliance demonstration (Alder Creek Community Bank; 10,000 transactions; dual approval above threshold; measured preci… | Programme record (first public use landed with PR #245) | Internally tested | Implemented and internally tested | — |
| CR-040 | Guided Demo Slice A: a guided journey at #/guide whose Segments 1–3 are genuine (problem, AOCA retention worked example, PCA deliberation with dissent shown), with Segments 4–7 as labelled panels. | Live demo | Internally tested | Implemented and internally tested | — |
| CR-041 | Guided Demo Slice B: Segments 4–7 are genuine (gate DENY→PERMIT with redaction clearance, governed execution with self-authorization refused, live export with in-browser verification and tamper failure, closing summary). | Repository (merged, not live) | Implemented | Implemented and internally tested | — |
| CR-042 | Guided demo walkthrough — 'An 8-step walkthrough of a complete matter, from sign-in to a verified evidence package.' (Clinic website, 'Live today' card 09.) | Clinic website | Contradicted | Unverified | no |
| CR-043 | The demonstration is seeded with six worked cases 'ready to work end to end in the console' (landing page). | Landing page | Contradicted | Unverified | no |
| CR-044 | Control coverage is computed on the spot from each matter's own records, with its hash shown (landing page, console feature list). | Landing page / live demo | Contradicted | Unverified | no |
| CR-045 | Every interface string exists in English and Spanish, and a test fails if they drift apart. | Landing page / clinic website | Deployed | Implemented and demonstrated | yes |
| CR-046 | AgentCounselor mobile: the Verify tab performs real verification on a bundled pinned corpus, strict fail-closed (M2/M3/M4). | Repository (landing: 'Mobile app — in development') | Implemented | Implemented and internally tested | — |
| CR-047 | Brightfield has joined Santa Barbara Legal Clinic as a founding institutional pilot partner; it will evaluate the console under the Verdict Tests and conduct an independent technical review, published under the review… | Clinic website | Proposed | Proposed | — |
| CR-048 | No independent technical review has been authenticated yet; the Independent Assurance Register carries no completed entries. | Repository documentation | Deployed | Implemented and demonstrated | — |
| CR-049 | No independent penetration test or human accessibility audit has been performed yet. | README / repository documentation | Deployed | Implemented and demonstrated | — |
| CR-050 | Proof artifacts are signed evidence packages appended to a signed transparency log, with RFC 3161 timestamp support. | README | Deployed | Implemented and demonstrated | yes |
| CR-051 | Pilot provisioning refuses to run against the public demo's deployment or another institution's deployment, and records the connected database identity and live signing key fingerprint (PRV-2); reviewer MFA enrolment … | Repository (merged, not yet live) | Internally tested | Implemented and internally tested | — |
| CR-052 | The clinic website's intake form stores submissions for review; its live status panel checks public sources at page load; the site is fully bilingual (EN/ES). | Clinic website | Deployed | Implemented and demonstrated | yes |
| CR-053 | The clinic website's 'How it works' walkthrough takes a synthetic matter through the gate (rule → recommendation → approvals → gate → sealed package). | Clinic website | Deployed | Implemented and demonstrated | yes |
| CR-054 | This clinic site is the provisioned deployment of the same Proof Spine that powers the public demo: 'One Proof Spine. Two configured deployments… Same engine, same features; the difference is configuration and content… | Clinic website | Unsupported | Unverified | no |
| CR-055 | The design comprises 110 specifications: 28 running, 2 built with wiring in progress, 9 in flight, 71 design specifications (landing page). | Landing page | Unsupported | Unverified | no |
| CR-056 | Guided tours are 'in build… not in the running console yet', and typed advisory roles are 'specification only' (landing page, 'Rolling into the console now'). | Landing page | Contradicted | Unverified | no |

Full claim text, evidence locations, and known limitations for every entry are in `evidence/claims_register.json`. The Phase Zero view of this register is `docs/excellence/CLAIM_REGISTER.json` (generated).
