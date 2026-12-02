<!-- SPDX-License-Identifier: MPL-2.0 -->
# Safe-Harbor Legal Review — Memo for the OWNER's Legal Review

**To:** The OWNER (Ademola Adamolekun), for his legal review and sign-off
**From:** Phase 7 build session (agent-prepared owner-act deliverable), 2026-12-01
**Subject:** Draft safe-harbor wording for pilot red-team testing (F14) — review and sign-off are the OWNER's; this memo does not complete them.

**Status: the legal review has NOT happened.** The Rules of Engagement (`docs/pilot/RULES_OF_ENGAGEMENT.md`) are published in-tree as a **DRAFT marked PENDING LEGAL REVIEW**. Nothing in this memo is legal advice to any institution; it lists the issues for the OWNER's own review as the Clinic's lawyer.

## The two passages, side by side

**A. The draft safe-harbor wording** (OWNER-approved as a draft, 2026-12-01, decision item 4 of the owner-decision pack):

> "Authorised testing: an institution running its own provisioned pilot instance may test that instance, and only that instance, using the accounts issued to its named testers, against the Red-Team Checklist. Testing must use synthetic data only. The following are out of scope: the hosting infrastructure, any other institution's instance, the public demo, denial-of-service, social engineering, and physical access. Stop a test that reaches real data and report it within one business day to demo.adamolekun@gmail.com. Findings reported in good faith under these rules will not be treated as misuse, and the Clinic will not pursue claims against a tester who stayed within them."

**B. The conflicting SECURITY.md passage** (pre-Phase-7 text, "What not to do"):

> "Do not use a reported vulnerability to access, modify, or disrupt any system. The `seed-demo` command creates demo accounts with printed passwords against whatever database is configured — probing it against a shared database is misuse, not research."

The conflict: passage B, read literally, forbids the very probing passage A invites. The Phase 7 change-set reconciles them: SECURITY.md now carries a carve-out for an institution testing **its own provisioned pilot instance** under the Rules of Engagement, while passage B's prohibition stands unchanged for the public sandbox, shared databases, and every other deployment. **Issue for review:** confirm the carve-out's wording in SECURITY.md matches the intended scope of A — no wider, no narrower.

## Issues the OWNER's legal review should decide

1. **Grantor.** The draft names "the Clinic" as the party granting the safe harbor and promising not to pursue claims. Confirm the grantor is **Santa Barbara Legal Clinic**, and that the Clinic is the right legal person to bind (entity form, authority to grant).
2. **Scope.** Confirm the scope is exactly: the institution's own provisioned instance, its named testers' own accounts, the Red-Team Checklist, synthetic data only — and that the exclusions (hosting infrastructure, other institutions' instances, the public demo, denial of service, social engineering, physical access) are complete.
3. **The SECURITY.md reconciliation.** Confirm the carve-out added to SECURITY.md in the Phase 7 change-set correctly subordinates the old "What not to do" passage for pilot instances only, and does not weaken it anywhere else.
4. **Synthetic-data rule and the stop-and-report duty.** Confirm the one-business-day stop-and-report obligation (to demo.adamolekun@gmail.com) is the duty the Clinic wants, and that "reaches real data" is defined tightly enough to act on.
5. **Reporting channel.** Confirm demo.adamolekun@gmail.com is the channel to publish, and who reads it during a pilot.
6. **What the promise covers.** "Will not be treated as misuse, and the Clinic will not pursue claims against a tester who stayed within them" — confirm this is the promise intended (no broader release, no indemnity, no statement about third parties such as hosting providers, whose terms the Clinic cannot vary).
7. **Form of adoption.** Decide whether the reviewed wording is adopted by signature on the pilot charter, by publishing the reconciled SECURITY.md + Rules of Engagement together, or both — and the effective date.

## What happens until sign-off

The Rules of Engagement stay a draft, no institution is invited to test under them, and no institution has been contacted about a pilot at all. Those steps wait for the OWNER.
