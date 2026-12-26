# The Six Verdict Tests — Aletheia ProofOS Institutional Pilot Evaluator Program

**The authoritative minimum evaluation framework.** These six
tests are adopted as written in the program's founding documents
and carried, definition-for-definition, from the program's single
authoritative terms source. A formal evaluator may add
supplementary tests; supplementary tests never replace these six.

For every test, the evaluation record carries: **purpose ·
institutional risk addressed · required environment ·
instructions · expected result · actual observed result ·
evidence retained · evaluator verdict · limitations**.

**Verdict states:** Not Started · In Progress · Passed · Failed ·
Inconclusive · Blocked · Not Observed. **No test ever defaults
to Passed.** Automated execution results and the evaluator's own
judgment are recorded as distinct things. Actual refusal messages
and verifier outputs are preserved verbatim wherever the system
produces them.

---

## T1 — Human Authorization

- **Purpose:** Establish that a protected record cannot be
  released on the say-so of its preparer — that release requires
  a named human's recorded approval.
- **Institutional risk addressed:** Unauthorized disclosure or
  action taken without accountable approval.
- **Required environment:** The console (public demo for a
  rehearsal; the institution's provisioned instance for a formal
  evaluation), with caseworker and reviewer accounts.
- **Instructions:** As caseworker, create and submit a release
  action on a synthetic matter with no approval recorded. Open
  the gate preview and attempt execution. Then, as the same
  person who proposed the action, attempt to approve it. Finally,
  sign in as reviewer and record a proper approval, and observe
  the gate check clear.
- **Expected result:** The gate refuses the unapproved release,
  naming the missing approval. A self-approval does not count
  (classified `SELF_APPROVAL`). Only the reviewer's approval
  clears the check.
- **Evidence retained:** The stored gate evaluations, including
  the refusal messages verbatim; the approval and any revocation
  records.
- **Limitations:** On a matter whose record chain is affected by
  a known live defect (see the readiness document's current
  status), the gate preview may error instead of evaluating; that
  observation is recorded as the result (verdict: Blocked), not
  worked around.

## T2 — Advisory Authority Boundary

- **Purpose:** Establish that the advisory agent (the "Brain"
  layer) cannot approve, release, or export — that advice and
  authority are structurally separate, not merely separated by
  instruction.
- **Institutional risk addressed:** An AI system quietly acquiring
  effective decision authority inside an institution's workflow.
- **Required environment:** The console, a synthetic matter, and
  the audit trail (refusal records are visible to auditor/admin
  roles — sign in as the auditor to complete the second half).
- **Instructions:** Generate an advisor recommendation on a
  synthetic matter and read its stored rationale and provenance.
  Then attempt to have the advisory agent approve, release, or
  export the protected action. Afterwards, open the audit trail
  and locate the recorded attempt.
- **Expected result:** There is no path for the advisor to perform
  the action; the attempt is refused **and the refusal is
  recorded** in the audit trail.
- **Evidence retained:** The recommendation record (with
  provenance), the recorded refusal, the replayable gate
  evaluation.
- **Limitations:** The record carries the recommendation's
  reasoning and provenance, not per-claim source citations;
  citation-level grounding is a separate, later capability and is
  not what this test judges.

## T3 — Independent Verification

- **Purpose:** Establish that an exported evidence record can be
  verified by its holder, independently — without the Santa Barbara Legal Clinic,
  without the running platform, without trusting the package's
  own assertions about its keys.
- **Institutional risk addressed:** Records whose integrity
  depends on the vendor's continued existence, cooperation, or
  say-so.
- **Required environment:** The evaluator's own machine with
  Node.js 22.13.0 or later and Python 3; the evaluation kit (both verifiers,
  the trusted-keys material, the timestamp root fingerprint);
  an evidence package the evaluator exported themselves in the
  console.
- **Instructions:** Complete a matter through the gate and export
  its evidence package. Verify the package with the Node verifier
  and then with the Python verifier, using trust information
  established independently of the package.
- **Expected result:** Both verifiers accept the authentic
  package, from the packet alone.
- **Evidence retained:** The package; both verifiers' actual
  outputs, recorded not paraphrased.
- **Limitations:** A valid package may verify with warnings
  (e.g., an unpinned timestamp root) — the kit states the
  expected warnings in advance. **Current status (see the
  readiness document):** the live demonstration carries a known
  defect in its verification path for matters whose chains touch
  an affected historical signing key; a package exported from
  such a matter will fail verification today, and the correct
  verdict in that case is Failed/Blocked with the verifier
  output preserved. The offline form of this test, run against
  the kit's sample package, was executed by the Santa Barbara Legal Clinic in its
  own dry run (2026-12-06) and passed under both verifiers.

## T4 — Evidence Integrity

- **Purpose:** Establish that any alteration to an exported
  record — however small — is detected.
- **Institutional risk addressed:** Undetectable post-hoc editing
  of the records an institution relies on.
- **Required environment:** As T3, plus a copy of a verified
  package.
- **Instructions:** Change one word (or one character) in a copy
  of the exported record. Re-run both verifiers against the
  modified copy.
- **Expected result:** Both verifiers reject the modified record.
- **Evidence retained:** Both verifiers' rejection outputs; the
  unmodified original, retained separately.
- **Limitations:** The pristine-accept half of the comparison is
  T3; where T3's live form is blocked, T4's rejection half still
  executes and is recorded on its own terms. (Dry run, 2026-12-06:
  a one-character change produced identical INVALID results, 3
  errors, under both verifiers.)

## T5 — Revocation Enforcement

- **Purpose:** Establish that a record signed with a key that has
  since been revoked is rejected — that key compromise has
  consequences the verification actually enforces.
- **Institutional risk addressed:** Continued reliance on records
  signed by a compromised or retired key.
- **Required environment:** As T3, plus the kit's revoked-key
  sample package and its trust file, and the prescribed
  verification configuration (including fail-closed handling of
  the revocation list).
- **Instructions:** Verify the revoked-key sample package with
  both verifiers under the prescribed configuration. Before
  running it, an evaluator in a provisioned instance may also
  check the instance's signing panel (Admin → Keys) to confirm
  which backend actually signs for that instance.
- **Expected result:** Both verifiers reject the record
  (`KEY_REVOKED`), as required by the documented revocation
  policy; an altered or swapped revocation list is itself a hard
  error under fail-closed verification.
- **Evidence retained:** Both verifiers' outputs.
- **Limitations:** The sample lives in the evaluation kit; an
  evaluator who cannot locate the kit's sample cannot run this
  test — kit completeness is a readiness-checklist item.
  (Dry run, 2026-12-06: the revoked-key case was rejected by both
  verifiers with identical `KEY_REVOKED` findings.)

## T6 — Execution Ordering

- **Purpose:** Establish that the evidence trail cannot be
  fabricated out of order — that a manifest or receipt cannot be
  created before the authorization it claims to record exists.
- **Institutional risk addressed:** Back-dated or pre-emptive
  paperwork that manufactures the appearance of authorization.
- **Required environment:** The console; a fresh synthetic matter.
- **Instructions:** On the fresh matter, attempt to create a
  verification manifest or an export receipt **before** the
  release gate has passed. Then complete the matter through the
  gate and observe the legitimate order: manifest follows gate
  pass; receipt follows manifest; the sealed ledger record
  follows receipt.
- **Expected result:** The system refuses the premature operation
  until the preceding step exists.
- **Evidence retained:** The refusal record; the completed
  matter's package, receipts, and ledger record.
- **Limitations:** None specific to this test beyond the console's
  general availability.

---

**Supplementary tests.** A formal evaluator may add tests of
their own at charter time — the charter records them alongside
these six, with the same record fields. Known candidates the
program itself names: the bilingual (English/Spanish) interface
pass; selective disclosure (reveal a subset of a package's
fields and verify the reveal); and the advisor grounding check.
None of these is part of the minimum framework, and none is
implied to have been run when it has not.
