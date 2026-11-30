# RFC-026 — Measurement Validity & Claims Register


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a clinic reports that a number measuring how well cases are handled has gone up, and a funder reads that as proof that clients are happier. The number may not measure happiness at all. This document proposes a single signed list with one entry for every number the project uses. Each entry would say what the number means, how it is worked out, what it cannot show, and which claims about it are banned. Any report using a number would have to point to the records behind it, or clearly label the number as a target or a forecast. This document does not make any number more accurate, and it does not invent new numbers. It is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were ever built, staff writing reports, funders and regulators reading them, and anyone described by the numbers would be affected by it.

### Summary

This proposes one signed list with an entry for every number the project reports. Each entry would say what the number means, how it is worked out, what it cannot show, and which claims about it are banned. Every document, export and screen in the project would be checked against this list, so a number could not be presented as saying more than it does.

### Source concept

Across all five bodies of Santa Barbara Legal Clinic's proprietary ChessmanOS source material, the same metrics recur — PCI, DLI, CSS, Belief Shift Delta, EADR, Shadow Flag half-life, Risk Entropy, and the integrity score — accompanied by outcome ranges in decks, target bands in pilot plans, and formulas in appendices, with no single place that says what each metric actually measures, what it does not measure, or which forms of claim its numbers may legitimately support. Successive reviews of this series have had to re-litigate the same ground each time: EADR's three colliding meanings (resolved in the third review), CSS's boundary (loop quality, never a person), outcome ranges presented as results (rejected in the second, fourth, and fifth reviews). This RFC ends the re-litigation by giving the series a **Claims & Validity Register** (a signed list that fixes what each number may be said to mean; validity means whether a number really measures what its name suggests): one signed, versioned artefact that fixes each metric's operational definition, its computation, its known validity limits, and the claim forms prohibited for it — and a claims discipline that every document, export, and interface in the project is checked against.

### Problem

A metric whose limits are unstated will be overclaimed — not necessarily dishonestly, but inevitably, because a number travels further than its caveats. This series already contains the raw materials for overclaiming: PCI is computed partly from embedding similarity, which measures how unlike two texts are, and could easily be quoted as if it measured how contradictory an institution's behaviour is; CSS has a name that invites psychological readings its formula cannot support; EADR is a ratio over *evaluated* paths and says nothing about the paths never evaluated; the RFC-008 score is a weighted composite whose weights are configuration, yet a single number invites treatment as a measurement of a thing called "integrity". The decks in the source material demonstrate the failure mode concretely, presenting target ranges in the grammar of achieved results. Without a register, every new document author re-derives (or forgets) the caveats; with one, the caveats are versioned, citable, and mechanically checkable, and a claim that exceeds them is a conformance failure (a failure to follow the rules in this document) rather than a matter of taste.

### Proposal

Establish the **Claims & Validity Register** as a signed, versioned artefact in this repository, updated only by spec change, with **one entry per metric used anywhere in RFCs 001–025**: PCI, DLI, CSS, Belief Shift Delta, EADR, Shadow Flag half-life, Risk Entropy, and the RFC-008 integrity score I(v,t). Each entry states:

1. **Operational definition** — what the number is, in terms of the records it is computed from.
2. **Deterministic computation reference** — the metric's entry on RFC-015's determinism list; a metric with no deterministic computation has no register entry and may not be reported.
3. **Data inputs** — the packet and snapshot classes the computation reads.
4. **Known validity limits, in plain language** — what the metric is a proxy for, where the proxy breaks, and what it must not be read as. The following limits are recorded at adoption and are part of the register's initial content, not illustrations:
   - **PCI:** its embedding-similarity component measures *text dissimilarity* between stated policy and recorded practice descriptions. It is a **proxy for, not a direct measure of,** policy–behaviour contradiction: two texts can be dissimilar without contradicting, and a contradiction can hide in similar wording. PCI movements indicate where to look; they do not by themselves establish that a contradiction existed or was resolved.
   - **CSS:** an **operational composite of loop behaviour** (resolution, severity, recency, witness and rollback signals over ResolutionPaths, per the second review's definition). It is **not a validated psychological or clinical instrument**, measures no person's mental state, satisfaction, or wellbeing, and — reaffirming the standing rule — is never a score of a person.
   - **EADR:** the Evidence Adequacy Ratio of RFC-002 — agreement between forecast and realised deltas **on evaluated paths only**. It characterises the paths that were run and measured; it says **nothing** about unevaluated paths, unrun interventions, or the institution as a whole.
   - **MBTI-style agent labels:** informal **design shorthand** for stage-scoped agent roles (RFC-004). They carry **no psychometric standing**, assert nothing about any real person's psychology, and are **never applied to persons** — clients, users, staff, or patients.
   - **I(v,t):** a weighted composite with signed, versioned weights (third review). It is a bookkeeping summary of its inputs under a chosen weighting, not a measurement of an underlying quantity; comparisons across weight versions are invalid, and its RFC-008 non-goals (no token, collateral, or market use) are part of its register entry.
   - **DLI, BSD, half-life, Risk Entropy:** each entry records, in the same pattern, its inputs (timestamps, claim weights, flag lifecycles, baseline distributions respectively), its sensitivity to recording quality (a latency metric measures recorded latency; a half-life measures the flag *process*, not the underlying risk's disappearance), and its prohibited readings.

**Claims discipline.** Binding on every project document, deck, export (RFC-010), disclosure (RFC-025), and interface:

- Any outcome number must either **(a)** cite the Proof Packet(s) and snapshot window it derives from, or **(b)** be explicitly labelled **TARGET** or **FORECAST** at the point of use — not in a footnote, appendix, or prior document.
- An unlabelled outcome claim — a number presented in the grammar of results with no packet citation — is a **conformance failure**, treated like a failed signature: the document or export does not ship until it is corrected.
- Register entries travel with the numbers: a metric reported through RFC-010 or RFC-025 carries its register version and validity statement reference (RFC-025 already makes a score without its validity statement a conformance failure; this RFC is what that statement points to).

**Prohibited claim forms** (initial list, part of the register):

- presenting target or forecast ranges as achieved results;
- any person-level score, ranking, or comparison derived from loop metrics;
- clinical efficacy, symptom, or treatment-outcome claims derived from RFC-024 operational metrics;
- cross-version comparisons of I(v,t) or of any metric whose definition changed between the compared windows, presented as a single trend;
- EADR quoted for a scope broader than the paths actually evaluated within it.

**Revalidation.** Register entries are reviewed on a stated cadence (at minimum, at each pilot's Phase E under RFC-019) and **whenever a metric definition changes**. A definition change is a **signed spec change under RFC-015**, producing a new register version; **historical snapshots remain bound to the definition version they were computed under** and are never silently recomputed or re-labelled. **This register authorises nothing itself**: it constrains what may be *said* about what the system measured; authorisation remains the gate's and the human Commit's, exactly as elsewhere in this series.

### Data model / schema

```jsonc
// Register — signed, versioned artefact; one entry per metric
{
  "register_version": 1,
  "signed_by": "string",
  "entries": [
    {
      "metric": "PCI",
      "operational_definition": "string",
      "computation_ref": "RFC-015 determinism list entry id",
      "definition_version": "string",       // the metric definition this entry fixes
      "data_inputs": ["packet/snapshot classes"],
      "validity_limits": ["plain-language limits, e.g. the PCI proxy limit"],
      "prohibited_claim_forms": ["..."],
      "last_reviewed": "RFC3339",
      "review_trigger": "cadence | definition_change | phase_e"
    }
    // ... DLI, CSS, BSD, EADR, flag half-life, Risk Entropy, I(v,t)
  ],
  "claims_discipline": {
    "outcome_number_rule": "cite_packets_and_window | label TARGET | label FORECAST",
    "unlabelled_claim_is": "conformance_failure"
  }
}
```

Invariants:

- Every metric named in any RFC, snapshot, export, or interface resolves to exactly one current register entry; an unregistered metric is unreportable.
- A snapshot's `definition_version` (already carried under RFC-025's disclosure fields) must match a register entry version; snapshots computed under superseded definitions remain valid *as historical records of that definition*, never as current measurements.
- Register updates are append-and-supersede, like RFC-014 lineage: prior versions remain readable, because old claims can only be judged against the register version in force when they were made.

### Gate & Proof Spine integration

- The register lives in this repository as a signed artefact; changes are Ed25519-signed (Ed25519 is a type of digital signature), Merkle-anchored (a Merkle log is a public list where each entry is sealed so later changes show) (RFC 9162) configuration events under RFC-015's spec-change rule, timestamped via RFC 3161 CMS/X.509 where a claim's timing is disputed.
- RFC-010 exports and RFC-025 disclosures embed the register version and per-metric definition versions they rely on, so a receiver can verify not only the packets but the *definitions* the numbers were computed under, using the offline verifiers' handling of signed configuration.
- Conformance checking is mechanical where possible: export and disclosure pipelines check for packet citations or TARGET/FORECAST labels on outcome numbers and for the prohibited forms list; the check is part of the evidence v2 suite, not an editorial step.

### API sketch

```
GET    /api/v1/register                      -> 200 Current register (signed, versioned)
GET    /api/v1/register/{version}            -> 200 Register at a historical version
GET    /api/v1/register/metrics/{metric}     -> 200 Single entry (definition, limits,
                                                 prohibited forms, definition_version)
POST   /api/v1/register/check                -> 200 Claims check result for a document
                                                 or export payload (citations present
                                                 or labels present; prohibited forms
                                                 flagged) — advisory to the pipeline,
                                                 blocking where the pipeline wires it so
```

### Security & threat considerations

- **Caveat stripping:** numbers quoted onward without their limits, the register's central threat. Mitigation: validity statements are bound into exports and disclosures as artefact fields (not surrounding prose), and the register gives any reviewer a canonical citation to check a travelling claim against.
- **Definition drift:** a metric's computation quietly changes while its name and history continue, manufacturing a trend. Mitigation: definition changes are signed spec changes producing new versions; snapshots carry their version; cross-version trend claims are a prohibited form.
- **Register capture:** pressure to soften a validity limit before a report goes out. Mitigation: changes are signed, versioned, and visible in the chain with their timing — a limit softened the week before a disclosure is itself a disclosable fact.
- **Label laundering:** labelling everything FORECAST to satisfy the checker while writing prose that reads as results. Mitigation: the prohibited-forms list covers grammatical presentation, and Phase E reviews (RFC-019) sample documents against the register as part of evaluation, not only at export time.
- **False precision:** intervals dropped in summarisation. Mitigation: RFC-009's interval rule is restated in the entries for portfolio-level metrics, and the claims check treats a portfolio point figure without an interval as an unlabelled claim.

### Tests & conformance

- Evidence v2 conformance vectors: an export containing an outcome number with neither packet citation nor TARGET/FORECAST label (must fail the claims check); an export containing a prohibited form (person-level score; clinical claim from RFC-024 metrics) (must fail); a snapshot whose `definition_version` matches no register version (must fail).
- Register completeness check: the set of metrics referenced across the RFC series and snapshot schemas is enumerated mechanically and compared against register entries; an unregistered reference fails.
- Historical binding test: after a definition change produces register version *n+1*, a snapshot computed under version *n* still validates against version *n*'s entry and is rejected if re-labelled as version *n+1*.
- Disclosure test (with RFC-025): a disclosed score resolves its validity statement to the current register entry text; paraphrased or truncated statements fail.

### Rollout

1. Register drafted with entries for all eight metrics, including the validity limits recorded in this RFC; signed and published with the series.
2. RFC-010 export and RFC-025 disclosure pipelines wired to the claims check; failures block export/disclosure.
3. Existing project documents reviewed once against the register; corrections made as visible revisions, and the review itself recorded — the register's first application is to the project's own decks.
4. Revalidation cadence attached to RFC-019 Phase E reviews; first scheduled review recorded at adoption.

### Non-goals

- The register does not make the metrics *valid* — it records what is and is not known about their validity. A fully registered metric can still be a weak proxy; the register's job is that nobody downstream has to guess that.
- No new metrics are defined here, and no definition is changed here: entries fix the definitions the series already uses, and changing one follows RFC-015's spec-change path, not an edit to this RFC.
- The register is not a marketing review board: it constrains factual claim forms, not tone, emphasis, or which true and cited results a document chooses to highlight.
- Nothing here retroactively validates claims made before the register existed; historical documents are judged, where it matters, against the register version now in force, and the discrepancy is the finding.

### Open questions

- Who signs register changes — the same human quorum (the required number of people who must agree) as RFC-002 releases, or a named measurement owner with a witness?
- Should the claims check block (fail the export) or warn for internal-only documents, reserving hard failure for external artefacts?
- What cadence is right for revalidation in a pilot-phase project: calendar-based, or strictly event-based (definition changes and Phase E reviews)?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
