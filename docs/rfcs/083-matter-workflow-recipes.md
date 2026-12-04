# RFC-083 — Matter Workflow Recipes Extending the Rule Template System

### Status

Proposal. Tier 2 — build under the BUILD EVERYTHING programme and the 2026-12-04 integration instruction. **Rank 8 of 35. Directed to build — 2026-12-04. Registered in this corpus on 2026-12-04 as a specification — a design on paper, not built — under the direction to register all 35 schemas of the Abstraction Tranche (RFC-076–110) ahead of their builds.**

### Provenance

Abstraction analysis candidate S8 (2026-12-04). Extends the Rule Template System (RFC-062) from gate rules to whole-workflow templates, and implements the standing feature-parity refinement: same engine everywhere; configuration and content differ per partner and field.

### In plain words

A new kind of matter — a benefits appeal, a billing dispute, a records request — should be *configuration*, not a code project. A recipe declares what sources a matter of this type requires, what reviews it needs, which release profile it defaults to, and which gate checks and redaction profile apply. The engine stays identical; the recipe carries the field.

### Summary

A versioned, ratified, per-matter-type configuration object: required source types, required review types, default release profile, required gate checks, default redaction profile. A matter records the recipe version it runs under. Recipe changes are governance events (RFC-089).

### Problem

- Matter-type variation today lives in code paths and reviewer habit; provisioning a partner instance with field-tailored content (the parity rule's legitimate difference) has no typed vehicle.
- Required-source discipline has no declaration to check against; RFC-081 gaps need a "required" to be measured from.

### Proposal

- **Recipe object** as sketched below — declarative data only. No scripting, no expression language, no workflow DSL.
- **Matter binding:** creating a matter under a recipe records the recipe id and version; the matter runs under that version until a recorded migration.
- **Gap surfacing:** a matter whose recipe requires a source type it lacks surfaces an Evidence Gap Record (RFC-081), never a silent pass.
- **Ratification:** recipe changes that touch blocking requirements are Governance Change Records requiring ratification (RFC-089).

### Data model / schema

```jsonc
{
  "recipeId": "recipe_<uuid>",
  "name": "string",
  "matterType": "string",
  "requiredSourceTypes": ["string"],
  "requiredReviewTypes": ["string"],
  "defaultReleaseProfileRef": "profile_<uuid>",        // RFC-084
  "requiredGateChecks": ["string"],
  "defaultRedactionProfile": "string",
  "version": 1,
  "ratificationRef": "record_<uuid> | null"            // RFC-089 where required
}
```

### Invariants and fail-closed behaviour

- Recipes are declarative data; any recipe construct that behaves like code is out of scope by definition.
- A matter always records the recipe version it runs under; an unrecorded recipe is treated as no recipe, and profile defaults do not silently apply.
- Missing required source types surface as gaps (RFC-081), which block where their profile requires.

### Verifier implications

None. Recipes are server-side configuration; they influence which checks run, and check *results* are what packages carry (unchanged format).

### Surface and programme slot

Core + Enterprise configuration (partner-tailored recipes are the provisioning difference the parity rule allows); the public demo ships generic recipes across fields. Programme slot: **Batch 6 (governed-memory / governance configuration)**. Mobile: none.

### Demonstration (synthetic data only)

Two synthetic matters of different types run the same engine under different recipes and reach different, correct blocker sets — one blocked on a missing source type, the other on an incomplete review type.

### Risks and constraints

Expressiveness creep toward a workflow DSL. The declarative-data-only rule is the constraint; any proposed recipe feature that needs conditionals is rejected at review.
