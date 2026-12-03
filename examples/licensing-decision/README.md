# Licensing decision — synthetic demonstration scenario (primary)

**All persons, policies, institutions and evidence in this scenario are
fictional and synthetic.** Nothing here is a real applicant, a real licensing
decision or a real document. The applicant "Alexandra Fictional", the "Meridian
State Board of Professional Licensing", the evaluator "Dr. Robin Example" and
every address, phone number (555 range) and reference number are invented for
this demonstration.

## The story

Alexandra Fictional, a fictional applicant for a fictional professional
license, asked the fictional Meridian State Board of Professional Licensing for
extra time on its licensing examination, supported by a fictional evaluation
summary. The board's staff must send her a written decision letter. That
letter is a consequential release: it may only go out after a reviewer has
approved it and a redaction review has cleared it, under the release policy in
force. The decision itself is evaluated against declared requirements; the
machinery here proves the *release* was authorized, not that the underlying
facts are true.

## Cast (demo accounts, created by `aletheia seed-demo`)

| Role | Demo account | Does |
| --- | --- | --- |
| Caseworker | caseworker@demo.invalid | Opens the matter, asks the advisor, drafts and submits the decision letter, releases it, exports the package |
| Reviewer | reviewer1@demo.invalid | Redaction review + approval (a second reviewer account, reviewer2@demo.invalid, exists for two-person flows) |
| Auditor | auditor@demo.invalid | Exports and independently verifies the evidence package, replays the decision |

Passwords are printed by `seed-demo` and are never written down here.

## Run it (about 15 minutes)

1. **Open the app → demo environment.** Go to `#/demo` and read the walkthrough,
   then open the matters list.
2. **Open the matter.** On the public demo the matter is pre-seeded: open
   `SYNTHETIC: Professional licensing — accommodation decision` (reference
   M-2026-841701) from the matters list. *Self-hosted fallback:* if your
   deployment was seeded before v22, create it by hand — Title:
   `SYNTHETIC: Professional licensing — accommodation decision`. Client
   name: `Alexandra Fictional`. Category: `Licensing` (added in v22).
   Description: copy `scenario.json` → `matter.description`. Tick **Mark
   as synthetic demonstration data**.
3. **Select the governance policy.** Open **Release policy** and read the rules
   for `send_client_notice`: 1 reviewer approval, redaction review required,
   no consent required, executor roles caseworker/reviewer. For
   `release_records_to_third_party`: 2 approvals, consent required naming the
   recipient, redaction review required.
4. **Submit the evidence.** On the matter's **Client consent** tab, record the
   applicant's written consent for release of records to a third party,
   limited to the recipient **Jordan Advocate (applicant's representative)**,
   evidence reference `Accommodation request AR-2026-0117 (synthetic)`. The
   evaluation summary (`evidence/evaluation-summary.txt`) and the request
   letter (`evidence/accommodation-request.txt`) are the evidence this decision
   rests on; their references are recorded, not their bodies. Note the consent
   deliberately names a different recipient than the denial path in step 9 —
   that is what makes the denial path fail the consent check.
5. **Advisory recommendation.** On the **Work** tab, ask for a template
   suggestion. It is labelled "Template, not an AI model": advisory only,
   offline, no commercial AI. It cannot approve, authorize or release
   anything. Use it as a draft. In a Aletheia AI Pilot configuration, this
   is the step where the live Aletheia AI advisor (Anthropic-backed) drafts
   the recommendation instead — under the same advisory-only boundary;
   the public demo always uses the template advisor.
6. **Review the procedural requirements.** Open the draft. The release gate
   lists every condition and its state: approvals 0 of 1, redaction review not
   done. The headline reads **"Not releasable yet."** Edit the draft into the
   decision letter in `scenario.json` → `authorizedPath.draftContent`
   (it contains the fictional phone number 555-014-2287, which the redaction
   scanner will highlight).
7. **Submit the proposed action → deterministic evaluation.** Submit for
   approval. As the reviewer: acknowledge the phone-number finding as intended
   (it is the office intake line in this fiction), clear the redaction review,
   approve with a rationale. Back as caseworker, the gate now reads
   **"Every condition is met."** — status **Authorized**.
8. **Execute the authorized release.** Release to Alexandra Fictional. The
   server re-checks authorization immediately before sending; a signed receipt
   (ExportReceipt) is recorded.
9. **Denial path.** Draft a second action: release records to a third party
   (the fictional "Meridian Board Records Office") with no consent recorded
   for that recipient (the step 4 consent names Jordan Advocate instead) and
   no approvals. Submit and release: the gate returns
   **Denied**, with reasons (no reviewer approval, no redaction review, the
   consent on file names a different recipient), and the denial is recorded in
   the evidence. Cancel that action afterwards.
10. **Evidence package.** On the **Evidence** tab, preview the package
    manifest (signed VerificationManifest: matter reference, export mode,
    per-collection entry counts), then download the evidence package and the
    public keys. Close and seal the matter with a closing note to record the
    MatterLedgerRecord.
11. **Independent verification.** On **Verify a package**, verify the package
    with the downloaded keys file. Expect **Valid: 0 problems** and the status
    block: Signature valid, Signer trusted, Integrity valid, Replay
    successful. Note the anchoring line: **Not independently anchored** — this
    deployment has no pinned timestamp/transparency anchor, and the UI says so
    instead of implying otherwise.
12. **Replay.** On the delivered action, replay the authorizing decision:
    **Replay matched the recorded decision.**
13. **Tamper-detection demonstration.** Run
    `python3 tamper-evidence.py <downloaded-package.json> tampered-package.json`,
    then verify `tampered-package.json` on the Verify page. Expect
    **Not valid** with errors — Signature invalid / Integrity failed — and the
    status block to say so. The original package still verifies.

## Expected outcomes (machine-readable)

See `scenario.json`: `authorizedPath` (PERMIT, then DELIVERED) and `denialPath`
(DENY with `APPROVAL_MISSING`, `REDACTION_REVIEW_MISSING` and
`CONSENT_RECIPIENT_MISMATCH` — the UI shows the server's plain-language
reasons, whatever their codes).

## Known gaps (recorded for the server owners)

- `seed-demo` seeds this matter in v22 (category `Licensing`); on a
  pre-v22 deployment it is created by hand from this file.
- The template advisor has no licensing-specific text; its generic letter is
  edited into the decision letter in step 6. (In a Aletheia AI Pilot
  configuration the live Aletheia AI advisor (Anthropic-backed) drafts the
  recommendation at step 5 instead, under the same advisory-only boundary;
  the public demo always uses the template advisor.)
- `seed-demo` refuses to run when `NODE_ENV=production` unless
  `ALETHEIA_ALLOW_DEMO_SEED=1` is set (v22, audit D15 guard); run it only
  on a demo deployment.
