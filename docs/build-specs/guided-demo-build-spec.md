# Build Spec — The Five-Minute Guided Demo

**Status:** staged, not built (2026-12-24). Companion inspection:
`INSPECTION.md` in this folder (existing implementation as found, at main
7131603; all file references re-verified at fire time). Queue position,
dependencies, and approval texts: `STAGING-RECORD.md`.

**The directive in one paragraph.** Redesign the five-minute live demo from a
static prose page (`#/demo`, demo.s1–s8) into a guided product experience a
first-time executive or compliance user completes unaided: seven timed
segments that *drive the console's genuine flows* — Integrity Graph +
detection, PCA deliberation, the Proof Spine gate, Governed Execution with a
blocked-then-resolved execution at its center, and independent verification
of a live export — closing with an honest conventional-vs-ProofOS comparison
and a pilot-partner call to action. The principle line runs throughout, in
Demo's words: **"Intelligence may recommend. Human authority must authorize.
Proof must survive."**

**Honesty constraint (binding).** The Decision Authorization, Governed
Execution, and Independent Verification segments run on the genuine flows —
Proof Spine gate, GE orders, export + the real verifiers. Nothing in the
guide simulates a verdict, a refusal, an authorization, or a verification
result: every outcome the user sees is the system's own response, rendered.
Where a flow is broken live (Defect 2, §7), the guide shows what the system
actually returns — it never scripts a pass. Operational functionality and
simulated behaviour are distinguished everywhere: the only "simulated" things
in the journey are the fictional scenario data, and the guide says so.

---

## 1. Journey map

Route: **`#/guide`** — the guided experience. It starts public (Segment 1
needs no sign-in, like `#/demo` today) and walks the user into the console.

| # | Segment | Time | Primary flow (genuine) | Primary role |
| --- | --- | --- | --- | --- |
| 1 | The Problem | 00:00–00:30 | Narrative + sign-in (demo-hint) | — → caseworker |
| 2 | Organizational Intelligence | 00:30–01:15 | Integrity Graph worked example + AOCA detection run | caseworker |
| 3 | Computational Deliberation | 01:15–02:00 | PCA deliberation on the licensing matter (template substrate, labelled) | caseworker |
| 4 | Decision Authorization | 02:00–03:00 | Draft/submit action → gate preview → reviewer approval → PERMIT → execute release | caseworker → reviewer1 |
| 5 | Governed Execution | 03:00–04:00 | GE order: self-authorize refused → dispatch blocked → second person authorizes → dispatch → Executed | caseworker → authorizer role |
| 6 | Independent Verification | 04:00–04:45 | Export the Segment-4 matter's package → verify in-browser → one-character tamper fails | any signed-in role |
| 7 | Institutional Value | 04:45–05:00 | Closing comparison, executive summary, pilot CTA, restart | — |

Segment times are the design budget shown in the progress indicator as
estimates ("about five minutes"), never as a countdown that fails the user.

## 2. Journey state model

Client-side only; no new server state.

- **State:** `currentSegment` (1–7), per-segment status
  (`not-started | active | complete | skipped`), `startedAt`, per-segment
  completion evidence (the record ids the segment produced: finding key,
  deliberation id, action id + gate decision, order key + refusal ids,
  package id + verdict), and the active demo role the segment expects.
- **Persistence:** `sessionStorage` (survives the sign-out/sign-in hand-offs
  and page reloads within the session; dies with the tab — a reviewer who
  closes the tab starts clean, which is the honest default). Resume lands
  on the first incomplete segment with a "Welcome back — you left off at …"
  signpost.
- **Controls on every segment:** Back, Next (enabled when the segment's
  primary action has genuinely completed — see §3), Restart (clears journey
  state; never deletes any record the journey created — records are
  append-only and the guide says so), Skip (marks the segment `skipped`;
  the closing summary names skipped segments plainly). Segments 5's
  blocked→resolved arc and 6's verdict are the journey's evidentiary core:
  they may be skipped like any other, but the completion summary then
  states the journey was not completed in full, and the §9 walkthrough
  requires them unskipped.
- **Progress indicator:** persistent header — segment dots with names,
  elapsed time, estimated remaining time (from the §1 budget), and the
  principle line. Present on desktop and mobile (compact form).
- **Signposts:** every segment panel answers, in order, in plain English:
  **Where you are** (segment name + one-line recap of what has happened so
  far, generated from the completion evidence), **What this is** (the
  function, before any term is named), **Why it matters** (the segment's
  value callout, §6), **What to do** (the one primary action), **What
  happens next**. Terminology rule: a component name (Integrity Graph,
  AOCA, deliberation, Proof Spine, Governed Execution) is introduced only
  *after* the user has seen the function work, as a caption — "What you
  just ran is called …" — never as a heading the user must decode first.

## 3. Per-segment design and genuine-flow mapping

### Segment 1 — The Problem (00:00–00:30)
- Content: one screen. A small organization keeps records it cannot prove:
  a policy says keep case records seven years; the records were purged at
  year three; when the regulator asks, the organization has its own word
  and nothing else. The fictional nature is stated up front (the existing
  `demo.fictional` discipline). Then the promise: "In the next five
  minutes you will watch this system find that contradiction, deliberate
  about it, refuse an unauthorized action, and produce a record you can
  check without trusting it." Principle line displayed.
- Primary action: **Begin** → sign-in panel using the existing demo-hint
  (`GET /api/auth/demo-hint` + the login's autofill pattern) as
  caseworker. No new credential exposure: the guide uses only what the
  demo-hint already publishes.
- Completion evidence: an authenticated session as caseworker.

### Segment 2 — Organizational Intelligence (00:30–01:15)
- The guide renders the worked example in a focused panel (reusing the
  Graph page's node rendering): `policy:retention` (seven years),
  `execution:purge-at-year-3` (purged at year three), the roles and the
  approval that *was* properly recorded.
- Primary action: **Run detection** → `POST /api/v1/graph/detections`
  (the Graph page's own call). The result panel shows the genuine run
  summary (policies/executions scanned) and the one finding:
  `aoca:retention:policy:retention:execution:purge-at-year-3`, rule
  `retention_period`, deadline 2027-01-01 — followed by the caption
  introducing the names (Integrity Graph; AOCA) and a technical-depth
  expander (node keys, versions, fingerprint, the resolution record and
  its disposition history).
- Honesty note: detection is deterministic and re-runnable; re-running
  returns the existing finding (`created: false`) and the panel says
  "already found and on record" rather than pretending a fresh discovery.
- Completion evidence: a detection run id + the finding key.

### Segment 3 — Computational Deliberation (01:15–02:00)
- Context shift, signposted: "Detection found *what* diverged. Now ask
  what to do about a live decision." The licensing matter
  (M-2026-841701) in one paragraph.
- Primary action: **Run a deliberation** → `POST
  /api/matters/:matterId/deliberations` (Matter page's own call). The
  panel renders the six typed roles' contributions with provenance, the
  synthesis, and any dissent shown as dissent (reusing the Matter page's
  Deliberation rendering).
- Honesty labels, non-negotiable in copy: the deliberation runs on the
  **template advisor — not an AI model** (`isAiModel: false` shown, as
  the console already labels it); contributions are advisory only; the
  mandated phrase "Structured rationale and advisor provenance recorded"
  appears; no per-claim citation claim (RFC-072 is not this build).
- Closing beat of the segment: "Advice is now on record. Advice cannot
  authorize anything. Watch." — the bridge to Segment 4.
- Completion evidence: a deliberation id with ≥ 1 contribution and its
  synthesis rendered.

### Segment 4 — Decision Authorization (02:00–03:00)
- On the same licensing matter, following the demo.s5–s6 path the console
  already implements: the caseworker drafts/submits the decision action
  (the guide deep-links the Action page's own forms; it does not
  reimplement them), and the panel shows the gate's live verdict via
  `GET /api/actions/:actionId/gate-preview` rendered with the existing
  `GateChecklist` — checks named, decision DENY with the missing approval
  named. (If the seeded action state differs at fire time, the guide
  uses a guide-created synthetic action on the matter — same flows.)
- **Role hand-off #1 (see §4):** the guide explains *before* the switch —
  "The person who drafted this cannot approve it. You will now sign in
  as the reviewer — a different person. The system enforces this; it is
  not a courtesy." As reviewer1: record the approval (the Action page's
  genuine approval + redaction-review path, including acknowledging the
  scanner's phone-number finding as the scenario intends — the
  acknowledgment is recorded, and the guide says it is).
- The panel then re-reads gate-preview: decision **PERMIT**, checks
  green. Primary action: **Execute the release** → `POST
  /api/actions/:id/execute`; the settled view shows the authorizing
  evaluation (the console's existing settled rendering).
- Completion evidence: action id, the DENY preview and the PERMIT
  preview both observed, the execute receipt.
- **Defect 2 dependency:** gate-preview is a Defect 2 path. This segment
  is built against the real endpoint from the start; it completes only
  when the endpoint genuinely returns decisions (see §7).

### Segment 5 — Governed Execution: the blocked moment (03:00–04:00)
The central moment. Full design in §5.

### Segment 6 — Independent Verification (04:00–04:45)
- Primary action: **Export the evidence package** for the Segment-4
  matter → `GET /api/matters/:matterId/evidence-package` (genuine v2
  package). Then **Check it** → the browser runs `verifyPackage`
  (`core/verify-core.js`, the Verify page's own machinery) against the
  deployment's published trusted keys (`GET /api/keys/trusted`). The
  verdict rendered is the verifier's own: valid/invalid, verified and
  unverified claims listed.
- Second beat: **Change one character** — the guide applies the lab's
  character-tamper pattern to a copy and re-verifies: invalid, with the
  coverage/hash mismatch named. (Reuses the VerificationLabPage tamper
  definitions where practical; the package here is the *live export*,
  not the lab's pinned corpus — the distinction is stated on screen.)
- Technical depth: the standalone verifiers (Node + Python, offline,
  commands + repo links), the transparency log, and "keys you choose to
  trust" — the evaluator's trust choice is a control, as on VerifyPage.
- Completion evidence: package id, the genuine verdict, the tamper
  verdict. **If the genuine verdict is invalid, the segment stops and
  says so** (§7) — there is no path in the code that renders a pass the
  verifier did not return.
- Completion standard for the *segment's genuine claim*: §7's gate.

### Segment 7 — Institutional Value (04:45–05:00)
- The closing comparison (§6 content rules), a three-line executive
  summary generated from the journey's own completion evidence ("You
  watched a contradiction detected… an execution refused… a package
  verified without trusting this system" — with skipped segments named
  as skipped), the principle line as the final line, the pilot-partner
  call to action (§6.2), and **Restart the tour** / **Open the full
  console** exits.

## 4. Role hand-offs — "who has authority" without lying

The demo has no role switcher; roles are separate accounts with one
shared public password. The guide treats each switch as a *taught
moment*, not friction to hide:

- A hand-off is a journey state with its own signpost: who you were,
  who you are becoming, **why the system requires a different person**,
  and what that person can do that the previous one could not.
- Mechanics: sign out → the guide's hand-off screen offers one-tap
  sign-in as the target role, filling the credentials the same way the
  existing demo-hint fill does (email per role; the shared public demo
  password the deployment itself publishes). Journey state survives via
  `sessionStorage`; after sign-in the app returns to `#/guide` at the
  interrupted segment. No credentials beyond the already-public demo
  set are exposed; no session is ever impersonated server-side — the
  switch is a real sign-out and sign-in, and the guide says exactly
  that ("In a production deployment these are different people's own
  accounts and credentials. Here, you play both parts so you can see
  the wall between them.").
- Hand-offs: (1) Segment 4, caseworker → reviewer1 (approval);
  (2) Segment 5, reviewer1 → caseworker (order requester);
  (3) Segment 5, caseworker → the authorizer role (authorization +
  dispatch). The authorizer must be an account that (a) holds
  `executions.write` and (b) is not the requester. At fire time the
  build verifies the seeded roles' permission mapping
  (`src/server/auth/permissions.ts` + seed) and, if no seeded
  non-requester account holds `executions.write`, adjusts the **demo
  seed** so reviewer1 holds it — a seed change, disclosed in the PR,
  never a permissions-model change. Total: three switches, each with a
  stated reason; the §9 walkthrough times them inside the budget.

## 5. The blocked-execution moment (Segment 5, detailed)

Substrate: a Governed Execution order the caseworker creates during the
segment, against a guide-owned demonstration target — applying a new
version to a demonstration graph node created by the guide flow
(connector `apply_node_version`, the connector whose receipt is
**confirmed**; the executed result is then visible in the graph with
lineage). The worked example's canonical nodes are never the target.

The arc, every beat a genuine system response:

1. **Request.** As caseworker: create the order (`POST
   /api/v1/executions/orders`). Panel shows the order in state
   `requested`, and the signpost: "An order is a request. It is not
   permission."
2. **First refusal — self-authorization.** The guide invites the
   requester to try authorizing their own order (`…/authorize`). The
   system refuses (the requester can never authorize their own order).
   The refusal is a record; the panel quotes its reason.
3. **The block — dispatch without authorization.** The guide invites
   the dispatch attempt (`…/dispatch`). The system refuses with
   `EXECUTION_NOT_AUTHORIZED` and records the refusal. **This is the
   central moment.** The panel now answers the directive's five
   questions, each rendered *from the order and refusal records*, not
   from script copy:
   - *What was prevented?* — the order's own intent, quoted from the
     order record (what would have changed).
   - *Which requirement is unmet?* — authorization by a second,
     authorized person; the order's state (`requested`, never
     `authorized`) shown.
   - *What risk was avoided?* — stated structurally and honestly: a
     change to the institution's records executing on one person's
     say-so, with no second check. No invented loss figures.
   - *Who can resolve it?* — a named role (the authorizer role from
     §4), and explicitly *not* the requester.
   - *What must happen?* — that person reviews the exact order and
     authorizes it; any amendment to the intent voids the
     authorization (the GE rule, stated because the record enforces
     it).
4. **Resolution.** Hand-off to the authorizer (§4). The authorizer
   sees the same order, its refusal history visible. Primary action:
   **Authorize** (`…/authorize`). The panel shows the order's status
   change `requested → authorized` — the user *watches the status
   change*, per the directive.
5. **Execution.** **Dispatch** (`…/dispatch`) → state `executed`;
   the receipt is shown with its honest strength: the connector
   receipt for this connector is *confirmed*; the guide never claims
   exactly-once. The segment closes by opening the target node's new
   version in the graph (lineage preserved) — proof the change that
   was blocked minutes earlier is the change that now stands, and
   only because authority was supplied.
- Completion evidence: order key, both refusal records, the
  authorization record, the executed state + receipt.

Failure honesty: if any beat returns something other than the designed
refusal/transition (e.g. a 503), the segment stops, shows the system's
actual response, and marks the journey incomplete at that segment. The
guide contains no fallback narration that describes a refusal the
system did not issue.

## 6. Value callouts and closing content rules

### 6.1 Per-segment value callouts (one line each, structural only)
1. **Problem:** "A record you cannot prove is a record you cannot defend."
2. **Organizational Intelligence:** "The contradiction was in the
   institution's own records. The system found it in seconds, and the
   finding itself is a record."
3. **Deliberation:** "Advice with its reasoning and provenance attached —
   and its disagreements kept, not averaged away."
4. **Decision Authorization:** "No approval, no release. The denial is
   recorded with the same care as the approval."
5. **Governed Execution:** "The block is the product: an unauthorized
   change was stopped by the record, not by someone's vigilance."
6. **Independent Verification:** "You did not have to trust anything
   you were told today. You checked."
7. **Institutional Value:** the principle line.

### 6.2 The closing comparison — content rules (binding on copy)
- **Allowed:** structural contrasts only — where the proof lives
  (inside the vendor's system vs. in a package the institution holds);
  who can check it (the vendor's staff vs. anyone with the standalone
  verifier); what happens when approval is missing (a process
  expectation vs. a recorded refusal); what survives staff turnover
  and time (memory and email vs. a sealed, hash-chained record);
  what the journey itself just demonstrated (the user's own acts in
  Segments 2–6, referenced as *their* experience, not as metrics).
- **Forbidden:** savings or cost figures; time-saved numbers; adoption,
  customer, or user counts; regulatory-compliance guarantees or
  certifications; superiority claims over named products; any number
  not traceable to `BUILD_VALIDATION.json` or to the live journey the
  user just performed.
- **Pilot call to action:** one short paragraph + link to the pilot
  page (`site/pilot.html` / partners surface): an invitation to
  evaluate the platform as a pilot partner / independent technical
  reviewer, in the standing pilot-materials language. **No Mozilla or
  fellowship reference** (standing rule for pilot materials). The CTA
  claims only what is true at ship time; if the verification segment's
  genuine claim is not yet live (§7), the CTA does not run — Slice C
  (§9) carries both together.

## 7. The Defect 2 gate — built against real endpoints, claimed only when true

- Segments 4 and 6 are **built against the genuine endpoints from the
  first slice that touches them** — gate-preview, execute, export,
  `verifyPackage`. There is no mock, fixture, or "demo mode" verdict
  anywhere in the guide's code path.
- The **genuine claim** — presenting Segment 6 as independent
  verification of a live export, flipping the entry so the guide is
  *the* demo experience, and running the pilot CTA — waits on Defect 2
  closing **live**: the audit's acceptance checklist B (gate-preview
  returns named-check decisions, never 503) and C (fresh live export
  verifies `valid: true` under the standalone JS verifier *and* the
  Python verifier; one-character tamper fails) passing in the live
  demo after the republish that carries the Defect 2 fix.
- Per-matter disposition: if M-2026-841701's December 4 chain segment
  proves unrecoverable-by-configuration (the Defect 2 fix run's named
  contingency), Segments 4 and 6 move their arc to a guide-created
  synthetic matter whose chain is entirely post-recovery — every flow
  still genuine — and the spec deviation is recorded in the PR body
  and the walkthrough record. The guide never routes around a broken
  chain silently.
- Until the gate passes, Slices A–B (§9) may ship behind the existing
  entry (guide reachable at `#/guide`, entry unchanged), with Segment
  6's panel carrying the same honesty the console uses today about
  what verifies.

## 8. Documentation and surfaces (same PRs, standing rule)

- **README.md** — "Try it in five minutes" rewritten as the guided
  journey (same five minutes, now actually guided): the segment list,
  the principle line, the genuine-flow statement, and the Defect 2
  status stated as it stands at merge time.
- **Landing page (`site/index.html`)** — "Live demo" links point to
  `#/guide`; the five-minute copy aligns with the journey; the claims
  sweep applies (every "today / live / runs" claim re-checked against
  live behaviour, per audit checklist L).
- **Clinic site** — item 09 ("Guided demo walkthrough — Live today")
  becomes true when Slice C ships; the clinic site is a separate
  Replit app, so its copy confirmation/correction is a named step in
  Slice C's checklist, executed through the clinic site's own route,
  not this repo's PR.
- **`#/demo`** — the existing page becomes a short pointer into
  `#/guide` (its scenario-files section is preserved and linked from
  the guide's technical depth); demo.s1–s8 are retired as the entry
  narrative. No URL dies: `#/demo` continues to resolve.
- **`docs/build-specs/guided-demo-build-spec.md`** — this spec, in the
  build PR.

## 9. Slice plan

Three fireable slices, in order. Each is its own run, PR, and approval
(STAGING-RECORD.md carries the texts).

- **Slice A — Shell + Segments 1–3.** Journey state model, progress
  indicator, signpost components, role hand-off machinery, Segments
  1–3 complete (Problem, Organizational Intelligence on the live
  retention example, Deliberation on the licensing matter), `#/guide`
  reachable, entry unchanged. All three segments' flows are genuine
  and live-verifiable today (Defect 1 closed; PCA merged).
- **Slice B — Segments 4–5 + Segment 6 built.** Decision Authorization
  and the Governed Execution blocked→resolved arc; Segment 6 built
  against the real export/verify endpoints with verdict honesty (§7);
  Segment 7 closing (comparison + summary) present but **without**
  the pilot CTA and without the entry flip. Demo-seed permission
  check for the authorizer role (§4) lands here if needed.
- **Slice C — Entry + claims (gated).** Fires only after Defect 2
  closes live (§7): entry flip (landing + login + nav point to the
  guide first; `#/demo` becomes the pointer), Segment 6's genuine
  claim enabled, pilot CTA on, README + landing final copy, clinic
  item-09 confirmation, the final claims sweep, and the §10 timed
  live walkthrough. 

## 10. Journey test plan

**Automated (in the build PRs):**
- *Unit — journey state* (`tests/unit/guide-journey.test.ts` or the
  house client-test location): reducer/state tests for advance,
  back, skip (marked, named in summary), restart (state cleared,
  records untouched), resume-after-reload (sessionStorage round-trip),
  hand-off interruption and return to the interrupted segment.
- *i18n parity:* every `guide.*` key exists in EN and ES (following
  the existing dictionary discipline); no guide string renders as a
  raw key in either language.
- *E2E — the complete journey* (`tests/e2e/guided-journey.e2e.mjs`,
  on the existing `tests/e2e/e2e-server.mjs` harness pattern): a
  scripted first-time pass — sign in as caseworker → detection run
  finds the retention finding → deliberation seals with provenance →
  action gate-preview DENY (named missing check) → sign in as
  reviewer → approve → gate-preview PERMIT → execute → GE order
  created → self-authorize refused → dispatch refused with
  `EXECUTION_NOT_AUTHORIZED` → sign in as authorizer → authorize →
  dispatch → executed → export package → in-browser verify returns
  the verifier's verdict → tamper copy → invalid. Assertions are on
  the genuine responses at each beat (statuses, decision values,
  refusal codes, verdicts), never on guide-internal state alone.
  The E2E's verification assertions run against the test
  environment's own chains (sound there today); the *live* genuine
  claim is §10's, not CI's.
- *Regression:* existing demo/lab/graph/matter e2e and the full
  suite pass; no existing flow's behaviour changes.

**Timed live walkthrough (§9 of the directive) — after Slice C's
republish:**
- *Protocol:* a first-time user (not Demo, not the builder; a person
  who has never opened the console) is given only the landing page
  link and one sentence: "This is a five-minute guided demo; please
  complete it and tell us what you understood." No coaching, no
  hints; an observer times the full journey and each segment, notes
  every hesitation, wrong turn, and question, and records the device
  (one desktop pass mandatory; one mobile pass mandatory before the
  walkthrough is called complete).
- *The seven acceptance questions* (asked immediately after, from
  what the journey showed; wording derived from the directive's
  segment goals — Demo confirms the wording at fire time):
  1. What problem did the organization in the story have?
  2. What did the system detect, and what record proves the detection
     happened?
  3. What did the advisors recommend, and where did they disagree?
  4. Who authorized the release, and what did the system do before
     that authorization existed?
  5. When execution was attempted without authorization, what exactly
     stopped it, which requirement was unmet, and who could resolve
     it?
  6. How did you check the final record without trusting the system
     that produced it?
  7. What is the one-sentence principle the demo runs on?
- *Pass standard:* the user completes the journey unaided inside
  ~6 minutes (the five-minute budget plus hand-off slack) and
  answers all seven questions correctly in substance. Any missed
  question or coached moment is a build defect against the segment
  that failed to teach it, recorded with the segment's timing in a
  walkthrough record under this programme's files; the fix-and-
  rewalk loop repeats until a clean pass. CI green is never accepted
  as a substitute (standing rule: a defect closes at the live
  standard, not on CI).

## 11. File set

**New**
- `web/src/pages/Guide.tsx` — the guided experience page (segment
  shell, signposts, progress, controls).
- `web/src/guide/journey.ts` — journey state model (segments,
  statuses, persistence, resume, evidence bag).
- `web/src/guide/segments.tsx` — per-segment panels driving the
  genuine flows (may split per segment at implementation if size
  requires; the split is the implementer's, the mapping in §3 is
  not).
- `web/src/guide/handoff.tsx` — role hand-off screens (§4).
- `tests/e2e/guided-journey.e2e.mjs` — the complete-journey e2e (§10).
- `tests/unit/guide-journey.test.ts` — state-model unit tests.
- `docs/build-specs/guided-demo-build-spec.md` — this spec.

**Changed**
- `web/src/App.tsx` — `#/guide` route (public start); Slice C:
  entry routing (login + nav point to the guide first).
- `web/src/pages/Demo.tsx` — Slice C: becomes the pointer into
  `#/guide`, scenario-files section preserved.
- `web/src/i18n.tsx` — `guide.*` string family, EN + ES complete.
- `web/src/styles.css` — guide layout, progress indicator, mobile
  forms.
- `web/src/types.ts` — only if segment panels need shared types
  beyond the existing Graph/Matter/Action/Verify types (expected:
  minimal).
- `site/index.html` — demo links → `#/guide`; five-minute copy
  (Slice C; earlier slices leave the landing untouched).
- `README.md` — "Try it in five minutes" → the guided journey
  (Slice C; Slices A–B carry only the spec's presence in
  `docs/build-specs/` and no public copy change).
- `source-manifest.json` — regenerated on each union tree by the
  repo's generator; never hand-merged.
- `src/server/cli.ts` (seed-demo) — **only if** the §4 permission
  check shows no seeded non-requester account holds
  `executions.write` (Slice B; disclosed in the PR; demo seed only).

**Explicitly unchanged** — the Proof Spine and gate code, GE domain
and routes, PCA deliberation, AOCA, the verifiers, permissions model,
and every existing console page's behaviour. The guide *drives* the
console's flows; it reimplements none of them.

## 12. Technology stack

Per the standing stack record: React + TypeScript frontend; the
guide is client-side over the existing API; no new server capability,
no new dependencies beyond what the repo already carries; EN/ES i18n
through the existing dictionary; tests on the repo's existing
unit + e2e harnesses. Deployment stays the existing Replit publish;
the walkthrough (§10) runs against the published build.
