---
title: 'Aletheia ProofOS: Verifiable human authorization and offline-checkable evidence for AI-assisted organizational decisions'
tags:
  - TypeScript
  - Python
  - AI governance
  - audit trails
  - digital evidence
  - formal verification
authors:
  - name: Ademola Adamolekun
    affiliation: 1
affiliations:
  - index: 1
    name: Santa Barbara Legal Clinic, Santa Barbara, California, United States of America
date: 1 January 2027
bibliography: paper.bib
---

# Summary

Aletheia ProofOS is open-source software for organizations that use AI
systems to prepare consequential decisions — a benefits determination,
a licensing decision, a records release — and later have to show who
authorized the decision, under which policy, and on what evidence.
An AI advisor inside the platform may analyse a matter and recommend
an action, but it cannot authorize one. A named human authorizes
against a stated policy; the authorization, the evidence relied on,
and the resulting action are sealed into a signed evidence package
that anyone can check afterwards, offline, without trusting the
platform or its operator. Two independent verifier implementations,
written separately in JavaScript and Python, check a package against
the signer's published keys and reject it if a single character has
changed or if the signing key has since been revoked. The software is
a working, publicly runnable prototype: a live demonstration runs on
synthetic data, and the full source, test suites, and verification
tooling are in the repository.

# Statement of need

AI assistance is entering exactly the decisions that attract later
challenge: eligibility, licensing, discipline, release of records.
When such a decision is disputed months later, the organization
usually holds fragments — a chat transcript, a note typed afterwards,
a log its own vendor controls. Reconstruction from fragments is the
normal failure mode, and it fails the person challenging the decision
and the organization alike. Governance frameworks ask for
record-keeping and human oversight of high-risk AI systems
[@nist2023; @euaiact2024], but they specify duties, not artifacts:
nothing an auditor can independently re-check.

Aletheia ProofOS addresses the artifact gap. Its research purpose is
to test whether a strict separation — intelligence may recommend,
human authority must authorize, and the proof of both must survive
independent checking — can be implemented as ordinary, runnable
software for small organizations, and what that separation costs and
catches in practice. The motivating record is concrete: the
repository publishes two case studies, built entirely from public
court and audit records, of examination-score integrity failures in
Arkansas and California in which the underlying records could not
independently settle what had happened. The target audience is
researchers and practitioners working on AI governance, audit, and
public-interest technology, and the compliance and operational-risk
staff of the regulated institutions whose decisions are at issue.

# State of the field

Transparency logs and signed, append-only record systems are the
closest established relatives. Certificate Transparency [@rfc6962]
made certificate issuance publicly auditable through Merkle-tree
logs, and Sigstore [@newman2022] brought keyless signing and a public
transparency log to software artifacts. Both prove that a record
existed and was not altered after the fact. Neither addresses the
organizational question Aletheia ProofOS is built around: whether a
specific consequential action was authorized, beforehand, by an
accountable human acting under a stated policy, and whether the
advisory system that proposed it stayed inside its authority.
Commercial AI-governance platforms record model inventories and
workflow approvals, but their records live inside the vendor's
system, under the vendor's keys; a challenger cannot verify them
independently or offline. Aletheia ProofOS's contribution is the
combination, in one open system, of an authorization gate that an AI
component cannot cross, a signed evidence package as the unit of
record, and verification that is deliberately independent — separate
implementations, the verifier's own choice of trusted keys, no
server, no database, no network.

# Software design

The platform is a TypeScript service with a web console, a Python
science service for measurement work, and the two standalone
verifiers. Three design decisions carry the argument. First, the
advisor's tool surface is typed and closed: its tools can read,
compute, and recommend, and there is no execute tool; a proposal can
only ever produce a record marked pending human authorization.
Second, authorization is an event, not a flag: the release gate
evaluates named conditions — approval present, redaction review
complete, policy satisfied — and refuses with the blockers named when
they are not met. Third, evidence is sealed at the moment of decision
into packages signed with Ed25519 keys, hash-chained per matter, with
key validity windows and revocation handled as part of verification
rather than as an operational afterthought [@merkle1988]. The
authorization protocol itself is specified in TLA+ and model-checked
with TLC [@lamport2002]: in the finite model checked (4,777 states
generated, 1,109 distinct, depth 6), no execution occurs without a
prior recorded human authorization, the proof chain is append-only,
and an authorization is consumed at most once; a deliberately broken
variant violates the first invariant at depth 3, which is the
project's evidence that the invariants are load-bearing rather than
vacuous.

# Quality control

Every change passes a continuous-integration pipeline of named
checks — build and deterministic double-build, type checking,
security and licence linting, module-boundary and dead-code checks,
unit, integration, and security suites against a real database,
browser end-to-end tests, coverage gates, and mutation testing —
before it can merge. The two verifiers are held to parity on a
100-vector conformance corpus: they must accept the same valid
packages and reject the same invalid ones, including packages with
one word altered and packages signed under revoked keys. The
validation record for the project's December 2026 internal evaluation
reports 573 of 574 tests passing on PostgreSQL and 55 of 55 mutants
killed in the recorded mutation run, and the repository links the
full record: a test matrix, a reproduction guide, a validation
history, and a published list of known failures, each with its
disposition. A public claims register tracks every material claim
the project makes, each at a maturity state it has earned —
proposed, designed, implemented, internally tested, deployed — and
no claim is stated publicly above its state.

# Research impact statement

The software is in use by its developers: Santa Barbara Legal Clinic
runs it as its first pilot, on synthetic matters only, and that
limitation is disclosed wherever the pilot is described. The
project's public outputs so far are the two examination-record case
studies, the runnable verification demonstration (a sealed package, a
one-word tamper, and both verifiers' verdicts, reproducible from the
repository's published sample records), and an internal evaluation in
which the platform's six defined Verdict Tests — human authorization,
advisory authority boundary, independent verification, evidence
integrity, revocation enforcement, and execution ordering — were run
against the live demonstration and recorded as passed, with the
evaluation's internal status and limitations stated in the report
itself. An independent institutional evaluation has been
commissioned; it has not yet been performed, and its results will be
published when complete, whatever they show. There are as yet no
external adopters and no citations, and the paper claims none: the
near-term significance offered is a complete, inspectable artifact —
source, formal specification, dual verifiers, claims register, and
published limitations — that other researchers can run, challenge,
and build on.

# AI usage disclosure

Aletheia ProofOS was designed and built by the author with
substantial assistance from generative AI tools, principally
Anthropic's Muse models used through an agentic coding environment,
across code generation, refactoring, test scaffolding, and
documentation drafting; this paper was likewise drafted with AI
assistance. The problem framing, the authorization model, the scope
and non-goals, and every acceptance decision are the author's. The
discipline the software itself enforces was applied to its own
construction: AI-assisted output enters the repository only through
the same gates as any other change — the continuous-integration
pipeline described under Quality control, the claims register's
earned-state rule, and live verification of the deployed system
before any claim is recorded as deployed. The author has reviewed
the AI-assisted material included in this submission and remains
responsible for its accuracy, originality, and licensing.

# Acknowledgements

This work received no external funding. Santa Barbara Legal Clinic
is the software's steward. The author thanks the practitioners
whose public comments on the project's verification design sharpened
its key-revocation and tamper-evidence handling.

# References
