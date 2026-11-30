# RFC-004 — Stage-Scoped Agents (SCLF)


### Status

Proposal. Tier 1 — build next.

### In plain words

In many offices, one shared computer account can read files, change them, and send them out. If something goes wrong, no one can tell which step caused it. This document proposes splitting the work into five separate job identities: Observe, Orient, Decide, Act, and Verify. Each gets only the keys and permissions its step needs. For example, the part that only watches and sorts incoming records cannot write or export them. Each step is judged only on measures it can affect, and results are shown step by step. No step can approve a release; that stays with the server, under human approval. The document also rules out grading people by personality type. This is a proposal on paper, not something the software does today, and nothing in it can approve anything by itself. The service teams running the system, and staff who rely on its reports, would use it if built.

### Summary

This splits service work into five separate job identities — Observe, Orient, Decide, Act, and Verify — each with only the keys and permissions it needs. A part that only needs to watch cannot write or export files. Each part is judged only on measures it can affect, shown by stage on screen. No part can approve a release. That stays with the server, under human approval.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **Stage Critical Lead Function (SCLF) CoPilots** (stage helpers, one focused on each stage of work): each phase of the OODA loop (a repeating Observe, Orient, Decide, Act cycle for handling work) is guarded by a purpose-built co-pilot scored only on the KPIs (key performance indicators — the measures used to judge results) it can actually move, with console reporting broken out by SCLF.

### Problem

Automated and semi-automated work in the baseline — ingestion, verification, summarisation, export preparation — runs under broad service identities. A component that only needs to *observe* (read and classify) may hold credentials that let it *act* (write or export). When something goes wrong, logs show a service acted, but not which stage's responsibility it was, and stage-level performance (where do matters stall? which stage introduces errors?) cannot be measured because stages are not identities.

**Explicit exclusion:** the source material pairs its co-pilots with personality typings (MBTI, a well-known personality questionnaire). This RFC adopts none of that. There is no personality, psychological, or behavioural profiling of clients, users, or staff anywhere in this proposal — stages are software identities with scopes, nothing more.

### Proposal

Decompose service work into five stage identities aligned to the OODA/PDSA loop — **Observe, Orient, Decide, Act, Verify** — each implemented as a separate service identity (extending the baseline's existing key-service separation, under which the application process never holds the signing private key):

- Each stage identity holds **only its own keys and scopes**. Observe can read and emit observations; it cannot write matter state. Verify can emit verdicts (RFC-003); it cannot modify the records it verifies. Decide is reserved: in this system the Decide stage identity can *prepare* a gate decision package, but the gate decision itself remains a server-side function exercised under human-authorised actions — no stage identity holds release authority.
- Each stage is **scored only on KPIs it can move**: e.g. Observe — ingestion completeness and latency; Orient — classification correction rate; Act — task completion and error rate; Verify — verdict latency and divergence rate (RFC-003). Decide-stage preparation is scored on package completeness, never on decision outcomes, which belong to humans.
- The console breaks out performance **by stage**, so a bottleneck or error source is attributable.

### Data model / schema

```jsonc
// StageIdentity registration — configuration, versioned, changes are signed admin events
{
  "type": "stage_identity",
  "stageId": "verify",           // observe | orient | decide | act | verify
  "servicePrincipal": "svc://proofos/verify",
  "publicKeyRef": "string",      // Ed25519 public key registered for this stage
  "scopes": ["verdict:emit", "packet:read"],
  "deniedScopes": ["matter:write", "release:execute", "export:execute"],
  "kpis": [
    { "kpi": "verdict_latency_p95_ms", "owner": "verify", "movableByStage": true }
  ],
  "registeredBy": "actor_<uuid>",
  "registeredAt": "RFC3339"
}

// StageEvent — every stage action is a signed chain event under the stage's own key
{
  "type": "stage_event",
  "stageEventId": "se_<uuid>",
  "stageId": "verify",
  "action": "string",
  "matterId": "matter_<uuid> | null",
  "inputRefs": ["string"],
  "outputRefs": ["string"],
  "kpiSnapshot": { "durationMs": 0 },
  "at": "RFC3339"
}
```

Invariants:

- A stage event verifies only under its own stage's registered key; an event signed by the Act key claiming stage `verify` is invalid.
- Scope enforcement is server-side on every request; stage identity is established by key possession, not by a client-supplied header.
- No stage identity's scope set includes any gate-authorising scope. This is a schema-level invariant, checked at registration: a registration attempting to grant a stage a release/export/closure scope is rejected.

### Gate & Proof Spine integration

- The gate is unchanged in authority and remains the only authoriser. Stage identities feed it (observations, packages, verdicts) and execute its outcomes (Act carries out an authorised export's mechanics) — the execution of an authorised action is not the authorisation of it, and Act-stage execution events reference the gate's signed decision event.
- Stage events join the same Ed25519 (a digital signature method) signed chain and Merkle log (a sealed list where later changes show) as all other events, so stage behaviour is auditable by the offline verifiers, which gain a stage-attribution check (event's stage matches its signing key's registration at that time).
- Key custody follows the baseline pattern: stage private keys live in the key service / HSM-backed store, never in the application process.

### API sketch

```
POST   /api/v1/stage-events                       -> 201 StageEvent (stage-key authenticated)
GET    /api/v1/console/performance/by-stage       -> 200 { stages: [{ stageId, kpis: {...}, period }] }
GET    /api/v1/matters/{id}/stage-timeline        -> 200 [StageEvent]  (attributable history of a matter)
POST   /api/v1/admin/stage-identities             -> 201 StageIdentity (admin, signed, step-up auth)
```

### Security & threat considerations

- **Scope creep at registration:** registrations are signed admin events, versioned, and exportable; a quiet scope grant is therefore a visible chain event. The schema-level ban on authorising scopes is the hard backstop.
- **Key compromise blast radius (how much harm one compromised key can do):** compromise of one stage key permits forging that stage's events only; it does not permit writing matter state (unless that stage holds write scope — only Act does, and Act writes are constrained to executing referenced gate decisions, which are checked at write time).
- **Confused-deputy:** Act must validate that the gate decision it executes is signed, current, and names the artefact it is producing; a stale or mismatched decision ref is refused and logged.
- **KPI gaming:** stage KPIs are computed from signed stage events, not self-reported summaries; a stage cannot improve its latency figures by omitting slow events, because event absence is itself visible against input refs.

### Tests & conformance

- Authorisation matrix tests: for each stage identity, every API operation is tested as allowed/denied against its registered scopes (full 5-stage × endpoint matrix in CI).
- Adversarial tests: event signed by the wrong stage key; Act executing without a gate decision ref; Act executing against a revoked (cancelled) decision; registration attempting to grant `release:execute` to a stage (must be rejected); stage header spoofing without key possession.
- Evidence v2 conformance vectors (standard test cases that check the rules are followed): a matter export containing stage events, verified by both offline verifiers including stage-attribution checks; an export with one misattributed stage event (both verifiers must reject).
- KPI correctness tests: by-stage console figures recomputed independently from the event log must match the API response.

### Rollout

1. Register the five stage identities; run existing services under Observe/Act identities in shadow mode (dual-logging under old and new identities).
2. Enforce scopes for Verify (verdict emission) — lowest write risk, highest audit value, and the identity RFC-003 depends on.
3. Enforce scopes for all stages; console by-stage reporting enabled.
4. Remove legacy broad service identities.

### Non-goals

- No autonomous agents with open-ended goals: a "stage agent" here is a scoped service identity performing defined operations, not a general-purpose AI agent.
- No personality, MBTI, archetype, or psychological profiling of any person, in any form.
- No stage-level authority over release, export, or closure decisions.

### Open questions

- Should Orient-stage classification corrections require human confirmation above a confidence threshold, and how is that threshold set?
- Is five the right granularity for the pilot deployment, or should Observe and Orient share an identity until volume justifies separation?
- How are stage keys rotated without breaking attribution of historical events (proposed: registrations are time-bounded, verifiers resolve the registration in force at event time)?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
