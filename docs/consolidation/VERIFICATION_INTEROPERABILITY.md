# CN-VER (25D) — Verification Interoperability Confirmation

Position 25D per CANONICAL_QUEUE.md §2.

## 1. The five artefacts and their relationships

| Artefact | Produced by | Consumed by |
|---|---|---|
| ReleaseGateEvaluation | Proof Spine gate | Decision Receipt (Authorized state), export packages, reconstruction |
| VerificationManifest | Export path | Both standalone verifiers, browser verification lab |
| ExportReceipt | Export path | Decision Receipt (Initiated state), audit |
| ReplayVerification | Replay / verification path | Decision Receipt (Independently verified state — never the export itself) |
| MatterLedgerRecord | The event chain | Reconstruction, audit, verifiers |

## 2. The confirmation plan

1. **Conformance run** over the pinned corpus proving all five
   artefacts generate from actual application state for the same
   matter and cross-reference consistently. The Decision Receipt's
   state mapping is the checklist.
2. **Verifier parity re-run** — Node + Python + browser lab on
   identical packages. Parity is CI-enforced today; the plan
   re-confirms it as a consolidation gate, not a new mechanism.
3. **Historical compatibility** — packages issued by earlier
   releases must still verify. The keyset-history machinery exists
   precisely to keep that true; the plan includes a regression
   case per historical key era.

## 3. State at this document's base (2026-12-27)

- **Defect 2 has closed on the live deployment.** At consolidation
  staging time (2026-12-24), live verification was partially
  blocked: the recovered key-history entry was internally
  inconsistent, chains touching the November 30 system chain
  failed authentication live, gate preview returned 503 instead of
  a named evaluation, and fresh exports failed standalone
  verification — with the gate behaving correctly throughout
  (fail-closed, no exemption, no bypass). The corrective sequence
  has since completed and the closure is verified live; the
  staging-era description is retained above because the
  confirmation plan's live arm exists to prove the closed state
  artefact-by-artefact, not to assert it.
- The live arm's gate (staging item 0b) is therefore **met**.
  What remains is execution: the conformance run, the parity
  re-run as a consolidation gate, and the per-key-era regression
  cases are test executions over a processed tree.

## 4. Status of this increment

This document lands the artefact relationship record and the
confirmation plan, with the live-arm gate recorded as met.
**The confirmation run itself was not executed through the
documentation route** — it is a test run, staged with its own
approval text in the consolidation run record. Until that run
executes and its record lands, no statement in this set claims
the five-artefact conformance as proven beyond the CI parity and
live-closure evidence that already exists; the run's record, when
it lands, supersedes this section.
