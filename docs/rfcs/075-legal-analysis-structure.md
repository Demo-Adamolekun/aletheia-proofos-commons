# RFC-075 — Legal Analysis Structure: The Reasoning, Laid Out and Source-Linked


### Status

Proposal. Tier 2 — prototype behind a feature flag. **Implemented in part on 2026-12-02** (see the implementation note below): the Legal Analysis Record, its rule-derived support states, the adoption operation, and the meaningful-review completeness check are built; the console view and the supervised-drafting integration remain rollout steps.

### Provenance

Sources: the Ademola ProofOS ProSE + Parliamentary Cognitive Architecture (PCA) Integrated Architecture Canon (pasted by the founder in chat, 2026-12-01 and again 2026-12-02; unverified lineage — a pasted document, not a verified original), §17, with the workflow placement of §18 and the console discipline of §24; and the PCA canon gap analysis of 2026-12-02, which recorded this section's status plainly: "No legal-analysis objects (standing elements, claim structures) exist in the code. This section is a litigation-reasoning frame, not a system component." Naming note (2026-12-02): the source material names this system "ProSE"; under the founder's professional-naming direction of 2026-12-02 its product name is the Legal Analysis Structure. This Request for Comments (RFC) is the specification that turns that frame into advisory work product. It imports no code, schema, or claim from any source document, and it adopts the canon's own scope limit as its first rule: the structure helps a reviewer see the record; it does not make the software counsel.

### In plain words

Legal work runs on structured reasoning that currently lives in people's heads and in prose memos: what is claimed, which facts support it, which rule applies, what the other side will say, what is still missing. When that reasoning lives only in prose, a supervisor cannot check it quickly — they have to re-derive it. And when an adviser (human or artificial intelligence, AI) produces a draft, the reasoning behind it is invisible: the draft arrives, the structure that produced it does not. This document proposes giving the reasoning a shape: a **legal analysis record** for a matter, in which each issue is laid out as connected parts — the claim, its elements, the facts offered for each element with their sources, the authorities relied on, the counterarguments, and the questions still open — every part linked to the records it rests on, and every part labelled for what it is: an assertion, a supported fact, an inference, or an open question. The record decides nothing and finds nothing. It is a workbench for the humans who do the deciding, and a way for them to see, at a glance, where an analysis is solid and where it is standing on air. A proposal on paper until built — directed to build on 2026-12-02.

### Summary

This proposes a Legal Analysis Record: a per-matter, versioned, advisory structure of issues, claims, elements, source-linked facts, authorities, counterarguments, remedies, preservation duties, and open questions, in which every assertion carries a support state (supported, partially supported, unsupported, disputed) derived from its recorded links — never from a computed score — and every element names the reviewer who last examined it. The record composes with the Clause Scene Graph (RFC-014) where authorities and clauses are graph nodes, with the contradiction records of package 1 (an unsupported or disputed element is contradiction-shaped), and with the supervised drafting workflow, whose drafts cite the analysis they were drafted from. It is work product: it is never exported as proof, never shown to a verifier, and never described as legal advice or as a finding of law.

### Source concept

The canon (§17) gives the system "a concrete legal reasoning skeleton" and a table of treatments: jurisdiction and venue as a structured issue with asserted basis, source support, unresolved questions, and reviewer status; standing decomposed into injury, causation, redressability, party identity, and factual support links; factual allegations with "claims separated from facts, assumptions, inferences, and disputed propositions"; statutory claims as elements, authority, source-linked facts, counterarguments, and unresolved support; constitutional claims likewise; remedy as requested relief with scope limitations; preservation as operational controls; "meaningful review" as a check that the record contains enough for a human reviewer to understand the process; and its Verification Packet theory operationalised as the proof chain rather than a loose report. Its closing discipline is adopted verbatim in spirit: "The legal analysis system should explicitly preserve limited scope. It should not imply regrading, relitigation, guaranteed outcome, or final legal advice." Nothing in the published RFC series specifies this layer: RFC-017 (Legal Draft Profile) binds *draft text* to its sources — the output side — and package 1's contradiction records capture conflicts, but the analysis itself, the thing a draft is drafted *from*, has no object anywhere in the series.

### Problem

- **Analysis is unreviewable at the speed supervision requires.** A supervisor reviewing a matter must reconstruct the reasoning from documents and memory before they can evaluate it. The system's supervision machinery (RFC-039) records *that* review happened; it cannot show *what was reviewed*.
- **Unsupported elements are indistinguishable from supported ones.** In prose, a claim element resting on three documents and an element resting on nothing read the same. The failure mode this invites — fluent text over an empty foundation — is the same one RFC-017 exists to prevent in drafts and RFC-072 in recommendations; the analysis layer is where it starts.
- **Drafts arrive without their reasoning.** The supervised drafting workflow (canon §18) stages a draft with source support for its *text*; the issue structure that decided what the draft should say — which elements were strong, which were conceded as open — is not part of the record the approver sees.

### Proposal

Specify a **Legal Analysis Record**, one per matter, versioned, advisory, human-owned.

- **Issues.** Each issue is a named question the matter must resolve, with its type (jurisdiction, standing, statutory claim, constitutional claim, remedy, preservation, procedural), its asserted basis, and its reviewer status.
- **Claims and elements.** Each claim decomposes into elements; each element carries: the proposition asserted; its **kind** — fact, assumption, inference, or disputed proposition (the canon's separation, enforced as a field, not a style); its **support links** — references to artifacts, evidence nodes, authorities, or contradiction records; and its **support state**, set by rule from the links (an element with no links is `unsupported`; with links whose records are themselves disputed, `disputed`; the states are set by a reviewer or derived mechanically from link presence — never computed as a grade or a percentage).
- **Authorities.** Each authority relied on: citation, jurisdiction, effective state (in force, superseded — linking to RFC-014 graph nodes where the graph is built), and the elements it is offered for. An authority offered for an element it does not address is a contradiction-shaped defect, surfaced as one.
- **Counterarguments.** For each claim, the strongest known counterarguments, each with its own support links and the analysis's response or an explicit `unanswered` marker. Silence is not a disposition here either: a claim with no counterargument section is visibly incomplete, not implicitly strong.
- **Remedy and preservation.** Requested relief with its scope limitations stated as fields, and the preservation duties the matter carries (retention, chain-of-custody requirements) surfaced as operational items the matter's team can act on.
- **Meaningful-review check.** A structural completeness view: for each issue, whether a reviewer *could* understand the process from the record — basis stated, support linked, counterarguments present or marked unanswered, open questions listed. The check reports presence and absence, in words; it does not score the analysis.
- **Human-owned.** The record is authored and revised by humans and, where the adviser assists, by adviser contributions marked as such and adopted (or not) by a named reviewer — adoption is the act that makes an element part of the analysis, and it is recorded (the supervision record, RFC-039, is where the adoption lives).

### Relationship to RFC-017, RFC-014, and package 1

RFC-017 binds draft text to sources; this record is what the draft is drafted from, and a draft produced under the canon §18 workflow cites the analysis version it used — so an approver can move from a sentence, to the element it serves, to the element's support, in three hops. Where RFC-014's graph is built, authorities and clauses in the analysis *are* graph nodes (referenced, not copied), and RFC-055's impact simulation can report which elements a clause change touches. Package 1's contradiction records (A1) are the defect form: an element whose support is contradicted, or an authority that does not support the element it is offered for, raises or links a contradiction record rather than inventing a parallel flag system. RFC-075 composes with all three and re-specifies none of them; it can also be built before the graph, with authorities held as plain citation records until RFC-014 lands.

### Data model / schema

```jsonc
// LegalAnalysisRecord — one per matter; versioned; advisory work product
{
  "type": "legal_analysis",
  "analysisId": "analysis_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "version": 4,
  "issues": [
    {
      "issueId": "issue_<uuid>",
      "type": "statutory_claim",   // jurisdiction | standing | statutory_claim |
                                   // constitutional_claim | remedy | preservation | procedural
      "question": "string",
      "assertedBasis": "string",
      "reviewerStatus": "unexamined",   // unexamined | examined | accepted_with_uncertainty
      "reviewedBy": "actor_<uuid> | null",
      "claims": [
        {
          "claimId": "claim_<uuid>",
          "statement": "string",
          "elements": [
            {
              "elementId": "element_<uuid>",
              "proposition": "string",
              "kind": "fact",        // fact | assumption | inference | disputed
              "supportLinks": ["record_<uuid>"],   // artifacts, evidence, authorities, contradictions
              "supportState": "unsupported",       // supported | partially_supported |
                                                   // unsupported | disputed
              "adoptedBy": "actor_<uuid> | null"   // null = adviser-drafted, not yet adopted
            }
          ],
          "counterarguments": [
            {
              "argument": "string",
              "supportLinks": ["record_<uuid>"],
              "response": "string | null",          // null renders as UNANSWERED
              "respondedBy": "actor_<uuid> | null"
            }
          ]
        }
      ],
      "openQuestions": ["string"]
    }
  ],
  "remedy": { "requested": "string", "scopeLimitations": ["string"] },
  "preservationDuties": [{ "duty": "string", "ownerRef": "string", "state": "open" }],
  "analysisHash": "sha256:<hex>",
  "createdAt": "RFC3339",
  "updatedAt": "RFC3339"
}
```

Invariants:

- Every element has a `kind`; an element whose kind is `fact` must carry at least one support link or be `unsupported` — the state cannot be talked up, only linked up.
- A counterargument with no response renders as **unanswered** everywhere the claim is shown; there is no representation in which it disappears.
- Adviser-contributed elements carry `adoptedBy: null` until a named human adopts them; unadopted elements are visually distinct in every view and are excluded from any completeness statement.
- No field is a score: support states are a closed vocabulary set by rule, and no aggregate (percentage supported, strength rating) is computed, stored, or displayed (RFC-026 discipline).

### Gate & Proof Spine integration

None as a predicate — deliberately. The analysis record is never read by the gate, never cited by a manifest, and never exported in an evidence package: it is how the humans prepared, not what the institution released. Its Proof Spine contact points are one-directional and human-mediated: a draft's provenance may cite the analysis version it was drafted from (a fact about the draft's formation, recorded like any other), and a contradiction record may link an element it concerns. An approval screen may *show* the analysis beside the draft — display is supervision, and the canon's §24 console discipline (show the operator the support state and the open questions; hide nothing material) governs the presentation. The canon's Appendix C contains no test that this record could pass or fail a release with, and this RFC adds none: a complete analysis cannot release anything, and an absent analysis cannot block anything. Institutions that want analysis-before-drafting as a working rule adopt it as supervision policy (RFC-039), not as a gate rule.

### API sketch

- `GET /api/matters/:id/analysis` — the current version, with support states and unanswered counterarguments rendered as recorded.
- `PUT /api/matters/:id/analysis` — a new version, authored by the caller; adviser-assisted drafting arrives as proposed elements with `adoptedBy: null` through the same shape.
- `POST /api/matters/:id/analysis/elements/:elementId/adopt` — a named reviewer adopts an element (recorded in the supervision record).
- `aletheia analysis check --matter <id>` — the meaningful-review completeness view as a command-line (CLI) report: per issue, what is present, what is absent, what is unanswered. A report, not a verdict.

### Security & threat considerations

- **Work product and privilege.** An analysis record is among the most sensitive objects in a matter: it states what the team thinks is weak. It is tenant-scoped, access-controlled to the matter's team and supervisors, excluded from exports and from every verifier surface, and its retention follows the matter's legal-hold state. Any future proposal to share analysis structure across matters (anonymised or not) is a separate design with its own privilege analysis — this RFC does not make it.
- **Adviser contamination.** An adviser that drafts elements can smuggle conclusions in as `fact`-kind elements. The kind field, the adoption act, and RFC-072's grounding discipline are the controls; an unadopted element has no standing in the record, and the console must never render adopted and unadopted elements alike.
- **False comfort.** A fully-linked analysis can still be wrong — support states say that support *exists and is linked*, not that it *suffices*. Every view carries the record's standing caption: structure is not judgment, and the record is not legal advice.

### Tests & conformance

- Kind vectors: a `fact` element with links (support state derivable); a `fact` element with no links presented as supported (non-conformant — the state must read `unsupported`); an `assumption` element rendered as a fact anywhere (non-conformant).
- Counterargument vectors: a claim with an unanswered counterargument (renders UNANSWERED in every view); a counterargument deleted to complete a claim (the version history shows the deletion; completeness views cite the version they describe).
- Adoption vectors: an adviser element unadopted (excluded from completeness, visually distinct); adoption by a named reviewer (recorded, element gains standing); adoption by the adviser itself (refused — no such operation exists).
- Boundary vectors: the analysis record presented to the gate, a manifest, an evidence package, or a verifier (refused in each case — it is not an input to any of them); the analysis hash cited from a draft's provenance (accepted — citation of formation, not inclusion of content).
- Completeness vectors: an issue with basis, linked support, and answered-or-marked counterarguments (reported complete in structure); the same issue with its open questions removed from the view (non-conformant presentation).

### Rollout

1. The record and console view ship for one pilot matter type; a supervisor works one real (synthetic-data) matter through it under Pilot 001 and reports whether the structure helped or hindered — the pilot's verdict governs whether it generalises.
2. Drafting integration: drafts under the supervised workflow cite the analysis version used; contradiction records begin linking elements.
3. Where RFC-014's graph is built, authorities migrate to graph-node references; the completeness report joins the pilot's session instruments.

### Non-goals

- The record is not legal advice, not a finding of law, not a prediction of outcome, and not a brief generator: it structures analysis for the humans responsible for it, and it states that limit in its own caption, per the canon's §17 discipline.
- No scoring of claims, elements, analyses, or analysts — no strength index, no win probability, no completeness percentage (a completeness *report* lists what is absent; it does not grade what is present).
- No cross-matter analysis sharing, benchmarking of one team's analysis against another's, or adviser training on analysis records under this RFC.
- This RFC does not structure litigation *strategy* — sequencing, negotiation posture, settlement thinking. Those remain unrecorded human judgment by design, not by omission.

### Open questions

- How much structure before the structure becomes the work? The canon's table is the starting shape; Pilot 001's supervision experience should be allowed to cut fields that earn nothing, and the version history will show the cutting.
- Should preservation duties live here or in the matter's operational record (where retention tooling can act on them)? This draft places them here because §17 surfaces them as analysis output; if the retention build (RFC-060's territory) wants them as first-class operational objects, the analysis should cite those instead — to be settled when RFC-060 is scheduled.

---

### Implementation note (2026-12-02)

Built under the founder's 2026-12-02 build program: `core/legal-analysis.js` carries the pure rules (support-state derivation, completeness report, boundary refusal, adoption); `src/server/domain/legal-analysis.ts` persists one versioned record per matter (migrations `010_legal_analysis.sql` and `migrations/pg/013_legal_analysis.sql`); the read and write routes are `GET`/`PUT /api/matters/:id/analysis`, adoption is `POST /api/matters/:id/analysis/elements/:elementId/adopt`, and the meaningful-review check is available as `GET /api/matters/:id/analysis/check` and as the command-line report `aletheia analysis check --matter <id>`. Adoption is recorded as a signed matter event — the composition point with the Supervision Record (RFC-039). The boundary is enforced and tested: the record is never a gate input, never in a manifest or evidence package, and never shown to a verifier; verifier semantics are untouched. Not yet built: the console view, the supervised-drafting citation of the analysis version in a draft's provenance (the citation shape is defined and tested), and Clause Scene Graph (RFC-014) authority nodes — authorities are held as plain citation records, as this document allows.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — implemented in part on 2026-12-02 (see the implementation note above).
