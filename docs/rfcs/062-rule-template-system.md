# RFC-062 — Rule Template System


### Status

Proposal. Tier 2 — prototype behind a feature flag.

### In plain words

Imagine an institution's working rules live in five different drawers. The steps for handling each kind of case are in one place, the limits its checking software must meet in another, the table saying what evidence each kind of statement needs in a third, and the standard wording for letters and the instructions given to its AI tools somewhere else again. Each drawer is looked after, but nobody can answer a simple question: *which exact rules were in force for this case?* This document proposes one register for all of them: every reusable rule template is signed, numbered, and kept in a single list, and every case records the exact versions it was handled and judged under. Changing a template follows the process that fits its weight — light templates change by a recorded, reversible edit; templates that act as rules of decision change only through the institution's full rule-change process. The register itself decides nothing: a template is what work is checked against, and the approval gate is what decides. This is a proposal on paper, not something the software does today, and nothing in it can approve or authorise anything by itself. If it were built, the people who own an institution's procedures, the staff who work under them, and the auditors who check finished cases would use it.

### Summary

This proposes one registry for all of an institution's reusable rule templates: how each kind of case is handled, the limits advisory checks must meet, what support each kind of claim needs, and the standard wording documents start from. Every template is signed, versioned, and cited by the work judged under it, so the exact rules in force are always checkable.

### Source concept

The Constitutional Deliberation Engine family of Santa Barbara Legal Clinic's proprietary ChessmanOS — one of the five named families in the Santa Barbara Legal Clinic's intellectual property schedule — carries the rule content of the whole system inside two objects: the **RecursiveConstitution** and its **ConstitutionalRule** entries, versioned as **ConstitutionVersion** and changed by **ConstitutionalPatchProposal**. The family's own statement of purpose is structured debate *under* that constitution: the planner's proposer, critic, and witness agents argue about what to do, but the rules they argue under live in the constitution, not in the debate. This Request for Comments (RFC) series has so far split that inheritance by function. The debate machinery is RFC-012's Advisory Council Protocol; the constitution's change lifecycle is RFC-028's; and the rule *content* the source holds in one constitution has arrived piecemeal, in the shape each mechanism needed it: RFC-038's workflow definitions (how each kind of case is handled, compiled and hash-bound), the policy profiles and threshold sets of RFC-050 and RFC-051 (the limits advisory checks must meet, in demo, pilot, and regulated-production classes), RFC-053's burden tables (what support each kind of claim needs), RFC-017's draft profiles (the standard wording and constraints documents start from), and RFC-011's prompt templates (the instructions given to AI tools, cited by hash). Each of those is signed, versioned configuration in its own right. What none of them provides is the constitution's other property: that the rules are *one citable body*, so a finished case can name the complete set of rule versions it lived under. This RFC adopts that property — a single registry over rule templates the series already specifies — and not the source's constitutional machinery, which RFC-028 already carries, nor any claim that the registry is a constitution: it is a register, and registers record.

### Problem

Rule content in the series is governed well *locally* and not at all *jointly*. A workflow definition (RFC-038) is compiled and hash-bound; a threshold set (RFC-050) is cited by every quality record it governed; a burden profile (RFC-053) labels every evaluation made under it; a prompt template (RFC-011) is cited by fingerprint. But a single case typically lives under all of them at once, plus a draft profile (RFC-017), and nothing in the record assembles those citations into one answer. An auditor asking "under exactly which rules was this matter handled, checked, and released?" must reconstruct the answer from five citation schemes with five versioning habits — and where one artefact's citation is missing or loose, the reconstruction silently has a hole in it. The joint gap has a second edge: *change routing*. The series already knows that not all rule-like content should change the same way — RFC-057 states it plainly: an ordinary template or checklist may change by a signed, reversible delta, but anything that is a rule of decision still travels RFC-028's amendment lifecycle, and the delta must not become a cheaper way to amend rules. Today that routing decision is made artefact by artefact, by whoever is editing, with no single place where a template's class — ordinary, or rule of decision — is declared and can be checked. A registry that classifies every template at registration, and refuses a change routed through the wrong lifecycle, turns that principle from a sentence in RFC-057 into a property of the record. Per RFC-031's novelty test, this RFC declares itself a **coherence measure**: it specifies no new rule content and no new mechanism of decision; its target is that the rule content the series already governs becomes one registered, classified, jointly citable body.

### Proposal

Specify a **Rule Template Registry**: one register in which every reusable rule template is recorded once, under a single citation discipline, with its change lifecycle determined by its declared class.

- **Template kinds.** The registry holds five kinds at adoption, each already specified elsewhere in the series: `workflow_definition` (RFC-038), `threshold_set` (the policy profiles of RFC-050 and RFC-051), `burden_table` (RFC-053), `draft_profile` (RFC-017's document templates and constraints), and `prompt_template` (RFC-011). A kind is admitted to the registry only when an RFC specifies its content; the registry defines no template's contents.
- **One registration record.** Every template version is registered as a signed record naming: its identifier and version; its kind; its canonical hash — the compiled hash for a workflow definition (RFC-038), the content hash for a threshold set, burden table, or draft profile, the template hash for a prompt template (RFC-011) — computed by that kind's own discipline under RFC-015, never by a second, registry-side method; its declared **class** (see below); its lifecycle state; and the record that adopted it. Registration is the moment a template version becomes citable; an unregistered version may exist as a draft but may not be cited by any matter, evaluation, or artefact.
- **Two classes, two lifecycles.** At registration every template is declared one of:
  - **Rule of decision** — a template whose content determines what may pass, block, or be required: workflow definitions where they function as institutional rule (RFC-038's own test), threshold sets, and burden tables. A new version takes effect only through RFC-028's amendment lifecycle, with its proposal, shadow review, human Commit, dissent and rollback conditions, and canonization. The registry records the resulting Constitution Entry reference; it does not substitute for it.
  - **Ordinary** — a template whose content shapes work without deciding it: draft profiles' standard wording, prompt templates. A new version takes effect through RFC-057's delta lifecycle: a signed, evidence-carrying, reversible change. The registry records the deployed delta's reference.
  A template's class is part of its registered record and changes only by the heavier lifecycle: reclassifying a template from ordinary to rule of decision, or the reverse, is itself an RFC-028 act. No change may be routed through RFC-057 for a template registered as a rule of decision, and the registry refuses to record such a deployment — the refusal, not an editor's memory, is what keeps the delta path from becoming the cheap amendment path RFC-057 warns against.
- **One citation form.** Work governed by templates cites them uniformly: template identifier, version, and canonical hash. A matter's record carries the set of citations for every template in force for it — its workflow definition at creation (RFC-038's binding, unchanged), the threshold set each advisory evaluation ran under (RFC-050), the burden table its claims were judged against (RFC-053), the draft profile and prompt template versions its artefacts used (RFC-017, RFC-011). The registry resolves any citation to the registered version, so "which rules governed this case" is one lookup per template, in one form, instead of five reconstructions.
- **Templates authorise nothing.** A template is what work is checked *against*; it grants no actor any power, and conformance to a template is not approval of any act performed under it. The release gate (RFC-002) decides releases on its own conditions exactly as elsewhere. A template that purported to grant authority, widen an actor's boundary, or satisfy a gate condition by its own statement is outside every kind this registry admits, and registering it is a conformance failure.

### Data model / schema

```jsonc
// RuleTemplateRegistration — one per template version; written at
// registration, afterwards only its lifecycle state may advance, by the
// lifecycle record that effected the change
{
  "type": "rule_template_registration",
  "templateId": "template_<uuid>",
  "kind": "workflow_definition",   // workflow_definition | threshold_set |
                                   // burden_table | draft_profile |
                                   // prompt_template
  "version": "string",
  "canonicalHash": "sha256:<hex>", // computed by the kind's own discipline
                                   // (RFC-038 compilation, RFC-011 template
                                   // hash, RFC-015 configuration hashing)
  "templateClass": "rule_of_decision", // rule_of_decision | ordinary
  "lifecycleRoute": "rfc028",      // rfc028 | rfc057 — derived from class,
                                   // never set independently
  "adoptionRef": "string",         // Constitution Entry (RFC-028) or
                                   // deployed delta (RFC-057) reference
  "supersedesRef": "string | null",// prior registered version, if any
  "status": "active",              // draft | active | superseded | retired
  "registeredBy": "string",
  "registeredAt": "RFC3339"
}

// TemplateCitation — the single form in which governed work cites a
// template; carried by matters, evaluations, and artefacts
{
  "templateId": "template_<uuid>",
  "version": "string",
  "canonicalHash": "sha256:<hex>"
}
```

Invariants:

- `lifecycleRoute` is a pure function of `templateClass`; a registration whose route disagrees with its class is invalid, and a class change is valid only when its `adoptionRef` is an RFC-028 record.
- A citation resolves to at most one registered version, and a citation naming an unregistered or draft version is non-conformant on its face wherever it appears.
- A template version's content hash is computed exactly once, by its kind's own discipline; the registry stores and resolves hashes, it never recomputes them by another method, so a registry entry can never disagree with the artefact it registers about what the template says.
- Historical registrations are never deleted or edited; supersession and retirement are new states recorded against the version, so the rules in force at any past moment are recomputable from the registry alone.

### Gate & Proof Spine integration

- The gate (RFC-002) neither reads the registry to decide nor treats registration as a condition of release. What the gate's evaluations already cite — threshold sets, burden profiles, definition hashes — becomes resolvable through the registry, so a release evaluation's citations can be checked for registration and class by the offline verifiers without changing any gate condition.
- Both offline verifiers gain the citation check: every template citation in a case resolves to a registered version; the resolved version's class and adoption record are as registered; and no artefact cites a template version that was not yet in force, or no longer in force without a recorded migration, at the time it claims.
- RFC-028 and RFC-057 are untouched as lifecycles: the registry routes changes to them and records their outcomes. Canonization remains the single moment a rule of decision changes (RFC-028); a deployed delta remains the moment an ordinary template changes (RFC-057). The registry is downstream of both — a change neither lifecycle has effected does not appear as in force, however it was announced elsewhere.
- Registration records are signed configuration-class artefacts under RFC-015, anchored in the chain like the artefacts they register, so the registry's own history is replayable rather than administrative.

### API sketch

```
POST   /api/v1/rule-templates                       -> 201 Registration (draft;
                                                         hash by kind discipline)
POST   /api/v1/rule-templates/{templateId}/activate -> 200 Registration (active;
                                                         requires adoptionRef of
                                                         the class's lifecycle)
GET    /api/v1/rule-templates/{templateId}          -> 200 Registration + version
                                                         history + class history
GET    /api/v1/rule-templates?kind=…&status=active  -> 200 Registered templates
                                                         in force
POST   /api/v1/rule-templates/resolve               -> 200 Resolution report for a
                                                         set of TemplateCitations
                                                         (verifier path)
GET    /api/v1/matters/{matterId}/rule-citations    -> 200 The matter's full
                                                         citation set, resolved
```

### Security & threat considerations

- **Class shopping:** declaring a rule of decision as ordinary so it can change by the lighter delta path. Mitigation: class is declared at registration, visible in every resolution, and reclassification is itself an RFC-028 act; a template whose content blocks, passes, or requires — the functional test in the Proposal — registered as ordinary is a finding on its face, and verifiers report the mismatch between a template's registered class and the use its citations show.
- **Registry as shadow authority:** the register quietly becoming the place rules are *really* changed, by editing entries. Mitigation: entries are append-only signed records whose in-force states derive from RFC-028 and RFC-057 records the registry does not author; an activation without a valid adoption reference is rejected by construction, and the registry's history replays like any other chain record.
- **Citation stripping:** work performed under a template but recorded without its citation, so the governing rules cannot be reconstructed. Mitigation: the citation set is part of the matter's record from creation (RFC-038's binding discipline generalised), and exports and evaluations that omit a citation their kind requires are non-conformant in verification, not merely incomplete.
- **Hash-method drift:** the registry normalising hashes its own way until registry hashes and artefact hashes diverge. Mitigation: the registry is forbidden a method of its own — each kind's hash is computed by the discipline that kind's RFC specifies, and the conformance suite carries cross-checks that a registered hash equals the hash the originating artefact carries.

### Tests & conformance

- Registration vectors: one template of each admitted kind registered with a correctly computed hash (accepted); a registration whose hash was computed by a method other than its kind's (rejected on cross-check); a registration with route and class in disagreement (invalid).
- Lifecycle-routing vectors: a rule-of-decision template presented for activation with an RFC-057 delta as its adoption reference (refused); an ordinary template activated on a deployed delta (accepted); a class change effected by delta (refused) and by RFC-028 canonization (accepted).
- Citation vectors: a matter whose full citation set resolves (report lists every governing template version); a matter citing a draft or unregistered version (non-conformant, naming the citation); a matter citing a version not in force at its creation with no recorded migration (non-conformant).
- Determinism vectors: the registry state — which versions were in force for a tenant at a sampled moment — recomputed identically from the registration chain in both verifiers.

### Rollout

1. Registry in observation mode for one pilot scope: existing threshold sets, burden tables, draft profiles, and prompt templates are registered as they stand, with classes declared and recorded; nothing routes through the registry yet, and discrepancies between registered versions and the versions artefacts actually cite are logged as findings.
2. Citation resolution enabled in the verifiers: new matters and evaluations must cite registered versions, and the matter-level citation set becomes the standard answer to "which rules governed this case."
3. Lifecycle routing enforced: activation requires the adoption reference of the template's class lifecycle, and the delta path refuses rule-of-decision templates — enabled only after step 1's class declarations have survived review, because enforcing a wrong classification is worse than recording a disputed one.

### Non-goals

- No new rule content: the registry specifies no workflow, threshold, burden, wording, or prompt. What the rules should say remains the business of the RFC that specifies each kind, and of the institution that adopts each template.
- No template language is adopted: not the source constitution's, not RFC-038's deliberately unadopted definition language, not any other. Registration and citation are the commitments here; syntax is not.
- The registry is not a constitution and does not absorb RFC-028's: it holds no clause text, canonizes nothing, and confers no standing on a rule beyond recording the lifecycle outcome that gave the rule effect.
- No scoring of templates, institutions, or people follows from registration: a template's presence, class, or change frequency in the registry is a record, not a grade, and any aggregate reporting over registry data is RFC-046 territory under its non-attribution rules.

### Open questions

- Is the functional test for rule-of-decision class — content that determines what may pass, block, or be required — sufficient at the edges: a draft profile whose standard wording is legally operative in some jurisdictions arguably *decides* something, and the series may need a per-kind default class with recorded exceptions rather than per-template judgement.
- Should registration be tenant-scoped only, or should the series maintain a shared register of the template *kinds'* reference versions (for example, the demo, pilot, and regulated-production threshold classes) that tenants adopt by citation rather than by copy?
- When a matter's governing template is retired mid-case without supersession — a burden table withdrawn as wrong, not replaced — what does the citation set record: the retired version with its retirement state, and does any evaluation already made under it require a recorded review, or merely a visible marker?

---

### Implementation note (2026-12-02)

The registry core is implemented: registration records with the class-derived lifecycle route, activation that refuses an adoption reference from the wrong lifecycle, supersession, retirement and RFC-028-only reclassification, uniform TemplateCitation resolution, the per-matter citation set, and the citation check in both offline verifiers (JavaScript and Python, same vectors, same verdicts), served under `/api/v1/rule-templates` and `/api/v1/matters/{matterId}/rule-citations`. What remains open from this document: the console page for the registry, the feature-flagged rollout steps above (observation mode and lifecycle-routing enforcement are configuration postures of a deployment, not separate code paths here — routing is enforced by construction from the first registration), registration records anchored as signed configuration artefacts in the chain beyond the system event chain entries this build writes, and the open questions below. The Status line remains "Proposal" under the series' maturity discipline (RFC-031): the registry entry's maturity is a property of the series record, not of this build.

---

Part of the [ChessmanOS-derived RFC series](README.md) for Aletheia ProofOS Commons. Status: Proposal — registry core implemented 2026-12-02 (see the implementation note above); the series maturity record is unchanged.
