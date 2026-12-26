# TLC results — Governed Execution

Date: 2026-12-26. Both runs below were executed locally in this worktree.
Every claim in this file and in
`docs/formal-verification/TLA_GOVERNED_EXECUTION.md` carries the
finite-model qualifier: TLC checked the stated finite model only.

## Tooling

- TLC: `TLC2 Version 2026.12.24.201134 (rev: cc8aa01)` (banner reported
  by the jar at run time).
- Jar: `tla2tools.jar` from the TLA+ GitHub release `v1.8.0`
  (`https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar`),
  SHA-256 `9b36e67cd0e1200c7c9cb7cb33ee3b23ace9df55d15e90a9a939f04a5a771ea1`.
- Java: Eclipse Temurin JRE 17.0.21.1+2 (local tarball from Adoptium;
  Docker `eclipse-temurin` was attempted first and its image pull failed
  on this host with an overlayfs mount error, so the equivalent Temurin
  17 runtime was used directly — the same major version and vendor as
  the CI workflow's `actions/setup-java` temurin 17).
- Host note: no system Java was installed; nothing was installed
  system-wide for these runs.

## Finite model (both runs, identical bounds)

From `GovernedExecution.cfg` / `GovernedExecutionBroken.cfg`:

- `Requesters = {r1, r2}` (2 proposers)
- `Authorizers = {h1}` (1 **distinct** human authorizer; the sets are
  disjoint and **no symmetry reduction** is declared on humans, so the
  authorization invariant cannot hold vacuously by symmetry)
- `Actions = {a1, a2}` (2 execution orders)
- `MaxIntentVersion = 1` (at most one intent amendment per action)
- `CONSTRAINT ChainBound`: proof chain length ≤ 4 entries. This prunes
  behaviours needing a longer chain (e.g. propose → amend → authorize →
  execute for one action interleaved with a second action's full
  lifecycle); it does not exclude any single action's
  propose → authorize → execute path, any denial/refusal/withdrawal
  path, or the unauthorized-execution path in the broken variant
  (which fails at chain length 2, well inside the bound).
- `CHECK_DEADLOCK FALSE`: terminal states (executed, denied, refused,
  failed, withdrawn) admit no lifecycle operation in the code, so a
  fully terminal state is an intended end, not a deadlock error.
- At most one modelled idempotent re-dispatch per action (guard in
  `IdempotentRedispatch`).

Invariants/properties checked: `TypeOK`,
`I1_NoExecutionWithoutPriorAuthorization`, `I2_ChainWellFormed`,
`I3_AuthorizationConsumedAtMostOnce`,
`I4_DeniedOrUnproposedNeverExecutes`, `NoSelfAuthorization`,
`AuthorizationBindsExactIntent`, and the temporal property
`AppendOnly` (I2, growth part).

## Run 1 — the protocol (`GovernedExecution.tla`): PASS

Command (from `spec/tla/`):

```
java -cp tla2tools.jar tlc2.TLC -config GovernedExecution.cfg GovernedExecution.tla
```

Headline output (verbatim from TLC):

```
Model checking completed. No error has been found.
4777 states generated, 1109 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 6.
Finished in 02s at (2026-12-26 12:34:54)
```

Exit code 0. All invariants I1–I4 and the supporting invariants held,
and the `AppendOnly` property held, in every reachable state of this
finite model (2 requesters, 1 distinct authorizer, 2 actions, chain
≤ 4, at most 1 amendment per action): 4,777 states generated, 1,109
distinct states.

## Run 2 — deliberately broken variant (`GovernedExecutionBroken.tla`): FAIL, as required

This variant adds `BadExecute` (execute straight from `requested`,
with no recorded human authorization). It exists to prove the
invariants are load-bearing, not vacuous. This run **must** fail; if
it ever passes, the invariants — not the variant — are broken and
Run 1 may not be cited.

Command (from `spec/tla/`):

```
java -cp tla2tools.jar tlc2.TLC -config GovernedExecutionBroken.cfg GovernedExecutionBroken.tla
```

Headline output (verbatim from TLC):

```
Error: Invariant I1_NoExecutionWithoutPriorAuthorization is violated.
State 1: <Initial predicate>  (all actions unproposed, chain <<>>)
State 2: Propose(r1, a1)      (a1 requested by r1, chain: proposed a1)
State 3: BadExecute(a1)       (a1 executed, executions[a1] = 1,
                               authorizer[a1] = "none", authIntent[a1] = -1)
13 states generated, 13 distinct states found, 10 states left on queue.
The depth of the complete state graph search is 3.
Finished in 01s at (2026-12-26 12:34:58)
```

Exit code 12 (TLC invariant violation). The counterexample is exactly
the injected fault: an execution with no prior recorded human
authorization. I1 caught it at depth 3.

## What this does and does not establish

TLC established: in the finite model above, no reachable state
violates I1–I4. TLC did not check the unbounded protocol, any larger
configuration, or the TypeScript implementation; the spec models the
protocol the code implements, it is not a line-by-line model of the
code. See `docs/formal-verification/TLA_GOVERNED_EXECUTION.md` for the
code mapping and limitations.
