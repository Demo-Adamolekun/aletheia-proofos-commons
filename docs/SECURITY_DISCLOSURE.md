# Security Disclosure — Aletheia ProofOS Commons v22

> **Alignment note (2026-12-02):** This document was aligned to the
> repository-root `SECURITY.md` on 2026-12-02. The root `SECURITY.md`
> is the canonical (authoritative) security policy for this project,
> and the detailed policy is `docs/SECURITY.md`. If this document and
> `SECURITY.md` ever disagree, `SECURITY.md` governs.

**Status reminder:** This is a **development build, NOT
production-ready — not approved for real use**. It is an early
development version: pilot use with synthetic (made-up example) data
only. There is no production deployment holding real client data. If
you find a deployment holding real client data, it is not an
authorised deployment — report it through the route below and do not
probe it.

## 1. How to report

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
4. Whether the issue affects the release gate, the verifiers, the
   evidence format, key handling, authentication, or the
   container/Continuous Integration (CI) configuration — this helps
   triage, but do not delay a report to classify it perfectly.
5. How you can be reached for follow-up questions (an email address is
   enough; a real name is not required).

## 2. What not to do

- Do not test against a deployment holding real client data. There is
  no such deployment; if you find one, it is not ours to test.
- Do not exfiltrate, retain, or publish data from any deployment you
  probe. Report the vulnerability, not the data.
- Do not use a reported vulnerability to access, modify, or disrupt any system.
- Do not probe `seed-demo` against a shared database: it creates demo
  accounts with printed passwords against whatever database is
  configured. Probing it against a shared database is misuse, not research.

## 3. Scope

In scope: the application server and its Hypertext Transfer Protocol
(HTTP) Application Programming Interface (API) (`src/server/`), the
release gate and Proof Spine (`core/`, `src/server/proofspine/`), the
verifiers (`verifier/`), the web client (`web/`), the key service
(`src/server/crypto/key-service.ts`), the container and compose files,
and the CI workflows.

Out of scope: the host operating system (OS), the Docker daemon
itself, the PostgreSQL server's own vulnerabilities (report those
upstream), Keycloak's own vulnerabilities (report those upstream),
and the public Time-Stamping Authority (TSA) public-key
infrastructure (PKI).

## 4. Handling expectations

What happens after you report:

1. **Acknowledgement.** The report is **acknowledged within 5
   business days** (acknowledgement, not a fix — this project is
   maintained by a one-person clinic). If you have not received an
   acknowledgement within 5 business days, escalate via the fallback
   contact (path 3 in §1 above) — again, with no vulnerability
   details in public.
2. **Reproduction.** The report is reproduced against the current
   tree. A report that cannot be reproduced is not dismissed
   silently: you will be told what was tried and asked for the
   missing detail.
3. **Triage.** The issue is triaged against `docs/THREAT_MODEL.md`,
   including its "Not defended" list. An issue in a "not defended"
   area (for example, a compromised server operator rebuilding a hash
   chain) is a known limitation, not a new vulnerability — but it is
   still worth reporting if the documentation misstates it, because
   that is a documentation defect.
4. **Fix.** The fix lands with a regression test that fails before
   the fix and passes after it, and a `docs/CHANGELOG.md` entry.
   While this project is pre-release, fixes land as normal commits;
   there is no separate embargo process. Do not assume a fix is
   silent — check the changelog.
5. **Disclosure and credit.** The vulnerability is disclosed with
   credit to the reporter once the fix is available, unless the
   reporter asks not to be named. Credit is given for the report, not
   for the severity: a well-documented low-severity report earns the
   same credit as a severe one.
6. **No bounty.** There is no bug bounty program and no payment for
   reports. Do not submit a report expecting one. What is offered is
   acknowledgement, credit, and a fix.

**What you should expect if the report is disputed.** If the
maintainers conclude the report is not a vulnerability, they will say
why, with reference to the threat model or the code. If you disagree,
you may ask for the reasoning to be recorded in the repository so the
decision is visible. A disputed report is not a failed report.

## 5. Supported versions

| Version | Supported |
| --- | --- |
| v22.0.0 | Yes — the only supported version |
| v17–v21 | No — archived lineage, kept for the version history in `docs/archive/VERSION_HISTORY.md`; security fixes are not backported |

If you find a vulnerability in an earlier version, check whether it
is still present in v22.0.0 and report it against v22.0.0. Supported
means reports are triaged and fixes are made in the current tree and
recorded in the changelog. It does not mean the version is
production-ready — v22.0.0 is a development build, not approved for
real use, and supported-version status does not change that.

## 6. Coordinated disclosure

Disclosure follows the canonical policy in the root `SECURITY.md`:
the report is acknowledged within 5 business days, reproduced,
triaged, fixed with a regression test, and disclosed with credit once
the fix is available. While this project is pre-release, fixes land
as normal commits with a `docs/CHANGELOG.md` entry; there is no
separate embargo process. Do not assume a fix is silent — check the
changelog.
