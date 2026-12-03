# RFC-069 — Verifier Finding Lifecycle: Tracked Findings, Not One-Shot Verdicts


### Status

Proposal. Tier 2 — build under the 2026-12-02 build program, operator-side tooling first. **Directed to build — 2026-12-02 (founder direction: nothing shelved). The implementation lands with this document; the record remains a Proposal in the registry, as the substrate never raises maturity (RFC-031).**

### Provenance

Sources: the uploaded SolomonAI Liaison Mirror Patch specification (§VII, a verifier finding lifecycle module; §XII, a verifier lifecycle) and the uploaded reconstruction-blueprint document (§XII, the same lifecycle restated) — both written against code lines that were never shipped, both of unverified lineage; and the corpus-mining abstraction analysis of 2026-12-02 (candidate A6). **An honesty note the build should keep:** the corpus source for this candidate is thin — two sections of one specification and a restatement, with no worked detail worth importing. This RFC is therefore specified from the operational need, which is concrete and current (see Problem), borrowing from the sources only the lifecycle shape: findings as tracked objects that move through named states. It imports no code, schema, or claim from any source document.

### In plain words

When one of the system's independent verifiers checks an evidence package today, it gives a verdict: pass or fail, valid or invalid. If it fails, a person learns *that* it failed, in the moment, from the output in front of them — and then the knowledge evaporates. There is no list anywhere of every problem ever found, who looked at it, whether it was fixed, or whether someone senior read it and decided it was acceptable anyway. That gap is about to matter practically: the project has outside reviews lined up — an independent cryptography review, a penetration test, a third person building their own verifier — and every one of them will produce *findings*: specific, arguable, fixable-or-not observations. Findings are not verdicts. They need a life: raised, acknowledged, fixed or consciously accepted with a reason, by a named person, with the history kept. This document proposes that register. It changes no verdict and blocks no release; it gives the project a memory for being told it is wrong. A proposal on paper until built — directed to build on 2026-12-02.

### Summary

This proposes a Verifier Finding Register: findings from verifier runs and external reviews kept as tracked, append-only records with a governed lifecycle — raised, acknowledged, resolved, or accepted with rationale — each transition by a named actor, so a failed or divergent verification leaves a managed trail instead of a one-shot verdict that evaporates.

### Source concept

The Liaison Mirror Patch (§VII) names a verifier finding lifecycle module inside its custody service, and its §XII describes a verifier lifecycle in which findings persist beyond the run that produced them; the blueprint document restates the same lifecycle (§XII). Neither source specifies states, actors, or evidence in usable detail. What the current codebase has is the opposite shape: two offline verifiers that return verdicts, a divergence gate specified in RFC-003, and — per the mining analysis — no finding objects anywhere outside test-report vocabulary. The lifecycle below is this RFC's own specification, written for the reviews the project has already committed to undergo.

### Problem

- **Findings evaporate.** A verifier's divergence, a reviewer's objection, a penetration tester's observation — each exists in a run's output or a report's prose, with no register connecting them, no state, and no owner.
- **The human gates have nowhere to file.** The project's outstanding human gates — independent cryptographic review, penetration test, screen-reader audit, a third-verifier developer — will each produce findings as their primary output. Without a register, those findings live in documents the operator must re-read forever, and "did we fix the thing the reviewer found?" has no checkable answer.
- **Acceptance without a record is indistinguishable from neglect.** Some findings will rightly not be fixed: out of scope, accepted risk, disputed interpretation. Today there is no difference in the record between "considered and accepted, with reason, by a named person" and "never looked at." For a product whose claim is supervised proof, that difference is the product.

### Proposal

Specify a **Verifier Finding Register**, operator-side, holding findings as first-class records:

- **What a finding is.** A specific, checkable observation about the system's behaviour, records, verifiers, or documentation — raised by a verifier run (either offline verifier, or a divergence between them under RFC-003), by an external review (a human gate), or by an operator. A finding cites what it is about by reference — package, record, run, document — and states what was observed and what was expected. It carries no matter content beyond references.
- **Lifecycle.** Four states: `raised` → `acknowledged` → `resolved` or `accepted_with_rationale`. Every transition is an appended history entry naming the actor and the time. `resolved` requires a fix reference (a commit, a record, a corrected document) or a re-run reference showing the observation no longer reproduces. `accepted_with_rationale` requires a named actor senior enough to accept risk for the scope and a written rationale — the same discipline the canon applies to overriding a dissent: acceptance enters the record; it does not erase the finding.
- **Severity is proposed, then confirmed.** The raiser proposes a severity; a human confirms or changes it, and the change is a history entry. Severity is a triage label for operators, never a computed score and never displayed outside the operator surface.
- **Append-only history.** A finding's history cannot be edited or deleted; a correction is a new entry. A finding raised in error is closed as `accepted_with_rationale` with the rationale "raised in error", so the register never silently loses one.
- **Operator surface first.** The register begins as a command-line tool (Command Line Interface, CLI) register in the existing `aletheia` CLI, beside `audit-log` and `content-report`: file a finding, list by state, transition with actor and rationale, export the register. Console display may follow; it is not required for the register to be useful to the human gates.

### Data model / schema

```jsonc
// VerifierFinding — one tracked finding; history append-only
{
  "type": "verifier_finding",
  "findingId": "finding_<uuid>",
  "tenantId": "tenant_<uuid> | null",   // null = platform-level finding
  "raisedBy": {
    "kind": "verifier_run | external_review | operator",
    "ref": "string"                  // run id / review name / actor id
  },
  "subjectRefs": ["string"],         // package, record, run, document refs
  "observed": "string",              // what was observed
  "expected": "string",              // what was expected instead
  "severityProposed": "string",      // raiser's triage label
  "severityConfirmed": "string | null",
  "status": "raised",                // raised | acknowledged |
                                     // resolved | accepted_with_rationale
  "history": [
    {
      "transition": "raised",
      "actor": "string",
      "at": "RFC3339",
      "note": "string",
      "fixRef": "string | null",     // required for resolved
      "rationale": "string | null"   // required for accepted_with_rationale
    }
  ],
  "createdAt": "RFC3339"
}
```

Invariants:

- No transition without a named actor; no `resolved` without a fix or re-run reference; no `accepted_with_rationale` without a rationale.
- History entries are append-only; the register rejects any mutation of a written entry.
- A finding's export contains references and statements only — no matter content, no package contents.

### Gate & Proof Spine integration

- The register is not a gate input. An open finding — at any severity — does not block a release, and a clean register does not enable one. The release gate reads records, not findings. If a future policy ever wants a class of findings to block, that is a separate, recorded decision in a later RFC; this RFC deliberately does not build the hook in a form that could be switched on silently.
- The connection runs the other way: verifier runs and RFC-003 divergences may *raise* findings automatically (a divergence that today produces only a verdict can also file the finding that preserves it), and a finding's `resolved` transition may cite a re-run of the verifier that raised it.
- Findings about the verifiers themselves are in scope and expected — the register exists partly so that "the independent verifier disagreed with ours, here, and here is what happened next" is a showable artefact for the human gates.

### API sketch

```
aletheia findings file --from <run|review|operator> --subject <ref>
                       --observed <text> --expected <text>
aletheia findings list [--status <state>] [--subject <ref>]
aletheia findings ack <findingId> --actor <id>
aletheia findings resolve <findingId> --actor <id> --fix <ref>
aletheia findings accept <findingId> --actor <id> --rationale <text>
aletheia findings export [--format json]   (references and statements only)
```

### Security & threat considerations

- **The register is a map of known weaknesses.** A list of everything ever found wrong, with states, is exactly what an attacker would order. Mitigation: the register is operator-side, access-controlled like the audit tooling, never exported with evidence packages, and its export carries statements and references only — a deployment that publishes its register is making a disclosure decision, which belongs to the security process, not to this tooling.
- **Acceptance as a rubber stamp:** a senior actor bulk-accepting findings to clean the list. Mitigation: acceptance requires a per-finding rationale (bulk transitions are not offered by the CLI), the history is append-only, and the register's export makes acceptance patterns visible — who accepted what, and how often, is itself reviewable.
- **Findings as a back-door gate:** organisational pressure to treat "no open findings" as a release condition informally. Mitigation: the register's own documentation states its non-gate status (above); any change to that is a policy RFC, on the record.

### Tests & conformance

- Lifecycle vectors: a finding moving raised → acknowledged → resolved with a fix reference (accepted); a transition to `resolved` with no fix or re-run reference (rejected); acceptance with no rationale (rejected); acceptance by an unnamed actor (rejected).
- Append-only vectors: an attempt to edit or delete a history entry (rejected); a correction filed as a new entry (accepted).
- Content vectors: a finding export scanned for matter content beyond references (none present — enforced by the export's field allowlist, on the same discipline as the public verifier's).
- Filing vectors: a verifier divergence under RFC-003 filing a finding automatically (accepted, status `raised`); the same divergence re-occurring after resolution filing a *new* finding linked to the old, not reopening it silently.

### Rollout

1. CLI register built and used internally; the next verifier divergence and the next internal review file into it, so the register has real contents before any outsider depends on it.
2. The human-gate packs (cryptographic review, penetration test, third verifier) are updated to name the register as where their findings are filed and tracked.
3. Console read view for operators, if step 1–2 usage justifies it — a recorded decision, not an assumption.

### Non-goals

- Not a general issue tracker or ticketing system: findings are about verification and review of the proof machinery, not feature requests, support tickets, or project management.
- No automatic severity computation, no finding counts as quality scores, and no register-derived grade for the system, a verifier, or a reviewer (RFC-026).
- No public or participant-facing disclosure workflow: how a finding is communicated outside the operator is a security-process decision (see the project's security disclosure documents), not a register feature.

### Open questions

- Who may accept a finding *about the acceptance process itself* — for example, a finding that acceptances are being rubber-stamped? The register makes the pattern visible; naming the reviewer of that pattern is a governance decision this RFC records but does not take.
- Retention: findings about a tenant's packages follow that tenant's retention class, but platform-level findings (about the verifiers, the gate, the code) have no tenant. A platform retention rule is needed before the first external review files into the register.

---

Part of the ChessmanOS-derived RFC series for Aletheia ProofOS Commons. Status: Proposal — implementation lands with this document under the 2026-12-02 build program.
