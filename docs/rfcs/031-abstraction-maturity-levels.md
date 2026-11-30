# RFC-031 — Abstraction Maturity Levels & Promotion Gates


### Status

Proposal. Tier 1 — build next.

Maturity: **M1 — Specified** (under the system this RFC defines: a complete specification exists; nothing in it is implemented in v22).

### In plain words

Imagine a slide deck says the system already spots a problem automatically, when in fact that feature exists only as a written plan. This document proposes four stages that say honestly how far each idea has got. The first stage means an idea is named only. The second means it is written down in full, not built. The third means it is built and passing its tests. The fourth means it has been tested in real use, with recorded results. Moving up a stage would require signed evidence, and moving down would also be recorded, with the reason. Reports would have to use words that match the stage, so a written plan could not be described as a working feature. This document is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were ever used, the project team, funders, auditors and anyone reading claims about the system would be affected by it.

### Summary

This proposes four stages for how far an idea has got. M0 means named only. M1 means written down in full, not built. M2 means built and passing its tests. M3 means tested in real use with recorded results. Moving up or down a stage would need signed evidence, so a written idea could never be described as a working feature.

### Source concept

The seventh body of Santa Barbara Legal Clinic's proprietary ChessmanOS material repeats the sixth review's document verbatim; its only new content is an appended **Final Directive** on method. The directive requires technically rigorous, scientifically grounded abstraction throughout: a clear distinction between conceptual innovation, theoretical feasibility, implemented functionality, and empirically validated performance; novel abstractions only where they provide measurable improvements in functional capability, architectural coherence, security, scalability, reliability, or computational efficiency; no substituting intellectual sophistication, mathematical ornamentation, or architectural complexity for demonstrable technical advancement; and, wherever possible, translation of abstract concepts into explicit specifications, formal invariants, executable implementations, reproducible experiments, and independently verifiable outcomes. Its closing line is: *"Abstract rigorously. Formalize precisely. Implement faithfully. Validate empirically. Verify independently."* This RFC operationalises that directive for the RFC series itself, as a **maturity system**: four named levels, evidence-gated promotion between them, and a language discipline that makes the level of any concept checkable rather than a matter of presentation.

### Problem

This series now names concepts at very different stages of existence, with no visible distinction between them. RFCs 001–030 are complete specifications for features that do not exist in v22. Alongside them sit named-but-undefined concepts — the Pattern Integrity Score (RFC-030: proposed, not adopted, no operational definition), "fractal indexing" (recorded as unresolved terminology in the fourth review), Compliance Load Index (renamed in the third review, never defined) — and, underneath all of them, the v22 Proof Spine primitives that genuinely are implemented and evidenced. Every RFC carries the footer "not implemented in v22," but that is a courtesy line, not a checkable property: nothing records *which* level each concept stands at, nothing states what evidence would move it, and nothing prevents a later document — a deck, an export, a summary — from describing a specified feature in the grammar of a running one. The source material demonstrates the failure mode repeatedly: its decks present proposed mechanisms and target outcome ranges as operating facts. Per the novelty test this RFC itself introduces (rule 5 below), this RFC declares its target plainly: it is a **coherence and terminology measure**. The measurable improvement it aims at is that the maturity of every concept in the series becomes a recorded, signed, mechanically checkable fact — so that a claim about the system's state can be verified against a record instead of inferred from tone.

### Proposal

Establish four **maturity levels**, applicable to every concept, metric, interface, and feature named anywhere in RFCs 001–030 and in future RFCs:

- **M0 — CONCEPT.** Named and described in prose; no complete specification exists. Current examples: the **Pattern Integrity Score** (RFC-030 admits it as a proposed register entry only; it has no operational definition and may not be computed, displayed, or exported); **"fractal indexing"** (undefined; fourth review); **Compliance Load Index** (named in the third review's terminology resolution; undefined).
- **M1 — SPECIFIED.** A complete RFC exists: data model / schema, invariants, gate and Proof Spine integration, and conformance tests are defined. **All of RFCs 001–030 are M1**, and so is this RFC: specified, not implemented in v22.
- **M2 — IMPLEMENTED.** Working code exists in a stated repository and version, and passes the RFC's conformance vectors (standard test cases that check whether the rules in the RFC are followed). The implementation reference — repository, version or commit, and the test evidence relied on — is recorded in the concept's maturity record. An implementation in an unstated or unversioned codebase confers nothing.
- **M3 — VALIDATED.** Empirical performance evidence exists from a **pre-registered evaluation under RFC-009** naming a design from the evaluation catalogue (seventh review, amendment (ii): randomised encouragement, difference-in-differences, within-subject crossover, stepped-wedge rollout, cluster randomised trial, interrupted time series, matched-control pre/post, backtesting with prospective tracking, observer-blind audit — or a recorded statement of why none fits). Results must be independently verifiable from Proof Packets or published evidence, and the RFC-026 register entry for any metric involved must be updated with the measured validity limits.

**Rule 1 — Labelling.** Every RFC carries a maturity field in its Status section. The index summary table carries a **Maturity** column. RFC-026 register entries and RFC-025 disclosed snapshots carry the maturity of the metric or definition version they use, alongside the definition version they already carry. A concept with no maturity record stands at the lowest level its evidence supports — M0 if it is only named, M1 if a complete RFC specifies it — never higher by default.

**Rule 2 — Promotion and demotion.** A level is promoted only by the evidence named for that gate: for M2, a recorded implementation reference passing the RFC's conformance vectors; for M3, a pre-registration identifier plus the results packets of the evaluation. Promotion is recorded as a **signed amendment** to the RFC, following RFC-015's spec-change discipline, citing the evidence relied on. A silent edit to a maturity field is non-conformant. **Demotion is equally possible and equally recorded, with its reason**: a conformance failure demotes an implementation claim; a definition change resets a metric's maturity for its new version (the prior version's record stands as history, exactly as RFC-026 binds snapshots to the definition they were computed under).

**Rule 3 — Language discipline.** Extending RFC-026's claims discipline from numbers to capabilities: no document, deck, interface, export, or conversation about the system may describe an M0 or M1 concept using implemented or validated language ("the system detects…", "the loop improves X by…"). The permitted forms name the level: "is proposed to…", "is specified to…". Describing an M1 proposal as running functionality is a **conformance failure of the describing artefact**, treated like RFC-026's unlabelled outcome claim: the artefact does not ship until corrected.

**Rule 4 — The substrate (what already exists in the software today) distinction.** The Proof Spine primitives these RFCs build *on* — the server-decides Ed25519 (a type of digital signature) release gate, signed chains, the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show), RFC 3161 CMS/X.509 timestamp verification, the offline JavaScript and Python verifiers, the evidence v2 conformance suite — have their own maturity, evidenced in the v22 validation record (CI runs, conformance results). That maturity is **not inherited**: an RFC's maturity is about the RFC's feature, and referencing an implemented primitive promotes nothing. Conversely, nothing in this RFC changes v22 itself, which remains an early development version, development-only, score 8.39.

**Rule 5 — Novelty test.** A new RFC or major amendment states, in its Problem section, the measurable improvement it targets — capability, coherence, security, scalability, reliability, or efficiency — or explicitly declares itself a coherence/terminology measure, as this RFC does. Complexity without a named target is grounds for rejection at review. This rule is the directive's "no complexity for its own sake" made into a reviewable criterion, and it applies retroactively as the recorded reason the seventh review produced one RFC rather than several (index, seventh-review amendments, item (i)).

**This RFC authorises nothing itself.** Maturity constrains what may be *claimed* about a feature and what evidence a claim requires; authorisation remains the server-side gate's and the human Commit's, exactly as elsewhere in this series. A maturity record is evidence about status, never a permission.

### Data model / schema

```jsonc
// Maturity Record — one per concept; a signed, append-only artefact
{
  "concept_id": "string",            // e.g. "rfc-027-canonical-event-unit",
                                     // "metric.pattern-integrity-score"
  "rfc_ref": "RFC-027",              // specifying RFC, if any (absent at M0)
  "level": "M0 | M1 | M2 | M3",
  "evidence_refs": ["string"],       // M2: repo + version/commit + test evidence;
                                     // M3: RFC-009 pre-registration id + results
                                     // packet ids. Empty below the gate they serve.
  "promoted_by": "string",           // signer of the current level's amendment
  "promoted_at": "RFC3339",
  "history": [
    {
      "level": "M1",
      "changed_at": "RFC3339",
      "changed_by": "string",
      "reason": "string",            // promotion evidence summary, or demotion cause
      "evidence_refs": ["string"]
    }
  ]
}
```

Invariants:

- Every concept named in the series resolves to exactly one current maturity record; a named concept with no record is reported as unrecorded by the completeness check, not silently assigned a level.
- `history` is append-only: a level change adds an entry; no entry is edited or removed. The current `level` always equals the level of the last history entry.
- An M2 record's `evidence_refs` must include a repository and a version or commit; an M3 record's must include a pre-registration identifier that resolves in the RFC-009 registry. A record whose evidence references do not resolve does not support its level.
- Maturity records are configuration-class artefacts under RFC-015: changes are signed spec changes, and historical records remain readable, because a past claim can only be judged against the maturity in force when it was made.

### Gate & Proof Spine integration

- Maturity records live in this repository as signed artefacts; promotions and demotions are Ed25519-signed events in the signed chain, committed to the RFC 9162 Merkle log, and timestamped via RFC 3161 CMS/X.509 where the timing of a promotion is disputed. The offline JavaScript and Python verifiers check a record's signature and chain position exactly as they check other signed configuration.
- RFC-010 Proof Pack exports and RFC-025 disclosures that describe a feature or metric include its maturity record reference, so a receiver can verify not only the packets but the *status* the describing document was entitled to claim.
- The gate does not consult maturity to authorise: a release, export, or closure is decided by the gate and the human Commit as elsewhere in this series. Maturity gates *claims*, in document and export pipelines wired to the checks below — it never gates the Proof Spine itself.

### API sketch

```
GET    /api/v1/maturity/{concept_id}   -> 200 Current maturity record (signed,
                                             with full level history)
GET    /api/v1/maturity                -> 200 Maturity summary for the series
                                             (concept_id, rfc_ref, level) —
                                             the data behind the index column
POST   /api/v1/maturity/check          -> 200 Maturity check result for a document
                                             or export payload (RFCs missing a
                                             maturity field; implemented-language
                                             contexts flagged) — advisory to the
                                             pipeline, blocking where wired so
```

### Security & threat considerations

- **Maturity inflation:** the central threat — a concept promoted on assertion rather than evidence, because a higher level reads better in a deck or a funding document. Mitigation: promotion exists only as a signed amendment citing resolvable evidence; an unresolvable citation does not support the level (Data model invariants), and the promotion's timing and signer are themselves in the chain.
- **Silent edits:** a maturity field quietly raised in place. Mitigation: the field's value is valid only as the head of an append-only signed history; a field with no corresponding history entry is non-conformant on inspection.
- **Substrate laundering:** claiming M2 for a feature because the primitives beneath it are implemented in v22. Mitigation: rule 4 — maturity is never inherited; the completeness check compares each RFC's level against implementation references for *that RFC's feature*.
- **Demotion suppression:** failures recorded nowhere, so levels only ever rise. Mitigation: demotion is a first-class, reason-carrying history entry, and a conformance failure against an M2 claim is itself a signed chain event under the existing test discipline — suppressing the demotion leaves the failure visible without its record, which the completeness check flags.
- **Level-as-quality confusion:** M3 read as "good" and M1 as "bad," creating pressure to inflate. Mitigation: the levels measure *evidentiary stage*, not merit — a precise M1 specification is worth more than a sloppy M2 implementation, and the register language (RFC-026) applies to maturity claims themselves: a level quoted without its evidence references is an unlabelled claim.

### Tests & conformance

The checks below are **proposed** — described here as conformance criteria, not running anywhere today; describing them as operational would itself violate rule 3.

- **Field completeness (mechanical):** every RFC file in the series carries a maturity field in its Status section, and the index summary table's Maturity column has a value for every row. A missing field or cell fails the check.
- **Evidence resolution (mechanical):** every M2 record's implementation reference resolves to a stated repository at a stated version or commit; every M3 record's pre-registration identifier resolves in the RFC-009 registry and its results packets verify with the offline verifiers. An unresolvable reference fails.
- **Corpus language scan (proposed check):** the RFC corpus and project documents are scanned for implemented- or validated-language verbs applied to concepts recorded at M0/M1; hits are returned with their contexts, and only permitted contexts (quotations of source material, explicit hypotheticals, negations) pass. This scan is itself an M1 proposal within this RFC.
- **History integrity:** a maturity record whose current level differs from its last history entry, or whose history has been edited in place, fails signature and chain verification with the offline verifiers.

### Rollout

1. RFC-031 is adopted; the index gains the Maturity column with RFCs 001–030 recorded at M1 and RFC-031 at M1, and the seventh-review amendments are recorded alongside it. **The RFC takes effect as an editorial and labelling standard for the series immediately upon adoption** — it requires no implementation step.
2. Maturity records are created for the named M0 concepts (Pattern Integrity Score, "fractal indexing", Compliance Load Index) so the lowest tier is on record, not just the specified one.
3. RFC-026 register entries gain maturity references for the metrics they fix; RFC-025 disclosures carry them with the validity statements they already carry.
4. The corpus language scan is proposed as a future evidence v2 suite addition. Until it exists and runs, the language discipline is enforced at review — and documents say so, rather than claiming a check that has not run.

### Non-goals

- This RFC implements nothing, promotes nothing, and validates nothing: on adoption, every concept in the series stands exactly where it stood, now with the standing recorded.
- Maturity is not a quality score, a readiness certification, or a production claim. v22's status and score are untouched, and no maturity level — including M3, if any concept ever reaches it — is by itself evidence of production readiness.
- The system does not replace the RFC-026 register: the register fixes what metrics *mean* and what they may claim; maturity fixes what stage a concept has *reached* and what evidence that stage required. The two cross-reference; neither absorbs the other.
- No retroactive fault is assigned: documents written before this standard are judged, where it matters, against the record now in force, and the discrepancy is the finding — the same treatment RFC-026 gives pre-register claims.

### Open questions

- Who signs promotions — the same human quorum (the required number of people who must agree) as RFC-002 releases, or a named series maintainer with a witness, given that most promotions are editorial events rather than releases?
- Must an M2 implementation live in this repository, or is any stated, versioned repository acceptable provided its conformance evidence is reproducible from the recorded reference?
- What cadence should a maturity audit run on — at each pilot's Phase E (RFC-019) alongside register revalidation, or on a calendar cycle independent of pilots?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
