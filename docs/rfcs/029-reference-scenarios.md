# RFC-029 — Reference Scenarios & Conformance Walkthroughs


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine an auditor asks a regulator to show, step by step, how a complaint was handled — and the records exist, but in the wrong order, with the approval missing. This document proposes two made-up worked examples that show exactly which records must exist at each step. One follows a fictional regulator handling complaints, from receiving them to changing a triage rule. The other follows a fictional health service trying to cut missed appointments, using reminders and easier rebooking only, never medical judgements. A step passes only if its records exist, in order, and can be checked; a good story cannot make up for a missing record. All the organisations, people and numbers in the examples are invented. This document is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If the examples were ever used, builders testing a system, auditors checking it, and pilot teams preparing to start would use them.

### Summary

This proposes two made-up worked examples to test whether a system keeps the right records. One follows a regulator handling complaints. The other follows a health service trying to cut missed appointments. At each step, the example lists the records that must exist, in order. If a record is missing or cannot be checked, that step fails. Nothing in either example really happened.

### Source concept

The sixth body of Santa Barbara Legal Clinic's proprietary ChessmanOS source material: §6's two **complete worked flows** — §6.1, a legal-draft / complaint-handling loop for a regulator client (ingest complaints and rules, map clauses, debate paths, run a fourteen-day pilot, verify, canonize or roll back), and §6.2, a Behavioral Health loop (reduce missed appointments while protecting clinician judgment: ingest appointment logs and notes, detect a pattern, propose reminder and rescheduling changes, run a one-month test, verify, roll back on harm indicators). The flows are narrated in the source as sequences of things that happened, with metric improvements stated as outcomes. This RFC keeps the flows' structure and discards their epistemic status: they become **hypothetical conformance scenarios** (conformance means following the rules set out in the other documents in this series) — labelled, synthetic walkthroughs that define what artefacts must exist at each stage if a system is conformant.

### Problem

Every other RFC in this series specifies artefacts in the abstract: packets, transitions, reviews, snapshots. An implementer can satisfy each RFC locally and still assemble a system whose end-to-end behaviour nobody can check, because there is no shared, concrete example of a complete loop against which to test the assembly. Auditors face the mirror-image problem: conformance is claimed per-component, and the gaps live between components — the Commit that exists but whose path never went through shadow review, the snapshot computed under a superseded metric definition, the rollback that happened in the world but not in the chain. Prose scenarios in the source material cannot fill this gap as written, because they assert outcomes ("DLI has improved", "EADR is above target") as narrative facts. Used directly, they would teach implementers to produce plausible narratives; used as this RFC specifies, they teach systems to produce checkable records.

### Proposal

Adopt two **Reference Scenarios** as conformance fixtures. Both are **illustrative fiction**: all institutions, people, cases, and data in them are synthetic, all metric values appearing in them are example values inside the fiction, and neither scenario is a report of anything that occurred. Each scenario is specified stage by stage, and at each stage it lists the **artefacts that MUST exist** — with their RFC references — for a walkthrough of that stage to be conformant. An implementation (or an audit of one) runs a scenario by producing or exhibiting the listed artefacts in order; a stage whose artefacts are missing, out of order, or unverifiable fails the scenario, regardless of how the stage is narrated.

**Scenario A — Regulator complaint-handling loop** (from source §6.1, generalised: the client is a fictional regulator, the scope is complaint triage):

| Stage | Artefacts that MUST exist |
|---|---|
| Observe | CPU units (RFC-027) for ingested complaints, emails, and rules, each with confidence band and recorded basis; RFC-023 loop created (OBSERVED) with a transition packet |
| Orient | Clause/case mapping recorded in the RFC-014 graph; Shadow Flags raised for the divergence patterns found; loop in ORIENTED |
| Decide | ResolutionPath drafts (RFC-001) with forecast bands (RFC-005) under a pre-registered plan (RFC-009); RFC-016 shadow review records for the selected path; RFC-012 signed human Commit **with dissent and a rollback condition stored on the path** (RFC-028); loop in COMMITTED via SHADOW_REVIEWED only |
| Act | Execution records inside the path's RFC-021 envelope; kernel events (RFC-023) emitted in order — ResolutionPathCommitted before any execution event; witness attestations (short signed statements from people who saw what happened) attached |
| Verify | Metric Snapshots for the window computed under registered definitions (RFC-026), with intervals (RFC-009); RFC-005 forecast-vs-realized comparison packet; loop in VERIFYING, then CANONIZED with a Constitution Entry (RFC-028) for the triage-rule change |
| Rollback branch | The scenario is run a second time with the comparison failing: the rollback condition fires, the loop takes the ROLLED_BACK transition as a first-class recorded transition, the entry (if any) is marked rolled back by packet, and the clause's effective version replays correctly at every point in the timeline |

**Scenario B — Behavioral Health missed-appointment loop** (from source §6.2), which must additionally satisfy **RFC-024 at every stage**:

| Stage | Artefacts that MUST exist |
|---|---|
| Observe | CPU units from appointment logs and staff messages with PHI classified restricted (RFC-014); **redaction/masking receipts (RFC-011) written before any model call**, with PHIMaskApplied events (RFC-023); consent artefacts bound to packets for any patient-facing data use |
| Orient | Pattern analysis recorded over **aggregates only** — no unit in the working set identifies a patient; no clinical function (diagnosis, treatment recommendation, person-level risk assessment) appears in any artefact, at any stage |
| Decide | Path proposing administrative changes only (reminder script, flexible rescheduling) with forecast bands; RFC-016 review; RFC-012 Commit with rollback conditions naming harm indicators |
| Act | Execution inside the RFC-021 envelope; patient-facing messages are drafts approved under RFC-024's rules, never system-sent clinical content; crisis-signal handling demonstrated as an out-of-band escalation to a named human, packet-recorded, bypassing the loop queue |
| Verify | Operational metrics only (missed-visit rate, follow-up completion, documentation latency) with intervals; **no clinical efficacy or outcome claim** is produced by any artefact; comparison packet as in Scenario A |
| Rollback branch | A harm indicator fires mid-window: execution halts, rollback transition is recorded, and the walkthrough shows the prior protocol restored — with the rollback visible in the chain, not absorbed into a narrative of lessons learned |

**Claims discipline inside the scenarios.** Where the source narrates metric improvements as events, the scenarios present numbers only as example snapshot values inside the fictional walkthrough, each flagged illustrative. This is RFC-026's cite-or-label rule applied to the series' own documents: the scenarios cite no packets because there are none — they are fiction — and so they label, prominently and repeatedly. A scenario document that lets an example value escape its fiction framing (into a deck, a README, or a partner conversation) has failed at its purpose.

**This feature never authorises anything itself.** Scenarios test and teach; they commit nothing, release nothing, and certify nothing. Passing a scenario is evidence about an implementation's record-keeping, produced by whoever ran it — it is not a gate decision.

### Data model / schema

```jsonc
// Scenario definition — a versioned fixture, not a record of events
{
  "scenario_id": "SCN_A_REGULATOR_COMPLAINTS",
  "version": 1,
  "illustrative": true,                 // mandatory; absence invalidates the fixture
  "source_ref": "ChessmanOS dump 6, §6.1 (rewritten as fiction)",
  "profiles": ["core"],                 // Scenario B: ["core", "RFC-024"]
  "stages": [
    {
      "stage": "observe | orient | decide | act | verify | rollback_branch",
      "required_artefacts": [
        { "kind": "cpu_unit", "rfc": "RFC-027",
          "checks": ["confidence band present with basis",
                     "content by reference, hash matches"] },
        { "kind": "transition", "rfc": "RFC-023",
          "checks": ["cites a Proof Packet", "legal from-state"] }
        // ... one entry per artefact in the stage tables above
      ],
      "example_values": null            // or { "illustrative": true, ... }
    }
  ]
}
```

Invariants:

- Every scenario and every stage carries the illustrative marker; tooling that renders scenario output must carry the marker into the rendering.
- Required-artefact checks are mechanical (existence, order, signature, hash (a short code made from the contents, so any change shows), definition version) — a check that requires judging whether a narrative is convincing is not a conformance check.
- Scenario versions are immutable once published; a correction is a new version, and results are always reported against a version.

### Gate & Proof Spine integration

- Scenarios exercise the Proof Spine but are not part of it: they run against test tenants and synthetic data, and their runs produce ordinary packets in those tenants — signed, Merkle-anchored (a Merkle log is a public list where each entry is sealed so later changes show), timestamped like any others, and verifiable by the offline JavaScript and Python verifiers, which is precisely what makes them useful as fixtures.
- The rollback branches specifically exercise the gate's RFC-028 canonization preconditions and RFC-023 rollback semantics; a scenario run in which the gate permits canonization on a failing comparison is a defect in the gate, surfaced by the fixture.
- Scenario definitions and their expected-artefact lists are added to the evidence v2 conformance suite as fixtures; they do not change any production gate rule.

### API sketch

```
GET    /api/v1/scenarios                         -> 200 [Scenario definition]
                                                     (versioned, illustrative)
GET    /api/v1/scenarios/{id}                    -> 200 Scenario definition with
                                                     per-stage required artefacts
POST   /api/v1/scenarios/{id}/runs               -> 201 Run record (test tenant;
                                                     executes or audits a walkthrough)
GET    /api/v1/scenarios/{id}/runs/{runId}       -> 200 Per-stage artefact checklist
                                                     with pass/fail per mechanical
                                                     check and packet references
```

### Security & threat considerations

- **Fiction leakage:** scenario values are quoted elsewhere as results — the single most likely failure of this RFC, and the one the source material itself commits. Mitigation: the illustrative marker is structural (schema-required, rendered by tooling), example values live only inside stage objects flagged illustrative, and RFC-026's register lists unlabelled reuse of scenario values as a prohibited claim form.
- **Synthetic-data realism:** a BH scenario built from realistic-looking patient data trains staff to treat synthetic records as real, or leaks real patterns. Mitigation: scenario data is generated synthetically, contains no real person's information, and is labelled at the record level, not only the document level.
- **Teaching to the test:** implementers optimise for the two scenarios and neglect the space between them. Mitigation: scenarios are floors, not ceilings — conformance also requires the per-RFC vectors; scenario B's stage checks are parameterised (window lengths, thresholds) so memorised values do not pass.
- **Scenario as certification:** a passed run is marketed as an audit. Mitigation: run records state who ran them and against which scenario version; RFC-025 disclosures may cite run records only with that provenance (the record of where it came from and who produced it) attached.

### Tests & conformance

- Fixture self-tests: each scenario definition validates against its schema; removing the illustrative marker, or any required artefact from a stage, fails validation.
- Reference-run test: a walkthrough of Scenario A in a test tenant produces every listed artefact in order, and both offline verifiers confirm the run's chain, the Commit's validity, and the effective clause version at sampled times — including across the rollback branch.
- Negative test: a walkthrough missing shadow review, or with a Commit lacking rollback conditions, fails at the Decide stage with the specific missing artefact named — not with a generic failure.
- Scenario B boundary test: a walkthrough artefact containing an identified patient, an unmasked payload reaching a model call, or a clinical recommendation fails the run regardless of other stages' results.

### Rollout

1. Scenario definitions published as fixtures in the conformance suite, with the illustrative framing reviewed against RFC-026 before publication.
2. Scenario A wired as an end-to-end fixture for implementations of RFC-023/028; Scenario B follows once RFC-024's masking and consent machinery exists to be exercised.
3. Auditors and pilot teams (RFC-019) adopt scenario runs as the standard pre-pilot exercise: a scope that cannot walk Scenario A in a test tenant does not begin Phase C.

### Non-goals

- No outcome claims: the scenarios assert nothing about what ChessmanOS, ProofOS, or any pilot has achieved, and may not be cited as evidence that anything works.
- No new clinical, legal, or operational guidance: the scenarios' fictional decisions (a triage script, a reminder change) are placeholders chosen to exercise records, not recommendations.
- No certification programme: passing a scenario is a conformance exercise, not a badge, and this RFC creates no authority to issue one.
- The source's remaining narrative outcomes (institution-wide metric movements, canonization "success stories") are not converted into further scenarios without the same fiction treatment.

### Open questions

- Should scenario runs be required evidence at RFC-019's Phase E scaling decision, or remain a pre-pilot exercise only?
- Who owns scenario versioning when an underlying RFC changes — does a scenario version bump follow automatically, or is each bump its own reviewed amendment?
- Is a third scenario needed for federation (RFC-022) — two tenants exchanging a proposal — before RFC-022 leaves its flag, or do its per-RFC vectors suffice?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
