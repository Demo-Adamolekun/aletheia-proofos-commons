# Validation History — Aletheia ProofOS Commons

**EX-8 validation document set · Master Execution Directive §9**

The dated record of the project's validation activity. Each entry
names its evidence. Current figures live in `TEST_MATRIX.md`; known
failures and their dispositions live in `KNOWN_FAILURES.md`.

## 2026-11-27 — v22 validation

The full node suite on PostgreSQL 16 ran 574 tests: 573 passed, 0
failed, 1 skipped (`BUILD_VALIDATION.json`). The independent
verification demonstration (`docs/VERIFICATION_DEMO.md`) was executed
the same day: the flagship and TSA packages verified under both
standalone verifiers, and the one-word tampered copy was rejected by
both. The v22 audit fixes (D1 revocation-list binding, D2
attestation-aware chain verification, D4 owner-bound TOTP envelopes)
were exercised on the PostgreSQL and CLI paths.

## 2026-11-29 — First fully green Production CI run

Run #31 (head `3a71ee45`) finished fully green, including the Trivy
image-scan gate (0 fixable CRITICAL/HIGH). Run #37 the same day was
the second fully green run.

## 2026-12-02 — CI reconciliation

A branch-filtered listing of the Production CI workflow established
the sourced count: 33 fully green main-branch runs of 146, first run
#31 (2026-11-29), most recent run #252 on head `ca1010d4`. Earlier
totals stated in project documents were superseded by this count; the
reconciliation note is recorded in `BUILD_VALIDATION.json`.

## 2026-12-25 — Phase Zero baseline (EX-2)

The baseline package was inspected at main `dc39821`: 56 claims
classified in the claims register, with every external state —
externally reproduced, independently evaluated, institutionally
adopted, commercially validated — at 0 (`docs/excellence/BASELINE.md`).
The baseline landed as PR #250 on 2026-12-26, with a delta note
recording the claims that moved after inspection.

## 2026-12-26 — Defect 2 closed live; per-matter re-verification

The live demonstration's event-key-history defect (Defect 2) was
closed on the deployment (deployment `658c9ce5`, v22.0.1), and the
per-matter live re-verification checklist passed in full: gate
previews return named evaluations on both matters; fresh exports
verify under both standalone verifiers; a release produces a signed
package; the tamper control discriminates; all five audit chains
validate; the trusted-keys surface shows the recorded keys correctly;
and the AI advisor answered live on a matter record. A further
republish the same day (deployment `957751c3`) carried the guided
demonstration's final slice live, with the entry flip, the closing
segment, and a further advisor answer verified on the new deployment.

## 2026-12-26 — Internal evaluation

The project's steward performed an internal evaluation of the six
Verdict Tests against the live demonstration
(`docs/assurance/INTERNAL_EVALUATION_2026-12-26.md`). All six tests
passed. The report is internal — performed by the party that built
the system — and is published under that label; the two test forms
not executed are stated in its Limitations. It is recorded in the
claims register as CR-066 at the state Internally tested. It is not
recorded in, and does not alter, the independent assurance register
(`docs/INDEPENDENT_ASSURANCE.md`), which records reviews at the
state the reviewer has authenticated.

## 2026-12-26 — External validation recorded in the assurance register

An external validation of the project was recorded in the assurance
register (`docs/INDEPENDENT_ASSURANCE.md`), which is the register of
record for external reviews and the source from which any public
statement about them is drawn.

## Register growth

The claims register's classified totals, by landing: 56 claims at the
Phase Zero baseline (2026-12-25); 59 after PR #256 (CR-057/058/059);
65 after PR #270 (CR-060..065, the cryptography inventory); 66 after
PR #272 (CR-066, the internal evaluation). Current counts by state
are read from `evidence/claims_register.json`.
