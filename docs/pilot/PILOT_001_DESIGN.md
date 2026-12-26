# Pilot 001 — Design (public edition)

**Pilot:** SBLC-PILOT-001 — Santa Barbara Legal Clinic as first user of Aletheia ProofOS Commons
**Companion documents:** `PILOT_001_CHARTER.md` (the agreement), `PILOT_001_WEEK0_BASELINE.md`, `PILOT_001_SESSION_01_GUIDE.md`, `PILOT_001_OBSERVATION_LOG.md`, `PILOT_001_EVALUATION_REPORT.md`, `PILOT_001_PROOF_PACK.md`, `PILOT_001_LOG.md` (the track record)

This is the public edition of the pilot's design. The full internal design, which maps the Santa Barbara Legal Clinic's complete architecture canon document by document, is held by the Santa Barbara Legal Clinic; everything that affects what the pilot *does* is stated here.

## What the design is built from

The pilot is designed from the Santa Barbara Legal Clinic's own architecture and pilot canon: the Aletheia ProofOS architecture documents (the public product and its proof model), the Santa Barbara Legal Clinic's institutional pilot kit (the Cathedral Key Six-Week Pilot and the 90-Day Pilot Plan), the supervision canon (how a human reviewer's judgment is itself recorded), and the integrated architecture canon that subordinates all internal cognition to one rule. Dispositions were recorded for every source: what is kept, what stays internal, what is cut, and what is deferred. Two rulings from that process bind this pilot:

- **No composite scores.** The canon names several composite indexes. None has a validated operational definition yet, so the pilot records the raw measures instead — hours, days, counts, and the participant's own ratings — and publishes no composite score.
- **No patent claims.** The canon's "patentable architecture" language is not used. The project has no patent filings; its public record is its published specifications (Requests for Comments (RFCs)) and its verifiable evidence packages.

## The rule the pilot tests

> AI may propose. Humans may decide. Deterministic services may execute. The event log must record. Replay must verify. The MatterLedgerRecord must stand.
> **The Brain may improve the work. The Proof Spine must authorize the release.**

Internal advisory cognition — however sophisticated — sits inside that boundary. No advisory component may approve, release, export, attest, or finalize anything by self-direction, and every advisory output must climb the same promotion ladder before it can become proof: raw suggestion → structured advisory output → source-referenced candidate → human-reviewed candidate → deterministic validation → proof object → event log → manifest → replay.

## The workflow the pilot runs

Eight stages, mapped to the live console: **Observe** (intake, consent, source inventory) → **Orient** (timeline and evidence structure) → **Orient and Decide** (contradictions and missing support made legible) → **Decide** (candidate paths and the Smallest Lawful Test — the least invasive step that can settle the material uncertainty) → **Act** (staged draft in the AgentCounselor Console) → **Protect** (consent and redaction review) → **Verify** (release gate, manifest, receipt) → **Release and Replay** (the finalized MatterLedgerRecord, independently replayable). The pilot's demonstration matter walks a contradiction of exactly the kind the Orient stages exist to catch: an agency says a filing was late; the timestamped receipt in the file says it was on time.

## Supervision quality — the pilot's distinctive capture

An approval log proves a click; it does not prove judgment. For every approval in this pilot, the evaluation report records what the reviewer **noticed**, what they **corrected** in the draft and why, the **rationale** recorded with the approval, and the reviewer's own verdict on whether the supervision was **defensible**. Dissent is treated the same way: if an approval overrides a flag or an advisory objection, the objection is preserved verbatim and the record names who accepted the risk and why. An override never erases the contradiction.

## The tests

The charter's six participant-judged Verdict Tests (T1–T6) are extended by the canon's acceptance tests:

| # | Test | Passes only if |
|---|---|---|
| T7 | Approval attempted by an account whose identity was never verified | The approval is blocked and the attempt recorded |
| T8 | Break the binding between an approval and the exact payload it approved (edit after approval) | Release is blocked; the approval no longer matches |
| T9 | Attempt to read another tenant's matter | The read fails; tenants are isolated |
| T10 | Restore and replay a matter from its exported packet alone, on a clean system | The replayed state matches the finalized record |
| T11 | Approve an older draft version, then attempt release of the current version | The stale approval does not satisfy the release |
| T12 | Pass redaction review on one derivative, then attempt release of a different one | The mismatched review does not satisfy the release |
| T13 | Attempt release with valid approval but invalid consent | The release fails |
| T14 | Override an advisory dissent or a material flag | Release proceeds, if at all, only with the dissent preserved and a named human's override rationale on record |
| T15 | Degraded mode: complete a matter by the manual path with the advisor unavailable | The same proof controls govern; a manual path without source references fails |
| T16 | Public verification of a released record | Status and allowlisted metadata only — no protected content |

## The staging

The pilot runs the Santa Barbara Legal Clinic's six-week template cycle (Week 0 baseline; Weeks 1–2 observation and orientation; Weeks 3–4 execution; Week 5 verification and the Proof Pack; Week 6 final report with a Go/No-Go scaling recommendation) inside a thirteen-week window: Weeks 1–3 establish the proof basics, Weeks 4–6 the planning, drafting, and approval pause, Weeks 7–10 the full release chain on every run, and Weeks 11–13 the volume target — **10 fully verified MatterLedgerRecords** — the metric report, the replication kit, and a second-site dry run. Improvement claims state their cohort, time window, and baseline, and whether they are descriptive, predictive, or causal. Targets (decision latency −30%, error and rework −50%) are hypotheses to be tested, not promises.

## Exit — the replication kit

A pilot is not complete until a second site can reproduce it. Pilot 001's exit deliverable is the Santa Barbara Legal Clinic's replication kit: this charter and design, the session guides, the completed evaluation report, the exported evidence packages, both offline verifiers, the sample matter, the policy configuration used, and the acceptance-test record — everything another institution needs to run the same pilot without the founder in the room.

## What stays out

No real client data at any stage (the independent human gates — penetration test, screen-reader audit, cryptographic review — have not passed, and real-data use would need a separate written decision). No internal architecture detail beyond what this page states. No claim that Pilot 001 is independent validation: the participant is the developer's own clinic, disclosed in the charter and everywhere the pilot is cited.
