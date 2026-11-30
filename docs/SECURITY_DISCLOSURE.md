# Security Disclosure — Aletheia ProofOS Commons v22

**Status:** v22, 2026-11-29. This document is the responsible vulnerability
disclosure framework for the project. It extends `docs/SECURITY.md` (the
reporting route) and is consistent with `docs/THREAT_MODEL.md` (what the
system does and does not defend). If this document and `docs/SECURITY.md`
ever disagree, report the disagreement as a documentation defect and follow
`docs/SECURITY.md` until it is resolved.

**Status reminder:** v22 is an early development version — not finished
and not ready for real use: development-only / pilot with synthetic
(made-up example) data only. Not approved for production. There is no production
deployment holding real client data. If you find a deployment holding real
client data, it is not ours to test — report it through the channel below and
do not probe it.

## 1. How to report

**Do not open a public issue for a vulnerability.** The currently published reporting route is GitHub private vulnerability reporting on this repository (see the root `SECURITY.md`); the email route below is a framework placeholder and is not yet live.

Report by email to the project's security contact. The project does not yet
have a dedicated security mailbox, so use this placeholder until the owner
replaces it:

- **Security contact (PLACEHOLDER — the owner must replace this before
  publication):** `security@example.invalid`

That address is intentionally not a real mailbox. It is written here so that
this framework is complete and reviewable, and so that no real person's inbox
is named without their agreement. **The owner must replace it with a real,
monitored address before this document is published as the live disclosure
route.** Until then, report through the repository's published contact (see
the repository "Security" tab when published; until publication, report
through the Mozilla Fellowship contact for this project, as stated in
`docs/SECURITY.md`).

Include in your report:

1. What you did, step by step, against which version/commit (or image digest).
2. What you expected versus what happened, with logs or output.
3. Whether you believe real data is at risk, and how.
4. Whether the issue affects the release gate, the verifiers, the evidence
   format, key handling, authentication, or the container/CI configuration —
   this helps triage, but do not delay a report to classify it perfectly.
5. How you can be reached for follow-up questions (an email address is enough;
   a real name is not required).

## 2. What not to do

- Do not test against a deployment holding real client data. There is no such
  deployment; if you find one, it is not ours to test.
- Do not exfiltrate, retain, or publish data from any deployment you probe.
  Report the vulnerability, not the data.
- Do not use a reported vulnerability to access, modify, or disrupt any system.
- Do not probe `seed-demo` against a shared database: it creates demo accounts
  with printed passwords against whatever database is configured. Probing it
  against a shared database is misuse, not research.
- Do not publish the vulnerability publicly before the fix is available and
  the disclosure is agreed (see §4).

## 3. Scope

**In scope:** the application server and its HTTP API (`src/server/`), the
release gate and Proof Spine (`core/`, `src/server/proofspine/`), the verifiers
(`verifier/`), the web client (`web/`), the key service
(`src/server/crypto/key-service.ts`), the container and compose files, and the
CI workflows.

**Out of scope:** the host operating system, the Docker daemon itself, the
PostgreSQL server's own vulnerabilities (report those upstream), Keycloak's own
vulnerabilities (report those upstream), and the public TSA public-key
infrastructure.

## 4. Handling expectations

What happens after you report:

1. **Acknowledgement.** The report is acknowledged. While the project is
   pre-release and maintained by a small clinic, acknowledgement may take
   days, not hours. If you have not heard back within 14 days, you may send
   one follow-up through the same channel.
2. **Reproduction.** The report is reproduced against the current tree. A
   report that cannot be reproduced is not dismissed silently: you will be
   told what was tried and asked for the missing detail.
3. **Triage.** The issue is triaged against `docs/THREAT_MODEL.md`, including
   the "Not defended" list. An issue in a "not defended" area (for example, a
   compromised server operator rebuilding a hash chain) is a known limitation,
   not a new vulnerability — but it is still worth reporting if the
   documentation misstates it, because that is a documentation defect.
4. **Fix.** The fix lands with a regression test that fails before the fix and
   passes after it, and a `docs/CHANGELOG.md` entry. While the project is
   pre-release, fixes land as normal commits; there is no separate embargo
   process yet. Do not assume a fix is silent — check the changelog.
5. **Disclosure and credit.** The vulnerability is disclosed with credit to
   the reporter once the fix is available, unless the reporter asks not to be
   named. Credit is given for the report, not for the severity: a
   well-documented low-severity report earns the same credit as a severe one.
6. **No bounty.** There is no bug bounty program and no payment for reports.
   Do not submit a report expecting one. What is offered is acknowledgement,
   credit, and a fix.

**What you should expect if the report is disputed.** If the maintainers
conclude the report is not a vulnerability, they will say why, with reference
to the threat model or the code. If you disagree, you may ask for the reasoning
to be recorded in the repository so the decision is visible. A disputed report
is not a failed report.

## 5. Supported versions

| Version | Support |
|---|---|
| v22.0.0 (current release) | Supported. Reports against this release are triaged and fixed as above. |
| v21 and earlier | Not supported for fixes. v21 and earlier versions are retained in the repository history and in `docs/VERSION_HISTORY.md` for reference, but a vulnerability that affects only an earlier version will be fixed in the current version, not backported. If you are running an earlier version, upgrade to v22.0.0. |

Supported means: reports are triaged, fixes are made in the current tree, and
the fix is recorded in the changelog. It does not mean the version is
production-ready — v22.0.0 is an early development version,
development-only, not approved for production, and supported-version status does not change that.

## 6. Coordinated disclosure

The project asks reporters to give the maintainers a reasonable opportunity to
fix an issue before publishing it — 90 days from acknowledgement is a
reasonable default for a small maintainer team, or the date the fix is
available, whichever is earlier. If the maintainers do not acknowledge within
14 days or do not fix within 90 days, the reporter may publish after notifying
the maintainers of the intent to publish. This is a request, not a legal
obligation, and it does not apply to a vulnerability that is already being
actively exploited: in that case, report it immediately and say so in the
report, and the maintainers will prioritize a fix and a public warning over
the normal schedule.

## 7. Placeholders the owner must replace

- **Security contact email** (§1): `security@example.invalid` is a placeholder
  and must be replaced with a real, monitored address before publication.
- **Embargo process:** while the project is pre-release, fixes land as normal
  commits with no separate embargo process. If the project grows to the point
  where coordinated disclosure needs a private embargo (for example, multiple
  deployments to patch), that process must be written here before it is relied
  on — it does not exist today.
