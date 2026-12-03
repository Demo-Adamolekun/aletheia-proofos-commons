# Contributing to Aletheia ProofOS Commons

> **Precedence note (2026-12-02):** This file is a summary and entry
> point only. The detailed guide in `docs/CONTRIBUTING.md` is
> authoritative and governs any contribution. If the two disagree,
> `docs/CONTRIBUTING.md` wins.

Thank you for considering a contribution. This file is the entry point.
The detailed guide — the rules that actually govern a change — is
[`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md). Read it before you open
a pull request. If anything here disagrees with that file, the detailed
guide wins.

## The one rule

**Brain may improve; Proof Spine must authorize.** Any change that lets
an advisor, a client, or a shortcut authorize a release is wrong, no
matter how convenient. If your change touches that boundary, say so in
the pull request description and expect the strictest review.

## Before you start

1. Read [`START_HERE.md`](START_HERE.md), [`docs/VERIFICATION.md`](docs/VERIFICATION.md),
   and [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md). Know what is
   verified, what is blocked, and what is still open before you touch it.
2. Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — especially the
   module boundaries and the architecture tests that enforce them.
3. Check the baseline audit ([`docs/V21_BASELINE_AUDIT.md`](docs/V21_BASELINE_AUDIT.md)
   §5–§6) and the v22 audit
   ([`V21_TO_V22_ENGINEERING_AUDIT.md`](V21_TO_V22_ENGINEERING_AUDIT.md)).
   If your change touches a listed defect, reference its ID.

## The workflow in brief

```sh
npm ci --no-audit --no-fund   # frozen lockfile; never commit a lockfile change you did not execute
npm run validate              # lint + typecheck + build + full suite + Python verifier + security tests
```

- **Tests are load-bearing.** New behaviour needs a test. Do not mock
  the authorization code; the OIDC issuer mock is the labelled
  exception.
- **Do not plead an unverified fact.** Never mark a verification row
  DONE on the basis of a plan, a placeholder, or another version's
  evidence. Update `docs/VERIFICATION.md` (status + evidence + verdict)
  in the same pull request as the evidence, and cite the evidence file.
- **Do not weaken a gate silently.** If a gate must change, the pull
  request says why, what compensating control exists, and who accepted it.
- **Migrations:** add new numbered files under `migrations/pg/`; never
  edit an applied migration.
- **Secrets:** never commit a real credential, private key, or `.env` file.
- **Docs are part of the change.** If your change makes a document
  stale, fix the document in the same pull request.

The full rules — including the defect-fix pattern, the review
requirements, and what not to contribute — are in
[`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md).

## What kind of contribution is this?

- **Bug fix** — use the bug-report issue template; include the version
  or commit, the exact steps, and what you expected vs what happened.
- **Feature** — use the feature-request template; features that touch
  authorization, crypto, the gate, or the evidence format need a
  reviewer who has read [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md)
  and [`docs/CRYPTOGRAPHY.md`](docs/CRYPTOGRAPHY.md) §9.
- **Research question** — use the research-question template; research
  proposals belong in [`docs/ROADMAP.md`](docs/ROADMAP.md) terms
  (Guaranteed vs Aspirational), not as shipped claims.
- **Documentation** — welcome on its own; a documentation change must
  still not state anything the verification record does not support.

## What not to contribute

- Zero-knowledge proofs, blockchain anchoring, formal verification, or
  "trustless" claims — correctly absent, enforced by an architecture
  test. Propose them as research, not as shipped claims.
- A "production-ready" claim while any Tier A verification row is open.
- A pnpm migration without a real committed `pnpm-lock.yaml` produced
  by an executed `pnpm install --frozen-lockfile`.

## Review

Pull requests need a reviewer who did not write the change.
Security-sensitive areas (auth, crypto, gate, evidence format, key
service) need a reviewer who has read the threat model and the
cryptography document. The release decision is the gate in
[`docs/VERIFICATION.md`](docs/VERIFICATION.md), not a pull-request
approval.

## Who can contribute — not only engineers

Participation is not restricted to software developers. The
[`docs/CONTRIBUTOR_COMMUNITY.md`](docs/CONTRIBUTOR_COMMUNITY.md) guide sets out
six pathways — software engineers; security researchers; legal
professionals; academic researchers; accessibility specialists; and civil
society organizations — including ways to contribute without writing code:
authorization and procedural review, accessibility findings, evaluation,
and critique of the published design documents. Whether contributions will
be taken under a Developer Certificate of Origin or a contributor license
agreement is under consideration and undecided; neither is in force, and
this file's existing terms govern until a decision is recorded.

## Conduct and security

- Behave according to [`docs/CODE_OF_CONDUCT.md`](docs/CODE_OF_CONDUCT.md).
- **Do not open a public issue for a vulnerability.** Report it
  privately as described in [`SECURITY.md`](SECURITY.md).
