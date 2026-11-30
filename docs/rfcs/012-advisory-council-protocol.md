# RFC-012 — Advisory Council Protocol


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a team proposes a course of action for a difficult case, such as settling or closing it. Specialist computer advisers, acting as Risk, Legal, and Ops reviewers, each give an opinion. The risk adviser urges caution, but that warning is dropped from a short summary, and the plan moves ahead as if everyone agreed. This document proposes keeping every signed opinion in full, including disagreement, so nothing is smoothed away. It also sets a hard rule: an adviser's opinion can never move the plan forward. Only a human can do that, by recording a clear commitment with a named owner, witnesses, a due date, and whether the step can be undone. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, the human decision-makers, the staff carrying out the plan, and the people whose cases it concerns would be affected.

### Summary

This plan sets up a group of specialist computer advisers, in roles such as Risk, Legal, and Ops, each working only within its own area. They give signed opinions on a proposed course of action, and any disagreement between them is kept in full, never smoothed away in a summary. Nothing moves forward until a human records a Commit or Execute decision, with a named owner, witnesses, and dates.

### Source concept

The Santa Barbara Legal Clinic's proprietary ChessmanOS **Multi Agent Check** (also presented as the AI Review Council): specialist agents — Risk, Legal, Ops — review a proposed Resolution Path, rank and critique it, and record their assessments, after which a human decision-maker secures an explicit **Commit/Execute** with an assigned owner, witnesses, and dates before anything proceeds.

### Problem

RFC-001's ResolutionPath already records approvers and dissenters, and RFC-004 gives stages scoped identities. What is missing is a disciplined way for *automated specialist review* to inform a path without quietly acquiring authority over it. The failure mode is gradual: an agent's recommendation is displayed prominently, humans defer to it under time pressure, dissenting agent assessments are dropped from the summary, and within a few cycles the "advisory" system is effectively deciding — with no human decision anywhere in the record that a verifier could point to. A proof system cannot tolerate authority that exists in practice but not in the record.

### Proposal

Define an **Advisory Council Protocol** over RFC-001 ResolutionPaths. Specialist agents — configured roles such as Risk, Legal, and Ops, each a stage-scoped identity under RFC-004 — emit **signed advisory opinions** on a path: an assessment, the evidence refs it rests on, and a recommendation. Dissent between advisors is preserved in full; no opinion is summarised away.

The protocol's hard rule: **an advisory opinion never moves a path forward.** The only event that advances a ResolutionPath is a **human Commit record**, signed by an authorised human, carrying the fields of the source material's Commit modal:

- **owner** — the named human accountable for execution,
- **witnesses** — the humans attesting the commit,
- **due date** — the date by which the committed step is to be executed or reviewed,
- **rollback flag** — whether and how the committed step can be rolled back, set at commit time, not improvised later.

Where advisors diverge beyond the configured threshold, the divergence is routed to **RFC-003's divergence handling**: the path halts for human resolution, and the resolution is recorded as RFC-003 prescribes. Advisory opinions are AI-generated artefacts for the purposes of RFC-011 and carry model/prompt provenance records (records of which model and prompt produced the opinion).

### Data model / schema

```jsonc
// AdvisoryOpinion + HumanCommit — canonical JSON, signed chain events
{
  "type": "advisory_opinion",
  "opinionId": "op_<uuid>",
  "pathId": "path_<uuid>",             // RFC-001 ResolutionPath
  "advisorRole": "risk",               // risk | legal | ops | deployment-defined role
  "advisorStageId": "stage identity (RFC-004)",
  "assessment": "string",              // the advisor's reading of the path
  "evidenceRefs": ["string"],          // chain refs the assessment rests on
  "recommendation": "proceed",         // proceed | proceed_with_changes | halt
  "provenanceRef": "prov_<uuid>",      // RFC-011 record for this generated opinion
  "issuedAt": "RFC3339"
}

{
  "type": "human_commit",
  "commitId": "commit_<uuid>",
  "pathId": "path_<uuid>",
  "committedBy": "actor_<uuid>",       // authorised human; agent identities are invalid here
  "owner": "actor_<uuid>",
  "witnesses": ["actor_<uuid>"],
  "dueDate": "RFC3339",
  "rollback": {
    "permitted": true,
    "method": "string | null"          // how rollback is performed, declared in advance
  },
  "consideredOpinions": ["op_<uuid>"], // opinions on record at commit time, incl. dissenting
  "committedAt": "RFC3339"
}
```

Invariants:

- A path state transition is valid only if its immediate cause is a `human_commit` (or another gate-authorised human event under RFC-001); an `advisory_opinion` can never be the cause of a transition.
- `committedBy` must resolve to a human actor with commit authority for the scope; a stage or service identity in this field invalidates the commit.
- `consideredOpinions` must list every opinion on record for the path at commit time, including opinions recommending `halt`. A commit that omits a dissenting opinion is invalid.

### Gate & Proof Spine integration

- The protocol is **advisory infrastructure around the existing gate**, and the gate enforces its one rule mechanically: path transitions check for a valid `human_commit`; opinions are inputs the gate records but never acts on. As with every RFC in this series, **the council authorises nothing — the server-decides gate and the committing human do.**
- Opinions and commits are Ed25519-signed (Ed25519 is a widely used digital-signature method) chain events in canonical JSON, committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show) with the path's other events, so the offline JavaScript and Python verifiers can reconstruct, for any path, exactly what was advised, what was dissented, and which human committed.
- Verifiers gain a council check: for each path transition, confirm a preceding valid `human_commit`; confirm `consideredOpinions` completeness against the opinions in the chain at that point; confirm any inter-advisor divergence beyond threshold has a corresponding RFC-003 resolution event before the commit.
- Advisor identities are RFC-004 stage identities with keys held as the baseline key-service separation prescribes; an opinion signed outside its role's scope is invalid.

### API sketch

```
POST   /api/v1/resolution-paths/{pathId}/opinions        -> 201 AdvisoryOpinion (advisor stage identities only)
GET    /api/v1/resolution-paths/{pathId}/opinions        -> 200 [AdvisoryOpinion] (complete, dissent included)
POST   /api/v1/resolution-paths/{pathId}/commits         -> 201 HumanCommit (authorised humans only)
GET    /api/v1/resolution-paths/{pathId}/commits         -> 200 [HumanCommit]
```

### Security & threat considerations

- **Authority creep:** the central threat is social, not cryptographic — advisors becoming de facto deciders. Mitigation: the gate mechanically requires a human commit for every transition, and the record shows advice and decision as separate, differently-signed events, so deference is visible in audit rather than hidden.
- **Dissent suppression:** a commit that cherry-picks favourable opinions. Mitigation: `consideredOpinions` completeness is verifier-checked against the chain; an omitted dissent invalidates the commit.
- **Advisor impersonation / scope escape:** an agent opining outside its role. Mitigation: opinions are signed by RFC-004 stage keys scoped to the role; out-of-scope opinions are invalid.
- **Rubber-stamp commits:** a human committing without reading dissent. Mitigation is partial by design: the record preserves the dissent and the commit's accountability (named owner, witnesses), which is what a proof system can honestly provide; organisational remedies sit outside the software.
- **Opinion flooding:** generating many opinions to manufacture an appearance of consensus. Mitigation: one current opinion per advisor role per path version; a revised opinion supersedes explicitly, and the superseded opinion remains in the chain.

### Tests & conformance

- Evidence v2 conformance vectors: path with concurring opinions and a valid human commit (must advance); path with opinions but no commit (must not advance); commit omitting a dissenting opinion (must be invalid in both verifiers); commit signed by a stage identity (must be invalid); advisor divergence beyond threshold with no RFC-003 resolution (commit must be blocked).
- Adversarial tests: opinion submitted after the commit that claims to have informed it (ordering must fail the completeness check); forged witness signature on a commit; opinion from an out-of-scope stage key.
- Property test: for randomised path histories, every state transition in the chain is preceded by a valid human commit, as recomputed by both offline verifiers.

### Rollout

1. Protocol enabled behind a feature flag for one pilot scope; opinions recorded, commits enforced by the gate from the start (there is no observe-only mode for the hard rule).
2. Divergence thresholds tuned on pilot evidence; advisor role set reviewed.
3. Flag removed for pilot scopes; default-off elsewhere until evaluated.

### Non-goals

- **No agent voting.** Advisors do not vote, and no tally of recommendations has any effect on a path.
- **No quorum of agents.** No number of concurring opinions substitutes for, or reduces, the human commit requirement.
- **No autonomous commit.** No configuration may cause a path to advance without a human commit event; this is a hard non-goal, not a default to be relaxed.
- No ranking of humans by how often they follow advice; the protocol records decisions, it does not score decision-makers (see the amendments note in the series README on person-scoring).

### Open questions

- Which advisor roles should the reference implementation ship, and how are deployment-defined roles registered and scoped?
- Should a commit be permitted while an RFC-003 divergence resolution is pending if the divergence concerns a different aspect of the path?
- What is the right default divergence threshold, and should it be per-role-pair?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
