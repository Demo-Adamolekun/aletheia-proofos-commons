# Public benefits eligibility review — synthetic demonstration scenario (secondary)

**All persons, policies, institutions and evidence in this scenario are
fictional and synthetic.** Nothing here is a real applicant, a real benefits
decision or a real document. The applicant "Taylor Sample", the "Meridian State
Benefits Agency" and every reference number are invented for this
demonstration.

## The story

Taylor Sample, a fictional benefits claimant, had their fictional household
benefits reduced after a reported income change they dispute. The fictional
agency's staff must file a fair-hearing request with the agency on the
claimant's behalf, asking that benefits continue while the hearing is pending.
That filing is a consequential release: it may only go out after two reviewer
approvals and a redaction review, under the release policy in force (the
`submit_agency_filing` rule). This is the smaller second scenario: same
machinery as the licensing scenario, fewer steps, no separate consent (the
filing is made on the claimant's behalf under the recorded request, not as a
third-party records release).

## Cast (demo accounts, created by `aletheia seed-demo`)

| Role | Demo account | Does |
| --- | --- | --- |
| Caseworker | caseworker@demo.invalid | Opens the matter, drafts and submits the hearing request |
| Reviewer | reviewer1@demo.invalid | Redaction review + first approval |
| Reviewer | reviewer2@demo.invalid | Second approval (two are required for agency filings) |
| Auditor | auditor@demo.invalid | Exports and independently verifies the evidence package |

Passwords are printed by `seed-demo` and are never written down here.

## Run it (about 10 minutes)

1. **Create the matter.** Title: `SYNTHETIC: SNAP benefits reduction — fair hearing request`.
   Client name: `Taylor Sample`. Category: `Public benefits`. Tick **Mark as
   synthetic demonstration data**. (This is the same matter `seed-demo`
   creates; if it already exists, open it instead of creating a duplicate.)
2. **Select the governance policy.** Open **Release policy** and read the rules
   for `submit_agency_filing`: 2 reviewer approvals, redaction review
   required, consent not required, executor roles caseworker/reviewer.
3. **Advisory recommendation.** On the **Work** tab, ask for a template
   suggestion. For a public-benefits matter the template drafts a fair-hearing
   request. It is labelled "Template, not an AI model": advisory only, offline,
   no commercial AI. Use it as a draft.
4. **Review the procedural requirements.** Open the draft. The release gate
   lists every condition: approvals 0 of 2, redaction review not done.
   Headline: **"Not releasable yet."**
5. **Submit the proposed action → deterministic evaluation.** Submit for
   approval. As reviewer1: clear the redaction review and approve. As
   reviewer2: approve. The gate then reads **"Every condition is met."** —
   status **Authorized**. (One approval alone leaves it denied with
   `INSUFFICIENT_VALID_APPROVALS` — try releasing after the first approval to
   see the denial recorded, then approve again.)
6. **Execute the authorized release.** Release the filing. The server
   re-checks authorization immediately before sending; a signed receipt is
   recorded.
7. **Evidence package + independent verification.** On the **Evidence** tab,
   preview the package manifest, download the evidence package and the public
   keys, close and seal the matter, then verify the package on **Verify a
   package**: expect **Valid: 0 problems**, Signature valid, Signer trusted,
   Integrity valid, Replay successful, Not independently anchored.
8. **Tamper check.** Run
   `python3 ../licensing-decision/tamper-evidence.py <package.json> tampered.json`
   and verify the tampered copy: expect **Not valid**.

## Expected outcomes (machine-readable)

See `scenario.json`: `authorizedPath` (PERMIT, then DELIVERED) and the
single-approval `denialPath` (DENY with `INSUFFICIENT_VALID_APPROVALS`).

## Known gaps

- `seed-demo` seeds this matter already (SNAP benefits reduction, Taylor
  Sample); the scenario reuses it rather than creating a second one.
- `seed-demo` has no production guard: run it only on a demo deployment.
  See `V21_TO_V22_ENGINEERING_AUDIT.md` §2 (D15).
