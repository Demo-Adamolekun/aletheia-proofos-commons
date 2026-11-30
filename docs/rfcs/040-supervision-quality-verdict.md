# RFC-040 — Supervision Quality Verdict


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine a building inspector's checklist for one approval. Not "was the building good?" — only: were the required checks actually done and written down? This document proposes the same for approvals of computer-assisted work. A checker — automatic, tireless, and literal — goes through the supervision record and asks: did the reviewer answer the questions the weak points raised? Did every change come with a reason? Was shaky material openly flagged as shaky before it was accepted? The checker gives one of three answers: the record is complete, the record has gaps that should be known about, or the record is missing something required. It judges the paperwork of supervision, never the reviewer's talent, and it cannot pass or fail the case itself — it only reports, in a form the release decision can rely on. This is a proposal on paper, not something the software does today. If it were built, reviewers, release authorities, and auditors would use it.

### Summary

This proposes an automatic verdict on the supervision record behind an approval: complete, complete with warnings, or missing something required. It checks that the reviewer answered the questions the weak points raised, gave reasons for changes, and openly flagged shaky material before accepting it. It judges the record of supervision, never the reviewer, and it decides nothing by itself.

### Source concept

The ninth body of Santa Barbara Legal Clinic's proprietary ChessmanOS material — **Aletheia ProofOS Supervise: Supervision Quality Controls** — defines, as the first object of its category kernel, a **Constitutional Supervision Verdict**: a category-level decision stating whether an approval is "merely procedurally present or substantively defensible," computed deterministically from typed failure codes (missing engagement response, low confidence unreviewed, edit delta missing rationale, editorial operation missing rationale, planner override missing reference, competence snapshot missing, approval chain incomplete, manifest quality refs missing, public redaction not applied, replay quality mismatch, excessive reviewer burden), with a summary of booleans (engagement complete, edit delta complete, confidence review complete, competence snapshot present, replay quality valid, public redaction valid) and a three-state result: quality passed, quality warn, quality blocked. Its third layer restates the same verdict inside the release kernel. This RFC adopts the verdict once — a deterministic completeness evaluation over the supervision record — under this series' discipline: the verdict evaluates a *record*, its failure codes name record defects, and its result is an input to decisions made elsewhere, never a decision itself. The name is shortened deliberately: "constitutional" in the source means "at the level of the system's founding rules," which in this series is RFC-028's constitution lifecycle and the gate's policy profiles, not a property of this verdict.

### Problem

RFC-039 makes supervision visible; visibility alone does not make it *usable*. A release decision that wants to require real supervision needs a determinate answer to "was the supervision on this approval complete?" — computed the same way by the server, by an auditor, and by the offline verifiers, from the record, with the reasons enumerated rather than implied. Without such a verdict, completeness is assessed ad hoc: each release authority invents its own standard, an incomplete record passes where the checker was lenient and fails where they were strict, and the failure is discovered — if at all — as an argument about judgement rather than a checkable fact. Worse, the absence of a named verdict invites the opposite error: treating the *existence* of an approval signature as proof of supervision, which is precisely the rubber-stamp failure RFC-039 exists to expose. Per RFC-031's novelty test, this RFC declares itself an **enforcement measure**: it converts the supervision record from narrative evidence into a deterministic, replayable evaluation that other components — the gate via RFC-044, replay via RFC-045 — can cite by reference and recompute identically.

### Proposal

Specify a **Supervision Quality Verdict**: a deterministic evaluation of one approval's supervision record (RFC-039) and approval chain, producing a three-state result with typed reasons.

- **Inputs.** The verdict is computed from record facts only: the supervision record's entries and visible absences, the approval chain's completeness, the presence of the competence-context snapshot, and — where evaluated after the fact — replay results (RFC-045) and redaction validity for any public packet. No input describes the reviewer's history, identity-based attributes, or past verdicts: the same record always yields the same verdict, whoever the reviewer was.
- **Failure codes (blocking).** A closed, typed set, extended only by amendment: engagement question required by a gap and unanswered; low-confidence path accepted with no disclosure; edit delta without rationale; editorial operation acting on a suggestion with no reference; competence-context snapshot missing; approval chain incomplete (a required approver absent or out of order); replay quality mismatch, where a replay has been run and disagrees. Any failure code present makes the verdict **quality_blocked**.
- **Warning codes (non-blocking).** Conditions a release authority should see but that policy may tolerate: a rationale present but minimal; a suggestion accepted with an empty reason where the profile permits it; a disclosure that acknowledges uncertainty without citing a source. Warnings alone make the verdict **quality_warn**; neither failures nor warnings makes it **quality_passed**.
- **Summary block.** The verdict carries the source's boolean summary — engagement complete, edit-delta complete, confidence review complete, competence snapshot present, replay quality valid, public redaction valid — so consumers read the shape of the result without re-deriving it.
- **Determinism and immutability.** The verdict is a pure function of its cited inputs under RFC-015: both offline verifiers recompute it identically, and the evidence v2 suite carries verdict vectors. A verdict is immutable once a release cites it; re-evaluation after the record changes (by supersession, RFC-035) produces a new verdict that supersedes, never edits, the old.
- **The verdict authorises nothing.** A quality_passed verdict does not release, export, or approve anything; a quality_blocked verdict does not itself block anything. The verdict is a fact about a record. What that fact *does* — whether it warns, or blocks, or is merely filed — is policy, applied by the gate through RFC-044. Keeping the verdict pure is what lets it be recomputed by parties who have no authority and need none.

### Data model / schema

```jsonc
// SupervisionQualityVerdict — deterministic evaluation of one approval
{
  "type": "supervision_quality_verdict",
  "verdictId": "sqv_<uuid>",
  "matterId": "matter_<uuid>",
  "approvalRef": "string",
  "supervisionRecordRef": "string",     // RFC-039 record evaluated
  "recordHeadHash": "sha256:<hex>",     // exact record state evaluated
  "status": "quality_passed",           // quality_passed | quality_warn |
                                        // quality_blocked
  "failureCodes": ["string"],           // closed typed set (see Proposal)
  "warningCodes": ["string"],
  "summary": {
    "engagementComplete": true,
    "editDeltaComplete": true,
    "confidenceReviewComplete": true,
    "competenceSnapshotPresent": true,
    "replayQualityValid": true,         // true when no replay disagreement
    "publicRedactionValid": true
  },
  "evaluatedBy": "system",              // system | auditor | release_authority
  "policyRef": "string",                // profile under which warnings were
                                        // classified (versioned)
  "immutableAfterRelease": true
}
```

Invariants:

- The verdict is a pure function of (`supervisionRecordRef`, `recordHeadHash`, `policyRef`): identical inputs yield an identical verdict in the server and in both offline verifiers.
- Failure and warning code sets are closed; an implementation emitting an unlisted code is non-conformant, and a code's blocking/warning classification is fixed by the cited policy version, not chosen at evaluation time.
- No input to the function is a property of the reviewer as a person — role and record contents only — so the verdict cannot encode a reputation, however it is implemented.
- A verdict cites the exact record head it evaluated; evaluating a later head produces a new verdict, and consumers must name the verdict they relied on (RFC-044 does).

### Gate & Proof Spine integration

- The verdict is computed by the same decision-function discipline as the gate (RFC-015 determinism boundary): decision inputs are read only from stored records, and the evaluation is replayable from the chain without trusting the server.
- RFC-044's Release Quality Verdict consumes this verdict by reference; RFC-002's gate consumes RFC-044's — this RFC's verdict never reaches the gate directly, which keeps one integration path and one place where policy converts facts into consequences.
- Verdicts are signed chain artefacts, anchored with the matter's records; where a verdict is cited in an export, its hash joins the verification manifest (RFC-044's quality refs).
- Policy profiles (per RFC-004's configuration discipline) classify warnings and set which failure codes a profile treats as blocking where the source left discretion — the classification is signed, versioned configuration, so a verdict always names the rules it was computed under.

### API sketch

```
POST   /api/v1/matters/{matterId}/approvals/{approvalId}/supervision-verdict
                                                   -> 201 Verdict computed over the
                                                      record's current head
GET    /api/v1/matters/{matterId}/approvals/{approvalId}/supervision-verdict
                                                   -> 200 Latest verdict + the record
                                                      head it evaluated
POST   /api/v1/verifier/supervision-verdict        -> 200 Offline recomputation result:
                                                      verdict matches / mismatch + codes
                                                      (verifier path, no server trust)
```

### Security & threat considerations

- **Verdict shopping:** re-evaluating after cosmetic record changes until a pass appears. Mitigation: every verdict cites its record head; a release cites one verdict by hash (RFC-044), and the chain preserves the earlier blocked verdicts — shopping is visible as a sequence, and profiles may require the *first* verdict after approval, not the latest.
- **Warning laundering:** classifying a blocking condition as a warning by editing policy quietly. Mitigation: policy classification is signed, versioned configuration (RFC-028 lifecycle where the profile is institutional rule); a verdict names its policy version, and replay under the original policy reproduces the original result.
- **Completeness gaming:** minimal-effort entries that satisfy the letter of each check. Mitigation: the verdict claims completeness of *form* only, and says so; depth of engagement is assessed by humans and by RFC-046's aggregate patterns, not by inflating this verdict into a judgement it cannot support.
- **Verdict as personnel file:** a blocked verdict read as a mark against the reviewer. Mitigation: the verdict's subject is an approval record; reporting surfaces must present it as such, and RFC-046 forbids aggregating verdicts per person. An implementation that builds reviewer leaderboards from verdicts is non-conformant.

### Tests & conformance

- Determinism vectors: fixed supervision records with known verdicts — a complete record (quality_passed), a record missing one engagement response (quality_blocked with exactly that code), a record with warnings only (quality_warn), a record whose replay disagrees (quality_blocked, replay code) — recomputed identically by the server and both offline verifiers.
- Policy vectors: the same record under two policy versions whose warning classifications differ, yielding the two expected verdicts, each naming its policy.
- Supersession vectors: a record corrected by supersession (RFC-035) re-evaluates to a new verdict; the original verdict remains intact and citable, and a release citing the original is not silently upgraded.
- Adversarial vectors: a verdict computed over a record head that does not match the cited hash (rejected by verifiers); an emitted code outside the closed set (non-conformant).

### Rollout

1. Advisory mode: verdicts are computed and displayed alongside approvals, with no gate consequence, while profiles calibrate warning classifications against real records (RFC-019 phase discipline).
2. Warning surfacing: quality_warn and quality_blocked verdicts become visible in release preparation views, still without blocking.
3. Consequence only via RFC-044: a profile may make a non-blocked verdict a release condition only through RFC-044's release verdict and the ninth review's amendment to RFC-002 — this RFC's rollout never wires the verdict to the gate directly.

### Non-goals

- The verdict does not assess the *correctness* of the underlying decision, the quality of the reviewer's reasoning, or the reviewer's competence. It assesses whether the supervision record is complete against named requirements. A substantively wrong decision with a complete record passes this verdict, and that limitation is stated wherever the verdict is displayed.
- No per-person verdict history, rate, or trend is defined or permitted as a product surface; verdicts attach to approvals and matters.
- The verdict does not replace the release gate, RFC-002's adequacy checks, or human release authority — it is one evaluable fact among the inputs those mechanisms consume.

### Open questions

- Which failure codes, if any, should be blocking under *every* profile (a series-level floor), and which are legitimately profile discretion? The source blocks on all of them; pilot evidence may justify a floor-plus-discretion split.
- How should the verdict treat supervision records for approvals that predate RFC-039 (legacy approvals with no record)? A "not evaluable" outcome class may be needed so absence of the record is not silently read as a blocked verdict.
- Should warning codes expire or carry forward when a matter is re-released (RFC-035 corrections), or is each verdict strictly a function of its own record head?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
