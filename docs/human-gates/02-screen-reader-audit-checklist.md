# Screen-reader audit checklist — Aletheia ProofOS Commons v22 (Tier B, human gate B2)

**Status: PENDING — HUMAN GATE NOT RUN. No human screen-reader audit has been performed on v22 (or on any version).**
**Date prepared:** 2026-11-27. **Prepared by:** agent (not a human auditor).
**Code under review:** `aletheia-proofos-commons` v22.0.0, public repo `github.com/Demo-Adamolekun/aletheia-proofos-commons`, main branch.
**Predecessor:** `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md` (v20, updated for v21; PREPARED ONLY — NOT RUN). This pack supersedes it for v22: it keeps the v20/v21 flows, adds the v22 UI changes (§2), and turns the checklist into per-item pass/fail criteria with a results table (§6).
**Automated prerequisite (NOT a substitute):** axe WCAG 2.2 AA, 0 violations on every page at 1280px and 360px, keyboard-only walkthrough PASS, 50 axe runs, 0 violations (`evidence/v21/interface-a11y-v21.log` (v21 evidence, held back from the public repo — see `README.md`); walkthrough 14/14, `evidence/v21/walkthrough/interface-walkthrough-v21.log`). That is v21 evidence on the v21 build. The human audit itself is still NOT RUN — axe does not prove a screen-reader user can complete the workflow (`docs/LIMITATIONS.md` §5).

## 1. Who audits, and how

- The auditor is a person who was **not an author of this code**, using a **real screen reader** (NVDA on Windows or VoiceOver on macOS/iOS) against the running v22 app with **synthetic data only**. Never use production client data.
- Work through every flow below with the **screen reader only** (display off or ignored) and **keyboard only**. For each step record: what was announced, whether the task could be completed, and every barrier found with its severity.
- **Before booking the human session**, run the automated prerequisite on the exact build to be audited and fix what it finds first — the auditor's time is not for catching automated failures:
  ```sh
  npm ci
  npm run build
  node scripts/a11y-check-v21.mjs   # automated axe, 0 violations required first
  node scripts/walkthrough-v21.mjs  # empty / error / loading states
  ```
  Note: these script names are the v21 names carried in `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md`. If v22 renamed them, record the actual script names and commands you ran — do not silently substitute. (See §7, gap 3.)
- **Environment to record:** app version and commit/archive SHA256; screen reader name + version; browser name + version; OS + version; whether the app was run locally (`npm ci && npm run build`, then the test server) or against a deployed URL; language tested (English first, then Spanish — §5.14).

## 2. What changed in v22 (test these as new/changed surface)

From `docs/CHANGELOG.md` (Agent C frontend slice) — all **written but with no live/human verification** in v22:

- New public `#/demo` page (`web/src/pages/Demo.tsx`) — 8-step guided demo, links into `#/matters`.
- ARIA tabs with keyboard support (`web/src/ui.tsx`).
- Manifest preview in the Evidence tab (`web/src/pages/Matter.tsx`).
- Verify status distinctions (`web/src/pages/Verify.tsx`, uses new `report.trust`) — the Verify page now distinguishes signature / signer-trust / integrity / replay / anchoring states; check that each distinction is announced as text, not colour/glyph alone.
- Keyboard-operable findings (`web/src/pages/Action.tsx`).
- **Skip-to-content link + `main` landmark** (`web/src/App.tsx`, `web/src/pages/PasswordReset.tsx`) — this closes the known v20/v21 gap "the app has no skip-to-content link". Verify it actually exists, is the first Tab stop, and works on every page.
- i18n keys in English + Spanish (`web/src/i18n.tsx`).

Known gaps carried from v20/v21 that the auditor must explicitly test (do not assume — `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md`):

- `window.prompt()` / `window.confirm()` are used for reasons and confirmations (approvals, consent withdrawal, cancellations, key revocation); their screen-reader behaviour varies by browser and must be tested, not assumed.
- The document view highlights findings with `<mark>`; confirm whether the finding category and blocking state are announced.
- The gate checklist uses ✓/✗ glyphs with `aria-hidden="true"`; confirm the pass/fail state is still announced via text.
- Hash values are shortened visually (`…`) with the full value in `title`; confirm the full value is reachable.
- One script-level finding from the v21 run, for awareness: Chromium reports `activeElement=body` for the single Tab press that wraps tab order from the last focusable element back to the first (e.g. the Access tab is the last of 16 tabbables on the matter page as caseworker); focus is not lost — the next Tab lands on the first element with a visible outline. Confirm whether a screen reader announces anything useful at that wrap point.

## 3. Demo environment and accounts

Use the same provisioning as the pen-test brief (`docs/human-gates/01-pen-test-brief.md` §§3–4): a normal host (Docker cannot run in the validation environment; `docker compose up` has never run anywhere), `npm run db:seed` for synthetic demo data, app at `http://127.0.0.1:8080`.

Demo accounts (created by `aletheia seed-demo`, `src/server/cli.ts`): `caseworker@demo.invalid` (Casey Caseworker, caseworker), `reviewer1@demo.invalid` (Riley Reviewer, reviewer), `reviewer2@demo.invalid` (Robin Reviewer, reviewer), `auditor@demo.invalid` (Avery Auditor, auditor). **No fixed demo password exists in the tree** — set `ALETHEIA_DEMO_PASSWORD` before seeding, or read the generated password printed once by the seed command. The admin account comes from `aletheia init` (password printed once). Do not invent or publish a demo password in the audit report; record only the method used to obtain it.

Seeded synthetic matters: "SYNTHETIC: Notice to quit — habitability dispute" (Jordan Example), "SYNTHETIC: SNAP benefits reduction" (Taylor Sample), "SYNTHETIC: Professional licensing — accommodation decision" (Alexandra Fictional).

## 4. Screen-reader procedures

### 4.1 NVDA (Windows)

1. Install/start NVDA (record version). Browser: Firefox first, then Chrome if time allows (record both versions). NVDA must be running before the browser is opened.
2. Start with NVDA + Firefox, browse mode on. Use **Tab / Shift+Tab** to move; **Enter/Space** to activate; **H** to move by heading, **F** for form fields, **T** for tables, **B** for buttons, **L** for lists, **D** for landmarks/regions (NVDA landmarks: `D` cycles landmarks in browse mode with the landmarks add-on off — otherwise use Insert+F7 elements list, landmarks).
3. For each flow in §5: read the page top-to-bottom first (NVDA **Insert+Down Arrow**, Say All) to hear the announced structure, then complete the task keyboard-only. Note every place where the announcement differs from the visual content.
4. Forms: press **F** / Tab into each field and record the exact label announced (NVDA announces the associated `<label>`; if it announces only "edit, blank" or a placeholder, that is a failure).
5. Live regions: after each action that changes state (sign-in error, gate outcome, verification report), wait and record what NVDA announces without further keypresses. If nothing is announced, that is a failure of the live region, not a pass.
6. Tables: enter table mode (**T**, then Ctrl+Alt+arrows to move cell by cell) and confirm headers are announced per cell.
7. Tabs: use Tab to reach the tab list, arrow keys to move between tabs (ARIA tabs pattern), Enter/Space to select; confirm `aria-selected` state is announced.
8. Record NVDA speech-viewer output (Tools → Speech Viewer) verbatim for each barrier, with the keystrokes that produced it.

### 4.2 VoiceOver (macOS)

1. Enable VoiceOver: **Cmd+F5** (record macOS + VoiceOver version). Browser: Safari first (record version); Chrome + VoiceOver as a second combination if time allows.
2. VoiceOver keys: **VO = Ctrl+Option**. Navigate with **VO+Right/Left Arrow** (read next/previous item), **VO+Space** to activate, **Tab / Shift+Tab** for keyboard-only focus order, **VO+U** for the rotor (headings, links, form controls, landmarks), **VO+H** for heading navigation in the rotor, **VO+Cmd+H** — use the rotor to verify landmarks and headings structure per page.
3. For each flow in §5: use **VO+U → Landmarks** to confirm the `main` landmark and skip link target, then **VO+U → Headings** to confirm heading order, then complete the task with Tab + VO navigation. Record the exact VoiceOver announcement for each control.
4. Forms: rotor → Form Controls; Tab into each field and record the announced label. If VoiceOver announces only "text field" with no label, that is a failure.
5. Live regions: after each state change, listen for the announcement without moving focus. VoiceOver announces `aria-live="polite"` regions (Verify report uses `aria-live="polite"` — `web/src/pages/Verify.tsx` line ~144); record whether it fires and what it says.
6. Tables: **VO+Cmd+T**-style table navigation (VO+arrows within a table after entering it) — confirm row/column headers are announced.
7. Record the exact VoiceOver utterance (via the VoiceOver caption panel, if enabled) for each barrier, with the keystrokes that produced it.

### 4.3 Keyboard-only rules (both screen readers)

- Every interactive element reachable by Tab, in a sensible order, with a **visible focus indicator at every stop**.
- No keyboard traps; dialogs (`window.prompt` / `window.confirm`) reachable and escapable; Escape closes nothing that strands the user.
- Skip link (new in v22): must be the first Tab stop, must move focus to the main content, and must exist on every page. Record whether tabbing through the top bar on every page is still an undue burden.
- The single-Tab wrap from last to first focusable element (v21 finding, §2): confirm focus is not lost and something sensible is announced.

## 5. Flows to audit (with per-item checks and pass/fail criteria)

**Severity scale:** Blocker (task cannot be completed by a screen-reader user), Major (task completable only with a workaround or with sighted help), Minor (annoyance, task completable, announcement imperfect). **Pass** means every check in the row passed. **Fail** means at least one check failed — name the check.

### 5.1 Sign in

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 1.1 | Email, Password, optional authenticator-code fields | Each field's label is announced on focus; no field announces only "edit, blank" | Label missing, placeholder-only, or wrong label |
| 1.2 | Wrong-password error | Error is announced (role="alert" or live region) without moving focus | Error shown visually only, or announced only after manual navigation |
| 1.3 | OIDC and security-key (WebAuthn) buttons | Reachable by Tab and labelled with their purpose | Unlabelled, unreachable, or label does not name the method |
| 1.4 | Sign-in button | Labelled "Sign in" (or the Spanish equivalent in ES pass) and announces success/failure | Ambiguous label or silent outcome |

### 5.2 Change password (forced)

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 2.1 | Forced-change lede | The lede text is read when the page loads | Lede skipped or only visible |
| 2.2 | Three password fields | All labelled (current/new/confirm or equivalent) | Any field unlabelled |
| 2.3 | Mismatch error | Announced via live region / role="alert" | Visual-only error |

### 5.3 Matters list

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 3.1 | Table headers | Headers announced per cell in table navigation | Headers missing or not associated |
| 3.2 | Empty state | "No matters yet." (or ES equivalent) is read | Empty state silent or announced as an empty table |
| 3.3 | New-matter form | Opening it moves focus to the form heading | Focus stays on the triggering button / goes to body |

### 5.4 Open a matter (create)

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 4.1 | Title / Category / Client name / What happened fields | All labelled; required-field and validation messages announced | Any field unlabelled; validation message visual-only |
| 4.2 | Submission outcome | Success/failure announced | Silent navigation or silent failure |

### 5.5 Matter detail — all five tabs (Work, Client consent, Evidence, Timeline, Access)

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 5.1 | Tab selection | `role="tab"`, `aria-selected` announced; arrow-key tab navigation works (v22 ARIA tabs, `web/src/ui.tsx`) | Tabs announced as plain buttons/links, or selection not announced |
| 5.2 | Tab change focus | Focus moves sensibly on tab change; new tab content reachable | Focus lost (body) or trapped on the tab list |
| 5.3 | Access tab | Ethical-wall state and grant/revoke controls announced with their effect | Wall state or control purpose not announced |
| 5.4 | Evidence tab (v22 manifest preview) | Manifest preview content announced in reading order; hashes reachable in full (see §2 gap) | Preview silent, or truncated hash unreachable |

### 5.6 Primary demo flow — create matter → policy → evidence → advisory → evaluation → authorize/deny → release → verify

This is the end-to-end flow the auditor must complete as **caseworker, then reviewer** (use the seeded accounts; a second reviewer account exists for separation-of-duties checks). Steps, with checks:

| # | Step | Check | Pass criterion | Fail if |
|---|---|---|---|---|
| 6.1 | Create matter | As caseworker, create a synthetic matter (§3) | All fields labelled; creation announced | See §5.4 |
| 6.2 | Policy | Open the Release policy page; read the rules table | Table headers announced; "always true" list announced | Headers missing; rules unreadable |
| 6.3 | Evidence (consent) | Record client consent on the Client consent tab | Consent form fields labelled; scope/recipient announced; submission outcome announced | Unlabelled fields or silent outcome |
| 6.4 | Advisory | Request an advisory recommendation (template advisor) | Recommendation announced as advisory-only; its source labelled | Recommendation announced as an approval/authorization, or source not announced |
| 6.5 | Draft + submit action | Draft a release action; submit it | Draft fields labelled; submit outcome announced | Unlabelled fields or silent outcome |
| 6.6 | Gate evaluation (gate-preview) | Open the gate checklist | **Each condition's pass/fail and its plain-language reason is announced**; ✓/✗ glyphs are `aria-hidden` and the text carries the state | Pass/fail conveyed by glyph/colour alone |
| 6.7 | Approve (authorize) | As reviewer (not the proposer), approve the revision | Approval button labelled with the revision it decides; approval outcome announced; self-approval refusal (if attempted as proposer) announced | Button label does not name the revision; outcome silent |
| 6.8 | Deny path | As reviewer, deny / record a rejection on a second action (or withdraw an approval) | Denial/rejection outcome and reason announced | Denial silent or reason not announced |
| 6.9 | Release (execute) | Execute the approved action | Release outcome (permitted / denied with reasons) announced | Outcome silent, or reasons not announced |
| 6.10 | Verify | Export the evidence package and verify it on the Verify page (§5.12) | Package export announced; verification result announced (see §5.12) | Export/verification silent |

### 5.7 Redaction review

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 7.1 | Highlighted findings | Announced as findings (category + blocking state), not just styled text (`<mark>` alone is not enough) | Finding category/blocking state not announced |
| 7.2 | Finding checkboxes (v22: keyboard-operable) | Each checkbox label names the finding category and the exact text; operable by keyboard (Space) | Label missing category/text, or not keyboard-operable |

### 5.8 Security page (`#/security`, `web/src/pages/Security.tsx`)

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 8.1 | Step-up form | Fields labelled; step-up outcome announced | Unlabelled or silent |
| 8.2 | OIDC button | Reachable and labelled | Unlabelled/unreachable |
| 8.3 | TOTP setup | Secret announced as text; otpauth link reachable; setup outcome announced | Secret not announced as text, link unreachable |
| 8.4 | WebAuthn registration + credential list | Register button labelled; credential list items announced with identifying info | Unlabelled button or anonymous list items |
| 8.5 | OIDC link form (admin) | Fields labelled; outcome announced | Unlabelled or silent |

### 5.9 Administration

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 9.1 | People and roles table | Checkboxes announce the person and the role | Checkbox announces only "checkbox" |
| 9.2 | Pending approvals | Approve/reject buttons announce the action they decide | Button does not name the pending change |
| 9.3 | Retention and holds | Policy/hold controls labelled; hold state announced | State or control purpose not announced |
| 9.4 | Release policy table | Headers announced | Headers missing |
| 9.5 | Signing keys | Rotate/revoke buttons announce what they request and that a second administrator must approve | Second-admin requirement not announced |

### 5.10 Audit

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 10.1 | Hash chains table | Headers + chain state announced; full hash reachable (see §2 gap) | Headers missing or hash truncated without a reachable full value |
| 10.2 | System events timeline | Events announced in order with actor/type/time | Timeline unreadable or out of order |
| 10.3 | Security log table | Headers announced; entries readable | Headers missing |
| 10.4 | Metrics text, jobs and outbox | Content announced as text (not image/canvas) | Content silent or image-only |

### 5.11 Policy page

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 11.1 | Policy rules table | Headers announced | Headers missing |
| 11.2 | "Always true" list | List announced as a list with its items | List not announced as a list |

### 5.12 Verify a package (`#/verify`, `web/src/pages/Verify.tsx`) — audit in depth

This page is the public proof surface; its **verification-state distinctions** are the point of the v22 change and must be announced distinctly.

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 12.1 | Package file input | Labelled (`verify.packageFile`); file chosen is announced | Unlabelled input or silent selection |
| 12.2 | Key-source radios | Each radio announced with its meaning (trusted-keys file vs embedded/untrusted); the untrusted-embedded warning is announced as a warning, not as success | Radios unlabelled, or embedded-keys mode announced as trusted |
| 12.3 | Verification report live region | Report is announced via the live region (`aria-live="polite"` on `.verify-report`) without manual navigation | Report appears visually only |
| 12.4 | Valid vs not-valid distinction | "Valid" and "Not valid" announced with distinct wording; problem and warning counts announced | Valid/invalid conveyed by colour/glyph alone, or counts missing |
| 12.5 | Per-check list | Each check (signature, signer trust, integrity, replay, anchoring — the five status rows in `Verify.tsx`) announced with its pass/fail/neutral state in words | Any row's state conveyed by glyph/colour alone |
| 12.6 | Anchoring distinction | "Anchored" vs "Not anchored" announced distinctly, including when the timestamp/transparency warning is present | Anchored/not-anchored not distinguished in speech |
| 12.7 | Tampered package | A tampered package (see `docs/VERIFICATION_DEMO.md` — flip PERMIT → DENY with `examples/licensing-decision/tamper-evidence.py`) is announced as not valid, with the failing checks named | Tampered package announced as valid, or failing checks not named |
| 12.8 | Incomplete state | An incomplete/partial report is announced as incomplete, not as valid or failed | Incomplete announced as a verdict |

### 5.13 Password reset

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 13.1 | Request + reset pages | Single-use / 60-minute expiry text is read | Expiry/single-use text not announced |
| 13.2 | Expired / invalid / used link states | Each state announced distinctly | States indistinguishable in speech |

### 5.14 Spanish pass

Switch to ES (language switcher in the top bar / sign-in page) and repeat flows 5.1, 5.3, 5.6 and 5.12. Confirm: no English remains in headings, buttons, labels or notices; dates/numbers follow Spanish formatting; and every announcement in §5.1/5.3/5.6/5.12 is in Spanish. Note: deep workflow pages still render English body copy (`docs/ARCHITECTURE.md`) — record exactly which pages/strings remain English rather than passing or failing the whole language.

### 5.15 Demo page (`#/demo`, new in v22)

| # | Check | Pass criterion | Fail if |
|---|---|---|---|
| 15.1 | 8-step list | Steps announced as an ordered list with step numbers and text | Steps not announced as a list, or numbers missing |
| 15.2 | Link to matters | Link announced with its purpose ("Open matters" or equivalent) | Link announced as a bare URL or "link" |
| 15.3 | Skip link + main landmark on the demo page | Skip link is first Tab stop; `main` landmark present in the rotor/landmarks list | Skip link missing or landmark missing |

## 6. Results table (fill in — one row per flow)

Copy this table into the audit report (`evidence/v22/` — directory to be created in the repo when the first report lands; see §8). One row per flow in §5; add rows for individual barriers as needed.

| Flow (§) | Screen reader + browser + OS | Result (Pass / Blocker / Major / Minor) | What was announced (verbatim, short) | Barrier (if any): severity + repro steps | Retest after fix |
|---|---|---|---|---|---|
| 5.1 Sign in | | | | | |
| 5.2 Change password (forced) | | | | | |
| 5.3 Matters list | | | | | |
| 5.4 Open a matter | | | | | |
| 5.5 Matter detail — five tabs | | | | | |
| 5.6 Primary demo flow (6.1–6.10) | | | | | |
| 5.7 Redaction review | | | | | |
| 5.8 Security page | | | | | |
| 5.9 Administration | | | | | |
| 5.10 Audit | | | | | |
| 5.11 Policy page | | | | | |
| 5.12 Verify a package | | | | | |
| 5.13 Password reset | | | | | |
| 5.14 Spanish pass | | | | | |
| 5.15 Demo page | | | | | |
| Keyboard-only walkthrough (§4.3) | | | | | |

## 7. Gaps in this pack (information the tree did not contain)

1. **No auditor is assigned and no audit environment is provisioned.** No named auditor, screen-reader versions, or browser versions are recorded in the tree. The auditor must record them (§1).
2. **The v22 UI changes have no live verification.** *(Update 2026-11-28: partly superseded — the admin e2e is now green in the PG-mode harness (27 steps, 0 console errors) and the licensing slice passed; those are executed checks on the running app, though not browser/Playwright runs. Playwright multibrowser e2e is still NOT RUN.)* The skip link, ARIA tabs, Verify status distinctions, keyboard-operable findings, manifest preview, and Demo page are code changes recorded in `docs/CHANGELOG.md`. A check that fails live is a finding even though the code exists.
3. **Automated prerequisite script names are v21 names.** `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md` cites `scripts/a11y-check-v21.mjs` and `scripts/walkthrough-v21.mjs`. *(Update 2026-11-28: confirmed — both files ARE in the tree under `scripts/`.)* The auditor must record the actual scripts run.
4. **No Spanish screen-reader baseline exists.** The v21 axe run included 4 Spanish pages with 0 violations, but no human Spanish screen-reader pass has ever been recorded. The ES pass in §5.14 is therefore exploratory, not a retest.
5. **The Verify page's exact announced strings are not recorded in the tree.** `web/src/pages/Verify.tsx` uses i18n keys (`verify.statusSignature`, `verify.signatureValid`, etc.); the rendered English/Spanish strings live in `web/src/i18n.tsx` and were not transcribed into this pack. The auditor must quote the actual announced strings in the results table rather than the key names.

## 8. Deliverable

A dated, signed report filed under `evidence/v22/` (directory to be created in the repo when the first report lands) (suggested name `evidence/v22/screen-reader-audit-<auditor>-<date>.md`), naming the auditor, the environment (§1), one row per flow from the table in §6 (pass / barrier with severity and reproduction steps), and a retest for every high/critical (Blocker/Major) finding after the fix. Until that report is filed, the Interface dimension cannot score 10/10 and `docs/LIMITATIONS.md` must keep the audit as NOT RUN.

### B2 sign-off form

- Auditor (name + affiliation):
- Dates of testing:
- Screen reader + browser + OS (NVDA/Firefox, NVDA/Chrome, VoiceOver/Safari):
- Flows completed (login, matters, draft, review, approval, release, delivery, export, settings, Spanish):
- Blockers found (one row per blocker, or "none"):
- Retest result for each blocker:
- Go / no-go for real client data:
- Auditor signature + date:

## 9. Sources (traceability)

- `docs/ACCESSIBILITY_AUDIT_CHECKLIST.md` (v20/v21 flows, known gaps, automated prerequisite), `docs/LIMITATIONS.md` §5, `docs/VERIFICATION.md` (A12), `docs/CHANGELOG.md` (v22 frontend slice), `web/src/pages/Verify.tsx` (status rows, `aria-live="polite"` report), `web/src/pages/Demo.tsx`, `web/src/pages/Security.tsx`, `web/src/pages/Matter.tsx`, `web/src/pages/Action.tsx`, `web/src/App.tsx` (skip link, `main` landmark), `web/src/ui.tsx` (ARIA tabs), `docs/VERIFICATION_DEMO.md` (tampered-package procedure), `src/server/cli.ts` (`seed-demo` accounts).
