# Human screen-reader audit — checklist and test script (v20; v21 note below)

**Status: PREPARED ONLY — NOT RUN.**
**Date prepared:** 2026-11-22.
**Auditor:** _not assigned; no human audit has been performed._
**Result:** No findings exist yet. Nothing in this file claims a human
screen-reader audit happened. The automated axe run
(`scripts/a11y-check-v21.mjs`, `evidence/v21/interface-a11y-v21.log`) is NOT a
substitute for this audit.

**v21 note (2026-11-23):** the automated prerequisite was re-run on the
v21 final (post-refactor) build and passed — axe WCAG 2.2 AA 0
violations on every page at 1280px and 360px, keyboard-only walkthrough
PASS, 0px overflow at 360px, Spanish pass clean
(`evidence/v21/interface-a11y-v21.log`); walkthrough 14/14
(`evidence/v21/walkthrough/interface-walkthrough-v21.log`). One
script-level finding from the v21 run, for the auditor's awareness:
Chromium reports `activeElement=body` for the single Tab press that
wraps tab order from the last focusable element back to the first (e.g.
the Access tab is the last of 16 tabbables on the matter page as
caseworker); focus is not lost — the next Tab lands on the first element
with a visible outline. The human audit itself is still NOT RUN.

## What the auditor does

The auditor is a person who was not an author of this code, using a real
screen reader (NVDA on Windows or VoiceOver on macOS/iOS) against the
running v20 app with synthetic data only. They work through every flow
below with the screen reader only (display off or ignored), keyboard only,
and record for each step: what was announced, whether the task could be
completed, and every barrier found with its severity.

## Environment the auditor must record

- App version and commit/archive SHA256.
- Screen reader name + version, browser name + version, OS + version.
- Whether the app was run locally (`npm ci && npm run build`, then the
  test server) or against a deployed URL — never production client data.
- Language tested: English first, then the same flows in Spanish
  (language switcher in the top bar / sign-in page).

## Flows (complete each end-to-end by keyboard + screen reader)

1. **Sign in.** Tab to Email, Password, optional authenticator code, Sign
   in. Confirm each field's label is announced, the error on a wrong
   password is announced (role="alert"), and the OIDC and security-key
   buttons are reachable and labelled.
2. **Change password (forced).** Sign in as a user whose password someone
   else set; confirm the forced-change lede is read, all three fields are
   labelled, and the mismatch error is announced.
3. **Matters list.** Confirm the table headers are announced, the empty
   state ("No matters yet.") is read, and opening the new-matter form
   moves focus to the form heading.
4. **Open a matter.** Fill Title / Category / Client name / What happened
   by keyboard; confirm required-field and validation messages are
   announced.
5. **Matter detail — all five tabs** (Work, Client consent, Evidence,
   Timeline, Access). Confirm tab selection is announced (role="tab",
   aria-selected), tab changes move focus sensibly, and each tab's content
   is reachable. In Access, confirm the ethical-wall state and the
   grant/revoke controls are announced.
6. **Draft, submit, approve, release an action.** As caseworker then
   reviewer: confirm the gate checklist announces each condition's
   pass/fail and its plain-language reason, the approval buttons are
   labelled with the revision they decide, and the release outcome
   (permitted / denied with reasons) is announced.
7. **Redaction review.** Confirm highlighted findings are announced as
   findings (not just styled text) and the checkbox labels name the
   finding category and the exact text.
8. **Security page.** Step-up form, OIDC button, TOTP setup (secret is
   announced as text — confirm the otpauth link is reachable), WebAuthn
   registration button and credential list, OIDC link form (admin).
9. **Administration.** People and roles table (checkboxes announce the
   person and role), pending approvals (approve/reject announce the
   action), retention and holds, release policy (table headers announced),
   signing keys (rotate/revoke buttons announce what they request and
   that a second administrator must approve).
10. **Audit.** Hash chains table, system events timeline, security log
    table, metrics text, jobs and outbox.
11. **Policy page.** Policy rules table (headers announced) and the
    "always true" list.
12. **Verify a package.** File inputs are labelled, the key-source radios
    are announced, and the verification report (valid / not valid, problem
    and warning counts, per-check list) is announced via the live region.
13. **Password reset.** Request page and reset page: confirm the
    single-use / 60-minute expiry text is read, and expired / invalid /
    used link states are announced distinctly.
14. **Spanish pass.** Switch to ES and repeat flows 1, 3, 6 and 12;
    confirm no English remains in headings, buttons, labels or notices,
    and that dates/numbers follow Spanish formatting.

## Keyboard-only walkthrough (part of the audit)

- Every interactive element reachable by Tab, in a sensible order, with a
  visible focus indicator at every stop (the automated check in
  `scripts/a11y-check-v20.mjs` covers the sign-in form; the auditor covers
  every page).
- No keyboard traps; dialogs (window.prompt / window.confirm) are
  reachable and escapable; Escape closes nothing that strands the user.
- Skip link: note that the app has no skip-to-content link — the auditor
  must record whether tabbing through the top bar on every page is an
  undue burden (known gap; see below).

## Known gaps the auditor must explicitly test (do not assume)

- The app has **no skip-to-content link**.
- `window.prompt()` / `window.confirm()` are used for reasons and
  confirmations (approvals, consent withdrawal, cancellations, key
  revocation); their screen-reader behaviour varies by browser and must
  be tested, not assumed.
- The document view highlights findings with `<mark>`; the auditor must
  confirm whether the finding category and blocking state are announced.
- The gate checklist uses ✓/✗ glyphs with `aria-hidden="true"`; the
  auditor must confirm the pass/fail state is still announced via text.
- Hash values are shortened visually (`…`) with the full value in
  `title`; the auditor must confirm the full value is reachable.

## Deliverable

A dated, signed report filed under `evidence/v20/` naming the auditor,
the environment above, one row per flow (pass / barrier with severity and
reproduction steps), and a retest for every high/critical finding after
the fix. Until that report is filed, the Interface dimension cannot score
10/10 and `docs/KNOWN_LIMITATIONS.md` must keep the audit as NOT RUN.

## Test script (what to run before the human session)

```sh
npm ci
npm run build
node scripts/a11y-check-v21.mjs   # automated axe, 0 violations required first
node scripts/walkthrough-v21.mjs  # empty / error / loading states
```

If either script fails, fix the findings and re-run before booking the
human audit — the auditor's time is not for catching automated failures.
