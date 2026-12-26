# Known Failures — Aletheia ProofOS Commons

**EX-8 validation document set · Master Execution Directive §9**

The register of the project's known failures, each with its evidence
and its current disposition. An entry leaves this register only when
its resolution is verified and recorded; resolved entries are kept,
marked with their resolution, so the history of a failure is not lost
when the failure is.

## Open

### KF-01 — OpenSSF Scorecard workflow fails before analysis

The Scorecard workflow's runs fail at the step that pulls the
scorecard-action container image (`gcr.io/openssf/scorecard-action:v2.4.0`),
before any analysis executes — four consecutive runs on main
(2026-12-26: on merges `816a13e`, `9ae5fc6`, `4b0778b`, `2e96eef`).
The workflow carries no manual-dispatch trigger; the next scheduled
run is Monday 04:30 UTC. Disposition: the Scorecard badge and its
limitations line remain held until a first completed successful run
exists. No score is claimed.

### KF-02 — Deployment security scan reports package versions absent from the project

The hosted demonstration's deployment security scan reports critical
findings for three Python packages at versions (certifi 2026.7.22,
anyio 4.9.0, idna 3.9.0) that a full diagnostic showed exist nowhere
in the project: the requirements floors sit above them, every
workspace environment resolves above the floors, and the deployment's
Python use is a standard-library-only helper. The scan appears to
read the platform's deployment-provisioned environment, which the
workspace cannot edit, and the platform's interface offers no
dismissal control for dependency findings. The findings remain
recorded as Unresolved in the deployment's Security Center.
Disposition: on the owner's recorded decision (2026-12-26), one
publish proceeded with the publish-block setting temporarily off;
the setting was re-enabled immediately after and its re-enablement
verified (a subsequent publish attempt was blocked at the security
stage). The findings themselves were not dismissed or altered.

### KF-03 — A fourth active key on the live trust surface has no established provenance

The live demonstration's trusted-keys surface shows a fourth active
key (fingerprint beginning `45e69cb4`, valid from 2026-11-30) beyond
the three keys in the project's record. The internal evaluation of
2026-12-26 recorded the observation; its provenance was not
established, and no test in that evaluation turned on it.
Disposition: open, recorded; any future key-history work must account
for it explicitly.

### KF-04 — Webhook HMAC is asserted for header presence only

The webhook delivery signature (`x-aletheia-signature`, HMAC-SHA-256)
is tested for header presence on delivery. No test recomputes the
HMAC over a delivered body and compares it, and no receiver-side
verification code exists in the repository — by the shared-secret
design, verification is the receiver's operation. Recorded in
`docs/assurance/CRYPTOGRAPHY_INVENTORY.md` (§2.3). Disposition: open;
the gap is stated wherever the inventory is cited.

### KF-05 — Cloud key-management paths are not live-tested; no hardware token has been tested

The AWS KMS signer adapter is stub-tested only (its live path is
blocked on an operator AWS account and has not been live-tested); the
generic cloud KMS signer is mock-tested only; and no hardware
PKCS#11 token has been tested — the key-service tests use SoftHSM2, a
software token. Recorded in
`docs/assurance/CRYPTOGRAPHY_INVENTORY.md`. Disposition: open; claims
for the PKCS#11 work are interface language only.

### KF-06 — Tier B human gates have not been performed

The independent penetration test, the human screen-reader audit, and
the separate human authentication/cryptography review have packs
ready (`docs/human-gates/`) and have not been performed by the humans
they require. Disposition: open; they are recorded as pending
everywhere they are referenced, never as passed, and they gate any
production use (`docs/LIMITATIONS.md` §1).

### KF-07 — `docker compose up` has never run in the validation environment

Kernel-level restrictions in the validation environment (network
namespace and overlay-mount denials) have prevented the compose stack
from running there in any version to date. The image was built and
run via Podman in that environment and is built, composed, and
scanned in the Production CI Docker check on every change.
Disposition: open as an environment limitation; recorded in
`docs/LIMITATIONS.md` §4.

### KF-08 — Two forms of the internal evaluation's tests were not executed

In the internal evaluation of 2026-12-26: T2's live-fire form (the
disposable-database adversarial audit, `scripts/audit-advisory-airlock.mjs`)
was not run — no disposable PostgreSQL was available to that run —
and T6's forced pre-gate attempt was not separately driven. Both are
stated in the evaluation report's Limitations. Disposition: open;
the executed routes and their results stand as recorded, and the
unexecuted forms are not represented as performed.

### KF-09 — Human comprehension and mobile passes have not been performed

The guided demonstration's timed walkthrough of 2026-12-26 was a
scripted run (full completion, ~62 seconds of system time). The
human comprehension pass (a person new to the console, unaided) and
the mobile pass have not been performed. Disposition: open; the
scripted result is not a substitute and is not cited as one.

## Environmental — recurring, dispositioned

### KF-10 — CI registry image-pull failures

Production CI jobs intermittently die at container-image pull —
public.ecr.aws returning "Data limit exceeded", and Docker pulls
failing with exit code 1 — before checkout or any test execution
(observed across many runs, e.g. PR #243's and PR #245's suites and
the Section 10 runs of 2026-12-25). Disposition: the failure
annotations are read for every affected run; a job that died at pull
is neither a test failure nor a pass, and the merge criterion is the
final per-name picture, in which every check name holds a genuine
success on the head (the same-head twin run, or a re-run).

### KF-11 — Sandbox-local test failures in restricted virtual machines

A small class of tests (the SoftHSM/CMS environment class and a
loopback-bind expectation) fails in restricted local sandboxes while
the same tree passes in CI; the class was proven pre-existing on a
pristine main during the Section 10 union verification (failure sets
byte-identical on both sides). Disposition: recorded per run; local
results are reported against the pristine-tree comparison, never
silently.

## Resolved

### KF-12 — Defect 2: event-key-history corruption on the live demonstration

The live deployment's trusted-key history carried a corrupted entry,
so per-matter verification against the deployment's own keys could
not complete. Resolved live on 2026-12-26 (deployment `658c9ce5`):
the missing migration-bookkeeping record was entered through the
platform's database tooling, no schema was dropped, and the full
per-matter re-verification checklist passed (see
`VALIDATION_HISTORY.md`). The recovered-keys artefact is preserved
byte-exactly through every workspace sync.

### KF-13 — Advisor-science CI failures (Statsmodels / CVXPY)

The science service's first recorded CI gate failed five tests:
Statsmodels `conf_int()` returning an ndarray where the code expected
a frame, and CVXPY's ECOS_BB solver no longer bundled. Resolved by
PR #258 (positional indexing; the `ecos` dependency restored; one
fixture-seed correction, test-only). The gate then ran green
(run 51948685726, 9/9, 2026-12-26), and the service's claim moved to
Internally tested (PR #260).

### KF-14 — Section 10 unit failure: source manifest regenerated on an unbuilt tree

PR #243's unit suite failed on exactly one test (RFC-063): the
source manifest omitted the build-generated TSA fixtures because it
had been regenerated on an unbuilt tree. Resolved by regenerating
the manifest on a built tree (the 14 fixture entries restored, no
existing hash changed); Unit then passed in both suites on the new
head. Standing rule recorded: the manifest is regenerated only on a
built tree.

### KF-15 — Guided tour Segment 5 could not start on the live deployment

The seeded demonstration graph lacked the worked example's proof
node (`proof:retention-pkt`), so the tour's fifth segment stopped.
Resolved on the live deployment on 2026-12-26 by creating the node
through the genuine API as the canonical example defines it; a cold
re-run of the tour then completed in full. Standing note: any future
demonstration re-seed must include that node.
