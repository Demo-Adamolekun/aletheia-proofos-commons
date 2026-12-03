# RFC-007 Contradiction Propagation — Staging Specification

**Status:** staged design, deliberately not built in batch 2.
**Owner of the blocking dependency:** PR #7 (`feat/proof-object-completeness`).
**Batch:** build-everything programme, batch 2 (Clause Integrity Graph).

## Why this is staged rather than built

RFC-007's engine propagates flags from recorded contradictions. The
contradiction records it consumes — the `ContradictionRecord`
(`aletheia.contradiction/v1`), its dispositions, and the gate's
conditional-contradictions check — are built by PR #7, which is open and
owned by another workstream. Building a second contradiction record on
main would collide with that work and fork the record format. Per the
programme plan's sequencing note, this batch stages the engine: the design
below is complete enough to build the moment PR #7 merges, and nothing in
batch 2's merged surface depends on it.

## What merges first (the unblock checklist)

1. PR #7 merges, landing: contradiction records and their store, the
   disposition vocabulary (confirmed / dismissed / superseded, with
   reasons), ManualPathSelection, and the gate's conditional
   contradictions check.
2. This spec is re-read against the merged record shape; any field-name
   drift is corrected in the build PR, not here.
3. The build then proceeds as one PR in the established shape: server
   module + migration + routes + console surface (EN/ES) + tests +
   README/site entries.

## The staged design

### Inputs (read-only)

- Contradiction records for a tenant (from PR #7's store), with their
  dispositions.
- The Clause Integrity Graph (batch 2, PR-A): clause chains and the
  `clause_conflicts_clause` / `clause_refines_clause` /
  `clause_supersedes_clause` edges, for scoping propagation to the
  clauses a contradiction touches.
- RFC-006 risk flags: propagation only *raises* flags, in the recorded
  state vocabulary; the flag store is RFC-006's (batch 9). Until batch 9
  lands, propagation results are computed and displayed but raise no
  persistent flag — the build PR states which of the two it does.

### Propagation rule (deterministic, no scoring)

The RFC's source concept (reaction–diffusion over a dependency graph) is
explicitly simplified by the RFC itself: propagation is a deterministic
breadth-first walk, not a continuous dynamic.

- Seed: every contradiction in `confirmed` state whose disposition has
  not been superseded.
- Walk: from each seed contradiction's recorded links (matter, role,
  document, decision — the RFC's dependency graph), visit neighbours in
  recorded-link order, breadth-first, to the depth the active profile
  allows.
- Effect: each visited decision/role/document that is not itself the
  subject of a confirmed contradiction receives a propagated flag in the
  `bruised` confidence state (RFC-006's vocabulary) naming the seed
  contradiction. Propagation never alters a decision, never resolves or
  dismisses a contradiction, and never raises a flag above `high`
  severity.
- Determinism: the same records and the same profile produce the same
  flag set, in the same order, on every run. No influence scores, no
  coefficients, no decay functions — the RFC records those as out of
  scope, and the M0 quarantine on computed scores binds regardless.

### Rollout discipline (from the RFC)

- Feature flag `contradiction_propagation_enabled`, default **off**.
- Observe-only first: with the flag on in observe mode, propagated flags
  are computed and shown in the console marked as propagated, and change
  nothing else.
- The console surface is a panel on the Graph page: seed contradictions,
  the walk's visited set grouped by depth, and the flags raised — each
  traceable to its seed.

### Test vectors (for the build PR)

- A confirmed contradiction raises `bruised` flags on exactly the
  recorded neighbours, in breadth-first order.
- A dismissed or superseded contradiction seeds nothing.
- Propagation never touches a decision record (asserted by store diff).
- Two runs over the same records produce byte-identical flag sets.
- With the flag off, no flags are computed or stored.
- Severity of every propagated flag is at most `high`.

## What batch 2 already provides for this build

- The graph store and clause chains (PR-A), including the conflict edges
  the walk scopes by.
- The console Graph page, which gains the propagation panel.
- The migration claim discipline: the build PR claims the next free pair
  above all claims at its branch time.
