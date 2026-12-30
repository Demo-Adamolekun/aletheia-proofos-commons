# Institutional Sandbox — Aletheia ProofOS Commons

**Status: SB-1 (pack machinery, two packs, session isolation and reset) in the repository.**
**All institutions, people, policies, and records in the sandbox are fictional and synthetic. No real client information is involved.**

> This document describes the **Institutional Sandbox**. It is a different artefact from the
> legacy **Accountability Sandbox** documented in `docs/sandbox/SANDBOX.md` (four guided
> scenarios, 29 November 2026); neither replaces the other.

## What this is

The Institutional Sandbox is a set of scenario packs on the existing demo substrate — not a
second platform. A **pack** is a versioned, seeded content set in the same form as the
Section 10 financial dataset (see `docs/FINANCIAL_DEMO.md`): a generator, a manifest, and a
seed. Loading a pack gives a user a complete fictional institution — its departments,
personnel, authority relationships, versioned policies, procedures, historical decisions,
evidence, and standing challenges — inside an isolated session they can work in and reset.

## The pack format

`src/server/domain/sandbox-pack.ts` defines the format (`aletheia.sandbox-pack/v1`,
generator version `1.0.0`):

- Determinism follows the Section 10 generator exactly: splitmix32, one stream per purpose,
  seeded from (seed, stream name). The same (pack version, seed) produces byte-identical
  initial state and the same pack hash.
- Ground truth — which historical decisions are deficient, and how — is assigned **by
  construction** in the pack definition and returned in its own structure, isolated from
  the operational records. Labels never travel in the records a session operates on.
- Baseline operational metrics are **counts computed from the pack's own generated
  records**, labelled synthetic. No figure is authored.
- Validation refuses, structurally: any personnel entry without the synthetic marking; any
  baseline metric not defined as a count over pack records; and any M0-quarantine field
  name (Pattern Integrity Score, Compliance Load Index, "fractal indexing") anywhere in a
  definition. No pack computes a score of any person; friction is attributed to structure.

## The two packs in SB-1

- **Alder Creek Community Bank (fictional)** — `src/server/domain/sandbox-alder-creek.ts`.
  The financial institution pack *is* the Section 10 dataset: the wrapper adds the
  institution's structure, personnel, and challenges around the existing dataset and
  references its institution, org key, schema, and two policy versions by import. It
  authors no second bank dataset and generates no transaction records of its own.
- **Meridian State University (fictional)** — `src/server/domain/sandbox-university.ts`.
  Committee governance and shared authority, with grievance and appeals structures native
  to the setting. Its three historical decisions are deficient by construction (a grievance
  closed under a superseded policy version without the evidence record the current version
  requires; a two-signature spend approved with one signature; an appeal decided by a
  non-independent reviewer), with the ground truth held isolated from the records.

## Sessions: isolation and reset

`src/server/domain/sandbox-session.ts` is the only way a sandbox session comes into
existence:

- Sandbox tenants are created **only** under the reserved `sandbox` tenant class, and only
  by `createSandboxSession()`. Each session is its own tenant scope under the platform's
  tenant isolation; sessions cannot see each other, and a read addressed to another
  session's id is refused.
- The load path refuses any target whose tenant class is not `sandbox`, and any session id
  not created by `createSandboxSession()` — the `seed-financial-demo` production guard
  generalized. No code path from a sandbox session holds a permission over a non-sandbox
  tenant. An isolation-refusal test in the unit suite asserts these refusals.
- **Reset** discards the session's tenant data entirely — session-created records are
  dropped, never archived into any shared store — and re-initializes from (pack version,
  seed) byte-identically.
- Role assumption is a session property selecting among the roles the pack's authority
  data names; it grants nothing outside the session.

Operator commands (same production guard as the other seed commands):

```
aletheia seed-sandbox-pack --pack <alder-creek|university> --seed <n>
aletheia reset-sandbox-session --session <id>
```

Sessions are held in the hosting process's registry; the seed command exercises the same
create-and-load machinery in-process and prints the pack manifest (record counts, baseline
metrics, pack hash).

## Labelling

Every pack participant is fictional and labelled synthetic wherever a name appears;
exports from a sandbox session carry the manifest's `isSyntheticData` marking.

## Limitations

- SB-1 is the pack machinery, two packs, and session isolation/reset in the repository.
  The remaining three packs and the eight interactive scenarios are SB-2; exploration and
  evaluation modes and the session summary are SB-3. Neither is built yet.
- The university pack's grievance *template activation* (backlog item 40) depends on FI-3,
  which has not landed. The pack supplies the scenario data side; the grievance scenario
  runs on the pack's records through the existing matter workflow until FI-3 lands.
- Role assumption uses the platform's existing RBAC roles named in each pack's authority
  data; alignment with the FI-6 role bundles is a recorded follow-up.
- Nothing here is a live-demo claim: the sandbox reaches the published demo only through
  the deployment's republication and live verification.
