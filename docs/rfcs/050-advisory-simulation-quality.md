# RFC-050 — Advisory Simulation Quality Governance


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine the software runs a simulation to help plan a case — what happens if we send this letter, what if that deadline slips — and the result looks confident. Before anyone relies on it, someone should ask: was it built on enough of the evidence, does it stay steady if the inputs wobble, does it respect every boundary, can it be replayed later? This document proposes seven named checks, each a measured score against a limit set in advance: coverage, steadiness, convergence, preservation, boundedness, boundary respect, and review completeness. If any check fails, the simulation's output is marked blocked, the weakest check is named together with the repair that would fix it, and the output cannot be presented to a reviewer as ready or relied on as an input. The checks govern advice, never decisions: the approval gate is untouched. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, staff who run or rely on advisory simulations would use it.

### Summary

This proposes quality checks that any advisory simulation must pass before its output may be shown to a reviewer as ready: seven named checks, each a measured score against a set limit, with failures blocking and the weakest check named together with its repair. A blocked output stays visibly blocked wherever it is cited, and may not be relied on as an input.

### Source concept

The tenth body of ChessmanOS material — **Aletheia AI Liaise** — subjects advisory simulation to **numerical governance** (`numerical-governance.ts`, `advisory-simulation-quality.ts`), borrowing the quality vocabulary of numerical methods: **consistency, stability, convergence, conservation, boundedness, realizability, accuracy**. Each property is a check with a measured score in [0,1], a stated rationale, and a **blocking threshold**: consistency is source coverage (≥ 0.6); stability is one minus the numerical error estimate (≥ 0.55); convergence is a convergence signal (≥ 0.55); conservation is replay compatibility (≥ 0.8); boundedness is contradiction boundedness (≥ 0.55); realizability is boundary respect (≥ 1 — any disrespect blocks); accuracy is human review completeness (≥ 0.6). The aggregate **quality record** carries the checks, the minimum and mean scores, and a `blocked` flag set by any blocking check, hashed, with `advisoryOnly: true` and `humanReviewRequired: true` fixed. The same document's **trust gradient** adds the weakest-dimension discipline: name the lowest-scoring dimension and the next repair action for it. This RFC adopts the checks, the thresholds as starting configuration, and the weakest-check repair discipline folded into the quality record. It does **not** adopt the trust gradient's separate composite score: the series already carries a matter-readiness composite (RFC-041) and a claims register that exists to prevent overlapping scores from being shopped against each other (RFC-026); the repair guidance survives, the second score does not. The numerical vocabulary is retained with the operational meanings stated here — the checks measure properties of *this system's records*, not of any numerical solver.

### Problem

Advisory simulation is the Brain's most persuasive output and its least governed. A simulation result enters a matter as a polished artefact — a projected outcome, a recommended path — with nothing in the record stating what it was built on: how much of the evidence it covered, whether small input changes would flip it, whether it can be replayed at all, whether producing it crossed a boundary it should have respected. Reviewers see the conclusion, not the footing. The candidate-only contract (eighth review, amending RFC-011 and RFC-004) already keeps model outputs from advancing themselves; what it does not do is distinguish a well-founded simulation from a hollow one — both are equally "candidates", and the hollow one is usually better presented. Per RFC-031's novelty test, this RFC's target is a **capability and integrity improvement**: a deterministic, recomputable quality evaluation that every advisory simulation carries, whose failure has a defined consequence — the output may not be presented as review-ready or relied on as an input — so that the strength of advice becomes a property of the record, not of its formatting.

### Proposal

Adopt **advisory simulation quality evaluation** as a required companion record for advisory simulations.

- **The seven checks.** Every quality evaluation computes the seven checks named in the Source concept, each from a **named derivation over records**, never from caller assertion: source coverage is evidence nodes bound per claim (a coverage ratio, adjacent to but distinct from RFC-002's Evidence Adequacy Ratio, which is computed over verified claims for gate purposes — the two are never interchanged); contradiction boundedness derives from open-contradiction counts (RFC-007); replay compatibility is the result of an actual replay-compatibility determination — RFC-049's conservation check or an RFC-013 replay outcome, cited by hash; boundary respect derives from RFC-049's boundary violation risk (respect is 1 exactly when the risk is 0); the convergence signal derives from RFC-049's convergence check or a stated iteration record; human review completeness derives from the matter's approval and supervision records (RFC-039); the numerical error estimate derives from RFC-049's turbulent energy or a stated sensitivity record. Where a derivation cannot be run, the check is recorded as **not evaluable** with the reason — never silently scored.
- **Thresholds as policy.** Each check's blocking threshold is signed, versioned configuration per policy profile (the demo / pilot / regulated-production classes adopted in the ninth review). The source's thresholds (0.6 / 0.55 / 0.55 / 0.8 / 0.55 / 1 / 0.6, in the order above) are the recorded starting values. A quality record cites the threshold set it was evaluated under. Realizability's threshold is 1 in every profile this RFC contemplates: a simulation that disrespects a boundary is not a weaker simulation, it is a blocked one.
- **The quality record and the block.** The evaluation emits a signed chain record: the seven checks (score, threshold, passed/blocking, rationale), the minimum and mean scores, the `blocked` flag, the **weakest check** and its **next repair action** from a fixed per-property repair table (coverage → attach authoritative source material and bind it to claims; boundedness → route open contradictions to human disposition; review completeness → collect the required review records; replay compatibility → repair the event chain or replay references; boundary respect → reconfirm the output has not crossed a Proof Spine boundary; and so on, one stated action per property). The record is hashed and committed like any other.
- **Consequences of a block.** A blocked quality record has exactly three consequences, all about presentation and reliance, none about authority: (1) the simulation's output may not be presented to a reviewer as review-ready (RFC-051's posture consumes this flag); (2) the output may not be cited as a relied-upon input in another artefact's RFC-011 provenance — it remains citable as a *considered and rejected* input, with the block visible; (3) any surface rendering the output renders the block and the weakest check with it (RFC-018). A block is not a deletion and not a judgement of the underlying case: it is a statement about this simulation's footing.
- **Quality authorises nothing.** Passing all seven checks makes a simulation *presentable*, not correct, and never authoritative: the output remains a candidate under RFC-011, human review remains required, and the gate's relationship to simulation output is unchanged — the gate does not take simulation output as a decision input except through the human-reviewed artefacts that cite it.

### Data model / schema

```jsonc
// AdvisorySimulationQuality — signed chain event; companion to a simulation
{
  "type": "advisory_simulation_quality",
  "qualityId": "asq_<uuid>",
  "tenantId": "tenant_<uuid>",
  "matterId": "matter_<uuid>",
  "simulationObjectId": "string",    // the simulation output being evaluated
  "checks": [
    {
      "checkId": "check_<uuid>",
      "property": "conservation",    // consistency | stability | convergence |
                                     // conservation | boundedness |
                                     // realizability | accuracy
      "score": 1.0,                  // in [0,1], from the named derivation
      "derivationRef": "string",     // record the score was computed from
      "threshold": 0.8,              // from the cited threshold set
      "passed": true,                // score >= threshold
      "blocking": false,             // !passed
      "rationale": "string"          // stated, never empty
    }
  ],
  "minimumScore": 0.0,
  "meanScore": 0.0,
  "blocked": false,                  // any check blocking, or any check
                                     // recorded not evaluable
  "weakestProperty": "stability",    // lowest-scoring check
  "nextRepairAction": "string",      // from the fixed per-property table
  "thresholdSetRef": "string",       // signed configuration: thresholds + profile
  "advisoryOnly": true,              // literal; any other value is non-conformant
  "humanReviewRequired": true,       // literal; any other value is non-conformant
  "qualityHash": "sha256:<hex>",
  "createdAt": "RFC3339"
}
```

Invariants:

- Every score recomputes from its cited derivation record under the cited threshold set; a quality record whose scores cannot be recomputed is invalid, and a check with no runnable derivation is recorded not evaluable — which blocks — never estimated.
- `blocked` is exactly the disjunction of the checks' blocking flags and not-evaluable marks; a record whose flag disagrees with its checks is non-conformant.
- The weakest property is the minimum-score check (ties broken by the fixed property order in the schema comment), and the repair action is the table entry for that property — both recomputable, neither free text chosen by the evaluator.
- A quality record is bound to one simulation object by hash; re-running the simulation is a new object with a new evaluation, and the old evaluation is never edited to match.

### Gate & Proof Spine integration

- The gate's authority and conditions are untouched: quality evaluation governs the advisory plane's outputs, and the gate neither requires nor rewards a passing quality record. What changes is upstream hygiene — material reaching human reviewers and, through them, gate decision packages arrives with its footing attached.
- Quality records are Ed25519-signed chain events committed to the RFC 9162 Merkle log; both offline verifiers gain the recomputation check, so an exported packet containing a simulation also contains the means to verify its quality record offline.
- RFC-011 provenance records for artefacts that rely on a simulation cite the simulation's quality record by hash; the verifiers' provenance check (RFC-011) reports a cited quality record's blocked state as part of the reliance chain — blocked reliance is visible in verification output, not just in consoles.
- Threshold sets are configuration under RFC-015 and, where a profile functions as institutional rule, RFC-028's lifecycle; a threshold change never re-evaluates history — past quality records stand under the set they cite.

### API sketch

```
POST   /api/v1/matters/{matterId}/simulations/{simulationId}/quality
                                                            -> 201 AdvisorySimulationQuality
                                                                 (evaluation run over the
                                                                 cited derivations)
GET    /api/v1/matters/{matterId}/simulations/{simulationId}/quality
                                                            -> 200 AdvisorySimulationQuality
POST   /api/v1/matters/{matterId}/simulations/{simulationId}/quality/verify
                                                            -> 200 Recomputation report
                                                                 (verifier path)
```

### Security & threat considerations

- **Input flattery:** a simulation's sponsors declaring its coverage or boundary respect rather than deriving them. Mitigation: scores exist only as derivations from cited records; the schema has no caller-supplied score field that survives verification, and a derivation reference that does not resolve invalidates the record.
- **Threshold shopping:** evaluating under the demo profile to present in a regulated context. Mitigation: the quality record cites its threshold set and profile; surfaces must display the profile wherever a non-blocked result is shown, and RFC-051's policy names the profile it accepts for review-ready posture.
- **Block laundering:** re-presenting a blocked output's conclusions through a fresh artefact that omits the reliance. Mitigation: provenance reliance is by hash and transitive in verification reporting; an artefact whose reasoning chain passes through a blocked simulation shows the block in its reliance chain whether or not its author cited it — where the chain is recorded at all, which RFC-011 already requires for AI-derived inputs.
- **Score theatre:** the mean score quoted while the minimum fails. Mitigation: the record's headline fields are `blocked` and `weakestProperty`; the mean exists for trend reporting under RFC-026's discipline and may not be displayed without the blocked state on any surface this series governs.

### Tests & conformance

- Evidence v2 conformance vectors: a simulation with all derivations strong (no block; weakest named correctly); a simulation with boundary violation risk non-zero (realizability scores below 1, blocked, repair action is the boundary entry); a simulation whose replay derivation is missing (conservation not evaluable, blocked, reason recorded).
- Adversarial tests: a quality record with a score no derivation supports (recomputation fails); `blocked` false while a check blocks (non-conformant); a threshold set substituted after evaluation (hash mismatch against the cited set).
- Property test: for randomised derivation outcomes, blocked, minimum, mean, and weakest property recompute identically in both verifiers.

### Rollout

1. Evaluations computed and recorded for advisory simulations in the pilot profile, in observation mode: blocks recorded and shown to the simulation's requester, presentation rules not yet enforced.
2. Presentation and reliance consequences enabled: blocked outputs cannot be labelled review-ready or cited as relied-upon inputs; the reliance-chain reporting ships in both verifiers in the same step, so the rule is checkable from day one.
3. Threshold sets reviewed against pilot evidence under an RFC-009 plan; changes ship as new configuration versions with the evaluation cited.

### Non-goals

- No second readiness score: the trust gradient's composite is deliberately not adopted (see Source concept); matter readiness remains RFC-041's index, and this RFC's record is a per-simulation quality evaluation, not a matter grade.
- No judgement of simulation *conclusions*: the checks evaluate footing (coverage, steadiness, preservation, boundaries, review), never whether the simulation's recommendation is wise. A well-footed bad idea passes; that is the human reviewer's problem, and this RFC's job is to make sure they can see the footing while they judge it.
- No gate conditions: nothing here adds, removes, or weights any condition the release gate evaluates.

### Open questions

- Should `not evaluable` decay: a derivation unavailable at evaluation time but runnable later — is the remedy a fresh evaluation of the same simulation object, or is the simulation itself re-run? (This RFC's invariants imply the former is possible only if the simulation object is immutable; pilot practice should confirm it is.)
- What sensitivity record should ground the error estimate where RFC-049's field is not computed for a matter — a perturbation re-run of the simulation, and if so at what perturbation sizes?
- Should the repair table's actions be allowed to carry machine-checkable completion conditions (e.g. boundedness repaired = open contradictions below the threshold on re-evaluation), or remain human-readable instructions?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
