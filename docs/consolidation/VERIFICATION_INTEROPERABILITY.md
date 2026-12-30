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

## 5. The confirmation run — executed 2026-12-27 (CN-VER completion)

The run executed the same day, under the project owner's
approval for the consolidation clone, and is landed as a
permanent suite: `tests/integration/verification-conformance
.test.ts`. This section is the run's record; it supersedes §4's
reservation.

**Conformance (PostgreSQL, actual application state).** One
synthetic matter was driven through the real HTTP workflow —
draft, submit, redaction review, approval, execute, dispatch,
delivered — and all five artefacts were generated for it and
cross-referenced, assertion by assertion:

- the **ExportReceipt** cites the execute-phase
  **ReleaseGateEvaluation** as its authorization (evaluation id
  and envelope hash) and the dispatch-phase evaluation as its
  dispatch authorization, with the execution id matching the
  execute call's;
- a **ReplayVerification** was produced for each evaluation,
  binding the exact evaluation envelope hash, signature valid,
  and the recorded decision reproducing from its recorded inputs
  (`matches: true`) — the replay, never the export itself, is
  the independently-verified state, as §1's mapping requires;
- the **VerificationManifest** of the exported package binds
  both evaluations and the receipt as entries, and its chain
  head equals the matter chain's head read immediately before
  the export (replays append their own events, so the head is
  read before, not after);
- after finalization, the **MatterLedgerRecord** cites both
  evaluations (id, envelope hash, PERMIT) and the receipt (id,
  envelope hash, DELIVERED), and seals the chain head as it
  stood when finalization began; the post-finalize package,
  ledger record included, verifies again.

Local execution: 2 tests passed, 0 skipped, on a disposable
PostgreSQL instance. In CI the suite runs wherever
`ALETHEIA_TEST_POSTGRES_URL` is set (the Integration (Postgres)
suite) and records a skip — reported as a skip, never folded
into passes — where it is not.

**Verifier parity, re-run as a consolidation gate.** On the
identical fresh package from the run, the JS core, the Python
verifier, and the standalone Node verifier CLI agree: same
validity verdict, same verified-claims set, same warning-claims
set, exit statuses consistent with the verdict.

**Per-key-era regression cases.** Three eras, all still
verifying: (1) the v21-era flagship export, whose revocation
list is unbound — it verifies in default mode and still carries
its era's legacy revocation warning, reported rather than
silently upgraded; (2) the current re-export of the same matter
— bound list, revocation fully verified, only the synthetic
notice remaining; (3) the 2026-11-30 system-chain key era (the
Defect 2 era) — all eight live attestations of that era verify
against the recovered key published in the key-history
artefact (`deploy/demo-recovered-event-keys.json`).

No statement here claims anything about the live deployment
beyond the Defect 2 closure already recorded in §3: this run
proves the five artefacts' conformance on application state in
a test deployment, which is what §2's plan asked for.
