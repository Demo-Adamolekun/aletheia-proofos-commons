# Releasing — Aletheia ProofOS Commons

How a release of this repository is cut and what it carries.
This practice applies from the next release onward; it makes no
statement about past releases.

## Release notes

Each release carries release notes that:

- summarise the changes in the release, mirroring the
  corresponding entry in `docs/CHANGELOG.md` for the tagged
  commit — the notes and the changelog entry do not diverge;
- state the exact tagged commit the release was cut from.

## Validation artefacts

The release notes attach, or link to, the two validation
artefacts recorded for the tagged commit:

- `BUILD_VALIDATION.json` — the build validation record;
- `source-manifest.json` — the source manifest generated for
  that tree (generated on a built tree, per the manifest
  procedure in the repository's tooling).

A reader must be able to reach both artefacts from the release
notes without searching the repository.

## Attestations

When release attestations are in place (see the release
attestation workflow), the release notes also carry the
verification command for the attested artefacts. No provenance
or SLSA-level claim is made in any project copy until an
attestation exists for the artefact it describes and has been
verified with that command.
