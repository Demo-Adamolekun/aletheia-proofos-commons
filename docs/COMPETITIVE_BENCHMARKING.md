# Competitive Benchmarking — Aletheia ProofOS Commons v22

**Checked: 29 November 2026. Status of Aletheia at the time of writing: weighted audit score 8.39, Classification C — development-only / pilot with synthetic data only, not production-ready. GitHub CI fully green twice (runs #31 and #37, both 10/10, Trivy gate passed). Client coverage 86.9% branch measured locally only (1,191/1,371), not yet verified in CI. Release v22.0.0 is live on tag `617aaa94`. Landing site live at https://demo-adamolekun.github.io/aletheia-proofos-commons/. License: MPL-2.0.**

## What this document is

Aletheia ProofOS Commons is independent verification infrastructure: deterministic authorization (the Proof Spine) for consequential institutional actions, with independently verifiable proof records — ReleaseGateEvaluation, VerificationManifest, ExportReceipt, ReplayResult, MatterLedgerRecord — plus JavaScript and Python verifiers, Ed25519/CMS signatures, and Postgres storage. Its governing principle is: the brain (AI recommendation) may improve; the Proof Spine must authorize.

This document compares v22 against 25 strategically relevant open-source projects, checked live on 29 November 2026, so that decisions about what to copy, adapt, or reject are grounded in what those projects actually do today — not in reputation or memory.

## How it was checked

- **GitHub REST API, 29 November 2026:** stars, forks, open-issue counts, primary language, license, creation date, last push date, and latest release for every repo below. Those numbers are a snapshot on that date, nothing more.
- **Raw README reads, 29 November 2026:** each repo's README was fetched and its headings, size, and contents noted (quickstart, governance, adopters, demo, contributing material).
- **Web search, 29 November 2026:** adoption, governance, funding, and acquisition claims were checked against current reporting and the projects' own announcements. Where a claim comes from a third-party report rather than the project's own pages, this document says so.
- **What was not checked:** contributor counts per repo, live CI run history per repo, download counts, and private adoption figures were not pulled. Security-audit claims are reported only where a primary source (for example a CNCF graduation announcement) states them. Anything not verified live is marked as such.

## How to read the numbers

Stars measure attention, not quality and not use. The clearest proof in this set is AI Verify: a government-founded project with a 100-plus-member foundation behind it whose toolkit repo shows only 112 stars (see §C). Conversely, Langfuse shows 37,963 stars on a repository that also sells a hosted cloud — attention and commercial success are not the same as verification strength. Every star/fork count below is quoted with its check date and is never used here as a substitute for adoption evidence. Open-issue counts are quoted too, because a large open-issue count on a healthy project usually means heavy use, not neglect — Argo CD's 4,531 open issues sit next to a release four days old.

## Snapshot — all 25 repos, checked 29 November 2026

| Repo | Stars | Forks | Open issues | Language | License (API) | Last push | Latest release |
|---|---|---|---|---|---|---|---|
| sigstore/sigstore | 539 | 164 | 11 | Go | Apache-2.0 | 2026-11-23 | v1.11.4 (2026-11-22) |
| in-toto/in-toto | 1,058 | 179 | 71 | Python | not stated by API | 2026-08-27 | not checked |
| theupdateframework/python-tuf | 1,733 | 322 | 77 | Python | Apache-2.0 | 2026-11-24 | not checked |
| slsa-framework/slsa | 1,973 | 303 | 169 | HTML (spec) | not stated by API | 2026-11-23 | not checked |
| ossf/scorecard | 5,880 | 796 | 373 | Go | Apache-2.0 | 2026-11-27 | v5.7.0 (2026-11-19) |
| guacsec/guac | 1,584 | 229 | 75 | Go | Apache-2.0 | 2026-11-24 | not checked |
| sigstore/rekor | 1,239 | 237 | 69 | Go | Apache-2.0 | 2026-11-27 | v1.6.5 (2026-11-22) |
| open-policy-agent/opa | 12,541 | 1,849 | 288 | Go | Apache-2.0 | 2026-11-28 | v1.23.0 (2026-11-26) |
| cedar-policy/cedar | 1,909 | 200 | 184 | Rust | Apache-2.0 | 2026-11-27 | symcc v0.9.1 (2026-11-25) * |
| kyverno/kyverno | 8,389 | 1,769 | 783 | Go | Apache-2.0 | 2026-11-29 | v1.20.0 (2026-11-12) |
| openfga/openfga | 6,206 | 587 | 260 | Go | Apache-2.0 | 2026-11-25 | v1.23.0 (2026-11-20) |
| apache/casbin | 20,516 | 1,775 | 39 | Go | Apache-2.0 | 2026-11-25 | not checked |
| aiverify-foundation/aiverify | 112 | 31 | 6 | TypeScript | Apache-2.0 | 2026-11-03 | v2.2.2 (2026-11-03) |
| Giskard-AI/giskard-oss | 5,974 | 583 | 110 | Python | Apache-2.0 | 2026-11-26 | giskard-scan/v1.0.2 (2026-11-16) |
| promptfoo/promptfoo | 27,800 | 2,881 | 1,107 | TypeScript | MIT | 2026-11-29 | see note † |
| UKGovernmentBEIS/inspect_ai | 3,364 | 977 | 546 | Python | MIT | 2026-11-28 | 0.3.292 (2026-11-23) |
| confident-ai/deepeval | 19,728 | 2,288 | 951 | Python | Apache-2.0 | 2026-11-27 | python-v4.2.4 (2026-09-22) |
| NVIDIA/garak | 10,228 | 1,538 | 643 | Python | Apache-2.0 | 2026-10-16 | v0.17.1 (2026-10-16) |
| langfuse/langfuse | 37,963 | 4,340 | 1,255 | TypeScript | not stated by API | 2026-11-29 | v4.88.0 (2026-11-26) |
| kubernetes/kubernetes | 129,344 | 45,015 | 3,251 | Go | Apache-2.0 | 2026-11-27 | v1.37.3 (2026-11-25) |
| open-telemetry/opentelemetry-collector | 7,818 | 2,381 | 715 | Go | Apache-2.0 | 2026-11-26 | not checked |
| opentofu/opentofu | 31,032 | 1,450 | 393 | Go | MPL-2.0 | 2026-11-27 | v1.13.10 (2026-11-23) |
| apache/kafka | 34,386 | 15,966 | 732 | Java | Apache-2.0 | 2026-11-28 | none on GitHub ‡ |
| hyperledger/fabric | 16,784 | 9,090 | 221 | Go | Apache-2.0 | 2026-11-27 | not checked |
| argoproj/argo-cd | 24,714 | 8,127 | 4,531 | Go | Apache-2.0 | 2026-11-29 | v3.6.3 (2026-11-24) |

\* Cedar's latest-release endpoint returns a `cedar-policy-symcc` tag, not the main engine release; the engine's own release line was not separately verified.
† Promptfoo's latest-release endpoint returns a `code-scan-action` tag (2026-11-18); the CLI release line (reported by third parties as v0.121.x in July 2026) was not separately verified live.
‡ Kafka publishes releases through Apache distribution channels, not GitHub releases; the API returns 404 for latest release. That is normal for the project, not a gap.
For reference, Aletheia's own public repo (`Demo-Adamolekun/aletheia-proofos-commons`) on the same date: 1 star, 0 forks, 0 open issues, created 28 November 2026, last push 29 November 2026. It is one day old in public. Every comparison in this document should be read with that in mind.

Two renames found live and corrected in the table: `Giskard-AI/giskard` now redirects to `Giskard-AI/giskard-oss`, and `casbin/casbin` now redirects to `apache/casbin` (Casbin graduated to the Apache Software Foundation). Inspect AI lives at `UKGovernmentBEIS/inspect_ai` — the shorter `UKGovernmentBE/inspect_ai` path returns 404.

## Rating key used in the repo sections

Each repo is rated on the six dimensions in the brief — technical excellence, repository presentation, developer experience, institutional adoption, community, sustainability — as **Strong**, **Moderate**, or **Weak**, with a one-line reason. The ratings are judgments from the evidence observed on 29 November 2026, not scores from a formula, and they are not comparable across categories: a "Strong" for a specification repo (SLSA) means something different from a "Strong" for a deployed platform (Kubernetes).

---

# A. Verification and trust infrastructure

These seven projects are Aletheia's closest technical relatives. All of them answer some version of the question Aletheia answers — "how do I know this happened, and who says so?" — but none of them answers it for institutional decisions by named humans.

## A1. Sigstore — `sigstore/sigstore` (shared Go library)

**What it is.** The Sigstore project replaces long-lived signing keys with short-lived certificates bound to an OpenID Connect identity. Cosign signs artifacts, Fulcio issues the certificates, Rekor records signatures in a transparency log. The `sigstore/sigstore` repo itself is the shared Go library; the user-facing tools live in sibling repos (`sigstore/cosign`, `sigstore/rekor`, `sigstore/fulcio`).

**Observed 29 Nov 2026.** 539 stars, 164 forks, 11 open issues; latest release v1.11.4 (22 Nov 2026). The README is 1 KB and 29 lines — it is a library index, not a product page. That is a deliberate shape: the story is told by the project site, the Cosign docs, and the public-good services, not by this repo.

**Assessment.** Technical: Strong — keyless signing, transparency-log design, and a public-good service with a stated 99.5% uptime objective, generally available since October 2022. Presentation: Moderate for this repo (thin by design), Strong for the project as a whole. Developer experience: Strong — signing is designed to disappear into existing flows (npm provenance since 2023, PyPI attestations generally available November 2024, Kubernetes release signing). Institutional adoption: Strong — Sigstore graduated in the OpenSSF in March 2024; the public Rekor log passed 3.6 billion entries by 31 October 2026 (third-party query reported November 2026); npm, PyPI, Maven Central, Homebrew, and Kubernetes all use it. Community: Strong — OpenSSF governance, multi-vendor maintainers. Sustainability: Strong — foundation-hosted public-good services plus vendor adoption; the risk is the one the project names itself, dependence on public services being up (in February 2023 rate limits left some Kubernetes patch-release images unsigned, as reported at the time).

**Strongest practice.** Make verification the default, not a separate step. Sigstore won by meeting package managers where they already publish, so signing happens without the publisher changing behavior. The proof is produced at the moment of the act, by the tool doing the act.

**For Aletheia: ADAPT.** Aletheia's proof records are produced at the moment of approval, which is the same instinct — but verification still requires running Aletheia's own tooling. The adaptable lesson is to publish proof records in formats other tools already verify (SLSA/in-toto attestations, see A4/A2) and to make the Python verifier runnable with no Aletheia installation. **REJECT** the idea of depending on a public transparency service: Aletheia's users (small institutions, legal clinics) need verification that works offline and without a third-party service being up.

## A2. in-toto — `in-toto/in-toto`

**What it is.** A framework for protecting software supply-chain integrity: a layout declares the steps a product must go through, each step produces signed link metadata, and the final product is verified against the layout before it is accepted.

**Observed 29 Nov 2026.** 1,058 stars, 179 forks, 71 open issues; last push 27 August 2026 — the oldest push date in this set by three months, which is worth noting rather than excusing. The README (10 KB) is one of the best-structured in the set: getting started, installation, a worked layout/run/verify example, a demo, specification, governance, and contributing, with CI and OpenSSF Best Practices badges. The layout model is the direct ancestor of SLSA provenance and of Sigstore's attestation formats.

**Assessment.** Technical: Strong — the layout-and-link model is precise, and it is the conceptual core other projects built on. Presentation: Strong. Developer experience: Moderate — the model is powerful but demands the user write a layout up front, which is real work. Institutional adoption: Moderate — widely cited and embedded in other tools, rarely adopted standalone. Community: Moderate — small, expert, and currently quiet (last push August 2026). Sustainability: Moderate — influence outlives activity; the project survives inside its descendants more than as a standalone tool.

**Strongest practice.** A declarative, checkable plan of "what must have happened," verified independently of the system that claims it happened. The layout is separate from the execution, and verification needs only the layout plus the signed links.

**For Aletheia: ADOPT.** This is the closest existing model to the Proof Spine. Aletheia's ReleaseGateEvaluation already plays the role of in-toto's final-product verification. The adoptable practice is to publish the gate's rules as a standalone, human-readable policy document that a reviewer can check without running the app — the equivalent of in-toto's layout — and to keep verification independent of the system under verification, which Aletheia already does with its Python verifier. **ADAPT** the demo: in-toto's worked layout/run/verify example in the README is the pattern Aletheia's reviewer fast path should follow.

## A3. The Update Framework (TUF) — `theupdateframework/python-tuf`

**What it is.** A framework for securing software update systems: roles with separate keys, threshold signatures, and explicit protection against rollback, freeze, and mix-and-match attacks. The Python repo is the reference implementation; the specification lives separately.

**Observed 29 Nov 2026.** 1,733 stars, 322 forks, 77 open issues; last push 24 November 2026. README is compact (6 KB) and points outward to the specification and docs rather than repeating them.

**Assessment.** Technical: Strong — the threat model (rollback, freeze, arbitrary-package substitution) is explicit and the role/threshold design answers it directly. Presentation: Moderate — the repo is a reference implementation, and it reads like one. Developer experience: Moderate — integrating TUF is a design commitment, not a drop-in. Institutional adoption: Strong — TUF underpins PyPI's own update security work (PEPs 458/480) and is a CNCF project; it is infrastructure other infrastructure trusts. Community: Moderate — expert, specification-driven. Sustainability: Strong — CNCF hosting, specification separate from implementation, multiple implementations.

**Strongest practice.** Design from a written threat model, and separate the specification from any one implementation. TUF's durability comes from the spec surviving any single codebase.

**For Aletheia: ADAPT.** Aletheia already has a threat model document and two verifier implementations (JavaScript and Python), which is the same shape. The adaptable practice is to write the evidence-format specification (VerificationManifest, ExportReceipt, ReplayResult) as a standalone spec that a third party could implement from, rather than only as code plus format docs. **REJECT** role/threshold key ceremonies as a near-term feature: Aletheia's users approve as named humans with TOTP step-up; threshold signing is a later, heavier design.

## A4. SLSA — `slsa-framework/slsa`

**What it is.** Supply-chain Levels for Software Artifacts: a graded framework (levels L1–L4) and provenance formats for describing how software was built, so a consumer can judge what to trust. The repo is the specification and website source, not a tool.

**Observed 29 Nov 2026.** 1,973 stars, 303 forks, 169 open issues; last push 23 November 2026. The README (3 KB) is a map, not a manual: what SLSA is, where to learn, what is in the repo, how to get involved, active workstreams, governance.

**Assessment.** Technical: Strong as a framework — levels give buyers a shared vocabulary, and the provenance format is the interop point Sigstore, GitHub Actions, npm, and others emit. Presentation: Strong for its purpose (a spec repo should be a map). Developer experience: Moderate — SLSA tells you what "good" looks like; other tools do the work. Institutional adoption: Strong — SLSA provenance is emitted by GitHub Actions, npm, and major builders; it is the vocabulary of supply-chain procurement. Community: Strong — OpenSSF, multi-vendor, active workstreams. Sustainability: Strong — a framework owned by a foundation, not a vendor.

**Strongest practice.** A graded maturity ladder with a machine-readable artifact at each rung. SLSA lets a buyer say "we require L3 provenance" instead of arguing about tools, and lets a producer show progress rung by rung.

**For Aletheia: ADAPT — do not copy the levels, copy the ladder.** Aletheia's Classification C is a single honest verdict; a graded ladder (for example: signed proof records → independently verified → third-party audited → production) would let a pilot institution see progress and let a funder set a requirement. **ADOPT** SLSA provenance for Aletheia's own releases: emit build provenance for the v22.0.0 successor and verify it in CI. **REJECT** claiming SLSA conformance for Aletheia's institutional decisions — SLSA describes software builds, not human approvals, and conflating the two would mislead reviewers.

## A5. OpenSSF Scorecard — `ossf/scorecard`

**What it is.** Automated security-health metrics for open-source projects: a set of checks (branch protection, dependency pinning, signed releases, fuzzing, CI tests, and more) producing a score, with public data for the ecosystem.

**Observed 29 Nov 2026.** 5,880 stars, 796 forks, 373 open issues; latest release v5.7.0 (19 Nov 2026). The README is 43 KB and 687 lines — the longest in this set — with an overview, usage, a check-by-check reference, scoring, contribution guidance, FAQ, a "Prominent Scorecard Users" section, and pointers to public data.

**Assessment.** Technical: Strong — checks are concrete, automated, and the public dataset lets anyone re-run the analysis. Presentation: Strong — the README is a reference manual that still opens with a plain overview. Developer experience: Strong — one command scores a repo; results are public. Institutional adoption: Strong — used by the OpenSSF itself and prominently by large consumers of open source; the "prominent users" section names them. Community: Strong. Sustainability: Strong — OpenSSF/LF backing, and the checks encode what the ecosystem already agreed matters.

**Strongest practice.** Publish the measurement, the method, and the data together — and let anyone re-run it. Scorecard's credibility comes from the checks being public and the scores being reproducible, not from the score itself.

**For Aletheia: ADOPT the method, not the score.** Aletheia's 8.39 weighted score is a self-assessment; it gains credibility only if the method and the evidence behind it are public and re-runnable. The concrete adoptable practices: (1) run Scorecard on Aletheia's own repo and publish the result honestly, including the weak checks; (2) keep `BUILD_VALIDATION.json` current and machine-readable so a reviewer can re-run the validation commands; (3) never present the 8.39 as an external benchmark — it is an internal audit score, and this document says so plainly.

## A6. GUAC — `guacsec/guac`

**What it is.** Graph for Understanding Artifact Composition: aggregates software security metadata (SBOMs, attestations, vulnerabilities, build records) into a queryable graph so a consumer can ask "what is in this, where did it come from, and what is known about it?"

**Observed 29 Nov 2026.** 1,584 stars, 229 forks, 75 open issues; last push 24 November 2026. README (7 KB) leads with a Quickstart and "Try in a Dev Container," then docs, architecture, supported input documents, GraphQL backends, and governance.

**Assessment.** Technical: Strong — the graph model is the right answer to "many attestations, one question," and it ingests existing formats instead of inventing new ones. Presentation: Strong — quickstart first, architecture second. Developer experience: Strong — dev-container trial removes setup friction. Institutional adoption: Moderate — OpenSSF project, real but narrower adoption than Sigstore or Scorecard; it serves analysts more than end users. Community: Moderate — focused, foundation-hosted. Sustainability: Moderate-to-Strong — OpenSSF backing, but the project's value depends on the formats it ingests staying standard.

**Strongest practice.** Ingest what already exists; answer questions across it. GUAC does not ask producers to change format — it meets SBOMs and attestations where they are and makes them jointly queryable.

**For Aletheia: ADAPT.** Aletheia's five proof-record types are its own formats; the GUAC lesson is to make them jointly queryable and exportable in formats others already read. Concretely: an export that bundles a MatterLedgerRecord with its ReleaseGateEvaluation, VerificationManifest, and ExportReceipt as one verifiable package, plus a one-command "verify this package" path. **REJECT** building a graph database or query service — that is scope Aletheia does not need at pilot scale.

## A7. Rekor — `sigstore/rekor`

**What it is.** The transparency log at the heart of Sigstore: an append-only, publicly auditable record of signatures, so anyone can check that a signature was publicly recorded and detect a signature that was not.

**Observed 29 Nov 2026.** 1,239 stars, 237 forks, 69 open issues; latest release v1.6.5 (22 Nov 2026). README (6 KB) states the current state of Rekor v1 plainly, documents the public instance, installation, usage, verifying releases, extensibility, and API. Notably honest about v1's status while v2 (tile-based, generally available October 2025) rolls out — and third-party reporting in November 2026 notes the public instance kept v1 as default in June 2026, a rollout pause the project communicated rather than hid.

**Assessment.** Technical: Strong — append-only transparency with inclusion proofs is the right primitive for "prove this was recorded." Presentation: Strong — state, limits, and usage are all on the first page. Developer experience: Strong — a public instance anyone can verify against, plus self-hosting. Institutional adoption: Strong — the log behind npm, PyPI, and Kubernetes signing; 3.6 billion v1 entries by 31 October 2026 (third-party query). Community: Strong — Sigstore/OpenSSF. Sustainability: Strong, with the honest caveat that running a public log is expensive — which is exactly why v2 moved to a cheaper tile-backed design.

**Strongest practice.** An append-only public record with independent inclusion checks, plus honest communication when a migration pauses. Rekor's credibility rests on anyone being able to check inclusion without trusting the log operator.

**For Aletheia: ADAPT, with a scale correction.** Aletheia's MatterLedgerRecord is a ledger, not a transparency log: it records decisions inside one institution, and its verification is offline and independent. The adaptable practice is inclusion-style checking — a verifier that can confirm a given proof record belongs to a given ledger state without trusting the server that serves it. **REJECT** a public log for institutional decisions: client matters are confidential, and a public transparency log is the wrong primitive for them. Aletheia should say that plainly wherever Rekor is mentioned, so nobody mistakes the analogy for an architecture.

---

# B. Governance and policy engines

These projects decide "is this allowed?" Aletheia decides a narrower, adjacent question — "was this consequential action authorized by the right humans, and can we prove it later?" The policy engines are the most likely source of both useful patterns and dangerous scope creep.

## B1. Open Policy Agent (OPA) — `open-policy-agent/opa`

**What it is.** A general-purpose policy engine: policy written in Rego (a declarative language), evaluated against input data, returning allow/deny. Embeddable as a library, runnable as a service, and the engine behind Kubernetes admission control via Gatekeeper.

**Observed 29 Nov 2026.** 12,541 stars, 1,849 forks, 288 open issues; latest release v1.23.0 (26 Nov 2026). README (8 KB) opens with "Get started with OPA," then support, what others do with it, integration, contribution, how it works, presentations, security. It links an adopters page and a roadmap.

**Assessment.** Technical: Strong — a decade of hardening, a well-specified language, and a clean separation of policy from code. Presentation: Strong. Developer experience: Moderate — Rego has a real learning curve (its Datalog-style semantics are unfamiliar to most developers), and there is no built-in management UI; policy authoring, distribution, and decision-log analysis need extra tooling. Institutional adoption: Strong — CNCF graduated February 2021; the graduation announcement names production use at Goldman Sachs, Netflix, Pinterest, and T-Mobile, and a 2021 survey of 300-plus users found about a third already in production. Community: Strong — large, with editor plugins, Gatekeeper, Conftest, and Regal around it. Sustainability: Mixed, and this matters — third-party reporting in November 2026 notes Styra's commercial products were wound down in 2025 and core maintainers are now funded by Apple; there is no commercial vendor or paid support channel at present. The open-source project is healthy; the commercial ecosystem around it is in transition. That is stated here because it is the honest picture, not because it diminishes the project.

**Strongest practice.** Decoupling policy from code, with a language small enough to be analyzed and a decision log for every evaluation. OPA's durability comes from the policy being data that can be tested, versioned, and reviewed like code.

**For Aletheia: ADAPT the decoupling, REJECT the language.** Aletheia's authorization rules should stay declarative, versioned, and testable — that is directly adoptable, and the Proof Spine already moves in that direction. But Aletheia should not adopt Rego or invent its own policy language: its users are clinic staff and small-institution reviewers, not platform engineers, and a new language would raise the adoption bar for exactly the people Aletheia serves. Policy here should be readable by a non-engineer. Also adopt OPA's decision-log discipline: every Proof Spine decision already produces a record; make sure the record explains itself (which policy, which approver, which evidence) the way OPA's decision logs do.

## B2. Cedar — `cedar-policy/cedar`

**What it is.** A policy language and evaluation engine from AWS, built from the start to be formally verified: permit/forbid over principal, action, and resource, with schemas, default deny, and forbid-overrides-permit. It powers Amazon Verified Permissions and, since 2026, Policy in Amazon Bedrock AgentCore, which checks every agent tool call against Cedar policies before execution.

**Observed 29 Nov 2026.** 1,909 stars, 200 forks, 184 open issues; last push 27 November 2026. README (7 KB) leads with the three design claims — expressive, performant, analyzable — then usage, crates, quick start, documentation, building, what's new, backward-compatibility notes, security, contributing. The language specification is formally verified with the Lean theorem prover, and the Rust engine is tested against that spec (per AWS and third-party reporting).

**Assessment.** Technical: Strong — the only policy language in this set designed for formal verification from day one, with a schema that rejects invalid policies. Presentation: Strong. Developer experience: Strong for Rust/TypeScript teams (WASM bindings, TypeScript types); Moderate for anyone else. Institutional adoption: Moderate and rising — CNCF Sandbox since 8 October 2025; AWS names Cloudflare, MongoDB, StrongDM, and Cloudinary as adopters (per third-party reporting); the AgentCore adoption is the strategically important one, because it puts a deterministic policy check in front of AI agent actions — the same boundary Aletheia polices. Community: Moderate — young, AWS-centered, growing. Sustainability: Strong — AWS backing plus CNCF sandbox status; the risk is single-vendor gravity, which the CNCF move is meant to counter.

**Strongest practice.** Design the policy language so its decisions can be proved correct, not just tested — and put the deterministic check outside the AI's reasoning loop. AgentCore Policy intercepts every agent-to-tool request at the gateway and evaluates Cedar before execution. That is the closest any competitor comes to Aletheia's governing principle.

**For Aletheia: ADAPT the boundary, REJECT the language (for now).** The AgentCore pattern — deterministic authorization outside the agent loop — validates Aletheia's core idea from the opposite direction, and Aletheia should cite it as such. The concrete adaptation: document Aletheia's Proof Spine as an authorization boundary with the same "checked before execution, outside the recommender" framing, and evaluate whether Cedar's `determiningPolicies` (the list of policies that produced a decision) is a model for Aletheia's proof records, which should likewise name the deciding rules. Do not adopt Cedar as Aletheia's policy language yet: it would tie a small-institution tool to an AWS-centered ecosystem and a language its users do not know. Revisit if a pilot institution already runs Verified Permissions.

## B3. Kyverno — `kyverno/kyverno`

**What it is.** Kubernetes-native policy as code: validate, mutate, generate, and audit cluster resources using policies written in YAML — no new language required. Its pitch is the opposite of OPA's: meet Kubernetes operators where they already are.

**Observed 29 Nov 2026.** 8,389 stars, 1,769 forks, 783 open issues; latest release v1.20.0 (12 Nov 2026). README (8 KB) is the most marketing-shaped in the governance set: table of contents, about, non-goals, documentation, demos and tutorials, popular use cases (security and compliance, operational excellence, cost optimization, developer guardrails), a policy library, getting help, contributing.

**Assessment.** Technical: Strong for its niche — admission control, mutation, and generation in one tool, with a large policy library. Presentation: Strong — use cases first, mechanics second. Developer experience: Strong — YAML policies, a browsable policy library, demos. Institutional adoption: Strong in Kubernetes shops; CNCF incubating. Community: Strong. Sustainability: Strong — CNCF, multi-vendor.

**Strongest practice.** "No new language required" plus a library of ready-made policies. Kyverno's adoption advantage over OPA is not power but familiarity: an operator can copy a policy from the library and have a guardrail in minutes.

**For Aletheia: ADAPT.** Aletheia should ship a library of ready-made authorization templates for its target institutions (document release, decision approval, retention/legal hold, access change) the way Kyverno ships a policy library — copy, adjust names, run. That single addition would do more for pilot adoption than any new feature. Also adopt the "non-goals" section: Kyverno states what it will not do, and Aletheia should do the same in its README (it does not do identity, it does not do case management, it does not grade AI output).

## B4. OpenFGA — `openfga/openfga`

**What it is.** A fine-grained authorization engine modeled on Google's Zanzibar paper: relationship tuples ("Alice can edit Project X") stored and checked over gRPC/HTTP, with a readable DSL and JSON model. Built at Auth0/Okta, donated to the CNCF.

**Observed 29 Nov 2026.** 6,206 stars, 587 forks, 260 open issues; latest release v1.23.0 (20 Nov 2026). README (10 KB) is the best installation story in the governance set: quickstart, installation by Docker, Docker Compose, Homebrew, precompiled binaries, build from source, verify installation, playground, next steps, limitations. It states its limitations on the front page.

**Assessment.** Technical: Strong — faithful Zanzibar model (tuples, computed usersets, ListObjects/ListUsers), Postgres/MySQL/SQLite backends. Presentation: Strong. Developer experience: Strong — the playground and the one-command Docker start give a first success in minutes. Institutional adoption: Strong — CNCF Incubating since 28 October 2025; third-party reviews record 46 organizations listed as production adopters and name Canonical, Grafana, Docker, and SigNoz among them; Okta sells the hosted Auth0 FGA service on the same engine. Community: Strong — maintainers from Okta and Grafana Labs, public RFC process. Sustainability: Strong — foundation governance plus a commercial hosted path that does not gate the open-source engine.

**Strongest practice.** Time-to-first-success measured in minutes, with a playground that teaches the model before asking for installation — and limitations stated up front, which builds the trust that makes adoption stick.

**For Aletheia: ADOPT.** This is the single most imitable practice in the whole set. Aletheia's current path (PostgreSQL 16, three roles, migrations, seed, then verify) is a full afternoon for a new reviewer; OpenFGA's is minutes. The concrete target: a one-command demo (container compose plus seeded synthetic data) and a hosted or local playground where a reviewer can approve a synthetic matter and verify the proof record without installing anything. Also adopt the front-page limitations section — Aletheia already documents limits, but they should be visible from the README, not three clicks deep.

## B5. Casbin — `apache/casbin`

**What it is.** An authorization library supporting ACL, RBAC, and ABAC from a single model file: request definition, policy definition, policy effect, and matchers, with implementations in many languages.

**Observed 29 Nov 2026.** 20,516 stars, 1,775 forks, only 39 open issues; last push 25 November 2026. The repo moved to `apache/casbin` (the old `casbin/casbin` path redirects), and Casbin is now an Apache Software Foundation project. README (18 KB) is a model reference with an online editor link, multi-language support, and examples.

**Assessment.** Technical: Strong as a library — the model-file idea (PERM metamodel) lets one engine express many access-control models, and the multi-language ports are unusually broad. Presentation: Moderate — a reference document, not a guided tour. Developer experience: Strong for developers embedding authorization in an application; Weak for non-developers (there is no service, no UI, no playground). Institutional adoption: Strong in the embedded-library sense — widely used, rarely the headline. Community: Strong — large, multi-language. Sustainability: Strong — Apache governance is the most durable stewardship in this set; graduation to Apache is itself the evidence.

**Strongest practice.** A small, explicit model (request, policy, effect, matcher) that can express many authorization schemes, plus stewardship by a neutral foundation. The model file is the contract; everything else is implementation.

**For Aletheia: ADAPT the explicitness, REJECT the library shape.** Aletheia is a system, not a library, and should stay one. The adoptable practice is to write Aletheia's authorization model down as a short, explicit contract (who can approve what, under which conditions, with which step-up) in the same way Casbin writes a model file — a page a reviewer can read in full. The Apache-graduation story is also a useful long-term reference: neutral-foundation stewardship is the end state Aletheia's governance should aim at, even though it is years away.

---

# C. AI evaluation and accountability

These projects test AI systems. Aletheia does not test AI output — it authorizes consequential actions that AI may have recommended, and preserves proof. The distinction matters, and this category is where it is most often blurred in pitch decks. What these projects offer Aletheia is lessons about testing discipline, accreditation, and commercial packaging — not competition for the same job.

## C1. AI Verify — `aiverify-foundation/aiverify`

**What it is.** A governance testing framework and toolkit from Singapore: launched by the Infocomm Media Development Authority (IMDA) and the Personal Data Protection Commission in May 2022, transferred to the AI Verify Foundation in June 2023. The framework defines 11 AI ethics principles; the toolkit runs technical tests (fairness, explainability, robustness) plus structured process checks, with published crosswalks to the NIST AI Risk Management Framework, ISO/IEC 42001, and the EU AI Act. In October 2026 the Foundation and IMDA added an Agentic Testing Starter Kit and the AI Tester Accreditation Programme (AI TAP), accrediting a first cohort of five firms (AIDX Tech, Knovel Engineering, PwC Singapore, Resaro, Vulcan).

**Observed 29 Nov 2026.** 112 stars, 31 forks, 6 open issues; latest release v2.2.2 (3 Nov 2026). README (5 KB) announces AI Verify 2.0 and links user and developer guides, contributing guidelines, and the issue tracker. The repo numbers are tiny — and the institution behind it is not: third-party reporting cites the Foundation's 2024 annual report at over 100 corporate members across 20 countries, with founding members including Google, Microsoft, IBM, Salesforce, IMDA, and the Monetary Authority of Singapore.

**Assessment.** Technical: Moderate — the toolkit is a competent test harness; its value is the framework, not the code. Presentation: Moderate. Developer experience: Moderate. Institutional adoption: Strong — procurement-driven: third-party reporting describes AI Verify alignment as expected evidence in ASEAN enterprise and regulated-sector vendor reviews. Community: Moderate — the community is the Foundation's membership, not GitHub. Sustainability: Strong — government founding, foundation stewardship, and an accreditation program that creates a paid ecosystem of testers.

**Strongest practice.** An accreditation program that turns a framework into an industry: accredited third-party testers, a starter kit, and procurement buyers who ask for the evidence. AI Verify's moat is not its toolkit; it is that buyers ask for its output.

**For Aletheia: ADAPT — this is the most relevant adoption model in the whole document.** Aletheia cannot accredit anyone yet, but it can copy the sequence: (1) a published, readable framework for what a verifiable authorization process is; (2) a starter kit for a small institution to produce the evidence; (3) a pilot in which a named institution's evidence is reviewed by someone other than the builder. The long-term opening — an accreditation-style review for small institutions' authorization practices — is named in the opportunities section. Also note the headline lesson: 112 stars and real institutional traction coexist. Distribution through institutions, not GitHub, is the channel that matches Aletheia's users.

## C2. Giskard — `Giskard-AI/giskard-oss`

**What it is.** An open-source evaluation and testing library for LLM agents: Giskard Checks (assertions through LLM-as-judge) and Giskard Scan (vulnerability scanning for prompt injection, jailbreaks, harmful content, plus RAG quality evaluation). Version 3, shipped August 2026, is a rewrite for multi-turn agent testing; v2 remains installable but is no longer actively maintained. The company also sells a commercial AI red-teaming and security platform.

**Observed 29 Nov 2026.** 5,974 stars, 583 forks, 110 open issues; last push 26 November 2026; latest release giskard-scan/v1.0.2 (16 Nov 2026). The repo was renamed from `Giskard-AI/giskard` to `Giskard-AI/giskard-oss` (the old path redirects) — a naming split between the open library and the commercial product. README (11 KB) leads with install, then Checks concepts and quickstart, then Scan quickstart, with legacy v2 docs linked.

**Assessment.** Technical: Strong — a modern agent-testing design, pytest-shaped scenario tests. Presentation: Strong. Developer experience: Strong — pip install, quickstart, Discord. Institutional adoption: Moderate — respected in the LLM-eval community; adoption evidence is mostly the repo itself and third-party comparisons, not named production deployments verified here. Community: Moderate — active, company-led. Sustainability: Moderate — a company-backed open core next to a commercial platform; the v3 rewrite and the repo rename both signal a commercial repositioning, which is legitimate but means the open library's roadmap follows the company's strategy.

**Strongest practice.** Scan first, test second: an automated scan that finds obvious problems before the user writes any tests gives a first success in minutes and teaches the vocabulary the test library then uses.

**For Aletheia: ADAPT the scan-first shape.** Aletheia's equivalent is a read-only "authorization health check" for a pilot institution: given a matter's records, report missing step-ups, unsigned records, or unverifiable exports before asking the institution to change any process. That is a first-success tool a reviewer can run without commitment. **REJECT** the rename/repositioning lesson in reverse: Aletheia should not split its identity between an open core and a commercial product until the open core has real users.

## C3. Promptfoo — `promptfoo/promptfoo`

**What it is.** A CLI for LLM evaluation and red teaming: YAML-configured tests for prompts, agents, and RAG pipelines, plus an automated red-team plugin catalog (prompt injection, jailbreak variants, PII leakage, mapped to OWASP LLM categories), run locally and gated in CI. Acquired by OpenAI, announced 9 March 2026 (reported price approximately $86 million), with a published commitment that the project remains open source under MIT and model-agnostic; OpenAI stated it was used by more than 25% of Fortune 500 companies.

**Observed 29 Nov 2026.** 27,800 stars, 2,881 forks, 1,107 open issues; last push 29 November 2026 — the repo is demonstrably still shipping after the acquisition. README (4 KB) is short and pointed: quick start, what you can do, why, learn more, contributing.

**Assessment.** Technical: Strong — declarative config, local execution, CI gating, a deep red-team catalog. Presentation: Strong. Developer experience: Strong — the best in this category: one command, local, no account. Institutional adoption: Strong by the acquirer's own statement (25%+ of the Fortune 500); that figure is OpenAI's claim, reported here as such. Community: Strong, with a new question mark: post-acquisition analyses raise a neutrality problem for teams evaluating non-OpenAI models, and describe a migration window for Promptfoo Cloud customers. Sustainability: Strong commercially (an acquirer with deep pockets), Moderate on neutrality — the open-source commitment is published, but the project's center of gravity moved inside a model vendor.

**Strongest practice.** Configuration as the product: a YAML file a team can version, review, and run in CI, with results that gate a release. Promptfoo made evaluation a build step rather than a research project.

**For Aletheia: ADOPT the CI-gate shape.** Aletheia already gates releases with a ReleaseGateEvaluation; the adoptable practice is to make the gate runnable by anyone from a config file in the repo — "run the gate on this release" as a single command with a pass/fail exit code, exactly as a Promptfoo run behaves. Also note the cautionary lesson: acquisition changed the neutrality conversation overnight. Aletheia's independence is a genuine asset for verification infrastructure — a verifier owned by the party being verified is worth less — and it should be protected in governance choices, not just claimed in marketing.

## C4. Inspect AI — `UKGovernmentBEIS/inspect_ai`

**What it is.** The UK AI Security Institute's framework for frontier AI evaluations, developed with Meridian Labs: composable tasks, datasets, solvers, and scorers, sandboxed tool use, and a library of 200-plus pre-built evaluations. It is the common harness of government and independent AI safety institutes.

**Observed 29 Nov 2026.** 3,364 stars, 977 forks, 546 open issues; latest release 0.3.292 (23 Nov 2026) — a release cadence measured in days. README (3 KB, 58 lines) is minimal and points to the documentation site; the docs carry the weight (getting started is `pip install inspect-ai`, plus an optional VS Code extension). Third-party reporting (Meridian Labs, self-reported) describes Inspect as the standard framework at the UK, US, EU, Japanese, and Korean safety institutes and at METR, Apollo, Epoch, and RAND; that list is self-reported and is recorded here as such.

**Assessment.** Technical: Strong — sandboxing, tool use, multi-turn dialog, model-graded evaluation, and log formats designed for later analysis. Presentation: Moderate in the repo, Strong on the docs site. Developer experience: Strong for researchers, Moderate for product teams (it is a framework, not a test runner). Institutional adoption: Strong — a national institute's own tool, used by peer institutes; the stars badly undercount the adoption, as third-party reviewers also note. Community: Strong — 977 forks is the tell: people build on it. Sustainability: Strong — government funding plus a non-profit partner; the risk is 0.x versioning with very frequent releases and fast-moving internals (third-party reviews note regressions from rapid change).

**Strongest practice.** Be the shared harness of an institutional community, with a log format others can build analysis on. Inspect's moat is that safety institutes run the same evaluations and can compare results — the standard is the network.

**For Aletheia: ADAPT.** Aletheia's proof records are its log format. The adaptable practice: treat the evidence formats (ReleaseGateEvaluation, VerificationManifest, ExportReceipt, ReplayResult, MatterLedgerRecord) as a published standard with a conformance suite, so that a second institution's records can be verified by the same tools — the network effect Inspect gets from shared evaluations, applied to shared proof records. **REJECT** Inspect's release cadence as a model: 0.3.x releases every few days suit a research framework; verification infrastructure needs slow, boring, versioned stability.

## C5. DeepEval — `confident-ai/deepeval`

**What it is.** "Pytest for LLMs": a Python framework from Confident AI with a broad metric library (G-Eval, faithfulness, answer relevancy, hallucination, contextual precision/recall, tool correctness) that plugs into pytest and CI, plus a hosted Confident AI platform (free tier; Starter reported at $19.99/user/month).

**Observed 29 Nov 2026.** 19,728 stars, 2,288 forks, 951 open issues; last push 27 November 2026; latest release python-v4.2.4 (22 Sep 2026). README (29 KB, 693 lines) is the longest in this category: metrics and features, integrations, platform and ecosystem, a "Vibe-Coder QuickStart" and a "Human QuickStart," installation, first test case, traceability.

**Assessment.** Technical: Strong — metric breadth is the product, and the pytest shape makes evaluation a unit test. Presentation: Strong — feature-forward, integration-forward. Developer experience: Strong — the dual quickstart (one for AI coding assistants, one for humans) is a 2026 tell worth copying. Institutional adoption: Moderate-to-Strong — third-party reporting describes DeepEval as the most widely used open-source eval framework with heavy PyPI download volume; those figures were not independently verified here. Community: Strong. Sustainability: Strong — independent company, self-serve pricing, open-source framework feeding a hosted platform.

**Strongest practice.** Meet developers inside the test runner they already use, and price the hosted layer low enough that a team starts without a procurement process.

**For Aletheia: ADAPT both halves.** (1) Meet reviewers inside tools they already use: Aletheia's verifiers should be runnable from a test runner and from CI, not only from a bespoke CLI. (2) The dual quickstart — a page for a human reviewer and a machine-readable page for an AI assistant helping them — is a small, cheap, current practice worth copying directly. Aletheia's planned services (baseline checks, audits, adoption support) should likewise have a published, self-serve entry price rather than "contact us."

## C6. Garak — `NVIDIA/garak`

**What it is.** An LLM vulnerability scanner from NVIDIA: a large probe library for jailbreaks, prompt injection, data leakage, hallucination, and toxicity, run against a target model, with structured reports. Born in the AI Village / DEF CON community.

**Observed 29 Nov 2026.** 10,228 stars, 1,538 forks, 643 open issues; latest release v0.17.1 (16 Oct 2026); last push 25 November 2026. README (19 KB) leads with the user guide, Discord, project home, and DEF CON materials, then LLM support, install (standard, development, from source), getting started, examples.

**Assessment.** Technical: Strong — the probe library is the asset; breadth of known attacks, kept current. Presentation: Strong. Developer experience: Strong — `pip install`, one command to scan. Institutional adoption: Moderate — widely used in security research and red-team practice; production adoption figures were not verified here. Community: Strong — research-community roots, conference presence, Discord. Sustainability: Strong — NVIDIA backing; the maintenance question for any probe library is currency, and the October 2026 release shows it is still being kept current.

**Strongest practice.** A curated, versioned library of known-bad inputs, so "did you test for X?" has a checkable answer. Garak turns red teaming from artistry into a checklist with provenance.

**For Aletheia: ADAPT.** Aletheia's analogue is a curated library of known-bad authorization cases: missing step-up, swapped revocation list, replayed approval, approval after export, unsigned ledger head. Aletheia already fixed several such defects in v22 (the v2 manifest revocation-list swap, chain-head anchoring, TOTP envelope binding); publishing them as a named adversarial test corpus — "these attacks must fail" — converts private bug-fixes into a public, checkable claim. That corpus, kept current, is the Garak lesson.

## C7. Langfuse — `langfuse/langfuse`

**What it is.** An open-source AI engineering platform: tracing and observability for LLM applications, evaluations, prompt management, and an AI gateway, offered as a hosted cloud (including US, Japan, and HIPAA regions) and self-hostable from the same repo.

**Observed 29 Nov 2026.** 37,963 stars, 4,340 forks, 1,255 open issues — the largest attention footprint in this category; latest release v4.88.0 (26 Nov 2026); last push 29 November 2026. README (56 KB) is a product page: core features, deploy (cloud or self-host), integrations, quickstart, an "agentic installation" path, support. The GitHub API reports no SPDX license for the repo; the project's licensing terms should be read in the repo before relying on them (not verified here).

**Assessment.** Technical: Strong — tracing at scale, broad integrations. Presentation: Strong. Developer experience: Strong — cloud start in minutes, self-host from the same code. Institutional adoption: Strong commercially (a funded company with regional and HIPAA cloud offerings); specific customer figures were not verified here. Community: Strong. Sustainability: Strong — the open-core-plus-cloud model, executed well: the repo is the funnel, the cloud is the business.

**Strongest practice.** One codebase, two doors: hosted cloud for teams that want it now, self-host for teams that need control — with the self-host path genuinely supported, not a crippled edition.

**For Aletheia: ADAPT the two-door shape, REJECT the platform scope.** Aletheia's users split the same way: a clinic that wants a hosted pilot and an institution that must self-host. A hosted demo (synthetic data only) plus a genuinely supported self-host path is the right shape. But Aletheia should not become an observability platform: tracing, prompt management, and gateways are Langfuse's job. Aletheia's job is the authorization record. The narrower scope is the differentiation, and it should be defended.

---

# D. Open infrastructure and adoption

These projects are not competitors. They are the reference points for what mature open infrastructure looks like after a decade: governance, release discipline, adopter evidence, and the cost of getting there. Aletheia should measure its practices against them without pretending to their scale.

## D1. Kubernetes — `kubernetes/kubernetes`

**What it is.** Production-grade container scheduling and management; the default substrate of modern infrastructure, governed by the CNCF with steering-committee elections, special-interest groups, and a published governance structure.

**Observed 29 Nov 2026.** 129,344 stars, 45,015 forks, 3,251 open issues; latest release v1.37.3 (25 Nov 2026). README (4 KB) is deliberately small: start using, start developing, support, community meetings, adopters, governance, roadmap — every section a link outward to the structure that carries it.

**Assessment.** Technical: Strong — a decade of production hardening at planetary scale. Presentation: Strong by delegation — the repo is an index into a large, well-run documentation and community apparatus. Developer experience: Moderate — Kubernetes is famously complex; its DX success is in the ecosystem (distributions, managed services), not the core repo. Institutional adoption: Strong — the default; adoption is no longer a claim that needs evidence. Community: Strong — the largest in this set by an order of magnitude, with formal governance (SIGs, working groups, elected steering). Sustainability: Strong — CNCF stewardship, multi-vendor funding, no single owner.

**Strongest practice.** Governance as a visible structure: named groups, public meetings, an adopters page, a roadmap — all linked from a four-kilobyte README. Kubernetes does not ask to be trusted; it shows the machinery.

**For Aletheia: ADAPT at miniature scale.** Aletheia needs three of those links, honestly sized: a governance page (who decides, how a change is proposed), an adopters/pilots page (empty until there is a real pilot — and labeled as such), and a public roadmap with dates. The lesson is not the scale; it is that the machinery is visible from the front door.

## D2. OpenTelemetry — `open-telemetry/opentelemetry-collector`

**What it is.** The vendor-neutral observability framework: a standard for traces, metrics, and logs, with a Collector that receives, processes, and exports telemetry, and implementations across languages. A CNCF project, second only to Kubernetes in that ecosystem's reach.

**Observed 29 Nov 2026.** 7,818 stars, 2,381 forks, 715 open issues; last push 26 November 2026. README (23 KB) documents community, the supported OTLP version, stability levels per component, compatibility, verifying image signatures, contributing — and names maintainers, approvers, triagers, and emeritus members on the page.

**Assessment.** Technical: Strong — the specification-first approach (data model and protocol before implementations) is why vendors could all adopt it. Presentation: Strong — stability levels are stated per component, so a user knows what is production-grade and what is not. Developer experience: Strong — distributions and vendor backends meet users where they are. Institutional adoption: Strong — the observability standard; vendor adoption is the evidence. Community: Strong — named roles and an emeritus path are visible in the README itself. Sustainability: Strong — CNCF, multi-vendor, specification owned by the community.

**Strongest practice.** Stability levels, stated honestly per component. OpenTelemetry does not claim the whole project is production-ready; it labels each part. That granularity is what lets conservative institutions adopt the stable parts.

**For Aletheia: ADOPT.** Aletheia's Classification C is a whole-project verdict. Adding per-component stability labels (for example: evidence formats — stable for pilot; verifiers — stable for pilot; identity/OIDC — pilot only; container deployment — not yet verified) would let an institution adopt the parts that are ready without overstating the rest. This is cheap, honest, and directly copied from a project whose credibility Aletheia can point to.

## D3. OpenTofu — `opentofu/opentofu`

**What it is.** The community fork of Terraform: declarative infrastructure-as-code in HCL, forked from Terraform 1.5 in August 2023 after HashiCorp relicensed Terraform from MPL-2.0 to the Business Source License, and placed under the Linux Foundation with a multi-vendor Technical Steering Committee. Accepted as a CNCF Sandbox project in April 2025. It shares Aletheia's license: MPL-2.0.

**Observed 29 Nov 2026.** 31,032 stars, 1,450 forks, 393 open issues; latest release v1.13.10 (23 Nov 2026). README (4 KB) is minimal — getting help, key features, nightly builds, security reporting, license — with the website carrying the story. Third-party tracking reported in April 2026 put OpenTofu at roughly 12% adoption among infrastructure-as-code practitioners with 27% of teams evaluating or planning to expand use; one platform (Scalr) reported OpenTofu running roughly 63% of its Terraform-compatible runs by mid-2026. Both figures are third-party and platform-scoped; they are recorded here as reported, not as verified market shares.

**Assessment.** Technical: Strong — near-complete parity with Terraform plus first-shipped features (state encryption, ephemeral values). Presentation: Moderate in the repo, Strong on the site. Developer experience: Strong — migration is a binary swap for most teams. Institutional adoption: Strong and growing — every major managed IaC platform (Spacelift, env0, Scalr, Gruntwork) supports it as a first-class option. Community: Strong — vendor coalition plus independent maintainers. Sustainability: Strong — the fork's whole argument is stewardship: MPL-2.0, a foundation, and a steering committee no single vendor controls, hardened further after IBM closed its HashiCorp acquisition in February 2025 without reverting the BSL.

**Strongest practice.** Neutral governance as the product. OpenTofu's technical parity was table stakes; what it sold was the guarantee that no single owner could relicense the tool out from under its users — proved by keeping the MPL-2.0 license and putting the roadmap in a multi-vendor committee's hands.

**For Aletheia: ADOPT the argument, at pilot scale.** Aletheia is already MPL-2.0 and independently governed by its builder rather than by any party it might verify. That independence is a marketable, provable property — but only if it is written down as a governance commitment (license, decision process, what would happen if the maintainer stopped) rather than asserted. OpenTofu also shows the cost of the opposite: HashiCorp's relicense is the cautionary tale Aletheia's governance page should quietly answer.

## D4. Apache Kafka — `apache/kafka` (Apache project)

**What it is.** A distributed event-streaming platform, an Apache Software Foundation top-level project since 2012, and the default backbone for event-driven systems.

**Observed 29 Nov 2026.** 34,386 stars, 15,966 forks, 732 open issues; last push 28 November 2026. Kafka publishes no GitHub releases (the API returns 404 for latest release) because Apache projects release through Apache distribution infrastructure with votes, signatures, and mirrors — a different, older, and in some ways stricter release discipline than GitHub's. The README (14 KB) is mostly build and test instructions: how to build the JAR, run unit and integration tests, generate coverage, build the release tarball. It is a contributor document, not a product page.

**Assessment.** Technical: Strong — a decade-plus of production use at extreme scale. Presentation: Weak as a product page, Strong as a contributor page — the product story lives on the Apache site, the docs, and the Powered By page. Developer experience: Moderate — running Kafka well is an operational commitment; the ecosystem (managed services) carries most users. Institutional adoption: Strong — Apache's Powered By listings and a decade of production use. Community: Strong — Apache meritocracy, committers and PMC, public mailing lists and votes. Sustainability: Strong — the Apache model is the longest-lived stewardship in this set; no vendor can take Kafka away.

**Strongest practice.** Release discipline as a governance act: releases are voted, signed, and distributed through foundation infrastructure, independent of any company's website or GitHub account.

**For Aletheia: ADAPT the discipline, not the machinery.** Aletheia's releases should be signed and checksummed with a published verification path (Sigstore or Ed25519, consistent with Aletheia's own cryptography), with release notes that state what was verified and what was not. A v22.0.0 follow-up release is the right place to start: the current release carries no attached files and no signatures, which is below the standard Aletheia's own subject matter demands.

## D5. Hyperledger Fabric — `hyperledger/fabric` (Linux Foundation project)

**What it is.** An enterprise-grade permissioned distributed-ledger framework under the Linux Foundation's Hyperledger umbrella (now LF Decentralized Trust): private channels, pluggable consensus, and chaincode, built for consortium deployments where participants need a shared, tamper-evident record without a public chain.

**Observed 29 Nov 2026.** 16,784 stars, 9,090 forks, 221 open issues; last push 27 November 2026. README (4 KB) is a map: overview, releases (with the current LTS release and historic LTS releases named), documentation and getting started, contributing, community, license. The LTS designation on the front page is the tell of an enterprise project.

**Assessment.** Technical: Strong for its niche — permissioned ledgers with real deployments. Presentation: Moderate — a map, like Kubernetes and SLSA. Developer experience: Moderate — Fabric is a platform commitment, not a quickstart. Institutional adoption: Strong historically in enterprise consortia (trade, supply chain, finance pilots and production systems); the center of gravity of enterprise blockchain has shifted in recent years, and current deployment figures were not verified here. Community: Moderate — smaller and more enterprise-weighted than the CNCF projects. Sustainability: Strong — Linux Foundation stewardship, LTS releases, vendor participation.

**Strongest practice.** Long-term-support releases, named on the front page. Enterprise institutions plan around LTS; naming one is a promise about maintenance, and Fabric makes it where a buyer looks first.

**For Aletheia: ADAPT the promise, honestly sized.** Aletheia cannot promise an LTS today. It can do the smaller honest version: state a support window for v22 (for example, security fixes for the v22 line until a named date, or until v23 supersedes it) on the release page. Also note the strategic parallel: Fabric is the closest "shared tamper-evident record for institutions" analogue in this set, and its history is a warning — consortium platforms live or die on named deployments, not on ledger elegance. Aletheia's proof records face the same test.

## D6. Argo CD — `argoproj/argo-cd`

**What it is.** Declarative continuous deployment for Kubernetes: the desired state lives in Git, Argo CD continuously reconciles the cluster to it, and drift is visible and correctable. A CNCF graduated project.

**Observed 29 Nov 2026.** 24,714 stars, 8,127 forks, 4,531 open issues — the highest open-issue count in this set, next to a release four days old (v3.6.3, 24 Nov 2026) and a push the same day as the check. README (7 KB) answers "What is it? Why? Who uses it?" with documentation, community, contribution, and blogs/presentations.

**Assessment.** Technical: Strong — GitOps reconciliation is a clean, auditable model: the declared state is the record. Presentation: Strong — "Who uses Argo CD?" is on the front page with named users. Developer experience: Strong — a visual UI that shows desired versus actual state is the product's signature. Institutional adoption: Strong — CNCF graduated, broadly deployed. Community: Strong — very active, which is what 4,531 open issues on a healthy project looks like. Sustainability: Strong — CNCF, multi-vendor (originated at Intuit).

**Strongest practice.** Make drift visible. Argo CD's core experience is a screen that shows "what should be" next to "what is," with the difference highlighted. Trust comes from the comparison being continuous and visible, not from a report produced once.

**For Aletheia: ADAPT.** Aletheia's ReplayResult is the same idea for decisions: replay the ledger and compare the result to the recorded state. The adaptable practice is to surface that comparison the way Argo CD surfaces drift — a reviewer-facing view that shows "recorded" versus "replayed" side by side, with any difference highlighted, rather than a pass/fail buried in a CLI. That view, on synthetic data, is also the most persuasive demo Aletheia can put on its landing site.

---

# Comparative report

## Strongest practice per project, and why it works

| Project | Strongest practice | Why it works |
|---|---|---|
| Sigstore | Verification as a default inside existing tools | Proof is produced at the moment of the act, with no behavior change |
| in-toto | A declarative layout verified independently of execution | The plan and the claim are separate; anyone can check one against the other |
| TUF | Written threat model; specification separate from implementation | The design survives any single codebase |
| SLSA | A graded ladder with a machine-readable artifact per rung | Buyers can state a requirement; producers can show progress |
| Scorecard | Publish the measurement, the method, and the data together | Anyone can re-run it; credibility comes from reproducibility |
| GUAC | Ingest existing formats; answer questions across them | Producers change nothing; consumers gain the joint view |
| Rekor | Append-only public record with independent inclusion checks | Verification does not require trusting the log operator |
| OPA | Policy decoupled from code, with a decision log | Policy becomes reviewable data; every decision explains itself |
| Cedar | Policy designed for formal verification; checks outside the AI loop | Decisions can be proved, and the AI cannot talk its way past the gate |
| Kyverno | No new language; a library of ready-made policies | Familiarity beats power for adoption |
| OpenFGA | Minutes to first success; playground; limitations up front | Trust and learning happen before installation |
| Casbin | A small explicit model; neutral-foundation stewardship | The model is the contract; the foundation is the guarantee |
| AI Verify | Accreditation that turns a framework into an industry | Buyers ask for the evidence; testers are paid to produce it |
| Giskard | Scan first, test second | A first success in minutes teaches the vocabulary |
| Promptfoo | Evaluation as a CI gate from a config file | Quality becomes a build step, not a research project |
| Inspect AI | A shared harness and log format for an institutional community | The standard is the network of institutions using it |
| DeepEval | Meet developers in their test runner; low self-serve pricing | No new workflow, no procurement process to start |
| Garak | A curated, versioned library of known-bad inputs | "Did you test for X?" gets a checkable answer |
| Langfuse | One codebase, two doors (cloud and self-host) | Teams start where they are; control stays available |
| Kubernetes | Governance machinery visible from the front door | Trust is shown, not claimed |
| OpenTelemetry | Per-component stability levels, stated honestly | Conservative institutions can adopt the ready parts |
| OpenTofu | Neutral governance and license as the product | The guarantee no single owner can relicense the tool |
| Kafka | Releases as a governance act (voted, signed, foundation-distributed) | The release process itself is the trust signal |
| Fabric | LTS releases named on the front page | Institutions can plan around a maintenance promise |
| Argo CD | Drift made visible, continuously | The comparison is the product, not a one-off report |

## Adopt / adapt / reject — summary

**Adopt (do as they do):**
- OpenFGA's minutes-to-first-success: one-command demo, playground, limitations on the front page.
- Scorecard's method: publish measurement, method, and data together; run Scorecard on Aletheia's own repo and publish the result.
- OpenTelemetry's per-component stability labels alongside the whole-project classification.
- in-toto's independent verification shape: gate rules published as a standalone document a reviewer can check without the app.
- Promptfoo's CI-gate shape: the release gate runnable by anyone from a config file, with a pass/fail exit code.
- SLSA provenance for Aletheia's own software releases.

**Adapt (their idea, Aletheia's shape):**
- SLSA's ladder → a graded maturity ladder for authorization practice, not a claim of SLSA conformance.
- AI Verify's sequence → framework, starter kit, reviewed pilot; accreditation only later, if ever.
- Kyverno's policy library → ready-made authorization templates for small institutions; plus a non-goals section.
- Garak's probe library → a named adversarial corpus of authorization attacks that must fail.
- Giskard's scan-first shape → a read-only authorization health check as the first-success tool.
- Argo CD's drift view → a reviewer-facing recorded-versus-replayed comparison.
- Kafka's release discipline → signed, checksummed releases with a published verification path.
- Fabric's LTS promise → a stated support window for the v22 line.
- DeepEval's dual quickstart → one page for a human reviewer, one machine-readable page for an AI assistant.
- Langfuse's two doors → hosted synthetic-data demo plus a genuinely supported self-host path.
- OpenTofu's governance argument → a written independence and license commitment.
- Cedar's boundary framing → document the Proof Spine as a check outside the recommender's loop; study `determiningPolicies` as a model for naming deciding rules in proof records.
- GUAC's ingest lesson → one verifiable export package per matter, jointly checking all five record types.
- Rekor's inclusion checking → verify a record belongs to a ledger state without trusting the serving server. Not a public log.

**Reject (do not do):**
- A new policy language (Rego, Cedar, or a home-grown one) for Aletheia's users.
- A public transparency log for institutional decisions — client matters are confidential.
- Threshold/role key ceremonies as a near-term feature.
- A graph database or query service (GUAC's scope).
- An observability platform (Langfuse's scope) or a general eval platform (DeepEval's/Promptfoo's scope).
- Inspect AI's rapid-release cadence — verification infrastructure should be slow and versioned.
- Chasing stars, or any growth tactic aimed at GitHub attention rather than institutional pilots.
- Claiming SLSA conformance, standard status, or production readiness for Aletheia. None is true today.

## Underserved opportunities

1. **Verifiable authorization for small institutions.** Every project in categories A and B serves software producers or platform teams. None serves a legal clinic, a small nonprofit, a local agency, or a small firm that must approve a consequential action and later prove who approved it, on what evidence, under which policy. That is precisely Aletheia's user. The underserved part is not the cryptography — it is the packaging for institutions with no platform team.
2. **Proof records for human decisions, not software artifacts.** Sigstore, in-toto, SLSA, and Rekor attest to how software was built and signed. No project in this set produces a portable, independently verifiable record of a human institutional decision. Aletheia's five record types occupy genuinely empty space.
3. **Authorization as a boundary for AI recommendations in small organizations.** Cedar via AgentCore Policy puts a deterministic check in front of AI agent tool calls — for AWS customers, at platform scale. Nobody offers the equivalent boundary — AI recommends, a named human authorizes, the authorization is provable — to a small institution running its own modest systems. Aletheia's governing principle is exactly this, stated for exactly those users.
4. **Verification a non-engineer can perform.** Every verifier in category A assumes a developer. A judge, auditor, funder, or board member who receives an ExportReceipt today has no tool they can run. A verifier designed for a non-technical reviewer — one file in, plain-language result out — has no competitor in this set.
5. **An accreditation path for authorization practice.** AI Verify accredits AI testers; nobody accredits or even defines good authorization practice for small institutions handling consequential decisions. A published framework plus a reviewed-pilot program (AI Verify's sequence, at Aletheia's scale) is open ground — with the caveat that Aletheia has no standing to accredit anyone until it has pilots and external reviewers of its own.

## Where Aletheia genuinely differentiates (with evidence)

- **Decision proof, not build proof.** Aletheia's records (ReleaseGateEvaluation, VerificationManifest, ExportReceipt, ReplayResult, MatterLedgerRecord) document human authorization of institutional actions. No repo in this set does that; the verification projects attest to software, the policy engines return decisions without portable proof, and the eval tools score AI output. Evidence: the record types are implemented in v22, exercised by the test suite (573 of 574 tests passing in the recorded validation run), and verifiable by two independent implementations.
- **Two independent verifiers, in two languages.** A JavaScript verifier and a Python verifier both check the evidence formats, so verification does not depend on the system that produced the records. in-toto and TUF share this value; almost nothing else in the set implements verification twice.
- **Deterministic authorization separated from AI recommendation, by design.** The Proof Spine authorizes; the AI may only recommend. Cedar/AgentCore validates the pattern at platform scale; Aletheia applies it to institutional decisions with named human approvers and step-up authentication. Evidence: v22 requires step-up on finalize, ACL, retention/legal-hold, and TOTP changes, and the recorded validation shows the adversarial tests for those paths passing.
- **Published limits.** Aletheia states its classification (C, development-only, synthetic data only), its blockers, and its unverified areas in its own validation record. OpenFGA and Rekor do this well; most projects in category C do not. For verification infrastructure, the honesty is part of the product.
- **Independence.** Aletheia is not owned by any party it might verify, is MPL-2.0, and has no vendor whose models it might be asked to grade. Promptfoo's acquisition shows how quickly that property can become the question; Aletheia starts with it.

These are real differences. They are also, today, differences without an audience: see the next section.

## Where competitors substantially outperform Aletheia — bluntly

- **Adoption: there is none yet.** Aletheia's public repo was created 28 November 2026 and has 1 star, 0 forks, and no external user, pilot, or deployment that can be named. OpenFGA lists dozens of production adopters; OPA graduated on named production use at major companies; Sigstore is inside npm, PyPI, and Kubernetes. AI Verify — the weakest repo in this set by GitHub numbers — has a foundation with over 100 corporate members. Aletheia has a builder, a clinic, and a plan. Every adoption claim beyond that would be fabrication, and this document makes none.
- **Time to first success: hours versus minutes.** OpenFGA offers Docker, Compose, Homebrew, binaries, and a playground. Promptfoo and DeepEval start with one command. Aletheia requires Node.js 22, PostgreSQL 16, creating three database roles, running migrations, seeding, and building before a reviewer sees anything — and the container route (`docker compose up`) has never been run successfully anywhere, as Aletheia's own validation record states. For the non-technical institutions Aletheia targets, this is the single largest gap in the project.
- **Release trust: unsigned.** Kafka releases are voted and signed; Sigstore exists to sign releases; OpenTelemetry documents verifying image signatures in its README. Aletheia v22.0.0 has no attached files, no signatures, and no provenance attestation. A verification project with unsigned releases is making its own weakest argument.
- **Documentation shape.** OPA, OpenTelemetry, Inspect AI, and Cedar have versioned documentation sites with tutorials. Aletheia's documentation is a large set of repo-internal documents of uneven audience — audit reports, lineage histories, and format specs side by side — and some documents cite evidence files that are not in the public repo. A new reviewer cannot tell in five minutes which three documents to read. (A reviewer fast path exists; it is not yet the front door.)
- **Community: zero.** No external contributors, no public discussion venue, no contribution ladder, no named maintainers beyond the builder. Kubernetes names maintainers, approvers, triagers, and emeritus members in a README; Aletheia cannot yet name a second person.
- **CI speed and fragility.** Aletheia's CI has gone fully green twice — a real achievement — but a full run takes about 41 minutes, the mutation job alone runs about 36 minutes, and documentation pushes cancel in-flight runs, so several recent runs ended cancelled rather than verdicted. Competitors in this set run faster, sharded CI with status badges on the front page. Aletheia's exact mutation and coverage counts for its latest green run were not read from the logs; the 55/55 mutation and server-coverage figures on record are from an earlier run. That gap should be closed and stated until it is.
- **Client coverage is local-only.** 86.9% branch coverage on the web client was measured locally; it has not been verified in CI, where the coverage job measures server and core only. DeepEval, Promptfoo, and Langfuse all publish CI-verified quality signals; Aletheia's headline client number is, today, a local measurement.
- **Human gates are pending.** Independent penetration test, human screen-reader audit, and a separate human auth/crypto review are prepared as briefs and have not been performed. Until they are, Classification C is the correct verdict and production use is a no-go — several category-A projects carry completed external security audits (OPA's graduation required two).
- **No hosted anything.** No hosted demo of the application (the landing site is live; the app demo is not), no playground, no cloud. Langfuse, OpenFGA, and AI Verify all give a newcomer something to touch in the first five minutes. Aletheia gives them a README and a build.

## Innovation openings

1. **The non-technical verifier.** A single-file, offline verifier that takes an export package and answers in plain language — who approved this, when, under which policy, and whether the record checks out — designed for a judge, auditor, or funder. Nothing in this set does this. It is Aletheia's most defensible product idea.
2. **Authorization templates as a library.** Kyverno's policy library, translated: named, copyable authorization patterns for recurring small-institution decisions (release a document, approve a payment, grant access, place a legal hold), each with the proof records it produces. A library, not a language.
3. **Recorded-versus-replayed as a public demo.** Argo CD's drift view, translated: a live demo on synthetic data where a visitor approves a matter, then tampers with a copy of the record and watches replay catch it. This demonstrates the entire value proposition in two minutes, which no document can.
4. **A conformance suite for decision-proof formats.** Inspect AI's shared-harness effect, translated: publish the evidence formats with a test corpus (including the adversarial corpus from the Garak lesson) so a second implementation — by another institution or vendor — can prove it verifies the same records. The format becomes the standard only when someone else implements it.
5. **A maturity ladder for authorization practice.** SLSA's ladder, translated: graded, checkable levels for how an institution authorizes consequential actions, from "approvals in email" to "independently verifiable proof records." Institutions could state a level; funders could require one. This is a framework contribution Aletheia is positioned to draft — carefully, as a proposal, not a claimed standard.

## Major recommendations

### R1. One-command demo with seeded synthetic data, plus a playground view
- **Evidence:** OpenFGA's README offers Docker/Compose/Homebrew/binaries and a playground; Promptfoo and DeepEval start in one command. Aletheia's setup requires Postgres roles, migrations, and a build, and its container route has never run anywhere (per its own validation record).
- **Expected benefit:** A reviewer reaches a verified proof record in minutes. This is the precondition for pilots, fellowship review, and every other recommendation below.
- **Cost: M.** Needs: a working container compose path (which must be run and verified, not assumed), seed data, and a scripted "approve → export → verify" walkthrough.
- **Risk:** A demo that only works on the maintainer's machine is worse than none — it must be verified from a clean checkout, and the verification recorded.

### R2. Sign releases and emit build provenance, starting with the next release
- **Evidence:** Sigstore/SLSA provenance is emitted by GitHub Actions and npm today; Kafka's releases are voted and signed; Aletheia v22.0.0 has no signatures, checksums, or provenance.
- **Expected benefit:** The project's releases meet the standard the project itself advocates; reviewers can verify what they download.
- **Cost: S.** Needs: a signing step in the release workflow (Sigstore keyless or the project's existing Ed25519 keys), checksums, and a short verification page.
- **Risk:** Key management mistakes would be especially damaging for this project; use keyless signing or a documented key ceremony, and test verification from the published artifacts.

### R3. Publish the adversarial authorization corpus
- **Evidence:** Garak's probe library makes "did you test for X?" checkable. Aletheia's v22 fixes already enumerate real attacks: revocation-list swap in the v2 manifest, unanchored chain heads, unbound TOTP envelopes, missing step-up.
- **Expected benefit:** Private bug-fixes become a public, re-runnable claim — the strongest credibility-per-effort move available.
- **Cost: S.** Needs: the existing adversarial tests named, documented, and runnable as one suite with a published list.
- **Risk:** Publishing attack cases invites attempts against pilot deployments; the corpus should ship with the fixes (it does — these are fixed defects) and a disclosure note.

### R4. Per-component stability labels and a graded maturity ladder
- **Evidence:** OpenTelemetry labels stability per component; SLSA's ladder lets buyers state requirements. Aletheia today has a single whole-project classification.
- **Expected benefit:** A pilot institution can adopt the ready parts (evidence formats, verifiers) without anyone overstating the rest (identity, container deployment).
- **Cost: S.** Needs: a labels page maintained alongside the classification, updated at each release.
- **Risk:** Label inflation. The labels must be tied to the same evidence discipline as the classification, or they become marketing.

### R5. The reviewer front door: three documents, one page, five minutes
- **Evidence:** SLSA, Kubernetes, and Fabric READMEs are maps; OpenFGA puts limitations on the front page. Aletheia's docs are numerous, uneven in audience, and partly cite evidence not in the repo.
- **Expected benefit:** A fellowship reviewer, pilot partner, or auditor can orient in five minutes and find the fast path, the limitations, and the verification instructions without reading audit history.
- **Cost: S.** Needs: a README restructure (what it is, non-goals, limitations, quickstart, verify) and a curated index separating reviewer docs from engineering history.
- **Risk:** Low. The main risk is demoting documents the maintainer values; keep everything, change the ordering and the labels.

### R6. A pilot program with written criteria, following the AI Verify sequence
- **Evidence:** AI Verify built adoption through a framework, a toolkit, accredited testers, and buyers who ask for the evidence. Aletheia's Mozilla LOI (due 17 December 2026, 11:59 PM Pacific) and its services plan both depend on pilot institutions that do not yet exist.
- **Expected benefit:** Converts the plan (baseline checks, audits, adoption support) into named pilots with success criteria, reviewed evidence, and publishable outcomes.
- **Cost: L.** Needs: a pilot agreement template, a starter kit, reviewer time from someone other than the builder, and at least one institution willing to be named. This is relationship work over months, not a code task.
- **Risk:** Overpromising. A pilot on synthetic data proves workflow, not production readiness, and every pilot document must say so. Do not announce partners before agreements exist.

### R7. Governance and independence, written down
- **Evidence:** OpenTofu's adoption argument is its MPL-2.0 license plus multi-vendor steering; Casbin's Apache graduation is the long-term version of the same guarantee. Aletheia is MPL-2.0 and independent, but neither fact is yet a written governance commitment.
- **Expected benefit:** Institutions and funders can rely on the tool not being relicensed or captured; the commitment also protects the project's core asset — that the verifier is not owned by the verified.
- **Cost: S.** Needs: a governance page (maintainer, decision process, license commitment, succession) and a code of conduct and contribution guide that already exist being linked from the front door.
- **Risk:** Promising foundation stewardship prematurely. State the current reality (single maintainer) and the intended path, not an end state that does not exist.

### R8. Make CI's verdict cheap to earn and hard to lose
- **Evidence:** Aletheia's full CI takes about 41 minutes; the mutation job about 36; documentation pushes cancel in-flight runs, leaving recent runs cancelled at 9/10 rather than verdicted. The latest green run's exact mutation and coverage counts were not read from logs.
- **Expected benefit:** Every push gets a verdict; the published numbers always come from a named run; docs changes stop destroying verification evidence.
- **Cost: M.** Needs: path-based job filtering (docs-only pushes skip the long jobs instead of cancelling them), log/artifact retention for mutation and coverage counts, and a habit of recording counts from the run that earned them.
- **Risk:** Filtering that is too aggressive could let a code change skip a needed job; path filters must be conservative and reviewed like code.

## What could not be verified

- **Contributor counts and maintainer responsiveness** per repo were not pulled; community ratings rest on governance signals, fork counts, release cadence, and third-party reporting, not on measured response times.
- **Live CI status** per repo was not checked run-by-run; README badges were observed, but a badge is a claim, not a run.
- **Download and usage figures** (PyPI, npm, Docker) were not independently pulled; where third parties report them, this document says so.
- **Adoption lists** beyond the cited sources (OPA's CNCF graduation announcement; OpenFGA adopter counts from third-party reviews; Inspect AI's institute list from Meridian Labs, self-reported; Promptfoo's Fortune 500 figure from OpenAI) were not independently confirmed with the adopters.
- **Cedar's main engine release line** and **Promptfoo's current CLI release tag** were not separately verified; the GitHub latest-release endpoint returns sub-project tags for both, as noted in the snapshot table.
- **Langfuse's license terms** were not verified; the GitHub API reports no SPDX identifier for the repo.
- **Hyperledger Fabric's current production deployment figures** were not verified; its assessment reflects stewardship and history, not a current census.
- **in-toto's license**: the GitHub API reported no SPDX identifier; the project's license file was not separately read for this document.

## Sources and method, in brief

GitHub REST API and raw README fetches for all 25 repos, 29 November 2026 (stars, forks, open issues, language, license, push dates, latest releases as tabulated above). Aletheia's own figures from its public repo API record and its published validation record on the same date. Adoption and governance reporting checked by web search on 29 November 2026, including: the CNCF announcement of OPA's graduation (February 2021); Sigstore project materials and November 2026 reporting on Rekor v2, Cosign v3, and registry adoption; AI Verify Foundation and IMDA materials and October 2026 reporting on the Agentic Testing Starter Kit and AI TAP; CNCF and third-party reporting on Cedar (Sandbox, October 2025) and AgentCore Policy; third-party reviews of OpenFGA (CNCF Incubating, October 2025); OpenAI's Promptfoo acquisition announcement (March 2026) and subsequent analyses; Giskard v3 reporting (August–November 2026); and OpenTofu adoption reporting (April–September 2026). Where a figure comes from a third party or from the project itself, the text says which.

*End of benchmarking document. Companion documents: `docs/VERIFICATION.md` (what was verified in v22 and how), `docs/KNOWN_LIMITATIONS.md`, `docs/ROADMAP.md`, `docs/REVIEWER_FAST_PATH.md`.*
