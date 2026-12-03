# Aletheia ProofOS Commons

**An open-source reference implementation for decisions you can prove — after the fact, without trusting the system that made them.**

A small organisation approves a consequential action — releasing a document, granting a benefit, deciding an eligibility case. Months later someone asks: *who approved this, on what evidence, under which policy — and can you prove it without asking the original system to vouch for itself?* Aletheia ProofOS Commons exists to answer that question with evidence, not assurances.

It is built by [Santa Barbara Legal Clinic](https://santa-barbara-legal-clinic.replit.app/) and released under the [Mozilla Public License 2.0](LICENSE). The current version is **v22.0.0**.

## In 30 seconds

Aletheia ProofOS Commons is an open-source reference implementation for provable decisions. A regulated institution approves a consequential action — releasing a document, granting a benefit, deciding an eligibility case — and the software produces a signed evidence package that anyone can check later, offline, without trusting the system that made the decision. An advisor — a deterministic template, or the Aletheia AI advisor — may recommend; only the deterministic release gate, acting on human approvals, can authorize. It is built for regulated institutions of every kind: law firms, corporate legal departments, government agencies, court-connected programs, university clinics, healthcare and benefits administrators, legal aid and public interest organisations, and nonprofits.

**Check a package yourself — three commands.** From a checkout of this repository; no server, database, or network needed:

```sh
# 1. A valid signed package verifies under the JavaScript verifier:
node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 0; valid=true

# 2. The independent Python verifier agrees, claim for claim:
python3 -I verifier/python/aletheia_verify.py tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 0; valid=true; identical claims

# 3. Tamper with one recorded decision, and both verifiers reject the copy:
python3 examples/licensing-decision/tamper-evidence.py \
  tests/fixtures/tsa/v2-package-cms.json /tmp/v2-package-cms-tampered.json
node verifier/aletheia-verify.mjs /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 1; valid=false
```

**What is and is not proven.** Proven: the checks in the Validation results section below, each tied to a recorded run. Not proven: this is a development-stage build, exercised on synthetic data only; it is not production-ready, and the independent penetration test, screen-reader accessibility audit, and cryptography review are still pending.

## Santa Barbara Legal Clinic — official website

**Official website: [santa-barbara-legal-clinic.replit.app](https://santa-barbara-legal-clinic.replit.app/)**

Aletheia ProofOS Commons is built by the Santa Barbara Legal Clinic, a legal clinic in Carpinteria, in Santa Barbara County, founded by Ademola Adamolekun to extend access to dispute resolution to people for whom the formal legal system was effectively inaccessible. The Clinic builds this software for regulated institutions generally — law firms, corporate legal departments, government agencies, court-connected programs, university clinics, healthcare and benefits administrators, legal aid and public interest organisations, and other institutions whose decisions must be provable afterwards.

The Clinic's official website is a dynamic web application, built and hosted on Replit — not a static page. On it you can:

- **Walk a decision through the gate, step by step.** An interactive simulation follows a proposed action from advice to human review to the release gate, running the real decision logic: try to approve your own proposal and the approval is refused; withdraw an approval and the gate's answer becomes DENY.
- **Send an intake enquiry** through a working form, stored for the Clinic to review.
- **See live status.** A status panel reports the current state of the demonstration console and of this repository, fetched when the page loads — not a hard-coded snapshot.
- **Read it in English or Spanish.** A language toggle covers the whole site.

The website is being connected to the Clinic's own domain, santabarbaralegalclinic.com; until that connection is complete, the address above is the one that works. Visit the site for who the Clinic is, what it does, its pilot program, and how to reach it:

- **Website:** [santa-barbara-legal-clinic.replit.app](https://santa-barbara-legal-clinic.replit.app/)
- **Address:** 3395 Padaro Lane, Carpinteria, CA 93013
- **Phone:** (805) 888-2993

> **Status — read this first.**

**This is an early development build.** It isn't finished, and it isn't ready for real-world use. Please don't put real client data in it. Trying it out with made-up example data is welcome — that's what the pilot is for.

How it's doing, in plain terms:

- **Checked, not self-graded.** We no longer give the project a score of our own. What counts is what anyone can check: the automated pipeline record and the test results below, and the full record in BUILD_VALIDATION.json and docs/VERIFICATION.md. No outside body has certified it.
- **Automated checks: passing.** Every change runs through a large battery of automated tests before it counts. That full battery has passed completely seven times, most recently on 29 November 2026 — including fixes for the problems earlier runs caught.
- **How thoroughly it's tested: above the target we set.** We require tests to exercise at least 80% of the app's decision points. The automated checks confirm we're above that; measured on our own machines, it's 86.9%.
- **Starting it the packaged way: partly proven.** The standard packaged setup runs automatically in our testing environment every time. The demonstration setup, and running the packaged setup on an ordinary computer, haven't been tried yet.
- **Outside reviews: not done yet.** No independent security penetration test, screen-reader accessibility audit, or cryptography review has been carried out. Those are planned — and until they happen, this stays a development build.

The full evidence is in docs/VERIFICATION.md, and everything this build can't yet do is listed honestly in docs/LIMITATIONS.md.

## What's open, what's not

**Open — and staying open.** This repository is the open layer. The reference implementation and the 63 Requests for Comments (RFCs) are public under the Mozilla Public License 2.0 (MPL-2.0), free for anyone to use, study, and build on.

**Proprietary — deliberately.** Alongside the Commons, Santa Barbara Legal Clinic is developing a commercial product, **Aletheia ProofOS AgentCounselor**, on proprietary technology — ChessmanOS — that is not part of this repository and is not open source. Product development there continues in private, alongside the public RFC process.

**How the boundary is run.** New designs are staged privately first and published selectively, on our schedule. Invention disclosures for the proprietary work are documented in a dated internal register. What is public is what we have chosen to make a standard; what compounds as product value stays private. The commercial layer is how the open work sustains itself beyond grant funding.

## The problem

Consequential decisions are usually recorded in the same system that made them — a database row, a log line, an email thread. That record is only as trustworthy as the system and the people running it. When the decision is challenged, the organisation can show *a* record, but it cannot show that the record is complete, that the approval was real, or that the evidence behind it has not changed since.

Aletheia ProofOS Commons separates the decision from the proof of the decision:

- **Approval is explicit and gated.** A release happens only when the gate finds the required approvals, the required evidence, and the applicable policy — all as database records, inside a single serializable transaction.
- **Advice cannot authorize.** An advisor — a template, or an AI model — may recommend. It cannot approve, authorize, or release anything. The governing principle is: **"Brain may improve; Proof Spine must authorize."**
- **Reasoning is laid out, not hidden (RFC-075).** Each matter may carry a Legal Analysis Record: its issues, claims and elements, every element labelled as a fact, assumption, inference or disputed proposition, with its support state set by rule from its recorded source links — an element with no links reads as unsupported, however it was described. Counterarguments with no response are shown as unanswered, and adviser-contributed elements count for nothing until a named human reviewer adopts them. The record is advisory work product: it is never a gate input, never part of an evidence package, and never shown to a verifier, and a completeness check (`aletheia analysis check --matter <id>`) reports in words what is present, absent and unanswered — never as a percentage or grade.
- **Evidence is portable.** A release produces a signed evidence package that can be checked offline, by two independent verifiers, with no server, database, or network — and no private key.
- **Tampering is detectable.** Change one field in a signed package and both verifiers reject it. Revoking a key invalidates everything it ever signed.

## How it works

```mermaid
flowchart TD
    ADV["Advisor<br/>template or AI<br/>recommends only<br/>(advisoryOnly)"] --> ACT["Protected<br/>action"]
    ACT --> DRAFT["draft"]
    DRAFT --> EP["evidence_<br/>pending"]
    EP --> EV["evaluation_<br/>pending"]
    EV --> GATE["Release gate<br/>(Proof Spine):<br/>approvals, consent,<br/>redaction, policy"]
    GATE -- PERMIT --> AUTH["authorized"]
    GATE -- DENY --> DEN["denied<br/>terminal"]
    AUTH --> EXG["executing"]
    EXG --> EXD["executed"]
    EXD --> REL["released"]
    REL --> VER["verified<br/>terminal"]
    EV -.-> REV["revoked<br/>terminal"]
    AUTH -.-> REV
    EXG -.-> FAI["failed<br/>terminal"]
    REL --> PKG["Signed evidence<br/>package — bound to<br/>the signed<br/>revocation list"]
    REC["Five signed<br/>Proof Spine<br/>records"] -.-> PKG
    PKG --> VJS["JavaScript<br/>verifier<br/>offline"]
    PKG --> VPY["Python verifier<br/>offline,<br/>independent"]
    VJS --> ANY["Anyone can<br/>verify — no<br/>server needed"]
    VPY --> ANY
```

The diagram shows the implemented 11-state authorization state machine (`src/server/proofspine/authorization.ts`): the happy path runs draft → evidence_pending → evaluation_pending → authorized → executing → executed → released → verified, with denied, failed, revoked, and verified as terminal states and no edge from any unauthorized state to executing or beyond. The five signed Proof Spine records — **ReleaseGateEvaluation, ExportReceipt, ReplayVerification, MatterLedgerRecord, and VerificationManifest** — are described in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); supporting records (approvals, consents, revocations, redaction reviews) are canonical JSON bound into the signed records by hash. The gate itself is specified in [`docs/AUTHORIZATION.md`](docs/AUTHORIZATION.md). The data model (41 tables, PostgreSQL 16 as the system of record) is in [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md).

## Feature showcase — what is running today

Everything in this section is in the running software on the main branch today — not a roadmap item and not a design document. Each entry says what the feature does, why it matters, and what makes it different. New features are appended here, in this format, as they are merged.

### Proof and verification

**The Proof Spine: every consequential step is a signed record.** Most systems record a decision as a row in a database. Aletheia ProofOS instead issues a set of signed records for every matter: the matter's ledger record, the release gate's evaluation, the approval of the exact version that was released, the consent the release rests on, the redaction review, the verification manifest, and the export receipt. Each record is canonical, bound to the others by hash, and signed. Months later, the question "who approved this, on what evidence, under which policy?" is answered by documents that can be checked one by one — not by asking the database to vouch for itself.

**A deterministic release gate.** The decision to release is made by a fixed rule — not by a person clicking "approve", and not by an AI model. The gate checks, in a fixed order, that the required number of *different* approvers approved the exact version, that nobody approved their own work, that approvers completed multi-factor authentication (MFA), that consent is valid, and that the redaction check passed. The same inputs always produce the same decision, and every check leaves its own signed evaluation. An approval of a different version — or a valid approval resting on invalid consent — fails.

**Key Service signing for production releases.** In production, release records are signed by a dedicated Key Service speaking the Public Key Cryptography Standards #11 (PKCS#11) interface — the standard interface to hardware security modules and protected key stores — not by a key file sitting next to the application. The application's own file key store is verify-only in production: it can check old signatures but cannot create new ones. Signing authority lives in one guarded place, and revoking a key invalidates everything it ever signed. One limit, stated plainly: today the Key Service runs on SoftHSM, a software implementation of a hardware token, as a test backend. No physical hardware security module and no cloud key service is connected, and every key in use is a test key — the interface is the production shape; the backing store is not yet production hardware.

**A transparency log with signed checkpoints — witness co-signing not yet in effect.** Every event in a matter is appended to a hash-chained log, and the log's state is published as signed checkpoints (signed tree heads), so anyone holding an earlier checkpoint can detect a quietly rewritten history. No independent witness co-signs those checkpoints yet — no outside witness exists — and the log itself is a development-scale store: a single file on the server, not a production log service. Witness co-signing is the designed next step, not a running feature.

**Replay: the record can be re-derived, not just re-read.** The system can replay a matter's event chain from the beginning and check that it arrives at exactly the final record on file. A chain that has been altered anywhere fails replay. Verification is therefore not "the record looks plausible" but "the record is the only outcome this history produces".

**Evidence packages that prove inclusion without exposing content.** When evidence is exported, the package carries a Merkle tree — a hash structure that can prove a single item belongs to a set without revealing the rest of the set — over its contents, so any single record can be proven to be inside the signed package with a short inclusion proof. Material that was redacted is represented by a salted commitment: a hash that commits to the content without revealing it. A checker can confirm the redacted item existed and was accounted for, without seeing it.

**Trusted timestamps and evidence renewal.** Evidence packages carry trusted timestamps issued under the Time-Stamp Protocol (Request for Comments 3161), and the package format supports evidence-record renewal (Request for Comments 4998): before the cryptography protecting a package ages out, its evidence can be re-sealed so it stays verifiable for the long term. Proof is built to outlive the keys and algorithms that first created it. One limit, stated plainly: the timestamps exercised today are issued by a local test timestamp authority using test-only keys — no production timestamp authority has ever issued a token for this system. A token from a real authority is trusted only when the operator has pinned its root certificate in advance; an unpinned production token is reported as unsupported, so verification fails closed instead of trusting whatever a package carries.

**Two independent verifiers, and a public surface that shows only what it should.** A package can be checked offline by two verifiers written independently — one in JavaScript, one in Python — which must agree exactly on what passes and what fails. Neither needs the server, the database, or a private key. What the public verification surface may show is governed by an allowlist: only approved metadata is ever exposed, so checking a package does not become a way to leak the matter behind it.

### Supervised AI — the Advisory Layer

**Aletheia AI: advice that cannot authorize.** The advisory layer — Aletheia AI — reads a matter and recommends. It cannot approve, release, sign, or change any record that matters; the boundary is not a policy promise but an architectural one, enforced by the module structure and by tests that fail if advisory code reaches for authority. A recommendation enters the Proof Spine only when a human adopts it through the same approval path as any other decision. This separation — an Advisory Layer that may improve, and a Proof Spine that alone authorizes — is the product's central design claim.

**The proof path works with no AI at all.** If no AI adviser is available, the system runs end to end on a deterministic template adviser: same gate, same records, same exports. An institution never has to choose between switching the AI off and losing its ability to prove decisions.

### Institutional readiness

**Tenant isolation by construction.** Every request runs inside a tenant boundary: records are bound to their institution, database access is role-separated, and row-level security in PostgreSQL means a query that forgets its tenant filter returns nothing rather than another institution's matters. In production, envelope encryption with a key-encryption key is required, so stored content is encrypted under keys the database alone does not hold.

**Approvals a person can prove were theirs.** Approvals can be bound to WebAuthn assertions — the web standard behind passkeys and security keys — and those assertions are verified offline by both verifiers, as part of the evidence package. "A named person approved this version" becomes a cryptographic fact inside the package, not a line in a server log.

**A pilot instance per institution, provisioned in one command.** Each institution in the pilot programme gets its own instance: separate database, separate keys, separate Key Service, invite-only accounts — created by a single provisioning command with the same three synthetic matters, so evaluations are comparable and no institution's data can touch another's. A pilot is a real deployment shape, run on fictional data.

**The AgentCounselor console.** All of this sits behind a working web console — Santa Barbara Legal Clinic's AgentCounselor Console — where staff do intake, work matters, review, approve, and see release readiness. The proof machinery is not a separate audit tool bolted on afterwards; it is the path the everyday work already travels.

**Honest operational measurement.** In the pilot programme, decision latency is recorded raw, in hours. It is deliberately not blended into an index or a score: a number a reviewer cannot recompute is a claim, and this product's position is that claims are what the evidence is for.

### Legal analysis

**Legal Analysis Structure: the reasoning, laid out and source-linked.** Legal work runs on structured reasoning that usually lives in people's heads and in prose memos, where a supervisor cannot check it quickly and an element resting on three documents reads exactly like an element resting on nothing. This feature gives each matter a versioned analysis record — its issues, claims and elements, the authorities relied on, the counterarguments, the remedy sought and the questions still open — in which every element is labelled for what it is (a fact, an assumption, an inference, or a disputed proposition) and carries a support state set by rule from its recorded source links: no links means unsupported, however confidently the element was written. Counterarguments with no response are shown as UNANSWERED — they never disappear — and anything an adviser contributed counts for nothing until a named human reviewer adopts it, on the record. A completeness check (`aletheia analysis check --matter <id>`) tells a reviewer, in words, what is present, what is absent and what is unanswered, so supervision starts from the reasoning itself rather than a re-derivation of it. The standing limit, stated plainly for buyers: this is structure for the humans responsible for the analysis — it is not legal advice, not a finding of law, and not a score — and as advisory work product it is never a gate input, never part of an evidence package, and never shown to a verifier. (Specification: [RFC-075](docs/rfcs/075-legal-analysis-structure.md).)

## What v22 can do

- **Authorization-bound release gate.** Explicit authorization state machine with single-use consumption, persisted in PostgreSQL; step-up authentication for finalize, access-control, retention, legal-hold, and TOTP changes; two-person approval for account, role, policy, and key changes; per-matter ethical walls and access lists.
- **Signed evidence, verifiable offline.** Evidence format v2 with signed manifests, revocation-list binding, signed matter and system event chains, an RFC 9162-style transparency log, and two independent verifiers (JavaScript and Python) that agree exactly on what passes and what fails.
- **Identity and access.** Generic OIDC (Keycloak-compatible), TOTP multi-factor authentication (RFC 6238), WebAuthn skeleton (software P-256 only), and per-tenant isolation with row-level security as defence in depth.
- **A working demo, on synthetic data only.** Try the hosted console: [Live demo — try the console](https://aletheia-proofos-commons.replit.app). Sign in as `caseworker@demo.invalid` with the shared public demo password `ProofOSDemo2026` (synthetic data only). A licensing-decision scenario and a public-benefits-review scenario (both fictional — every person, policy, and document is invented) walk a caseworker, reviewer, and auditor through draft, approval, release, export, verification, and a tamper check. See [`examples/README.md`](examples/README.md).
- **88 documented API routes** ([`docs/API.md`](docs/API.md)) and a web client with an accessible demo page (`#/demo`).

## Try it yourself — live demo or reproducible local demo

**Live demo — try the console:** <https://aletheia-proofos-commons.replit.app>. Sign in as `caseworker@demo.invalid` with the shared public demo password `ProofOSDemo2026`. The hosted demo is the development build running on Replit as a Reserved VM, with synthetic data only; it is not production-ready. The local route below remains available if you would rather run it yourself.

Prerequisites: Node.js ≥ 22.13.0, PostgreSQL 16, Python 3.11+ (only for the independent verifier). These are the exact steps from [`START_HERE.md`](START_HERE.md) — follow that file if anything here differs.

```sh
cp .env.example .env        # then edit it: set the Postgres URLs and secrets
npm ci --no-audit --no-fund # frozen lockfile; never `npm install` for a release build
npm run build               # strict type-check + React bundle + offline verifiers
```

Set up PostgreSQL (roles first, then migrations — the app never migrates as the app role):

```sh
# 1. Create the three roles as a superuser (passwords from your secret store):
psql "$ALETHEIA_POSTGRES_SUPER_URL" -v ON_ERROR_STOP=1 \
  -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
  -f migrations/pg/roles.sql
# 2. Apply migrations as the migrator:
npm run db:migrate
# 3. Re-apply roles.sql (pass 2 applies the grants), then start the key service
#    (required in production; see docs/DEPLOYMENT.md, section 4).
# 4. Initialise and start:
npm run build && node --disable-warning=ExperimentalWarning dist/src/server/cli.js init --admin-email you@your-org.example
npm run dev                 # serves on http://127.0.0.1:8080
npm run db:seed             # synthetic demo users + matters, labelled synthetic
```

Check it is alive: `curl -fsS http://127.0.0.1:8080/api/health`.

**Container route — honest status.** The intended route is `docker compose up` on a normal host, but it has **never run anywhere** — that is the first thing still to prove, and it is tracked as an open item in [`docs/VERIFICATION.md`](docs/VERIFICATION.md). The Dockerfile itself *has* been built and run (via Podman: image `aletheia-proofos-commons:22.0.0`, 246 MB, health and smoke checks passed). Do not treat the container route as verified until `docker compose up` has run on a standard host.

## Verify it independently — no server needed

This is the point of the project: you do not have to trust our claims. The full walkthrough is in [`docs/VERIFICATION_DEMO.md`](docs/VERIFICATION_DEMO.md); it uses only files already in the repository and needs no server, database, or network. In short:

```sh
# A valid signed package verifies under BOTH verifiers:
node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 0; valid=true; trust=trusted-keys-file
# 14 verifiedClaims, 0 unverified, warnings: revocation, synthetic, timestamp

python3 -I verifier/python/aletheia_verify.py tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 0; valid=true; identical claims to the JavaScript verifier

# Flip one recorded decision (PERMIT -> DENY) and both verifiers reject the copy:
python3 examples/licensing-decision/tamper-evidence.py \
  tests/fixtures/tsa/v2-package-cms.json /tmp/v2-package-cms-tampered.json
node verifier/aletheia-verify.mjs /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# exit 1; valid=false
# unverifiedClaims: manifest.coverage, signatures, attestation, evaluations, receipts
```

The results above were executed and recorded on 27 November 2026 (see [`BUILD_VALIDATION.json`](BUILD_VALIDATION.json) and [`docs/VERIFICATION_DEMO.md`](docs/VERIFICATION_DEMO.md)). The tamper demonstration establishes that a one-field change to signed content is caught by both verifiers. It does **not** establish that the recorded statements are factually true — no verifier can do that — or that every consequential event was captured.

The fastest route from "what is this" to "I checked it myself" is [`docs/REVIEWER_FAST_PATH.md`](docs/REVIEWER_FAST_PATH.md) (about an hour, plus build and test time). The hosted console is at <https://aletheia-proofos-commons.replit.app> (sign in as `caseworker@demo.invalid` with the shared public demo password `ProofOSDemo2026`; synthetic data only). The project website — written for non-technical readers — is at <https://demo-adamolekun.github.io/aletheia-proofos-commons/>. Start there for a plain-language overview of what this does and who it is for, the demo video of Santa Barbara Legal Clinic's AgentCounselor Console, an honest list of what is verified and what is not, and a step-by-step page for checking the evidence yourself.

## Validation results — what was actually measured

Everything below comes from BUILD_VALIDATION.json (29 November 2026) and docs/VERIFICATION.md. Where a result was first measured on an earlier version, that is stated.

- **Where it stands:** an early development version — for pilot use with made-up example data only. Not approved for production.
- **Automated test pipeline (GitHub):** fully green seven times — twice at 10 of 10 checks, five times at 11 of 11 (29 November 2026). Two runs that fell short along the way (#47 and #53), and the fixes for them, are recorded in docs/VERIFICATION.md.
- **Outside reviews:** none completed yet. An independent penetration test, a screen-reader accessibility audit, and a cryptography review are all still pending. Until at least those are done, this stays a development build — see docs/VERIFICATION.md for what is verified and what is not.
- **The full test run:** 583 of 585 tests pass, none fail, 2 are skipped — run on our own machines on 29 November 2026, after the latest fixes. The earlier baseline (27 November) was 573 of 574 passing, and the whole suite was also run 20 times in a row on 28 November and passed cleanly all 20 times.
- **Deliberate-error testing:** we plant small errors in the code on purpose, to check the tests catch them. Full result: 55 planted errors, all 55 caught. One run caught 54 of 55 — the survivor turned out to be a timing quirk in the test itself, fixed since; the next run passed, and the checking script fails any run that doesn't catch them all.
- **How much of the server code the tests exercise:** 95.15% of its lines and 85.11% of its decision points — above the 90% and 80% targets we set.
- **How much of the web app code the tests exercise:** 86.9% of its decision points (1,191 of 1,371), measured on our own machines. The automated pipeline confirms we are above the required 80%; its exact percentage was not read from the logs, so 86.9% is the figure we stand behind.
- **Vulnerability scan of the packaged app (Trivy):** passed in the automated pipeline five times — no fixable critical or serious known vulnerabilities in the freshly built package. An earlier local scan of an older package (27 November) listed 49 critical/serious findings; the exceptions we allow are listed in docs/TRIVY_EXCEPTIONS.md. No full scan table was read from the pipeline logs, so any unfixed findings, if they exist, are unconfirmed.
- **Automated security probe (ZAP):** run against the running app on 27 November 2026 — 0 failures, 1 informational warning, 61 checks passed.
- **Evidence-package test cases:** 100 standard test cases, checked by two independently written verification programs — both verify all 100 correctly. These cases date from version 19 and were carried forward through version 21 into version 22.
- **The second verifier's own tests:** 15 pass, 1 skipped. It uses only Python's standard library — no third-party code.
- **Code-safety checks:** automated checks across 99 files found no violations, and a scan of the third-party components included in the app found 0 known vulnerabilities (27 November 2026).

Release v22.0.0 is published at https://github.com/Demo-Adamolekun/aletheia-proofos-commons/releases/tag/v22.0.0.

## Current Limitations

- **Not production-ready.** An early development version. No real client data, ever, in this build.
- **`docker compose up` has never run anywhere.** The Dockerfile builds and runs; the compose route is unproven.
- **No independent human gates yet.** No independent penetration test, no human screen-reader audit, no separate human auth/crypto review. The review packs are ready in [`docs/human-gates/`](docs/human-gates/) and all three gates are pending.
- **The client coverage percentage is a local measurement.** The ≥80% branch gate passed in CI (runs #52 and #54), but the exact CI percentage was not read from the logs; 86.9% branch (1,191/1,371) is the locally measured figure.
- **Playwright end-to-end tests have never run** (no browsers in the validation environment); the licensing demo page and its end-to-end test are written but unexecuted.
- **No pilot partners yet, and no production use.** Nobody is using this in production. Pilot 001 is established (charter dated 1 December 2026) with Santa Barbara Legal Clinic itself as the participant — the Clinic evaluating its own software, not an independent pilot partner — and no pilot sessions have run yet. Any pilot would run on synthetic data only.
- **A hosted live demo exists, with strict limits.** The application is hosted on Replit as a Reserved VM at <https://aletheia-proofos-commons.replit.app>, using synthetic data only. It remains a development build and is not production-ready. The project website is a separate static site, and the local-checkout route above remains available.
- **Trust boundaries are explicit.** A verifier cannot prove recorded statements are factually true, or that every consequential event was captured. A compromised server operator, a dishonest administrator, or anyone with database write access is explicitly **not defended** against — see [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md).
- **Known residual gaps.** Pre-v22 TOTP envelopes stay unbound until re-enrolment; legacy v21 exports carry an unbound revocation list (verifiers warn); TOTP secrets are stored unencrypted at rest; rate limiting is per-process, not distributed; there is no retention delete/purge path yet. Full list: [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) and [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md).

## Founding pilot partners — an invitation

We are looking for **three founding pilot partners** — organisations that make consequential decisions and want to be able to prove them. Legal-aid and public-interest organisations are the ideal first partners, and the welcome is wider: law firms, corporate legal departments, government agencies, court-connected programs, university clinics, healthcare and benefits administrators, and other regulated institutions.

A pilot means: evaluating the software on **synthetic data only**, with your own staff walking the demo scenarios, and telling us honestly where the model breaks. In practice, that looks like this: your staff can start with the [hosted demo](https://aletheia-proofos-commons.replit.app) (sign in as `caseworker@demo.invalid` with the shared public demo password `ProofOSDemo2026`) and can also run the demo on a machine you control; they work through the built-in fictional matters — and, in the controlled-evaluation phase, adapt one scenario to your own workflow using fictional data — then open the exported proof package and verify it themselves with the offline verifier, including a tampered copy and a revoked key, both of which must fail. It does not mean putting real client records in the system, and it does not mean a production deployment. What you get is early access to the evaluation, direct input into what gets built next, and public acknowledgement only if you want it.

If that sounds like your organisation, start with the [pilot partners page](https://demo-adamolekun.github.io/aletheia-proofos-commons/partners.html) — or go straight to the [reviewer fast path](docs/REVIEWER_FAST_PATH.md) and check the software yourself first. There are no pilot partners yet; the first three organisations to complete an evaluation become the founding partners.

A pilot instance is provisioned for one institution at a time (`aletheia pilot-provision`): its own database, its own keys, and named accounts issued through single-use invite links — no shared passwords. By default it runs the deterministic template advisor, offline and advisory only. An institution may instead elect the **Aletheia AI Pilot** configuration, in which the real-AI advisor (Anthropic-backed) drafts and recommends during the pilot under the same Verdict Tests and the same release gate — the election changes who drafts, never who authorizes. Pilot data is synthetic only, and advisor call costs fall to the institution's own key or, where the instance is hosted for it, the hosting account's credits. The public demo always uses the template advisor.

## Developer quick start

```sh
npm ci --no-audit --no-fund   # frozen lockfile; never commit a lockfile change you did not execute
npm run validate              # lint + typecheck + build + full suite + Python verifier + security tests
npm run test:python           # independent Python verifier, standard library only
node verifier/aletheia-verify.mjs   # offline Node verifier (verify-package)
```

PostgreSQL tests need `ALETHEIA_TEST_POSTGRES_URL` set to a disposable database (see [`docs/VERIFICATION.md`](docs/VERIFICATION.md)). The full contributor guide — including the one rule ("Brain may improve; Proof Spine must authorize"), the test and migration rules, and what not to contribute — is in [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md). Documentation is organised by audience in [`docs/README.md`](docs/README.md).

## Research and contribution pathways

- **Reviewers:** [`docs/REVIEWER_FAST_PATH.md`](docs/REVIEWER_FAST_PATH.md) — verify the claims yourself in about an hour.
- **Researchers:** [`docs/ROADMAP.md`](docs/ROADMAP.md) (12-month research plan, every item labelled Guaranteed or Aspirational — nothing here promises production-readiness by a date), [`docs/GAP_ANALYSIS.md`](docs/GAP_ANALYSIS.md), and the baseline audit [`docs/V21_BASELINE_AUDIT.md`](docs/V21_BASELINE_AUDIT.md).
- **Security reviewers:** [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md), [`docs/SECURITY_REVIEW_PACK.md`](docs/SECURITY_REVIEW_PACK.md), and the human-gate packs in [`docs/human-gates/`](docs/human-gates/).
- **Version history:** [`docs/VERSION_HISTORY.md`](docs/VERSION_HISTORY.md) — the lineage from V1 to v22, with the verified numbers and the limits each version's own report stated.
- **Specifications (RFCs):** [`docs/rfcs/`](docs/rfcs/) — 63 proposed extensions to the Proof Spine, every one at maturity **M1 — Specified, not implemented in v22** (the maturity system is [RFC-031](docs/rfcs/031-abstraction-maturity-levels.md)). The registry generated from the documents is at [`docs/rfcs/registry.json`](docs/rfcs/registry.json), served by the application at `GET /api/rfcs`, shown in the app's Specifications view, and published as a [site page](https://demo-adamolekun.github.io/aletheia-proofos-commons/rfcs.html). The RFCs are derived from ChessmanOS, Santa Barbara Legal Clinic's proprietary internal system, which is not open source and is not included in this repository; what this repository contains is Aletheia ProofOS Commons (MPL-2.0) and the design documents derived from ChessmanOS concepts.

Out of scope by design: zero-knowledge proofs, blockchain anchoring, formal verification of critical flows, and "trustless" operation. Propose them as research, not as shipped claims.

## Governance and stewardship

Aletheia ProofOS Commons is stewarded by the **Santa Barbara Legal Clinic**, which builds it for its own accountability problem first and publishes it openly so other small organisations can use and challenge it. The Clinic's official website is [santa-barbara-legal-clinic.replit.app](https://santa-barbara-legal-clinic.replit.app/) (being connected to the Clinic's own domain, santabarbaralegalclinic.com). Decisions are recorded as architecture decision records in [`docs/DECISIONS.md`](docs/DECISIONS.md) (history is annotated, not rewritten). The release decision is the verification gate in [`docs/VERIFICATION.md`](docs/VERIFICATION.md), not any single approval. The code of conduct is in [`docs/CODE_OF_CONDUCT.md`](docs/CODE_OF_CONDUCT.md).

## License

Mozilla Public License 2.0 — see [`LICENSE`](LICENSE). In short: use it, modify it, and ship it, including in larger works; changes to the licensed files themselves must be shared under the same license.

## Security

**Do not open a public issue for a vulnerability.** See [`SECURITY.md`](SECURITY.md) for how to report one privately, what is in scope, and what this software explicitly does not claim to defend against.
