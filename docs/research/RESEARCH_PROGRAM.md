# Research Program — Aletheia ProofOS Commons v22

**Status:** v22, 2026-11-29. This document states the research questions this
project is built to explore, the reproducible resources available for studying
them, how to propose work or collaborate, and what independent examination is
invited to challenge. It reports no research results beyond the verification
evidence already recorded in this repository. No prior research results are
claimed here, and no partner, funder, or institution is named as a participant
unless the repository already records them — none is named.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. Not approved for production. Research use is limited to
synthetic demonstration data; never use real client records in research with
this system.

## 1. Research questions

### 1.1 Deterministic authorization

Can a consequential release decision be made fully deterministic — the same
recorded inputs always producing the same recorded decision — without losing
the human judgment the decision requires? The gate (`core/gate-decision.js`,
mirrored in `verifier/python/aletheia_verify.py`) decides from 11 fixed checks
in a fixed order. The open questions are: which parts of a release decision can
be deterministically replayed, which parts inherently need human judgment at
the time (approval, redaction review), and where the boundary between the two
should sit. A related question: does deterministic replay actually help an
auditor, or does it only help an auditor who already trusts the recorded
inputs?

### 1.2 Institutional AI accountability

The advisory layer (template or AI model) produces recommendations that are
recorded as immutable, `advisoryOnly` records and can never authorize a
release. The open questions are: does recording AI output as evidence change
how people use it — does it make them more careful, or does it lend the output
a false authority? What should be recorded about an AI suggestion (model,
prompt, version, confidence) for the record to be useful later, and what is
merely noise? The current system records the recommendation and its source
(`source.isAiModel`); it does not record prompts or model versions. Whether
that is enough is unresolved.

### 1.3 Independent verification

Can a person with no access to the institution's server, database, or private
keys verify a consequential decision from the evidence alone — and will they?
The two reference verifiers (`verifier/aletheia-verify.mjs`,
`verifier/python/aletheia_verify.py`) are built for exactly this, but the
questions are empirical: can a non-technical affected person use them, or only
a technical auditor? What does a verification result need to look like for its
meaning to survive contact with a real user? What do people misunderstand about
a "VALID" result — in particular, do they take it to mean the underlying facts
are true, which it does not mean?

### 1.4 Evidence integrity

Hash chains, Ed25519 signatures, signed chain heads, Merkle transparency logs,
and RFC 3161 timestamps are combined in this system. The open questions are:
which combination actually binds a compromised server, and at what cost? The
system's own documentation is candid that a hash chain alone does not stop a
database operator from rebuilding history, and that signed chain heads make
already-exported history tamper-evident but cannot stop a compromised server
from signing new false records. What external anchoring would change that, who
would operate it, and would small organizations actually use it?

### 1.5 Cryptographic trust

The system depends on out-of-band trust: trusted-keys files distributed through
channels verifiers already trust, TSA root fingerprints pinned out of band,
revocation lists signed by trusted keys. The open questions are: how do small
organizations distribute and rotate trust material in practice, without a
dedicated security team? How often do verifiers actually check revocation, and
what happens when they do not? The default verifier behaviour — no OCSP/CRL
checking on TSA chains, CRL opt-in only — is a deliberate trade-off documented
in `docs/CRYPTOGRAPHY.md`; whether it is the right trade-off is an open
question, not a settled answer.

### 1.6 Organizational governance

The system encodes separation of duties, hard policy floors, and a two-person
rule for sensitive changes, and it explicitly does not prevent a dishonest
administrator from creating accounts or resetting passwords. The open
questions are: which governance failures can software actually prevent, and
which can it only make visible? Where does a technical control create a false
sense of safety? How do small organizations — a legal clinic with a handful of
staff — operate a two-person rule when there are only two people?

### 1.7 Revocation

Revocation in this system is deliberately severe: a revoked key's signatures
are rejected for every signature it ever made, because `signedAt` can be
backdated. The open questions are: is that severity workable in practice, or
does it make organizations afraid to revoke? What is the real cost of revoking
a key that signed a large body of evidence — does the evidence become useless,
or does re-export and re-attestation recover it? The v22 revocation-list
binding (`revocationListHash`) was built to close one gap in this area; the
usability cost of revocation has not been studied.

### 1.8 Interoperability

The evidence package format (v1/v2) is specified in `docs/EVIDENCE_FORMAT.md`
and the open specification pathway in `docs/spec/OPEN_VERIFICATION_SPEC.md`.
The open questions are: can an independent implementation be built from the
specification alone (Stage 1 of `docs/spec/CONFORMANCE_ROADMAP.md`)? What is
missing from the specification — what does a builder need that is not written
down? Which parts of the format are essential and which are incidental to this
one implementation?

### 1.9 Verification usability

Verification that only a specialist can run is verification that will not
happen. The open questions are: what is the smallest usable verification
experience — a command line, a web page, a one-page explanation? What do
people need to see to trust a result, and what do they misread? The current
verifiers print a short form of the limits of verification with every result;
whether anyone reads it is unknown.

### 1.10 Adoption barriers in small organizations

This system was built for a small legal clinic. The open questions are: what
actually stops a small organization from adopting verifiable decision-making —
cost, complexity, key management, staff time, lack of a second administrator,
fear of the evidence being used against them? Which barriers are technical and
which are organizational, and which matter most? No adoption study has been
done; no adopting organization beyond the steward is claimed.

## 2. Reproducible resources

Everything below is in this repository and runs on synthetic data only. No
resource here contains real client records.

| Resource | What it is for | Location |
|---|---|---|
| The two reference verifiers | Independent verification; cross-implementation agreement studies | `verifier/aletheia-verify.mjs`, `verifier/python/aletheia_verify.py` |
| Canonical JSON, gate decision, redaction scan | The pure core: the smallest units to study or re-implement | `core/` (`canonical.js`, `gate-decision.js`, `policy.js`, `redaction-scan.js`, `verify-core.js`, `merkle-log.js`, `cms.js`) |
| 100-vector v2 conformance corpus | 50 positive / 50 negative evidence packages, verified by both verifiers | `evidence/v19/conformance/`, results in `evidence/v19/crypto-conformance-js.json` and `crypto-conformance-py.json` |
| Specification conformance vectors | Curated positive, negative, canonicalization, authorization-denied, and revocation vectors with recorded outcomes | `docs/spec/vectors/`, documented in `docs/spec/CONFORMANCE.md` |
| Demo scenarios | Fictional end-to-end walkthroughs (licensing decision, public-benefits review) with expected gate outcomes | `examples/licensing-decision/`, `examples/public-benefits-review/` |
| Test suites | Unit, integration (real HTTP), adversarial, and end-to-end tests; including tamper, fail-closed, and cross-implementation suites | `tests/` |
| Verification evidence | What was actually run and what it showed, including the v22 gate (573/574 tests, mutation 55/55, server coverage 95.15%/85.11%) | `BUILD_VALIDATION.json`, `docs/VERIFICATION.md`, `docs/archive/V21_BASELINE_AUDIT.md` |
| Threat model and limits | What the system does not defend, stated plainly — the starting point for any challenge | `docs/THREAT_MODEL.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/LIMITATIONS.md` |
| Specification pathway | The open verification specification and conformance roadmap | `docs/spec/OPEN_VERIFICATION_SPEC.md`, `docs/spec/CONFORMANCE_ROADMAP.md` |

How to reproduce the headline numbers: the full suite, mutation check, and
coverage commands are in `docs/VERIFICATION.md` §5 and `package.json`
(`npm run validate`). Note the environment requirements (Node.js 22,
PostgreSQL 16, Docker) and the documented limits: `docker compose up` has
never run, and client coverage (86.9% branch locally) is not yet CI-verified.

## 3. How to propose work or collaborate

There is no formal research program, no application form, and no funded
collaboration today. To propose work:

1. **Read first.** `START_HERE.md`, `docs/VERIFICATION.md`,
   `docs/LIMITATIONS.md`, `docs/THREAT_MODEL.md`, and this document. Know
   what is verified, what is blocked, and what is a live defect before
   proposing anything.
2. **Write the question down.** A proposal should state the research question
   (from §1 or your own), what you would do, what reproducible resource you
   would use, and what would count as an answer — including what would count
   as a negative result.
3. **Raise it in the open.** Open an issue or discussion in the repository
   (or, while the project is pre-publication, contact the steward — see
   `docs/GOVERNANCE.md`). Proposals that depend on real client data will be
   refused: research with this system uses synthetic data only.
4. **Expect a slow, honest answer.** The steward is a small legal clinic, not
   a research lab. A proposal may wait. A proposal that asks the project to
   claim more than its evidence supports will be refused, however interesting
   the work.

Contributions of code follow `docs/CONTRIBUTING.md`. The one rule governs all
of it: "Brain may improve; Proof Spine must authorize."

## 4. What independent examination is invited to challenge

Independent examination is invited — and expected — to challenge the following.
Each is a claim the project makes; each is falsifiable against the repository:

1. **The verifiers agree.** Run both verifiers on the corpus and on your own
   mutated packages. Any disagreement is a defect; report it.
2. **The gate is deterministic.** Feed the same snapshot and policy to both
   `decide()` implementations. Any difference is a defect; report it.
3. **Tampering is detected.** Mutate any package (change a record, break a
   chain link, swap a key, backdate a signature) and verify. Any mutation the
   verifiers accept is a defect; report it. Start from
   `tests/integration/evidence-tamper.test.ts` for the 18 kinds already covered.
4. **The limits are honest.** Read `docs/CRYPTOGRAPHY.md` §6 and
   `docs/THREAT_MODEL.md` ("Not defended"). If a claim in the repository
   contradicts those limits — if anything implies the system proves facts true,
   proves people acted properly, or defends against a compromised operator —
   that is a documentation defect; report it.
5. **The specification is buildable.** Try Stage 1 of
   `docs/spec/CONFORMANCE_ROADMAP.md`: build a verifier from the specification
   alone. Every gap you find is a specification defect; report it.
6. **The status is honest.** v22 is an early development version,
   development-only, not approved for production. If any document in the repository
   implies otherwise, that is a defect; report it.
7. **The numbers are real.** Every headline number should trace to a run
   recorded in `BUILD_VALIDATION.json` or the cited evidence files. A number
   with no traceable run is a defect; report it.

Vulnerability reports follow `docs/SECURITY_DISCLOSURE.md`, not this document.
General challenges and questions go through the repository's public issue
tracker (or the steward, while pre-publication — see `docs/GOVERNANCE.md`).
