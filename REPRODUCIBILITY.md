# Reproducibility — the open challenge list

**Status:** published 2026-12-03 as part of the Institutional Credibility and
Public Interest Assurance Framework. This page invites independent engineers
to perform the challenges below **without assistance from Santa Barbara Legal
Clinic**, and to publish their results — including failures — wherever they
choose. Results reported to the project are recorded in the table at the end
of this document, exactly as reported.

**No independent reproduction is on record.** Every result the project holds
today was produced by the Clinic or its agents and is labelled *internal*.
Internal results establish that the Clinic can reproduce its own work
(assurance level A2); they do not establish that anyone else can (A3). That
gap is the point of this page.

Programme status: **Proposed** (invitation published; no external entry yet).

## The challenges

Work from a clean checkout of this repository. The developer quick start in
[`README.md`](README.md) and the reviewer route in
[`docs/REVIEWER_FAST_PATH.md`](docs/REVIEWER_FAST_PATH.md) are the intended
starting points; if either misleads you, that is itself a finding worth
reporting.

| # | Challenge | Required result |
|---|---|---|
| 1 | Build the repository from a clean environment | A successful, documented build (`npm ci`, then `npm run build`) |
| 2 | Start the application on a standard computer | An operational local deployment (README quick start, including the PostgreSQL roles and migrations it describes) |
| 3 | Run the complete PostgreSQL test suite | Independently recorded results (`npm run test:integration` against your own PostgreSQL) |
| 4 | Verify a signed evidence package | A valid package accepted (see "Verify it independently" in the README: both verifiers, no server needed) |
| 5 | Modify signed content | The tampered package rejected by both verifiers |
| 6 | Evaluate revoked signing keys | Correct rejection under the revocation policy (`--fail-closed` treats revocation warnings as failures; see `docs/EVIDENCE_FORMAT.md` §6) |
| 7 | Attempt an unauthorized approval | Authorization denied by the release gate |
| 8 | Attempt to cross institutional (tenant) boundaries | Unauthorized access prevented |
| 9 | Attempt to bypass the advisory restriction | An advisor-originated action cannot execute without the human gate; unauthorized execution prevented |
| 10 | Implement a third independent verifier | Agreement with the published specification ([`docs/EVIDENCE_FORMAT.md`](docs/EVIDENCE_FORMAT.md)) and the conformance vectors ([`docs/spec/`](docs/spec/CONFORMANCE.md)) — the strongest test that the specification is complete enough for an outsider to implement |

## Capstone: the Founder Independence Test

Beyond the individual challenges: obtain the public repository and determine
whether you can, without the founder's involvement — build the application;
deploy it on infrastructure you control; create institutional accounts;
establish authorization policies; generate evidence packages; verify those
packages independently; modify the software; develop a compatible verifier;
redistribute a modified version under the Mozilla Public License 2.0; and
maintain a functioning fork. No mandatory proprietary subscription, private
repository, or authorization from Santa Barbara Legal Clinic should be
necessary. The Commons is meant to be able to survive its founder's
departure; this test is how that claim gets checked rather than asserted.

## How to report

Open an issue or a pull request against this repository, or publish your
report elsewhere and send the link through the contact route on the Clinic's
website. Report the exact commit you worked from, your environment, what you
ran, and what happened — verbatim error messages are more useful than
summaries. Unfavorable results are complete results.

## Independent results

| Date | Reporter | Commit | Challenges attempted | Result |
|---|---|---|---|---|
| — | *No independent entries yet* | — | — | — |

Internal results are **not** entered in this table. The Clinic's own runs are
recorded in [`BUILD_VALIDATION.json`](BUILD_VALIDATION.json) and
[`docs/VERIFICATION.md`](docs/VERIFICATION.md) and are labelled internal
there.
