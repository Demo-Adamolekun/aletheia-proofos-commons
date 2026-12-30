# Accessibility Audit — 2026-12-29

**Scope:** the AgentCounselor console (the web application) and the
project's public site (`site/`), audited against WCAG 2.2 AA as far as
the tooling in the build environment allows.

**Environment:** a local build of the repository's main branch. The
console was built from commit `961694f` (the audit base); `web/` is
unchanged between that commit and the main branch this report lands
on, so the console results cover the current code. The live hosted
demonstration was offline on the audit date (its hosting was suspended
on 2026-12-27), so the audit ran against the local build served by the
project's own test harness, not against the production deployment. A
production re-check is owed when the demonstration is republished.

**Method:** axe-core (WCAG 2a, 2aa and 2.2 AA tags) driven through
Playwright/Chromium, plus keyboard walkthroughs and structural checks
(heading order, landmarks, image alternatives, link text, document
language). The console was audited with the project's own script,
`scripts/a11y-check.mjs`, which signs in through the real form and
audits the login page, the matters list at desktop and 360px widths,
and the administration users tab, with a keyboard walkthrough of the
sign-in flow. The site was audited page by page with the same axe
configuration, a keyboard walkthrough of the landing page, and the
structural checks above.

## Results — console (web application)

| Surface | Result |
| --- | --- |
| Login page (1280px) | 0 axe violations |
| Keyboard walkthrough, sign-in | Tab order reaches the submit control; a visible focus outline (solid, 3px) is present at every stop |
| Matters list (1280px) | 0 axe violations |
| Matters list (360px) | 0 axe violations; no horizontal overflow on login or matters |
| Administration, users tab (1280px) | 0 axe violations |

No console code changes were required: the application's own check
passed as written, and its result is recorded here rather than
re-derived.

## Results — public site

Thirteen of the sixteen pages audited had no axe violations and clean
structural checks (one `h1` per page, no skipped heading levels,
landmarks present, no images without alternatives, no links without
text, `lang="en"` set). Three findings were made and fixed in the same
change that publishes this report:

1. **`site/journey.html` — invalid ARIA table role (critical,
   `aria-required-children`).** A facts block carried `role="table"`
   while its rows carried no row or cell roles and one row contains a
   link. The block is a labelled group of facts, not a data table;
   the role is corrected to `role="group"`, which the content matches.
2. **`site/journey.html` — contrast in the schematic panels
   (serious, `color-contrast`).** The PERMIT and DENIED badges inside
   the dark schematic panels rendered at 2.34:1 and 2.24:1 against
   the panel background, and the highlighted text span at 1.8:1. The
   badge colours are lightened (`#57cc8a`, `#ff9d8a`, ≈8:1 on the
   panel) and the highlight span is given explicit black text
   (≈5.4:1 on its effective background).
3. **`site/pilot.html` — contrast in the console mockups and badges
   (serious, `color-contrast`, 32 nodes, four distinct pairs).** The
   mock console's title bar used the theme's foreground colour as its
   background, rendering white text on a near-white bar (1.14:1); the
   bar now uses the panel colour (≈16:1). The MOCKUP tag's white text
   on its amber background (3.26:1) is now black text (≈6.4:1). The
   `ok` and `info` badge colours, bright theme colours on pastel
   badge backgrounds (1.61:1 and 1.71:1), are replaced with dark
   equivalents (`#17663a`, `#0b5e52`, ≈6:1). Separately, the mock
   consoles are `role="img"` composites with descriptive labels; their
   inner bars and bodies are now `aria-hidden`, so assistive
   technology receives the label rather than the picture's internal
   text. The mockups contain no interactive elements, so nothing
   operable is hidden.

After the fixes, `site/journey.html` and `site/pilot.html` were
re-audited with the same configuration: **0 violations**. The landing
page keyboard walkthrough (first 15 stops) showed a visible focus
outline at every stop.

## What was not checked — limitations

- **No screen-reader audit was performed.** No pass with NVDA, JAWS,
  or VoiceOver — or any other assistive technology — was run, and
  nothing in this report is a screen-reader result. The human gate at
  `docs/human-gates/02-screen-reader-audit-checklist.md` stands at
  pending, unchanged by this audit. Automated checks are not a
  substitute for that audit and are not presented as one.
- **The hosted demonstration was not audited** (offline, above); the
  console results are from a local build in the project's test
  harness, with its test data and test accounts.
- **Coverage is the surfaces named above**, not every console view:
  the console audit follows the project's own script (login, matters,
  administration users tab), and console views outside that script's
  path were not exercised.
- Axe-core checks a subset of WCAG criteria automatically; criteria
  that require human judgement (meaningful sequence in context,
  instructions that do not rely on sensory characteristics alone,
  error-suggestion quality, and others) were not assessed beyond the
  structural checks listed in the method.

## Disposition

The three site findings are fixed in the change that publishes this
report. The console required no fixes. The remaining accessibility
obligation on the record is the human screen-reader audit, which this
report does not discharge.
