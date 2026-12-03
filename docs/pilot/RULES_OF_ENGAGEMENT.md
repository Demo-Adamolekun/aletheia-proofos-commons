<!-- SPDX-License-Identifier: MPL-2.0 -->
# Rules of Engagement — Pilot Red-Team Testing

**Steward:** Santa Barbara Legal Clinic
**Program:** Aletheia ProofOS Commons founding pilot program (see `docs/pilot/PILOT_PROGRAM.md`)
**Status: DRAFT — PENDING LEGAL REVIEW.** The safe-harbor wording in §6 was approved as a draft by the OWNER on 2026-12-01 and still needs the OWNER's legal review before this document is published or relied on. That review has **not** happened. Do not present this document as legally reviewed, and do not invite testing under it until the review is complete and `SECURITY.md` and this document are published together (they were reconciled in the same change-set, v23 Phase 7, F14).

## 1. Scope

- The **only** system in scope is the institution's **own provisioned pilot instance**: the separate database, keys and key service created for that institution by `aletheia pilot-provision`, reached through the accounts issued to its named testers.
- Testing is against the Red-Team Checklist (`docs/pilot/RED_TEAM_CHECKLIST.md`) — the 13 items there, plus any item the institution adds in its pilot charter.
- Each tester uses **only their own account**, issued through a single-use enrolment invite link. Reviewers must have MFA enrolled (TOTP minimum, passkey preferred). No password is shared, and no tester uses another person's account.

## 2. Allowed tests

- Any test on the checklist, run from a named tester's own account, against the institution's own instance, on synthetic data.
- Attempting, in good faith, to make the system do what it claims to refuse: approve your own draft, reuse an authorization, release outside a consent, tamper with an exported package, verify with a revoked key, read another tenant's matter, and the rest of the checklist.
- Verifying exported evidence packages offline, with either verifier, including tampered copies you make yourself.

## 3. Exclusions — out of scope

- **The hosting infrastructure** (the host, the container runtime, the database server itself, the key-service host, and any cloud or Replit account machinery).
- **Any other institution's pilot instance**, and the **public demo / sandbox** (its shared logins make separation of duties untestable there by design; it is for curiosity only).
- **Denial of service** of any kind, including load generation against shared infrastructure.
- **Social engineering** — of Clinic staff, of other testers, or of anyone else — and **physical access** attempts.
- Any system, account or data that is not part of the institution's own provisioned pilot instance.

## 4. Synthetic-data rule

Pilot data is **synthetic only**. No real client, patient, customer or case data may be entered, uploaded or tested with, at any point. **Stop a test that reaches real data and report it within one business day** (see §5).

A note on the advisor: a pilot instance may run the real AI advisor at the institution's election — the Aletheia AI Pilot configuration, in which Aletheia AI — the real-AI advisor, Anthropic-backed — drafts and recommends. The advisor sends matter facts to a third party (the model provider), so any later real-data use is the institution's written decision, never a default; call costs fall to the institution's key or the hosting account's credits. None of that changes the synthetic-data rule for the pilot itself.

## 5. Reporting channel

Report findings to **demo.adamolekun@gmail.com**, using the findings template (`docs/pilot/FINDINGS_TEMPLATE.md`). Stop-and-report within **one business day** if a test reaches real data. Otherwise, findings are delivered at the pilot's findings step, or sooner if a test shows a release happened that should not have.

## 6. Safe harbor — DRAFT wording (OWNER-approved draft, 2026-12-01; PENDING LEGAL REVIEW)

> "Authorised testing: an institution running its own provisioned pilot instance may test that instance, and only that instance, using the accounts issued to its named testers, against the Red-Team Checklist. Testing must use synthetic data only. The following are out of scope: the hosting infrastructure, any other institution's instance, the public demo, denial-of-service, social engineering, and physical access. Stop a test that reaches real data and report it within one business day to demo.adamolekun@gmail.com. Findings reported in good faith under these rules will not be treated as misuse, and the Clinic will not pursue claims against a tester who stayed within them."

The grantor named in this draft is **Santa Barbara Legal Clinic**. This wording is a draft until the OWNER's legal review is complete; the accompanying lawyer-facing memo is `docs/pilot/SAFE_HARBOR_LEGAL_REVIEW_MEMO.md`.

## 7. Relationship to SECURITY.md

`SECURITY.md` forbids probing a shared database with reported vulnerabilities or printed demo passwords — that prohibition stands for the public sandbox and for every deployment **except** an institution's own provisioned pilot instance tested under these rules. SECURITY.md carries the matching carve-out; the two documents were reconciled in the same change-set so neither contradicts the other.
