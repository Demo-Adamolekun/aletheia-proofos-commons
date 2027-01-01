# Claims Register — Aletheia ProofOS Commons

**Generated from `evidence/claims_register.json` — do not edit by hand.** Regenerate from the JSON; the JSON is the register of record (CR-1, extended to the Master Execution Directive §4 eleven-state taxonomy per reconciliation E-5).

This view states the register's current counts, generated from `evidence/claims_register.json`. The Phase Zero baseline the register was established at is documented in `docs/excellence/BASELINE.md`; its frozen view is `docs/excellence/CLAIM_REGISTER.json`.

## Counts by status

| Status | Count |
|---|---|
| Proposed | 5 |
| Designed | 4 |
| Implemented | 12 |
| Internally tested | 30 |
| Deployed | 19 |
| Externally reproduced | 0 |
| Independently evaluated | 0 |
| Institutionally adopted | 0 |
| Commercially validated | 0 |
| Unsupported | 2 |
| Contradicted | 5 |
| **Total** | **77** |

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
| CR-016 | A first-time user can follow the README's five-minute path on the live demo today, including exporting an evidence package from a matter and verifying it (live path). | README / live demo | Deployed | Implemented and demonstrated | yes |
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
| CR-035 | Aletheia Core is the computational engine: organizational modeling, compliance analysis, and decision support over the institution's own records. | README | Internally tested | Proposed | — |
| CR-036 | The system is built around Computational Organizational Psychology: a formal model of how organizations decide, computed over the institution's own records. | README | Implemented | Implemented and internally tested | — |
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
| CR-047 | Brightfield has joined Santa Barbara Legal Clinic as a founding institutional pilot partner; it will evaluate the console under the Verdict Tests and conduct an independent technical review, published under the review… | Clinic website | Implemented | Implemented and internally tested | — |
| CR-048 | No independent technical review has been authenticated yet; the Independent Assurance Register carries no completed entries. | Repository documentation | Deployed | Implemented and demonstrated | — |
| CR-049 | No independent penetration test or human accessibility audit has been performed yet. | README / repository documentation | Deployed | Implemented and demonstrated | — |
| CR-050 | Proof artifacts are signed evidence packages appended to a signed transparency log, with RFC 3161 timestamp support. | README | Deployed | Implemented and demonstrated | yes |
| CR-051 | Pilot provisioning refuses to run against the public demo's deployment or another institution's deployment, and records the connected database identity and live signing key fingerprint (PRV-2); reviewer MFA enrolment … | Repository (merged, not yet live) | Internally tested | Implemented and internally tested | — |
| CR-052 | The clinic website's intake form stores submissions for review; its live status panel checks public sources at page load; the site is fully bilingual (EN/ES). | Clinic website | Deployed | Implemented and demonstrated | yes |
| CR-053 | The clinic website's 'How it works' walkthrough takes a synthetic matter through the gate (rule → recommendation → approvals → gate → sealed package). | Clinic website | Deployed | Implemented and demonstrated | yes |
| CR-054 | This clinic site is the provisioned deployment of the same Proof Spine that powers the public demo: 'One Proof Spine. Two configured deployments… Same engine, same features; the difference is configuration and content… | Clinic website | Unsupported | Unverified | no |
| CR-055 | The design comprises 110 specifications: 28 running, 2 built with wiring in progress, 9 in flight, 71 design specifications (landing page). | Landing page | Unsupported | Unverified | no |
| CR-056 | Guided tours are 'in build… not in the running console yet', and typed advisory roles are 'specification only' (landing page, 'Rolling into the console now'). | Landing page | Contradicted | Unverified | no |
| CR-057 | An Advisor Science Service (Python, FastAPI) implements the computations the Aletheia AI Advisor calls: intervention-effect measurement (NumPy/SciPy/Statsmodels) for the COP/AODA measurement path, and a CVXPY portfoli… | Repository | Internally tested | Unverified | no |
| CR-058 | The advisor acts only through a typed tool surface: Integrity Graph reads (matter, controls, evidence, decisions), workflow status, Concordance definition lookups, Learning Loop outcome reads, scientific-layer compute… | Repository | Deployed | Implemented and demonstrated | yes |
| CR-059 | The Aletheia AI Advisor is featured on the console's primary screen: an advisor panel on the Matters home screen (English and Spanish) states what the advisor does and that it recommends only, and the landing page car… | Demo console and landing page | Deployed | Implemented and demonstrated | yes |
| CR-060 | Stored content bodies and, when a TOTP KEK is configured, TOTP secrets are envelope-encrypted with AES-256-GCM (Node.js node:crypto): a fresh random 32-byte data-encryption key per item, wrapped under a 32-byte operat… | Repository | Internally tested | Implemented and internally tested | no |
| CR-061 | User passwords are hashed with scrypt (Node.js node:crypto) at production parameters N=2^17, r=8, p=1, with a 16-byte random salt and 32-byte output, the parameters stored with each hash, passwords shorter than 12 cha… | Repository | Internally tested | Implemented and internally tested | no |
| CR-062 | Time-based one-time passwords implement RFC 6238 / RFC 4226 using only Node.js built-in crypto (HMAC-SHA-1, 20-byte random secrets, base32 encoding, 30-second steps, 6 digits, a +/-1 step acceptance window, constant-t… | Repository | Internally tested | Implemented and internally tested | no |
| CR-063 | The independent Python verifier implements Ed25519 verification in pure Python (standard library only, RFC 8032 section 6 reference arithmetic) and checks that implementation against the RFC 8032 section 7.1 test vect… | Repository | Internally tested | Implemented and internally tested | no |
| CR-064 | The AgentCounselor mobile verifier runs the shared verification core over a verify-only SubtleCrypto provider built from established libraries (@noble/hashes 2.4.0 for SHA-256/384/512, @noble/curves 2.4.0 for Ed25519 … | Repository | Internally tested | Implemented and internally tested | no |
| CR-065 | The checked-in recovered event-key history for the public demo (deploy/demo-recovered-event-keys.json, generated 2026-12-25) contains two self-consistent entries - the retired 2026-11-30 system-chain key and the activ… | Repository | Internally tested | Implemented and internally tested | no |
| CR-066 | An internal evaluation of the six Verdict Tests was performed by the Santa Barbara Legal Clinic, using its own tooling and Muse, against the live demonstration (deployment 658c9ce5, version 22.0.1) on 2026-12-26, and … | Repository / live demo | Internally tested | Implemented and internally tested | yes |
| CR-067 | Governed Execution's authorization protocol — proposal, typed authorization, execution, chain append — is specified in TLA+ (spec/tla/GovernedExecution.tla), and the recorded TLC run checks five invariants over the st… | Repository | Internally tested | Implemented and internally tested | no |
| CR-068 | The advisor-science service's three predictive functions (recurrence, remediation outcome, forecast error) were built and evaluated under the admission rule in docs/architecture/ADVISOR_DESIGN.md §4.3, with a recorded… | Repository | Internally tested | Implemented and internally tested | no |
| CR-069 | An independent second implementation of the key-service signing boundary exists in Python over PyKCS11 (services/key-service-pkcs11): it signs Ed25519 through the PKCS#11 interface against a SoftHSMv2 token, fails clo… | Repository | Implemented | Implemented | no |
| CR-070 | The platform emits OpenTelemetry traces across the Node platform and the Python science service with explicit W3C trace-context propagation: a captured trace contains the Node science-call span and the Python server s… | Repository | Internally tested | Implemented and internally tested | no |
| CR-071 | Nine institutional role bundles — executive sponsor through external evaluator — shape each user's home surface, with permissions enforced on the server for every role, and external evaluators scoped to assigned matters. | Repository | Proposed | Proposed | no |
| CR-072 | Lineage Packet object (RFC-074) — one sealed, hash-chained packet per significant output, citing its formation records; chain walk verifies linkage. | Repository | Implemented | Implemented | — |
| CR-073 | When a gate decision is authorized and recorded, the platform issues exactly one Decision Receipt (aletheia.decision-receipt/v1): an append-only, Ed25519-signed record binding the decision to its authorizing evaluatio… | Repository | Implemented | Implemented | no |
| CR-074 | The governed-learning enforcement inventory maps each of the seven §14 protected objects — authorization rules, evidence requirements, institutional policies, release conditions, verification requirements, historical … | Repository | Proposed | Proposed | no |
| CR-075 | An end-to-end demonstration in the repository runs a recorded Aletheia AI advisor output through the production release gate twice — once as produced, and once with a single change (the draft it proposes has gained a … | Repository | Internally tested | Internally tested | no |
| CR-082 | An evaluator or admin can produce, in one action, a complete and self-contained evidence pack from live system state (GET /api/evidence-pack): a register extract, the verification artefacts for every claim at Implemen… | Console / API | Implemented | Implemented and internally tested | yes |
| CR-080 | The Aletheia Runtime SDK provides a TypeScript runtime client and a Python verification client over the Institutional Intelligence API surface: scoped-credential auth, idempotency keys, cursor pagination, structured e… | Repository | Internally tested | Implemented and internally tested | no |

Full claim text, evidence locations, and known limitations for every entry are in `evidence/claims_register.json`. The Phase Zero view of this register is `docs/excellence/CLAIM_REGISTER.json` (generated).
