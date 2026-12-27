# Canonical Queue — CN-INV Deliverable 1 (arbitration of record)

This document is the canonical queue document produced as the first
deliverable of CN-INV, the consolidation artefact inventory. It
arbitrates the lettering collisions created by the parallel staging
bundles of 2026-12-24. Other queue families cite this document for
their identifiers.

**Arbitration basis.** The consolidation staging record of
2026-12-24 recorded the collisions and a first arbitration; this
document executes that arbitration in the repository and extends it
to the two further collisions the inventory found (see §4). Family
names (RL-*, RM-*, FI-*, II-*, OB-*, ST-*, IN-*, CN-*) are the
canonical identifiers everywhere. Bare backlog numbers and letter
suffixes are display order only and carry no identity.

**Status of this arbitration.** Clerical and reversible. It assigns
identifiers; it does not build, retire, or re-sequence any item, and
it does not change any item's tier, dependencies, or approval text.
The project owner may countermand any line.

Base of record: main `3f567e8838d02746077bd39ebbd9257cedbdd52c`
(merge of PR #292), 2026-12-27.

---

## 1. The 22-series arbitration

| Identifier | Owner | Item |
|---|---|---|
| 22M–22R | RL family | Reconstruction RL-1…RL-6 slice range (landed first; retained) |
| 22S | IN-1 | Incentive: registry, documentation format, patterns P1/P3 |
| 22T | IN-2 | Incentive: patterns P2/P4/P5, tradeoff surface, redesign proposals |
| 22U | RM1 | Remediation: monitoring |
| 22V | RM2 | Remediation: impact analysis |
| 22W | RM3 | Remediation: workflows (reversal as a Governed Execution workflow) |
| 22X | RM4 | Remediation: reverification |
| 22Y | OB-1 | Obligations: obligation objects, state machine, creation/conversion discipline |
| 22Z | OB-2 | Obligations: deadline engine |
| 22AA | OB-3 | Obligations: completion ladder, dashboard, performance computation |
| 22AB | OB-4 | Obligations: reminders and escalation |
| 22AC | ST-1 | Stress testing: baseline representation, RFC-016 wiring, operators V1–V6 |
| 22AD | ST-2 | Stress testing: operators V7–V12, critical-dependency classification, propagation view |
| 22AE | ST-3 | Stress testing: remaining operators and reporting, per the stress-testing specification |

The 22S/22T conflict is resolved in favour of the Incentive family:
the consolidation staging assigned 22S/22T to IN-1/IN-2, while the
stress-obligations staging had assigned 22S–22V to OB-1…OB-4 and
22W/22X to ST-1/ST-2. Because RM1–RM4 were already re-lettered to
22U–22X by the consolidation staging, the stress-obligations
assignments could not stand in either form. OB-1…OB-4 and ST-1…ST-3
therefore take the next free display letters, 22Y–22AE. No OB or ST
specification content changes; only its display letter moves.

## 2. The 25-series arbitration

| Identifier | Owner | Item |
|---|---|---|
| 25A | Reliability | Failure-test matrix (F1–F14), endpoint idempotency, reliability assessment |
| 25B | Reliability | Backup/restore procedures and the measured exercise |
| 25C | Reliability | Observability, internal dashboard, release-recovery procedures and drills |
| 25D | CN-VER | Verification interoperability confirmation (see VERIFICATION_INTEROPERABILITY.md) |
| 25E | RL-11 | Reconstruction: evaluator environment, part 1 (re-lettered from 25A) |
| 25F | RL-12 | Reconstruction: evaluator environment, part 2 (re-lettered from 25B) |
| 25G | OBS-1 | Research Observatory, part 1 (re-lettered from 25A as staged) |
| 25H | OBS-2 | Research Observatory, part 2 (re-lettered from 25B as staged) |
| 25I | CE-1 | Comparative evaluation: environment build (re-lettered from 25C as staged) |

Reliability keeps 25A–25C because it is item 25's own expansion.
CN-VER takes 25D, per the consolidation staging. The evaluator
environment (RL-11/RL-12), the Research Observatory (OBS-1/OBS-2),
and the comparative-evaluation environment (CE-1) each staged a
claim on 25A/25B or 25C; each is re-lettered above. CE-2 is not a
queue item as a build: it is a study execution gated on separate
authorization, as its staging record states.

## 3. The consolidation family's own positions

| Increment | Position | Home document in this set |
|---|---|---|
| CN-INV | Unnumbered audit programme, runs parallel | INVENTORY.md |
| CN-ARCH | 16A | ARCHITECTURE.md |
| CN-UX | 19A | UX_NAVIGATION.md |
| CN-AI | 26C | AI_CONSOLIDATION.md |
| CN-VER | 25D | VERIFICATION_INTEROPERABILITY.md |
| CN-REG | 40A | REGRESSION_MATRIX.md |
| CN-DOC | 35A | DOCUMENTATION_ALIGNMENT.md |

Neighbouring positions recorded for citation: NG-1/NG-2/NG-3 at
40B/40C/40D; PE-1/PE-2 at 26D/26E.

## 4. Missing staging records — finding

Two staging bundles of 2026-12-24 (golden-scenario and
stress-obligations) were produced without STAGING-RECORD files in
their own folders at staging time; their slices' positions existed
only as cross-references inside their specifications. The
stress-obligations bundle's record was subsequently present in its
folder when this inventory checked it. Positions for the
golden-scenario family's slices (GS family beside items 39/40;
Decision Compiler, Decision Intelligence Index, and API/SDK in the
Tier 2/3 ranges their specifications imply) are recorded in the
programme backlog and are not re-arbitrated here; where a
specification's approval text was drafted at consolidation rather
than extracted verbatim, that drafting is flagged as such in the
staging record, not in this document.

## 5. What this document does not do

- It does not retire, delete, or rename any artefact, capability,
  or document. Retirement is a per-item decision for the project
  owner on a per-item impact analysis.
- It does not re-sequence the queue. Tier positions are unchanged.
- It does not resolve any specification conflict other than
  identifier collisions.
