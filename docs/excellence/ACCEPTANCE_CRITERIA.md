# Acceptance Criteria — Phase Zero Baseline (EX-2)

**Baseline commit `dc39821e63ddb20262ee28ee5455901de3b442b7` · package 22.0.1 · 2026-12-25**

## Part 1 — Criteria this baseline was produced under (directive §4, reconciliation E-5/E-7)

| # | Criterion | How it is met in this package |
|---|---|---|
| A1 | Exact commit, version, and inspection date recorded | BASELINE.md header: commit `dc39821e63dd`, package 22.0.1, inspection date 2026-12-25; the validation record's own date and internal version are stated alongside, not conflated |
| A2 | Every material claim on the public surfaces carries the §4 field set, or is marked unverified | 56 claims in `evidence/claims_register.json`, each with the full field set (identifier, claim text, version, commit, implementation location, supporting test, supporting evidence, date verified, verification method via evidence locations, known limitations, evidence owner, external validation status) plus CR-1's fields (capability category, property vocabulary, demonstration location, independent reproduction status) |
| A3 | One register only (E-5) | The register lives at CR-1's location (`evidence/claims_register.json` + `docs/CLAIMS_REGISTER.md`); `docs/excellence/CLAIM_REGISTER.json` is a generated view of it. CR-1 had not been built before this run; EX-2 produced the register in CR-1's specified location and format and thereby discharges CR-1's artefact (its CI-automation residue belongs to N-6/DA-1) |
| A4 | Taxonomy: eleven states govern; the eight-state mapping is preserved | Each entry carries `status` (eleven states) and `legacy_status` (eight-state mapping, defined in the register's taxonomy block). The assurance ladder's Deployed vs Verified live distinction is preserved in the `verified_live` field |
| A5 | Discrepancies resolved from implementation evidence; conservative language where uncertainty remains | GAP_ANALYSIS.md D-1…D-10, each with evidence, classification, owning queue item, and the conservative wording that holds until the owner lands |
| A6 | No scores computed or published in this package (E-4) | No rubric score appears anywhere in the package. Prior AI ratings inside BUILD_VALIDATION.json are recorded as present and not inherited (EV-001) |
| A7 | No previous AI ratings inherited as facts | Classifications rest on the artefacts in EVIDENCE_REGISTER.json, each read in this run or cited from a dated programme record; the 2026-12-24 product audit is used as a backbone and updated, never copied forward unexamined (its baseline was 55ffcd3; every row it contributed was re-stated against records at dc39821) |
| A8 | Open PRs inspected to prevent duplicate work | 21 open PRs inventoried; the 19-item pre-programme tail reckoned in GAP_ANALYSIS.md Part 3 (inventory only — no PR is closed or merged by this package) |
| A9 | External states require authenticated external evidence | No claim is classified Externally reproduced or above; the one external exercise on record (EV-012) and the Brightfield drafts (EV-009) are recorded at exactly the weight the assurance register's authentication rule gives them |
| A10 | M0-quarantined constructs appear only as excluded entries | Pattern Integrity Score, Compliance Load Index, and "fractal indexing" appear only in CR-033's guardrail note and GAP_ANALYSIS Part 2's quarantine note — never as capabilities |
| A11 | The two verifiers are never described as two independent institutional audits | CR-006 carries the constraint verbatim in substance; the register's property vocabulary keeps the eight property distinctions, and no claim asserts a property its evidence does not establish |
| A12 | Sequencing (E-7): the baseline never gates window-priority work | This package is documentation and register artefacts only. Its PR opens only on a main that already contains PRs #245 and #246 (the window-priority landings); if they have not landed, the package is held complete in staging rather than inserted ahead of them |

## Part 2 — Standing acceptance criteria this baseline hands forward

These are not new criteria; they are the programme's existing
floors, recorded here because the baseline is where a future
evaluator will look for them. They are never weakened to pass
(Master Directive §12):

1. **Definition of implemented:** merged **and** verified live
   where a live surface exists. Merged is not live; CI green is
   not live verification. (Checklist standing definition.)
2. **Claim discipline:** a public claim may carry only the status
   its evidence supports, in the register's taxonomy; any new
   material public claim is registered in
   `evidence/claims_register.json` before or with the change that
   publishes it (N-6/DA-1 automates the check).
3. **Authorization floors:** zero incorrect authorization grants;
   detect all explicitly encoded mandatory violations in
   deterministic fixtures; precision/recall measured on
   independently generated evaluation datasets; ≥90% branch
   coverage for modified authorization/verification logic, ≥80%
   for new computational modules; 10,000 transactions within
   30 seconds on documented reference hardware; p95 < 500 ms for
   ordinary interactive reads.
4. **Verification floors:** all valid reference packages pass
   independent verification under both verifiers; all deliberately
   altered packages fail; tamper and revocation controls
   discriminate.
5. **External evidence:** an external state (Externally
   reproduced, Independently evaluated, Institutionally adopted,
   Commercially validated) may be entered in the register only
   with an authenticated record in
   `docs/INDEPENDENT_ASSURANCE.md`. Agent-run work is never
   independent evaluation.
6. **Limitations are load-bearing:** no limitation recorded in
   `docs/LIMITATIONS.md`, `docs/KNOWN_LIMITATIONS.md`, or this
   package may be removed because it weakens marketing language
   (directive §2).

## Part 3 — Change record format (directive §20, adopted by this package)

Per the reconciliation's §20 row, the formalized change-report
format is adopted here rather than in a new item. Every completed
change from this package forward reports: original deficiency ·
root cause · files changed · implementation summary · verification
commands · observed results · regression checks · remaining
limitations · evidence location. This package's own run record
follows the format.
