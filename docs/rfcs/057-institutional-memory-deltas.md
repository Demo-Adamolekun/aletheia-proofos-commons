# RFC-057 — Governed Institutional Memory Deltas


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine a clinic's casework quietly teaches it things: this checklist question always catches a problem, that template paragraph always needs the same correction, this kind of case always arrives missing the same document. In most organisations those lessons live in people's heads, or get baked into templates by whoever edits them, with no record of why, what evidence supported the change, or how to undo it when it turns out wrong. This document proposes that every change to what the institution *remembers* — its templates, checklists, precedents, and working patterns — be made as a formal delta: a small, signed proposal stating what changes, what case evidence justifies it, who approved it, and how it can be rolled back. Learning still comes from the pattern-spotting machinery elsewhere in this series, which can only recommend; the delta is how a recommendation becomes a change — through a person, on the record, reversibly. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, the people who own an institution's templates and practices would use it.

### Summary

This proposes that every change to what an institution remembers — templates, checklists, precedents, working patterns — be made as a formal delta: what changes, the case evidence behind it, who approved it, and how it rolls back. Learning machinery recommends; a delta is how a recommendation becomes a change, through a person, on the record, reversibly.

### Source concept

The eleventh body of material — the **InfraR&D Cloud / Source Schema** canon — specifies an **InstitutionalMemoryDelta** (schema 48) under the purpose line "governed learning": a change object typed by what it alters (`precedent | policy_update | workflow_pattern | risk_pattern | template_improvement`), carrying before/after hashes, the source packets that evidence it, the approvals behind it, and a deployment state machine (`proposed | approved | deployed | rolled_back | rejected`) — with the canon's summary: "learning is approved and reversible." The series already owns both ends of this and lacks the middle: RFC-046's learning signals *recommend* process changes and are forbidden from executing any; RFC-028's amendment lifecycle governs changes to the constitution's clauses, but templates, checklists, and precedents are not constitution clauses and today change — in the world this series designs for — by untracked edit. The delta is the missing governed path between a signal and a changed practice. One boundary is drawn in adoption: the source's `policy_update` type is narrowed — a delta may change an operational template or checklist freely through this lifecycle, but anything that is a rule of decision (a profile, a burden table, a constitution clause) still travels RFC-028's lifecycle; the delta records and deploys it, it does not become a cheaper way to amend rules.

### Problem

Institutions that adopt the rest of this series will accumulate exactly the evidence RFC-046 surfaces — recurring corrections, recurring gaps, recurring overreach — and will act on it, because acting on it is the point. The question is whether those actions leave records as good as the records that motivated them. An unrecorded template edit has three failure modes this series exists to prevent elsewhere. It is unaccountable: six months later nobody can say why paragraph four changed, or on what evidence, or whose call it was. It is unevaluable: if the correction the edit was meant to reduce keeps happening, nothing connects the edit to its hypothesis, so the institution cannot learn whether its learning worked (RFC-005's forecast discipline has nothing to attach to). And it is irreversible in practice: rolling back requires remembering the prior text, which is precisely what an edit destroys. The series forbids exactly these properties in case records — append-only, signed, supersession instead of overwrite (RFC-035) — and this RFC extends the same discipline to the institution's own memory, which is otherwise the least governed store in the building.

### Proposal

Specify **Institutional Memory Deltas**: a signed lifecycle object for every change to institutional memory artefacts — templates, checklists, precedent collections, workflow patterns, and risk patterns.

- **Delta content.** Each delta names: the artefact and its current version (by hash); the proposed new version (by hash, with the artefact itself stored as a chain object); the delta type; the evidence basis — RFC-046 signal references, matter counts, or a stated incident — recorded as references, not rhetoric; the expected effect, stated measurably where the artefact permits (the correction class expected to fall, the gap expected to close), in RFC-005's forecast form; and the rollback target, which is simply the prior version, retained.
- **Lifecycle.** `proposed → approved → deployed`, with `rejected` and `rolled_back` as recorded terminal branches. Proposal and approval are separate acts by (per profile) separate people; deployment is the act that makes the new version the one new matters see; matters already in flight keep the version they started under, unless a profile states otherwise for safety corrections — mid-matter artefact swaps are themselves recorded against the matter.
- **Rollback as a first-class act.** Rolling back a deployed delta restores the prior version as current and records the rollback with its reason (the expected effect did not materialise; a regression appeared; the evidence was misread). Rollback is not failure bookkeeping: a delta whose forecast was honestly stated and honestly missed, then rolled back on the evidence, is the learning loop working — and RFC-046 reports rollback rates as process health, never as anyone's error.
- **Evaluation hook.** A deployed delta carries a review point (a period or a matter count) at which its expected effect is compared with what the records show — the comparison is an RFC-046 input and, where the delta's claim was strong, material for a pre-registered RFC-009 evaluation. A delta that reaches its review point unevaluated is flagged by the same machinery that flags any other overdue record.
- **The delta authorises nothing.** Approving a delta changes a template; it does not change what any person may approve, release, or export, and a delta that purported to alter authority, profiles-as-rules, or gate conditions is outside this lifecycle entirely (RFC-028's, or a future amendment's). The delta is how memory changes; authority changes elsewhere, deliberately more slowly.

### Data model / schema

```jsonc
// InstitutionalMemoryDelta — one governed change to institutional memory
{
  "type": "institutional_memory_delta",
  "deltaId": "delta_<uuid>",
  "tenantId": "tenant_<uuid>",
  "artefact": { "artefactId": "artefact_<uuid>",
                "kind": "template",   // template | checklist | precedent |
                                      // workflow_pattern | risk_pattern
                "beforeHash": "sha256:…",
                "afterHash": "sha256:…" },
  "deltaType": "template_improvement",
  "evidenceBasis": { "signalIds": ["signal_<uuid>"],
                     "matterCount": 0,
                     "statement": "string" },
  "expectedEffect": { "measure": "string",     // RFC-005 forecast form
                      "direction": "decrease",
                      "reviewAfter": { "matters": 50 } },
  "state": "deployed",            // proposed | approved | deployed |
                                   // rolled_back | rejected
  "proposedByActorId": "actor_<uuid>",
  "approvedByActorId": "actor_<uuid>",
  "deployedAt": "string",
  "rollbackOfDeltaId": null,       // set on a rollback delta's target
  "packetId": "packet_<uuid>"
}
```

Invariants:

- Artefact versions are content-addressed and retained forever; "current version" is a pointer the lifecycle moves, never an overwrite. Any state of the institution's memory is reconstructable as of any date.
- A delta's evidence basis references must resolve to records that existed at proposal time; evidence created after approval cannot be cited as its basis (it may ground a later delta).
- Deployment affects new matters by default; the set of matters that used each artefact version is enumerable, so an artefact version's consequences are auditable matter by matter.
- A rolled-back delta's artefact version may be re-proposed only by a new delta citing the rollback and stating what differs — silent resurrection of a rejected change is non-conformant.

### Gate & Proof Spine integration

- RFC-046 is the delta's primary source of proposals and its evaluator: signals recommend, deltas dispose, and deployment outcomes flow back as signal inputs — the loop closes through records, not through the learning machinery touching anything.
- RFC-028's lifecycle governs rules of decision; this lifecycle governs memory artefacts. Where an artefact is arguably both (a checklist that functions as a rule), the stricter lifecycle applies, and the delta records which governed it and why.
- RFC-005's forecast-versus-realised discipline supplies the expected-effect form and the comparison at review; RFC-009 pre-registration is available where a delta's claim is strong enough to deserve a study rather than a review point.
- Matters cite the artefact versions they used (through RFC-032's Binder sections), so a matter's record remains interpretable after the template it was built under has been superseded twice — replay (RFC-045) reconstructs with the versions in force at the time, not the current ones.

### API sketch

```
POST   /api/v1/memory/deltas                       -> 201 Delta proposed
                                                          (artefact + evidence)
POST   /api/v1/memory/deltas/{deltaId}/approve     -> 200 Approved (separate
                                                          act, signed)
POST   /api/v1/memory/deltas/{deltaId}/deploy      -> 200 Deployed; new matters
                                                          see the new version
POST   /api/v1/memory/deltas/{deltaId}/rollback    -> 200 Rolled back, prior
                                                          version current again
GET    /api/v1/memory/artefacts/{artefactId}/history
                                                   -> 200 Every version, every
                                                          delta, every outcome
```

### Security & threat considerations

- **Memory poisoning:** a delta that quietly weakens a checklist's protective question, proposed on thin evidence. Mitigation: evidence bases must resolve and meet the profile's minimum matter counts (cohort discipline borrowed from RFC-046); approval is a separate, signed act; and the change's full text diff is part of the delta record, reviewable by anyone with artefact access.
- **Rollback wars:** factions deploying and rolling back each other's deltas. Mitigation: re-proposal after rollback requires citing the rollback and stating the difference; the artefact history makes oscillation visible as process evidence rather than letting it masquerade as progress.
- **Forecast theatre:** expected effects stated so vaguely they cannot miss. Mitigation: the forecast form (RFC-005) requires a measure and a review point; a delta whose effect cannot be stated measurably may still be proposed, but is labelled unmeasurable in the record, and profiles may refuse such deltas for protective artefacts.
- **Version confusion in live matters:** staff unsure which template version governs a matter. Mitigation: the matter's record pins its versions; the console question "which version am I under" is answered from the matter, never from the artefact's current pointer.

### Tests & conformance

- Lifecycle vectors: propose → approve → deploy with version pointer movement; propose → reject (pointer unmoved, rejection recorded); deploy → rollback (prior version current, rollback delta linked).
- Evidence vectors: a proposal citing a signal that did not exist at proposal time (rejected); a re-proposal of a rolled-back change without citing the rollback (rejected).
- Matter-pinning vectors: a matter started under version 3 continuing under version 3 after version 4 deploys; the matter set per version enumerable and exact.
- Reconstruction vectors: the institution's memory state as of a past date rebuilt from the delta chain and matching the recorded state (RFC-015 determinism).

### Rollout

1. Deltas recorded for template and checklist changes in pilot scopes, deployment still possible by the old path but visibly marked as ungoverned when used — the contrast is the adoption argument.
2. The old path retired per artefact class; review points begin falling due and RFC-046 starts reporting forecast-versus-realised for deltas.
3. Precedent and workflow-pattern artefacts join, once the institution has felt the lifecycle on low-stakes templates and its approval separations are habitual.

### Non-goals

- Deltas do not amend rules of decision, profiles, burden tables, thresholds, or the constitution — those travel RFC-028's lifecycle or their own registered-claim discipline (RFC-026), and a delta that reaches for them is out of scope by construction.
- The lifecycle does not judge whether a change is wise; it ensures the change is evidenced, approved, reversible, and evaluated. Institutions remain free to make bad changes — on the record, where they can be found and undone.
- No automatic delta generation is specified: RFC-046 signals may be drafted into proposals by tooling, but a proposal enters the lifecycle only as a person's signed act.

### Open questions

- What minimum evidence should a profile require per artefact kind — a template wording fix and a checklist's protective question should presumably not clear the same bar?
- Should deployment of a delta affecting in-flight matters ever be permitted mid-matter for safety corrections, and if so, whose act authorises the swap against an individual matter?
- How should deltas compose across RFC-022 federation — may one institution adopt another's deployed delta as a proposal citing foreign evidence, and what does the evidence basis mean when the matters are not inspectable locally?

---

### Implementation note — 2026-12-02

The lifecycle core of this RFC is implemented in `src/server/learning/post-release-learning.ts`, with tests in `tests/unit/post-release-learning.test.ts`. Landed: the InstitutionalMemoryDelta lifecycle (proposed, approved, deployed, rolled_back, rejected) over a version registry in which artefact versions are retained forever and the current version is a pointer the lifecycle moves; proposal and approval as separate acts, with self-approval refused; evidence bases that must resolve to signals existing at proposal time; deployment that refuses when the artefact's current version has moved since proposal; matters pinned to the artefact version they started under, unaffected by later deployments; rollback restoring the prior version as current, with its reason recorded; re-proposal of a rolled-back change only by a delta citing the rollback; and refusal of the policy_update type, since rules of decision travel the RFC-028 lifecycle. Not yet landed: persistence, the HTTP endpoints in the API sketch, the evaluation review-point scheduler, and mid-matter artefact swaps for safety corrections.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
