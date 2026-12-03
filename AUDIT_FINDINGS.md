# Audit Findings — public register

**Status:** established 2026-12-03 as part of the Institutional Credibility and
Public Interest Assurance Framework. This register records findings about
Aletheia ProofOS Commons and their remediation status. It is seeded **only**
with findings from the project's own record. **No external finding exists**:
no independent review has been commissioned or performed (see
[`INDEPENDENT_ASSURANCE.md`](INDEPENDENT_ASSURANCE.md)), and nothing in this
register should be read as an external result.

Rules: every entry names its source, the version or commit scope it applies
to, the finding, and the remediation status. Internal findings are labelled
internal. External findings, when they exist, will be recorded in the
reviewer's own words — the Clinic maintains only the remediation status next
to them (see [`REVIEWER_INDEPENDENCE.md`](REVIEWER_INDEPENDENCE.md)).

## Findings

### F-2026-01 — Two verifier gaps found by the whole-package tamper corpus (internal)

- **Source:** internal — the whole-package differential harness and
  leaf-by-leaf tamper corpus introduced in pull request #72, run against the
  project's two verifiers. Differential evidence: 14,950 verification runs
  across both verifiers and both sample packages, with 0 disagreements
  between the JavaScript and Python verifiers.
- **Scope:** the verifiers on main as of the corpus's introduction (the
  finding applies to the verification code the corpus examined; it is not a
  finding about any external review).
- **Finding:** flipping any single recorded value in an evidence package
  should fail verification. Eight flipped values were still accepted. Two
  were genuine gaps: (1) the transparency log's recorded leaf hash was never
  compared against the value the verifier recomputes from the manifest;
  (2) the timestamp token's version field was absent from the comparison set
  the verifier checks. The remaining six are accepted **by design** (fields
  the format deliberately treats as informational or structurally
  unverifiable offline) and are recorded in the corpus as an explicit
  known-uncovered list, so the list cannot silently grow.
- **Remediation status:** fixed in both verifiers, in lockstep, in pull
  request #72 (branch head `eb985571`): the leaf hash is now compared, the
  version field is now in the comparison set, and the corpus asserts that
  the accepted flips are exactly the known-uncovered list. **PR #72 is open
  and not yet merged** as of 2026-12-03; under the repository's rules it
  merges only on a fully green settled CI run. Until it merges, the gaps
  remain present on main and this entry stays open.
- **Classification note:** this finding does not change the project's
  classification (C — development-only / pilot with synthetic data only).

### Standing open items recorded elsewhere

The verification record carries the project's standing open items — for
example the human gates (independent penetration test, human screen-reader
audit, separate human cryptographic review, all pending) and the production
blockers listed in [`docs/VERIFICATION.md`](docs/VERIFICATION.md) and
[`RELEASE_ACCEPTANCE_MATRIX.md`](RELEASE_ACCEPTANCE_MATRIX.md). Those records
are the authoritative entries for those items; they are not duplicated here.
This register gains an entry when a *finding* is made — by a reviewer, a
corpus, or a reproduction report — not for every open task.
