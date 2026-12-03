# Security Policy — Aletheia ProofOS Commons

## Status

This is a **development build, NOT production-ready — not approved for real use**.
An early development version: pilot use with synthetic (made-up example) data only.
Do not deploy it for real client records. Known live defects and limits
are listed in [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) and
[`docs/VERIFICATION.md`](docs/VERIFICATION.md). This file is the
reporting route, not a claim that the software is secure.

## Supported versions

| Version | Supported |
| --- | --- |
| v22.0.0 | Yes — the only supported version |
| v17–v21 | No — archived lineage, kept for the version history in [`docs/VERSION_HISTORY.md`](docs/VERSION_HISTORY.md); security fixes are not backported |

If you find a vulnerability in an earlier version, check whether it is
still present in v22.0.0 and report it against v22.0.0.

## Reporting a vulnerability

**Do not open a public issue, pull request, or discussion for a
vulnerability.**

Report through one of these paths, in this order:

1. **GitHub private vulnerability reporting** for this repository
   (the repository's **Security** tab → **Report a vulnerability**).
2. **Email** demo.adamolekun@gmail.com, if private vulnerability
   reporting is unavailable or not working.
3. **Fallback:** if neither path works, contact the maintainer,
   GitHub user **@Demo-Adamolekun**, by opening a public issue that
   asks for a private security channel — title it as a security
   contact request and include **no vulnerability details** in
   public. Wait for the private channel before sharing details.

Include in your report:

1. What you did, step by step, against which version/commit (or image digest).
2. What you expected vs what happened, with logs or output.
3. Whether you believe real data is at risk, and how. (There should be
   no real data anywhere in this project — if you find a deployment
   holding real client data, say so; it is not an authorised deployment.)

What happens next: the report is **acknowledged within 5 business
days** (acknowledgment, not a fix — this project is maintained by a
one-person clinic). If you have not received an acknowledgment within
5 business days, escalate via the fallback contact (path 3 above) —
again, with no vulnerability details in public. After acknowledgment
the report is reproduced against the current tree, triaged against
[`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md), fixed (with a
regression test that fails before the fix and passes after), and
disclosed with credit once the fix is available. While this
project is pre-release, fixes land as normal commits with a
[`docs/CHANGELOG.md`](docs/CHANGELOG.md) entry; there is no separate
embargo process yet. Do not assume a fix is silent — check the changelog.

The detailed policy — scope, security model, and dependency/image
security — is in [`docs/SECURITY.md`](docs/SECURITY.md).

## What not to do

- Do not test against a deployment holding real client data. There is
  no such deployment; if you find one, it is not ours to test.
- Do not exfiltrate, retain, or publish data from any deployment you
  probe. Report the vulnerability, not the data.
- Do not use a reported vulnerability to access, modify, or disrupt
  any system. The `seed-demo` command creates demo accounts with
  printed passwords against whatever database is configured — probing
  it against a shared database is misuse, not research.

- **One carve-out (v23 Phase 7, F14):** an institution testing **its
  own provisioned pilot instance** — and only that instance, with the
  accounts issued to its named testers, against the Red-Team
  Checklist, on synthetic data only — is authorised testing, not
  misuse, under the Rules of Engagement
  (`docs/pilot/RULES_OF_ENGAGEMENT.md`). That document is currently a
  **DRAFT pending the OWNER's legal review**; until the review is
  complete and it is published as final, this carve-out is not in
  effect. It never applies to the public demo, to any other
  institution's instance, to the hosting infrastructure, to
  denial-of-service, or to social engineering.

## Scope

In scope: the application server and its HTTP API (`src/server/`),
the release gate and Proof Spine (`core/`, `src/server/proofspine/`),
the verifiers (`verifier/`), the web client (`web/`), the key service
(`src/server/crypto/key-service.ts`), the container and compose files,
and the CI workflows.

Out of scope: the host OS, the Docker daemon itself, the PostgreSQL
server's own vulnerabilities (report those upstream), Keycloak's own
vulnerabilities (report those upstream), and the public TSA PKI.

## What is NOT claimed

- This software has **not** had an independent penetration test, a
  human screen-reader audit, or a separate human auth/crypto review.
  Those three human gates are pending; the review packs are in
  [`docs/human-gates/`](docs/human-gates/).
- The release-signature keystore is file-based by design. An attacker
  who controls the application host or keys can still create
  apparently valid evidence.
- **Explicitly not defended:** a malicious or compromised server
  operator, dishonest users acting within their authority, a dishonest
  administrator, anyone with database write access, and denial of
  service beyond basic login throttling. See
  [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) ("Not defended").
- A verifier cannot establish that recorded statements are factually
  true, or that every consequential event was captured.
