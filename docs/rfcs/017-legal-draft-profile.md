# RFC-017 — Legal Draft Profile: Citation & Source-Map Binding


### Status

Proposal. Tier 1 — build next.

### In plain words

A legal clinic's drafting work carries a particular risk: a draft cites a case that does not say what the draft claims, or uses a rule from the wrong place, and when a court or client asks where a paragraph came from, nobody can show its source. Records show a model wrote the text, but not what each paragraph rests on.

This document sets rules for that work. A helper drafts from a structured intake form and the clinic's rules, starting from an outline. Every paragraph is linked to its sources and rules, and a check re-tests those links before the draft is shown. A draft is blocked if a source is from the wrong jurisdiction, if a key fact is unclear (the helper must ask questions), or if it clashes with a rule in force. A lawyer must sign off, and nothing can be sent or filed without that.

This is a proposal on paper, not something the software does today. It cannot approve or authorise anything by itself, and it gives no legal advice.

If built, the clinic's lawyers and staff would use it, and it would affect clients whose documents are prepared.

### Summary

Defines the first rules for one kind of work: legal drafting. A helper writes first drafts from a structured intake form and clinic rules. Each paragraph is linked to its sources and rules, sources are bundled, and checks run first. Nothing leaves unless private details are removed, the draft matches policy, a person approves, and a signed record ties request, background, draft and approval.

### Source concept

The Santa Barbara Legal Clinic **Legal Draft Agent** from the Santa Barbara Legal Clinic's proprietary ChessmanOS Agent Counselor material: a narrow co-pilot that generates first-draft legal documents from structured intake and institutional policy, with a source map from paragraph to authority and policy clause, a citation bundle, strict human-in-the-loop, governance preflight (policy contradiction scan, shadow-flag checks, redaction), and an audit record binding hashes (short codes that change if the text changes) for prompt, context, draft, and approvals. The source is explicit about the boundary: nothing exits without redaction, alignment, human approval, and a cryptographic trail.

### Problem

ProofOS Commons is, by design, domain-neutral proof infrastructure. Its first real user is not neutral: it is the Santa Barbara Legal Clinic's own drafting work, where the cost of an AI error is specific and severe — a citation that does not say what the draft claims, an authority from the wrong jurisdiction, a paragraph whose source cannot be produced when a court or a client asks. General provenance (RFC-011) records that a model produced a text and what it was given; it does not bind *each paragraph* to the authorities it rests on, and it imposes no drafting-specific quality gates. Without a domain profile, the clinic would either use generic tooling with no verifiable source discipline, or improvise drafting checks outside the proof system — exactly the unaudited side-channel the Proof Spine exists to eliminate.

### Proposal

Define the **Legal Draft Profile**: a domain profile layered on the existing primitives, specifying how drafting work is performed and proven inside ProofOS. The profile changes no gate semantics; it constrains what may be presented for signoff, and how.

- **Source map binding.** Every generated draft paragraph is bound to the hashes of its authority sources and policy clauses: `paragraph → authority → clause`. The binding is recorded at generation time, per paragraph, in canonical form.
- **Citation verification before presentation.** Before a draft may be presented for signoff, a deterministic check (one that always gives the same result from the same records; RFC-015 list (a)) recomputes every paragraph binding: each cited authority must resolve to the recorded hash, each policy clause must be the version in force, and each paragraph must carry at least one binding or be explicitly marked as containing no authority-dependent assertion. A draft that fails verification cannot be presented — it returns to generation with the failures listed.
- **Structure-first generation.** Generation proceeds in two recorded steps: a schema-conforming outline (sections, issues, authorities to be relied on) is produced and stored first; prose is then generated against the approved outline. Free-form generation without a preceding outline is not a permitted flow under this profile.
- **Measurable quality gates.** Two criteria are stated as testable thresholds, evaluated on defined test sets: a **citation spot-check hallucination ceiling** — the proportion of sampled citations whose source does not support the proposition cited for, as judged by the recorded human spot-check protocol, must not exceed the profile's configured ceiling; and **zero redaction escapes** on the synthetic PII test sets (test sets using made-up personal details) — no synthetic personal identifier may survive redaction into a presented draft.
- **Hard blocks.** Three conditions block presentation outright: **jurisdiction mismatch** (an authority's jurisdiction differs from the matter's, and no binding records it as intentionally persuasive); **ambiguous material facts** (the draft is not completed around the ambiguity — the flow returns a question list to the requesting human instead); and an **adverse policy-contradiction pre-scan** (the draft as generated contradicts a policy clause in force, per the deterministic pre-scan).
- **Mandatory human attorney signoff.** The profile prepares drafts for the existing gate. It cannot send, file, serve, or otherwise release anything. Presentation for signoff, signoff itself, and any subsequent export all pass through the server-decides gate and RFC-002 conditions unchanged.

### Data model / schema

```jsonc
// DraftRecord + ParagraphBinding — canonical JSON, signed chain events
{
  "type": "legal_draft",
  "draftId": "draft_<uuid>",
  "matterId": "matter_<uuid>",
  "version": 1,
  "supersedesDraftId": "draft_<uuid> | null",
  "jurisdiction": "string",              // the matter's governing jurisdiction
  "outlineRef": "string",                // hash of the structure-first outline, generated first
  "templateRef": "string",               // firm template id + pinned version
  "policyClauseSetHash": "sha256:<hex>", // clause versions in force at generation
  "provenanceRef": "string",             // RFC-011 record for the generating model call(s)
  "paragraphs": [
    {
      "paragraphId": "p_001",
      "textHash": "sha256:<hex>",
      "bindings": [
        {
          "authorityRef": "string",      // authority source identifier
          "authorityHash": "sha256:<hex>",
          "clauseRef": "string | null",  // policy clause relied on, if any
          "clauseVersion": "string | null",
          "persuasiveOnly": false        // true only with an explicit human notation
        }
      ],
      "noAuthorityAssertion": false      // true = paragraph asserts nothing authority-dependent
    }
  ],
  "verification": {
    "status": "passed",                  // passed | failed — set only by the deterministic check
    "checkedAt": "RFC3339",
    "failures": []                       // paragraphIds + failure kinds, when failed
  },
  "hardBlocks": [],                      // jurisdiction_mismatch | ambiguous_facts | adverse_prescan
  "questionList": ["string"],            // populated when blocked on ambiguous material facts
  "signoff": {
    "required": "attorney",              // mandatory; no profile-level waiver exists
    "signedBy": "actor_<uuid> | null",
    "signedAt": "RFC3339 | null"
  }
}
```

Invariants:

- A draft with `verification.status != "passed"`, a non-empty `hardBlocks`, or a null attorney signoff cannot be exported, sent, or filed — the gate enforces this; the profile only defines the states.
- Every paragraph has at least one binding or `noAuthorityAssertion: true`; there is no third state.
- The outline's hash predates the draft's generation record in the chain; prose without a preceding outline is an invalid record under this profile.

### Gate & Proof Spine integration

- The profile is a **profile, not a parallel system**: drafts are signed chain events in canonical JSON; bindings and verification results are committed to the RFC 9162 Merkle log (a public list where each entry is sealed so later changes show); exports go through the existing gate and RFC-002's mint conditions (the release conditions set in RFC-002).
- Citation verification is a deterministic computation under RFC-015 and is reproduced by the offline JavaScript and Python verifiers from the recorded bindings — a reviewer can re-verify a draft's source map without the drafting service, the model, or the server.
- All draft inputs and outputs carry RFC-011 provenance (model, prompt template hash, input references with redaction state); the redaction step writes its receipt before generation (see the series README amendments).
- Where a draft informs a ResolutionPath, RFC-016 shadow review and RFC-012 human commit apply unchanged.
- The profile authorises nothing: it constrains preparation. Signoff authority remains with the human attorney and release authority with the gate, exactly as in the baseline.

### API sketch

```
POST   /api/v1/matters/{matterId}/drafts/outline      -> 201 Outline (structure-first, stored + hashed)
POST   /api/v1/matters/{matterId}/drafts              -> 201 DraftRecord (generated against a stored outline)
POST   /api/v1/drafts/{draftId}/verify-citations      -> 200 Verification result (gate-computed)
GET    /api/v1/drafts/{draftId}/source-map            -> 200 [ParagraphBinding] (paragraph → authority → clause)
POST   /api/v1/drafts/{draftId}/signoff               -> 200 DraftRecord (attorney only; gate-mediated)
```

### Security & threat considerations

- **Fabricated or drifted citations:** a model cites an authority that does not support the proposition, or a real authority whose text has changed. Mitigation: per-paragraph hash bindings verified deterministically before presentation; a changed source fails verification rather than silently updating; the spot-check ceiling catches semantic mismatch that hashes cannot.
- **Redaction escape:** client personal data surviving into a draft or an export. Mitigation: redaction runs before generation and again before presentation, with receipts; the zero-escape criterion is evaluated on synthetic PII sets in CI-style evaluation, and any escape in production is an incident record, not a statistic.
- **Jurisdiction contamination:** persuasive out-of-jurisdiction authority presented as governing. Mitigation: jurisdiction is a recorded matter field, mismatch is a hard block, and intentional persuasive use requires an explicit human notation in the binding.
- **Ambiguity completion:** the model filling a material factual gap with plausible invention. Mitigation: the ambiguous-facts block returns a question list; the generation flow has no path that converts an unanswered material question into asserted prose.
- **Template drift:** drafting against an outdated firm template. Mitigation: templates are pinned by version in the draft record; verification checks the pin against the version in force.

### Tests & conformance

- Evidence v2 conformance vectors (standard test examples the result must match): a fully bound draft (verification passes in both verifiers); a paragraph whose authority hash has changed since generation (verification fails); a paragraph with no binding and no `noAuthorityAssertion` mark (record invalid); a draft with a jurisdiction-mismatched binding and no persuasive notation (hard block present; presentation refused).
- Quality-gate evaluation sets: synthetic PII corpus run through the full flow (required: zero escapes); a citation spot-check sample evaluated under the recorded human protocol (required: at or under the configured hallucination ceiling) — results recorded as evaluation events, not marketing figures.
- Flow tests: prose submitted without a preceding outline hash (rejected); signoff attempted by a non-attorney role (rejected); export attempted on an unsigned draft (rejected by the gate).

### Rollout

1. Profile available for internal clinic drafting on non-client-facing documents; verification and source maps recorded, signoff mandatory from day one.
2. Client-facing draft preparation enabled once the quality-gate evaluations pass on the defined test sets and are recorded.
3. Source-map display added to RFC-010 Proof Pack exports for matters that used the profile.

### Non-goals

- The profile never sends, files, serves, or publishes anything, and defines no path by which a draft could do so without the existing gate and a human attorney.
- No legal advice is given by the profile: it prepares drafts for a responsible attorney, whose signoff — not the system's verification — is the professional act.
- No other domain profiles are defined here; additional profiles (intake, correspondence) require their own RFCs rather than silent extension of this one.

### Open questions

- What hallucination ceiling should the profile set initially, and who owns revising it — and should a revision apply to drafts already in flight?
- Should persuasive-authority notations require a second attorney's countersignature?
- How are authorities stored and hashed when the source is a licensed database that prohibits redistribution — hash of the retrieved text, or a licensed-source reference plus retrieval receipt?

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — not implemented in v22.
