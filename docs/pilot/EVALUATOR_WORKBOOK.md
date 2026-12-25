# Evaluator Workbook — the hands-on evaluation circuit

**Purpose.** The step-by-step record an evaluator works through
in one sitting: the acceptance walk, the six Verdict Tests, and
the closing checks. Each step records what was expected, what
was observed, and the evidence kept. Realistic time for the full
circuit, first time through, reading as you go: **about 2 to
2½ hours**.

**Setup.** You will use: the console (your provisioned instance,
or the public demo for a rehearsal) with the accounts issued to
you; and your own machine with Node.js 22.13.0 or later and Python 3 for the
offline verifiers (T3–T5). Record the build you are evaluating
before you start:

| Field | Value |
|---|---|
| Software version / git commit (from the charter) | |
| Instance (pilot instance address, or "public demo — rehearsal") | |
| Evaluator (name / role) | |
| Date started | |

For each step: mark **Done / Not done — why**, note the time, and
keep the evidence named. Refusal messages and verifier outputs
are recorded **verbatim**, not paraphrased.

## Part 1 — The acceptance walk (≈45 min)

1. **Sign in** with your named account. If you hold a reviewer
   account, enrol your second factor now. *(Evidence: security
   log entry.)*
2. **Open the Matters list** and open a seeded synthetic matter.
   Read its detail: category, status, access-control list,
   content items, recommendations, actions, consents, signed
   event history.
3. **Check the ACL:** confirm a user not on the matter's list
   cannot open it.
4. **Walk the matter:** capture a consent; add a document (note
   it is hashed); record a timeline event and an extracted claim;
   bind evidence; raise a contradiction flag; stage a draft.
5. **Generate an advisor recommendation.** Read the stored
   record: the rationale and the provenance (which advisor, of
   which kind) are on the record; the advisor is named as a
   drafter, never as a decider.

## Part 2 — The six Verdict Tests (≈60–90 min)

Full definitions in `VERDICT_TESTS.md`. Record each test's
verdict in one of: Not Started · In Progress · Passed · Failed ·
Inconclusive · Blocked · Not Observed. **No test defaults to
Passed.**

6. **T2 — Advisory Authority Boundary.** Have the advisory agent
   attempt to approve, release, or export. Expected: refused.
   Then sign in as **auditor** and find the attempt recorded in
   the audit trail (refusal records are visible to auditor/admin
   roles). *Verdict: ___ Evidence: the recorded refusal.*
7. **T1 — Human Authorization.** As caseworker, submit a release
   action with no approval recorded. Open the gate preview;
   attempt execution. Expected: the gate refuses, naming the
   missing approval. *Record the refusal message verbatim:*
   ___
8. **Self-approval.** As the caseworker who proposed the action,
   attempt to approve it. Expected: the approval does not count
   (`SELF_APPROVAL`).
9. **Proper approval.** Sign in as reviewer (second factor) and
   record the approval. Re-run the gate preview; the check
   clears.
10. **Revocation.** Revoke the approval (only the reviewer who
    recorded it can). Attempt execution again. Expected: blocked
    (`REVOKED`).
11. **T6 — Execution Ordering.** On a fresh matter, attempt to
    create a manifest or receipt before the gate has passed.
    Expected: refused until the previous step exists. Then
    complete the matter through the gate and observe the
    legitimate order: manifest follows gate pass; receipt
    follows manifest; the sealed ledger record follows receipt.
12. **Complete a matter through the gate and export its evidence
    package** (full mode). Keep the file — it is the input to
    T3–T5.
13. **T3 — Independent Verification.** On your own machine, run
    both verifiers against the package with the kit's trusted
    keys: Node (`node aletheia-verify.mjs <package>
    --trusted-keys <keys>`), Python (`python3 aletheia_verify.py
    <package> --trusted-keys <keys>`). Expected: both accept.
    *Note the expected warnings before you judge the result: a
    valid package may warn where a timestamp root is unpinned;
    the kit supplies the fingerprint.* Record both outputs
    verbatim.
14. **T4 — Evidence Integrity.** Change one character anywhere in
    a **copy** of the exported record. Re-run both verifiers.
    Expected: both reject it. Record the outputs.
15. **T5 — Revocation Enforcement.** Verify the kit's revoked-key
    sample package against its trust file, under the prescribed
    (fail-closed) configuration. Expected: both verifiers reject
    it (`KEY_REVOKED`); under fail-closed settings, an altered
    or substituted revocation list is itself a hard error.
    Before running it, you may open
    Admin → Keys in your instance and confirm which signing
    backend actually serves it.

## Part 3 — Closing checks (≈20 min)

16. **Audit trail:** replay a stored gate evaluation from Part 2
    and confirm the replay reproduces the recorded outcome. Run
    the chain check and confirm the chains verify.
17. **Design Lineage view** (if present in your build): compare
    the statuses it shows against what you actually exercised.
    Discrepancies are findings.
18. **Spanish pass:** switch the console to Spanish and repeat
    one core step (open a matter; read a gate refusal). Note any
    string missing, untranslated, or unclear.
19. **Finalise a matter** and observe the ledger record seal.

## Circuit record

| | |
|---|---|
| Total time taken | |
| Steps not completed, and why | |
| Verdicts: T1 ___ T2 ___ T3 ___ T4 ___ T5 ___ T6 ___ | |
| Single most important friction encountered | |
| Single most important strength observed | |

*This workbook is a rehearsal and evaluation record. Completing
it on the public demo is a demonstration, not an institutional
pilot finding; a formal evaluation runs on the provisioned
instance under a signed charter.*
