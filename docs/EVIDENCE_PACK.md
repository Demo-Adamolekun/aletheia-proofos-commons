# Evaluator Evidence Pack — evidence-pack/1.0 (CB-01)

The Evaluator Evidence Export produces, in one action, a complete,
self-contained evidence package from live system state, so an
independent evaluator can run the Verdict Tests without staff
assistance. It is generated at invocation time from the claims register
of record (`evidence/claims_register.json`) and the repository tree the
server is running from; nothing in the pack is hand-assembled.

## Access

- `GET /api/evidence-pack` — the pack as a ZIP archive
  (`aletheia-evidence-pack.zip`).
- `GET /api/evidence-pack/manifest` — the pack's manifest as JSON
  (the same bytes the archive carries as `manifest.json`).

Both routes require the `evidence.export` permission, held by the
admin, reviewer, and auditor roles — the roles an evaluator works
under.

## Pack contents

| Path | Contents |
| --- | --- |
| `manifest.json` | The evidence-pack/1.0 manifest (below). |
| `README.md` | What the pack is and how to verify it. |
| `register/claims_register.json` | The claims register of record, byte-exact as read from the running system. |
| `register/extract.json` | The register extract, in two labelled sections (below). |
| `limitations.md` | The current limitations text (`docs/LIMITATIONS.md`), byte-exact. |
| `artefacts/<repo path>` | The verification artefacts for every claim at Implemented or above: each evidence reference that resolves to a file in the repository, byte-exact, at its repository path. |

## The extract's two sections

- **evidence** — every claim whose status is not Proposed: claim ID,
  statement, status, and its evidence references, each classified as a
  bundled `file` (with the artefact's pack path), an `external` link,
  or a verbatim `reference` (a citation that names no repository file —
  carried as written, never silently dropped).
- **proposed** — the Proposed claims, in a separate, clearly labelled
  section. No evidence is asserted for a Proposed claim and no
  artefacts are bundled for one.

## The manifest (evidence-pack/1.0)

- `schema` — `"evidence-pack/1.0"`.
- `register` — the register's name, version, baseline commit, claim
  count, and counts by status, as read at invocation.
- `sourceManifest` — the manifest ID and hash of the source manifest
  the running build carries, or `null` when it carries none. The pack
  thereby names the exact source tree that produced it.
- `sections` — the claim IDs in each extract section.
- `files` — every file in the pack except `manifest.json` itself:
  path, SHA-256 of its exact bytes, byte count, kind, and — for
  artefacts — the claims that cite the file.
- `packHash` — SHA-256 over the canonical (sorted-key) JSON of the
  `[path, sha256]` pairs in `files`.

## Reproducibility

The pack contains no wall-clock timestamps. Its contents are a pure
function of the register and the source tree, entries are sorted, and
the archive uses fixed ZIP metadata, so two exports from unchanged
state produce identical manifests and identical archives.

## Independent verification

```
node scripts/verify-evidence-pack.mjs <path-to-pack.zip>
```

The verifier shares no code with the export path. It re-checks every
manifest hash against the bundled bytes, confirms the archive contains
exactly the files the manifest lists, confirms the register and
limitations files are byte-exact against a checkout, and re-derives
from the register of record which artefacts the pack must contain —
every evidence reference that resolves to a file in the checkout must
be bundled, with a matching hash. Any single file can also be checked
by hand: its SHA-256 must equal the `sha256` recorded for its path in
`manifest.json`.

## Register entry

This capability is registered as CR-082 in
`evidence/claims_register.json`. Its status moves only on the register
owner's evidence rules: it entered at Internally tested on landing,
with the generation, the independent verifier, the console download
surface, and the integration suite in the same landing; live-demo
verification after a republish is what a further transition requires.
