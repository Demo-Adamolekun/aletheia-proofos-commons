# POLICY AS CODE SPEC — Institutional Policy as Code environment

**Status:** staged, not built. **Tree of record:** main @ 55ffcd3.
**Companion documents:** the Constitution Engine staging
(`~/workspace/work/constitution-engine-staging-2026-12-24/`) —
this spec maps Demo's Policy as Code directive onto that staging
and the existing machinery; it does not re-specify the engine.
**Carried in every surface this spec produces, verbatim in
substance:** *policy enforcement by this system is an evaluation
against the institution's encoded rules; it is not a definitive
determination of legal compliance.* That sentence, or the register
equivalent, appears in the authoring UI, in simulation reports,
and in every evaluation explanation (§7).

---

## 1. What exists today (verified against the staged records)

| Capability the directive assumes | State on main @ 55ffcd3 |
|---|---|
| Policy representation in the Integrity Graph | **Exists** — typed Regulation/Policy nodes (Slice 1) |
| Immutable policy versions, append-only activation; the gate evaluates the active version; an approval is valid only under the exact version it was given under | **Exists** — `src/server/domain/policies.ts` over `core/policy.js` (`aletheia.policy/v1`) |
| Hard floors that configuration cannot remove | **Exists** — `HARD_FLOORS` in `core/policy.js`, enforced in code |
| Amendment lifecycle: proposals inert until human ratification, immutable versions, effective version a pure function of the chain | **Exists** — RFC-028 (`constitution.ts` / `constitution-store.ts`, migrations SQLite 027 / PG 033, `/api/constitution/…`, console Constitution page, three suites) |
| Rule registration with class-derived lifecycle routing | **Exists** — RFC-062 Rule Template Registry; a rule-of-decision takes effect only through RFC-028 |
| Runtime gate with named outcomes | **Exists, two outcomes only** — `core/gate-decision.js`: pure, deterministic, never throws, error → DENY; outcomes **PERMIT / DENY**; missing rule → DENY (`ACTION_TYPE_NOT_PERMITTED`) |
| Governed Execution consuming gate decisions | **Exists** — PR #216; an engine/gate PERMIT is evidence an order may cite, never authority by itself |
| Policy-as-data documents (institution-authored rules as structured data under the constitution lifecycle) | **Missing — staged, not built** (Constitution Engine build spec) |
| Exceptions and delegated-authority records | **Missing — staged** (CE spec §§3–4) |
| Regulatory provenance carried on rules and cited in evaluations | **Missing — staged** (CE spec §5) |
| Evaluation-time conflict detection between rules | **Missing — staged** (CE spec §6: conflict → INDETERMINATE, rules named) |
| Four-outcome evaluator (PERMIT / DENY / INDETERMINATE / NOT_APPLICABLE) leaving sealed, hash-cited evaluation records | **Missing — staged** (CE spec §7) |
| Administrator authoring UI over structured policies | **Partial** — the Constitution page shows the lifecycle; there is no policy-document authoring surface (the CE build adds an Engine section for evaluation, not full authoring) |
| AI-proposed rule translation from policy documents | **Missing entirely** — no spec before this one |
| Policy simulation against historical scenarios | **Missing entirely** |
| Seven-state runtime outcome presentation (§07 of the directive) | **Missing** — see §5 mapping |

## 2. §01 — Policy authoring

An administrator surface (console, `constitution.manage` for
authoring; institution resolved from memberships, as all
constitution routes do) over the CE spec's
`aletheia.policy-document/v1`. Fields per policy (Demo's):
policy name · policy identifier · governing authority · effective
date · expiration date · jurisdiction · applicable departments ·
applicable decisions (action classes) · required evidence ·
approval requirements · exceptions · review procedures ·
escalation conditions.

- Authoring produces a **draft policy document version**; a draft
  has no effect. Effect comes only through the RFC-028 lifecycle
  (proposed → shadow-reviewed → committed → verified → ratified),
  exactly as the CE spec §2 specifies — authoring is a new front
  end on that lifecycle, not a shortcut around it.
- Validation at authoring time is the CE validator's (strict,
  closed — unknown fields refused) plus the §5 conflict checks
  that can run statically (below).
- The authoring UI displays, beside every field that will become
  a binding rule, the not-a-legal-compliance-determination notice
  (§0) — once per surface, persistently, not as a dismissible
  banner.

## 3. §02 — Structured rules: the four canonical examples

Demo's four examples are adopted as the spec's canonical test
cases; each maps to machinery that exists or is staged:

1. **"A procurement decision exceeding a configured monetary
   threshold requires approval from two independently authorized
   organizational roles."** — a CE policy rule: conditions
   (action class = procurement, amount > threshold) +
   requirements (requiredApprovals: 2, requiredRoles distinct,
   independence = approvers distinct from each other and from
   the requester — the independence clause is the platform's
   existing separation-of-duties behaviour, restated as rule
   data). The CE spec's POL001 fixture is this shape.
2. **"A disciplinary resolution cannot proceed until required
   evidence and applicable review opportunities have been
   documented."** — a rule whose requirements include required
   evidence kinds and a review-opportunity check; unsatisfied →
   not PERMIT (see §5 for which of the seven states).
3. **"An AI generated recommendation cannot independently
   authorize a consequential institutional action."** — this is
   not a policy rule; it is a **hard floor** (recommendations
   create no authority — the substrate invariant, enforced in
   code and in PCA's closed validators). The authoring UI lists
   it among the floors that no policy document can weaken, so
   administrators see it as a constraint on their authoring, not
   an option within it.
4. **"An expired delegation cannot authorize a new decision."** —
   CE spec §4: a delegatee's approval counts only under a live,
   in-scope delegation; expired delegations are treated as
   absent. The example is a CE acceptance test verbatim.

## 4. §03 — Policy translation (AI-proposed rules)

- An authorized administrator may submit an approved policy
  document's text; the system proposes a structured rule set
  (policy-document/v1 draft) using the advisor path.
- **Display rule (binding):** the source language and the
  proposed rule are displayed **side by side**, provision by
  provision; any source provision the proposal does not cover is
  listed as *untranslated*, and any proposed rule element with no
  source provision is listed as *unsourced*. Neither list may be
  empty-checked silently — both render, even when empty.
- **Activation rule (binding):** a proposed rule set is a draft
  like any other; it takes effect only through explicit human
  validation (a named administrator's recorded confirmation that
  the translation was reviewed provision-by-provision) **and**
  the RFC-028 ratification lifecycle. There is no path — no
  confidence threshold, no administrator setting — by which a
  translation activates itself.
- **Ambiguity rule (binding):** where the source language is
  ambiguous, the proposal must carry the ambiguity as an
  ambiguity record (§5 conflict queue), not resolve it. A
  translation that encounters ambiguity and does not record it
  fails its acceptance test.
- Honesty note: the advisor that would do this is the template
  advisor today (Aletheia AI not live — Anthropic credit track).
  The translation slice is therefore specified against the
  advisor interface, and its acceptance tests run against
  fixtures; its *quality* claims wait for the live advisor and
  are not made before then. The human-validation gate is the
  safety property, and it does not depend on which advisor
  produced the draft.

## 5. §04 — Policy simulation

Administrators test a **draft** (never the live) policy document
against synthetic historical scenarios — the §10 Alder Creek
dataset and the benchmark scenario packs are the scenario
sources; simulation never runs against live institutional
records in v1 (there are none; the restriction is stated so the
design does not grow one silently).

For each scenario, simulation reports (Demo's): actions that
would become prohibited · additional approval requirements
imposed · conflicting obligations detected · missing authority
assignments (a required role no delegation/appointment fills) ·
potential operational bottlenecks (approval-count and latency
deltas against the scenario's recorded timeline, labelled as
replayed arithmetic, not prediction) · unintended consequences —
this last is a **structured human-review checklist** the
simulation assembles (rules whose scope widened, exceptions
orphaned by the change, delegations invalidated), not a computed
claim; the report labels it as prompts for review.

Simulation output is a sealed report record citing the draft
document's hash and the scenario set's version, so a simulation
result is reproducible and citable in the ratification record —
the ratifiers see the simulation that informed them.

## 6. §05 — Policy conflict management

Seven conflict classes (Demo's), each detected at the earliest
stage that can detect it, each routed to authorized human review
— the system never resolves a material conflict itself:

| Class | Detected at | Mechanism |
|---|---|---|
| Contradictory requirements | Authoring (static, where both rules are in one document set) + evaluation | Static check at draft validation; at runtime, CE conflict → INDETERMINATE with both rules named |
| Overlapping authority | Authoring | Static: two rules/delegations granting the same action class to overlapping scopes without a declared priority |
| Conflicting effective dates | Authoring + activation | Version-window overlap check (the CE spec's overlapping-versions → INDETERMINATE is the runtime backstop) |
| Circular approvals | Authoring | Static graph check over approval/delegation chains in the draft (A requires B, B requires A) — refused at validation, named cycle shown |
| Impossible conditions | Authoring | Static: a condition conjunction that cannot be satisfied (e.g. amount both > X and ≤ X under one rule) — refused with the unsatisfiable pair named |
| Undefined exceptions | Authoring + evaluation | An exception citing a rule/requirement that does not exist is treated as absent (CE spec §3) and flagged in the queue at authoring |
| Incompatible deadlines | Authoring | Static: approval TTL vs escalation deadline arithmetic in the draft |

The **conflict queue** is the human surface: each entry names the
rules, the class, the stage that detected it, and the resolution
paths (amend one rule via the lifecycle; declare a priority in
the document — priorities are versioned data, per CE spec §6;
accept and record a rationale where the conflict is apparent
only). Queue dispositions are sealed records. An unresolved
material conflict **blocks activation** of the draft that
contains it (for statically detectable classes) and produces
INDETERMINATE at runtime (for evaluation-time classes) — it
never produces a silent pick.

## 7. §06 — Policy versioning

Per Demo's list, mapped: original policy text (the source
document, stored with the version) · structured rule
representation (policy-document/v1) · approval history (the
RFC-028 ratification chain) · effective dates
(`effectiveFrom`/`effectiveTo` on the version) · superseded
versions (the chain itself) · interpretation records (§4's
validation records and ambiguity dispositions) · exception
history (CE exception records, with expiry) · related
institutional decisions (evaluation records cite document id +
version + definition hash — the link is in the record).

**Historical binding — verified, not assumed:** two mechanisms
already hold on main and are restated as acceptance criteria for
every slice here: (i) an approval is valid only under the exact
policy version it was given under (`policies.ts`); (ii) the CE
evaluator resolves the version in effect **at the evaluation
instant** from the constitution chain, so a past decision
re-evaluates against the rules then in force (CE spec §2). A
slice that weakens either fails its regression gate.

## 8. §07 — Runtime enforcement: the seven outcomes, mapped

Demo's seven outcome states, mapped against what the machinery
returns. The mapping is the spec's core honesty obligation: the
seven states are an **evaluation-and-presentation layer**, not
seven new gate outcomes.

| Directive state | Produced by | Semantics |
|---|---|---|
| **Permitted** | Gate PERMIT (protected action types) / CE PERMIT (institution-defined classes) | Every applicable mandatory requirement satisfied |
| **Prohibited** | Gate DENY / CE DENY | A mandatory condition has failed (a prohibition, a failed requirement that no further evidence or authorization can cure for this action as presented) |
| **Additional evidence required** | CE DENY/INDETERMINATE decomposition + the gate's named-requirement refusals | A named evidence requirement is unsatisfied and satisfiable; the evaluation record names exactly which |
| **Additional authorization required** | Same decomposition | A named approval/role/delegation requirement is unsatisfied and satisfiable |
| **Policy ambiguity** | CE INDETERMINATE (conflict or ambiguous interpretation) | Rules conflict or a provision is ambiguous; routed to the §5 queue; **blocks** |
| **Independent review required** | A rule-declared requirement (the policy document names review as a requirement for the class) surfacing through CE evaluation | The action may not proceed until the named independent review is recorded; **blocks** until then |
| **Unable to evaluate** | CE INDETERMINATE (required context attribute absent/unresolved) | The evaluation cannot be completed; **blocks** |

**What extends:** (a) institution-defined action classes gain
first-class evaluation (the CE evaluator) where today only the
gate's protected types are evaluated; (b) DENY's reasons gain a
standard decomposition into evidence / authorization / review
deficits, presented in the seven-state vocabulary; (c)
INDETERMINATE and NOT_APPLICABLE become recordable outcomes with
sealed evaluation records.

**What must never weaken (acceptance criteria, not aspirations):**

- The release gate (`core/gate-decision.js` over the active
  `aletheia.policy/v1`) remains the **sole decider for the
  protected action types**; HARD_FLOORS cannot be configured
  away by a policy document, an exception, or a delegation (CE
  spec §8, restated).
- **Fail-closed is total across the seven states:** exactly one
  state (Permitted) permits. Prohibited, Additional evidence
  required, Additional authorization required, Policy ambiguity,
  Independent review required, and Unable to evaluate all block
  the consequential action. There is no override flag, no
  administrator setting, and no coercion path from any blocking
  state to Permitted — a new evaluation with more input is a new
  evaluation record (CE spec §7's INDETERMINATE rule, generalized
  to the presentation layer).
- An engine PERMIT for an institution-defined class is evidence
  an execution order may cite; Governed Execution's invariant —
  execution requires the gate where the gate applies — is
  untouched.
- A missing rule for a gate-protected type remains DENY
  (`ACTION_TYPE_NOT_PERMITTED`); NOT_APPLICABLE exists only at
  the CE layer for institution-defined classes, and the
  presentation layer never renders a gate-protected action as
  NOT_APPLICABLE.

**Explanation contract (§08 of the directive):** every evaluation
— gate or engine — is presented with: which rule applied · why
it applied (the conditions that matched) · which evidence was
considered · which conditions are satisfied · which remain
unresolved · who may approve an exception (the exception
authority the document names, or "no exception path exists for
this requirement" where none does — including the hard-floor
cases, where the honest text is that no exception is available)
· what review options exist (the §5 queue, contestability via
II-6, or "none" stated plainly). The gate's current records carry
the decision and its reason codes; the CE evaluation record
carries the full per-rule trace; the presentation layer's job is
to render both to this contract without inventing fields neither
record contains.

## 9. §09 — Acceptance tests (Demo's synthetic examples)

Adopted as the slice family's fixture list, each an end-to-end
test: expired authority (delegation expiry — CE §4 test) ·
conflicting institutional rules (INDETERMINATE + queue entry) ·
missing evidence (Additional evidence required, named) ·
unauthorized exceptions (an exception without a recorded
authorization is treated as absent) · retroactive policy changes
(a version with a past effectiveFrom does not rewrite history:
evaluations at instants before ratification resolve the version
then in force — the lifecycle's inert-until-ratified rule makes
true retroactivity impossible, and the test proves it) ·
independent approval requirements (Independent review required
blocks until recorded) · failed policy activation (a draft
failing validation or containing an unresolved blocking conflict
cannot be ratified into effect; the failure is recorded) ·
restored historical configurations (re-evaluation of a past
decision under its governing version reproduces the original
outcome — the determinism + effective-window tests).

## 10. THE D-1 ASSESSMENT (required by the staging task)

**Ruling D-1 (recorded in RECONCILIATION.md, Demo's delegation,
2026-12-24):** the Constitution Engine's recursive completion is
deferred — BACKLOG item 30 holds no queue position — and fires
**only if a workflow step is shown to need it**. The §10 workflow
was tested against that standard at D-1's making and did not meet
it: no §10 step consumes a CE evaluation.

**The question:** does Policy as Code's runtime enforcement
(§07) constitute that showing?

**Assessment, in two parts:**

*(a) What does NOT need the engine.* Policy as Code's authoring
front end (§2), its versioning (§7), its static conflict checks
(circular approvals, impossible conditions, undefined exceptions,
overlapping authority, date/deadline arithmetic — §6), and its
conflict queue can all be built over machinery that exists today:
graph policy nodes, `policies.ts` versions, the RFC-062 registry,
and the RFC-028 lifecycle. The four canonical examples' *rule
data* can be authored and stored. None of that requires the CE
evaluator, and none of it re-opens D-1. This is slice PC1 below.

*(b) What cannot be built without it.* §07's runtime enforcement
in the seven-state vocabulary requires, at the moment of
decision: evaluation of institution-defined action classes
against institution-authored rules; INDETERMINATE as a
first-class, sealed outcome (ambiguity and missing context);
conflict detection *at evaluation time* with the rules named;
exceptions and delegations applied as recorded data; and a
per-rule trace to satisfy the §08 explanation contract. The
existing gate returns PERMIT/DENY over a code-defined policy
schema (`aletheia.policy/v1`) for protected action types only.
Producing the seven states without the engine would mean growing
a second evaluator inside or beside `gate-decision.js` — forking
the platform's sole decider, contradicting the CE spec's §8
boundary, and rebuilding (worse, and unsealed) exactly what the
CE spec already designs. **For §07 runtime enforcement, §04
simulation (which is evaluation over scenario contexts), and
§05's evaluation-time conflict class, the CE evaluator — or a
functional equivalent that would be the CE evaluator under
another name — is a shown requirement, not a preference.**

**But the showing's source matters.** D-1's test, as written, is
about the *initial workflow's* needs ("implement only the minimum
required to complete/verify the initial workflow"). The §10
workflow still does not need the engine; nothing in (b) changes
that. What has changed is that Demo has now issued a **second,
independent directive** whose central requirement (§07) cannot
be met without the engine. That is a new justification of a
different kind — a directed product surface, not a workflow
dependency — and D-1's text does not cover it either way: it
neither authorizes the build on this basis nor forbids Demo from
amending the ruling.

**Conclusion: this is Demo's re-ruling to make, and it is
flagged as such in STAGING-RECORD.** The staging recommendation,
recorded for his decision: **amend D-1 to admit Policy as Code
§07 as a second, named justification** for the CE build, firing
it at a Tier 3 position (after the pilot lifecycle items it
would serve — a policy environment with no pilot institution to
author policies is a surface without a user), with PC1
(authoring over existing machinery) free to fire earlier at Tier
2 since it needs no ruling. The alternative — scoping Policy as
Code v1 to PC1 only and deferring §07/§04/§05-runtime until a
workflow step or a pilot institution needs them — is fully
specified by this same spec (the slices are separable) and is
the default if Demo does not re-rule. **Until he does, BACKLOG
item 30 does not move, and no slice in this family builds the
evaluator.**

*Housekeeping note for whichever ruling comes:* the CE staged
clone sits at main @ 5483e58 and its migration numbers (SQLite
032 / PG 039) were claimed before PCA (033/040) and Section 10
(034/041) landed; the CE build renumbers at fire time per its
own spec, and its file set re-bases onto then-current main.

## 11. Slices (detail + approval texts in STAGING-RECORD)

- **PC1 (backlog 56, Tier 2/3)** — authoring + versioning front
  end over existing machinery; static conflict checks + conflict
  queue; the four canonical examples as authored fixtures (rules
  1–2 as data; 3–4 presented as floor/lifecycle properties). No
  D-1 implication. **Composition with FI-2 (backlog 38):** the
  founder-independence configuration environment builds
  deterministic validators for circular approvals and
  contradictory requirements over *configuration* records. PC1's
  static checks run over *policy documents* — different record
  shapes, same check kinds. PC1 depends on item 38 and reuses its
  validator machinery where the shapes align; it does not build
  a second circularity/contradiction checker. (If PC1's queue
  position ever preceded 38's, the checks would be built once, in
  PC1, and 38 would consume them — the rule is one checker per
  check kind, whichever slice lands first builds it.)
- **PC2 (= BACKLOG item 30, the CE build itself)** — position and
  firing **only under Demo's re-ruling** (§10 above). The staged
  CE spec and its existing approval text govern.
- **PC3 (backlog 57, after PC2)** — runtime seven-state
  presentation + explanation-contract rendering; simulation
  (§04); AI translation (§03) against the advisor interface.
  Depends entirely on PC2.

(Backlog numbers continue the unified queue past the
founder-independence bundle's items 37–52; see STAGING-RECORD.)

**Exists vs missing, headline:** the policy *substrate* —
versioning, lifecycle, floors, registry, gate — is the most
complete foundation of any part in this bundle. What is missing
is everything that makes it an *environment*: authoring,
translation, simulation, evaluation-time semantics, and the
seven-state face. And the bundle's single hardest dependency is
not technical: it is the D-1 re-ruling in §10.
