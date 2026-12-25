# Pilot Readiness Checklist — before any formal evaluation begins

**Rule.** A formal pilot evaluation begins only when every item
below is verified, with its evidence reference recorded. A
feature that has not been verified on the intended deployment is
not classified as operational, however it behaves in a local or
CI environment. This checklist merges the program's readiness
requirements with the founding packet's start condition — they
are the same discipline at two altitudes, and this is the single
checklist.


## The checklist

| # | Requirement | Evidence to record |
|---|---|---|
| 1 | Required changes for the evaluated build have been **merged** to the main branch | Merge commits / PR references |
| 2 | The intended release has been **deployed** to the public demonstration and to the pilot instance | Deployment record; date; deployed commit |
| 3 | The **public demonstration has been checked through a fresh session** — every evaluator-facing feature on the workbook circuit exercised once and confirmed present and working | Fresh-visit checklist, signed and dated |
| 4 | The **provisioned institutional environment has been checked** the same way | Fresh-visit checklist for the instance |
| 5 | **Functional parity confirmed**: the full feature set verified live on the public demo *and* present in the pilot instance — the same complete set in both places | Parity check record; any difference stops the start |
| 6 | The **version and git commit** under evaluation are recorded — on this checklist and on the pilot charter | Version / commit values |
| 7 | The required **evaluator accounts are operational**: named accounts issued by invite, reviewer MFA enrolled and tested | Account list against the charter's named people |
| 8 | The **six Verdict Tests have documented execution procedures** (the workbook), and the evaluation kit is complete: both verifiers, flagship sample package + trusted keys, revoked-key sample + trust file, timestamp root fingerprint, prerequisites and expected warnings stated | Kit inventory check |
| 9 | The **pilot charter has been signed** by both sides, with the build record (item 6) on it | Signed charter reference |
| 10 | The **synthetic data requirements have been acknowledged** by the institution (charter's mandatory clauses) | Charter acknowledgment record |

## Standing gates recorded on every execution of this checklist

- **Verification-path status.** The live demonstration's
  independent-verification path carries a known defect (program
  backlog item 0b) affecting matters whose record chains touch
  an affected historical signing key. Until that defect is
  closed live, items 3–5 are executed with the defect's current
  status recorded here, and any evaluation that runs records
  T3's live form in its true verdict state. **No readiness
  sign-off may describe live verification as working while this
  gate is open.**
- **Provisioning rehearsal (first pilot only).** Before the
  first real charter is signed, one full provisioning of a
  throwaway institution is executed and checked against items
  4–7, so that the first real provisioning is not the first
  provisioning.
- **Advisor identity.** The advisor an evaluator will test is
  recorded (deterministic template advisor by default; the
  Anthropic-backed advisor only where it is live and the
  institution has elected it). No evaluation may leave the
  evaluator believing they tested a different advisor than they
  did.

## Sign-off

| | |
|---|---|
| Checklist executed by (name / role / date) | |
| Items failing, and the decision taken (defer start / proceed with recorded exception — exceptions are recorded, never silent) | |
| Charter reference this readiness supports | |
