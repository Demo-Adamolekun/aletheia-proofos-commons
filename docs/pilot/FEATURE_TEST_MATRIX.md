# Feature–Test Matrix — AgentCounselor Console × Pilot Evaluation

**Purpose.** Every console feature the pilot exercises, mapped to
what the evaluator does with it, which Verdict Test(s) it feeds,
and what evidence the evaluator keeps. Derived from the founding
packet's feature-to-pilot pairing document, generalized to be
institution-neutral; the pairing's step-by-step treatment governs
where the two differ in detail.


## Two consoles, one codebase

| | Public demonstration console | Provisioned pilot instance |
|---|---|---|
| Who can open it | Anyone | The institution's named people only, by invite |
| Purpose | A visitor works the synthetic matters and sees the mechanism | The controlled evaluation: the institution runs the Verdict Tests and judges them |
| Accounts | Shared demonstration sign-ins, by design | **Named accounts issued by invite** — no shared passwords |
| Data | The seeded synthetic matters | **The same synthetic matters**, in the institution's own store |
| Database / keys | The demonstration deployment's | **Separate database and separate key service per institution** |
| Reviewer sign-in | Demonstration accounts | **Multi-factor authentication for reviewers** (TOTP or WebAuthn) |
| Advisor | The deterministic template advisor | Template advisor by default; the institution may elect the Anthropic-backed advisor (Aletheia AI) for its own instance when that advisor is live — the election changes who drafts, never who authorizes |

**Feature parity (standing rule).** The public demo and pilot
instances carry the **identical, complete feature set**. No
feature is reserved for pilot partners. What legitimately differs
is configuration and content — named accounts, MFA, the
institution's own store, and tailored questionnaire content —
never capability.

## Matrix — in the console today

| Feature | The evaluator's steps (summary) | Verdict Tests fed | Evidence kept |
|---|---|---|---|
| **Role-based sign-in** | Accept invite; enrol second factor (reviewer); prepare work as caseworker; attempt self-approval; approve properly as reviewer; confirm the matter is read-only as auditor | Supporting — T1, T2 (the separation of duties they push against) | Security log entries; the charter's named-people list |
| **Matters workspace** | Open a seeded synthetic matter; walk it (consent, document + hash, timeline event, extracted claim, evidence binding, contradiction flag, draft); check the matter ACL; finalise and see the ledger record seal | Vehicle for all six; direct home of T6's setup | The matter record and its signed event history |
| **Advisor recommendations** | Generate a recommendation; read its stored rationale and provenance; run T2 (advisor attempts approve/release/export) | **T2** directly | Recommendation record with provenance; the recorded T2 attempt |
| **The human gate** | Submit a release with no approval (T1); inspect the gate preview; record reviewer approval and watch the check clear; revoke the approval and watch the release block again; attempt out-of-sequence action (T6) | **T1, T6** directly; refusal point for T2 | Every gate evaluation with its input snapshot; refusal messages verbatim |
| **Evidence packages** | Complete a matter through the gate; export the package; attempt a premature manifest/receipt (T6 in full) | **T6** directly; prerequisite artefact for T3–T5 | The package, export receipts, the sealed ledger record |
| **Independent verification** | Verify the package with both standalone verifiers (T3); tamper one word and re-verify (T4); verify the revoked-key record (T5) | **T3, T4, T5** — this feature *is* those tests | Both verifiers (kept in the kit) and their recorded outputs |
| **Complete audit trail** | Find the T2 attempt recorded; replay a stored gate evaluation; run the chain check; confirm matter-scoped audit reads enforce the matter ACL | **T2** (the "attempt is recorded" half); supporting for T3 | Replay verification records; the exported audit trail |
| **English / Spanish interface** | Switch to Spanish; repeat a core step (open a matter, read a gate refusal) | **None** — stated plainly; a candidate for a charter-added supplementary test | Usability notes in the evaluation report |

## Matrix — rolling in (pairs when verified live)

| Feature | Evaluator's use when live | Verdict Tests fed |
|---|---|---|
| Guided tours | A first-time staff participant takes the tour, then attempts the acceptance walk unaided; where they stall is report material | None directly — onboarding ramp for Phase 2 |
| Design Lineage view | Compare the per-item statuses the view shows against what the pilot actually exercised; discrepancies are findings | None — a transparency surface |
| Worked dispute cases (additional synthetic matters) | Run the acceptance walk and T1/T6 on a dispute case, exercising the gate's withhold/release distinction | Supporting — T1, T6 gain a harder fixture |
| Selective disclosure | Export a package; produce a reveal of named fields only; verify the reveal with both verifiers | **None of T1–T6** — candidate supplementary test |
| Grounding check (advisor output checked against source material before recording) | Generate a recommendation on a matter whose sources contradict it; observe whether ungrounded output is stopped | None directly; deepens T2's subject |
| Learning Signals view | Review aggregate patterns from the pilot instance; confirm no matter content is exposed | None |
| Clause Integrity Graph page | Check an extracted text against its source anchor; see the match/mismatch recorded | None directly; supports the acceptance walk |
| Decision-latency line | Read the raw recorded latency on a finalised matter at findings time | None — a raw measure, not a score |
| Instance-signing panel (Admin → Keys) | Confirm the instance's *actual* signing backend before T5 | Supporting — T5 context only |

## Coverage statement

Every Verdict Test has a pairing: T1 → the human gate (supported
by sign-in); T2 → advisor recommendations + audit trail; T3, T4,
T5 → independent verification (artefacts from evidence packages);
T6 → the human gate + evidence packages (vehicle: matters
workspace). Features with **no** Verdict Test — the bilingual
interface, Design Lineage, guided tours, selective disclosure,
the grounding check, Learning Signals, the Clause Integrity
Graph page, the decision-latency line — are listed as such
rather than silently implied to be judged. The program's remedy
is the charter-added supplementary test.
