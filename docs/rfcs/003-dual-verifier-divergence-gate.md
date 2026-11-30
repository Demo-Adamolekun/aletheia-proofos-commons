# RFC-003 — Dual-Verifier Divergence Gate


### Status

Proposal. Tier 1 — build next.

### In plain words

Imagine two checking programs examine the same clinic file and reach different answers, or an AI summary says a check passed when it did not. Today there is no set rule for stopping work or settling the difference. This document proposes one. Both checkers must run on exactly the same file and give structured answers. Any AI summary must also list claims that can be checked, not just flowing text. If the checkers disagree on a pass or fail point, or the summary strays beyond the set limit, the release, export, or decision closing stops. A human reviewer then looks at the file and the conflicting answers and signs a decision saying whether to proceed, refuse, or check again. The checkers and the summary approve nothing by themselves. This is a proposal on paper, not something the software does today. Reviewers, moderators, and staff waiting on a release would be affected if it were built.

### Summary

This sets a clear rule when two independent checking programs disagree. For any packet sent for release, export, or closing a decision record, both checkers run on exactly the same file, and any AI summary must list checkable claims. If the checkers disagree on a pass or fail point, or a summary strays beyond the set limit, work stops until a person reviews it and signs a deciding vote.

### Source concept

Santa Barbara Legal Clinic's proprietary ChessmanOS **Phoenix Kernel Driver/Shadow dual AI**: two independent reasoners process the same input; when their outputs diverge beyond a threshold, or a risk threshold is crossed, a human **First-Principles Moderator** tiebreaks. (Source material also frames this as "Dual-Brain Safety": disagreement > ε (a small set limit on how much difference is allowed) escalates to a human.)

### Problem

The baseline already has two independent verifiers — an offline JavaScript verifier and an offline Python verifier — plus, in practice, AI-assisted summarisation of packets and reports. Today their outputs are compared informally, if at all. If the two verifiers disagree on a packet, or a summary misstates what verification found, there is no defined halt, no defined tiebreak procedure, and no signed record that a disagreement occurred. Silent divergence is the failure mode: each tool looks authoritative in isolation.

### Proposal

Formalise divergence handling as a gate. For any packet submitted for release, export, or ResolutionPath closure:

1. Both offline verifiers run against the identical packet bytes and each emits a structured verdict.
2. Any AI summariser used on the packet emits its claims in a structured, checkable form (claims about verification outcomes, counts, and states — not free prose alone).
3. A divergence measure is computed. If the verifiers disagree on any pass/fail claim, or the summariser's structured claims diverge from the verifier verdicts beyond the threshold **ε** (default: any divergence on a pass/fail claim; ε configurable only for non-critical numeric tolerances), the gate **halts** the action.
4. A human moderator reviews the packet, the verdicts, and the divergence record, and records a tiebreak decision with reasons. **The tiebreak is itself a signed chain event.** The halted action may proceed only as the tiebreak specifies.

### Data model / schema

```jsonc
// VerifierVerdict — one per verifier per packet
{
  "type": "verifier_verdict",
  "verdictId": "vv_<uuid>",
  "packetId": "pp_<uuid>",
  "packetHash": "sha256:<hex>",
  "verifier": "js-offline",      // js-offline | python-offline | ai-summariser
  "verifierVersion": "string",
  "claims": [
    { "claimId": "string", "kind": "signature_chain | merkle_inclusion | tsa_token | schema | mint | custom",
      "result": "pass",          // pass | fail
      "detail": "string" }
  ],
  "overall": "pass",             // pass | fail
  "producedAt": "RFC3339"
}

// DivergenceRecord + Tiebreak — canonical JSON, signed chain events
{
  "type": "divergence_record",
  "divergenceId": "dv_<uuid>",
  "packetId": "pp_<uuid>",
  "packetHash": "sha256:<hex>",
  "verdictRefs": ["vv_<uuid>", "vv_<uuid>"],
  "divergentClaims": [
    { "claimId": "string", "results": { "js-offline": "pass", "python-offline": "fail" } }
  ],
  "epsilon": 0,
  "thresholdExceeded": true,
  "haltedAction": "release",     // release | export | resolution_closure
  "state": "halted",             // halted | tiebroken | escalated
  "tiebreak": null               // set at tiebreak: { "moderatorId", "decision": "proceed | refuse | reverify",
                                 //   "reasons": "string", "signedEventId": "ev_<uuid>", "at": "RFC3339", "tsaTokenRef" }
}
```

Invariants:

- A `divergence_record` with `thresholdExceeded: true` blocks the named action at the gate until a tiebreak event referencing its `divergenceId` exists.
- A tiebreak can order re-verification, refuse the action, or allow it to proceed with reasons; it cannot retroactively edit either verdict.
- Verdicts bind `packetHash` (a short fingerprint of the exact packet contents): a verdict for different bytes is a verdict about a different packet and cannot clear a halt.

### Gate & Proof Spine integration

- The gate checks for unresolved divergence records as part of its existing release/export/closure decision path. **The verifiers and the summariser authorise nothing** — they produce evidence; the gate decides; the moderator's tiebreak is a human decision recorded through the same signed-event mechanism as approvals in RFC-001.
- Verdicts and divergence records are Ed25519-signed (signed using Ed25519, a digital signature method) chain events (verdicts signed by the service identity that ran the verifier; see RFC-004 for stage identities). Tiebreaks are signed by the moderator's human key and timestamped via RFC 3161 CMS/X.509.
- Exports include any divergence records and tiebreaks for the packet, so an external reviewer sees that a disagreement occurred and how it was resolved — the record is part of the proof, not an internal note.

### API sketch

```
POST   /api/v1/packets/{id}/verdicts                  -> 201 VerifierVerdict (service-authenticated)
GET    /api/v1/packets/{id}/divergences               -> 200 [DivergenceRecord]
POST   /api/v1/divergences/{id}/tiebreak              -> 201 signed tiebreak event (moderator, step-up auth)
GET    /api/v1/divergences?state=halted               -> 200 [DivergenceRecord]  (moderator queue)
```

### Security & threat considerations

- **Verdict spoofing:** verdict submissions are authenticated by service identity and bound to `packetHash` and `verifierVersion`; a verdict from an unregistered verifier identity is rejected.
- **Halt suppression:** because the gate reads divergence state from the signed chain, suppressing a halt requires suppressing a chain event, which breaks chain verification.
- **Moderator as single point of compromise:** a tiebreak that allows proceeding over a verifier *fail* (as opposed to a summariser divergence) should require a second human countersignature — recommended default; see Open questions.
- **Summariser trust:** the AI summariser is treated as the least-trusted participant. Its claims are inputs to divergence detection, never evidence of verification.

### Tests & conformance

- Evidence v2 conformance vectors (standard test cases that check the rules are followed): identical verdicts (no halt); verifiers disagreeing on one claim (must halt; tiebreak proceed and refuse variants); summariser claim contradicting both verifiers (must halt); tiebreak referencing the wrong `packetHash` (must not clear the halt).
- Adversarial tests: replay a verdict from packet A onto packet B; delete a divergence record from the store (chain verification must fail); attempt the halted action via API before tiebreak (gate must refuse); forge a moderator signature.
- Regression: the existing conformance suites for both verifiers must pass unchanged — this RFC adds vectors, it does not alter existing verdict semantics.

### Rollout

1. Structured verdict emission from both verifiers in CI and in the export path; divergence computed and logged, halts not yet enforced.
2. Halts enforced for release actions; moderator queue surfaced in the console.
3. Halts enforced for exports and ResolutionPath closures; summariser structured claims added to the divergence input.

### Non-goals

- No third verifier implementation is proposed; the RFC uses the two that exist.
- No automated tiebreaking: divergence beyond ε always requires a human.
- No scoring of moderators or verifiers as a performance product (stage performance reporting is RFC-004, and it reports timeliness and error counts, not people rankings).

### Open questions

- Should a tiebreak-over-fail require two moderators by default, or only for release (not export) actions?
- What numeric tolerances, if any, should ε permit before a halt — for example timestamp skew between verifier runs?
- How long may a halt remain unresolved before it escalates automatically, and to whom?

---

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
