# Open Source Charter — Aletheia ProofOS Commons

**Status:** adopted by Santa Barbara Legal Clinic 2026-12-03 as part of the
Institutional Credibility and Public Interest Assurance Framework. The
license facts below are in force today under the Mozilla Public License 2.0
([`LICENSE`](LICENSE)). The additional commitments are the Clinic's stated
commitments as steward; where a commitment depends on work not yet done, this
charter says so.

## The seven freedoms of the Commons

| Freedom | Guarantee | Current status |
|---|---|---|
| Freedom to inspect | Anyone can examine the covered source code. | **Implemented** — this repository is public and complete for the Commons. |
| Freedom to operate | Anyone can run the Commons without purchasing proprietary technology. | **Implemented** — the Commons runs on open components; no ChessmanOS or other proprietary component is required (see [`PROPRIETARY_BOUNDARY.md`](PROPRIETARY_BOUNDARY.md)). Deployment on a normal host is documented in `docs/DEPLOYMENT.md`; one recorded limitation stands — `docker compose up` has not yet been run on a normal host (see `docs/VERIFICATION.md`). |
| Freedom to modify | Anyone can modify the software under the applicable license. | **Implemented** — MPL-2.0. |
| Freedom to distribute | Anyone can redistribute the software under the applicable license. | **Implemented** — MPL-2.0. |
| Freedom to verify | Anyone can independently verify compatible evidence packages. | **Implemented** — two independent verifiers (JavaScript and Python, sharing no code) are in this repository, with the format specified in `docs/EVIDENCE_FORMAT.md`. Both were written by the project; an external implementation is still outstanding (see the freedom to implement). |
| Freedom to implement | Anyone can develop compatible implementations of the public specification. | **Implemented as a right; unproven in practice** — the specification and conformance vectors are public (`docs/spec/`), but no one outside the project has yet implemented against them. The third-verifier challenge in [`REPRODUCIBILITY.md`](REPRODUCIBILITY.md) is the test. |
| Freedom to fork | Anyone can continue developing the Commons independently of Santa Barbara Legal Clinic. | **Implemented as a right** — MPL-2.0 permits it today. No external fork is on record. |

The first four freedoms are conventional open source licensing. The last
three are additional commitments this project makes because it aspires to be
shared public infrastructure: verification, implementation, and continuation
must not depend on the steward.

## Stewardship confers no exclusive control

Santa Barbara Legal Clinic stewards this project: it maintains the
repository, records decisions, and holds the release gate. Stewardship does
not confer exclusive control over the publicly licensed software. The rights
in already-licensed versions belong to everyone who holds them under
MPL-2.0, and no future commercial success of any related product extinguishes
them. Governance as it operates today is described in
[`GOVERNANCE.md`](GOVERNANCE.md) and [`docs/GOVERNANCE.md`](docs/GOVERNANCE.md);
the commitments the Clinic makes about the Commons' future are in
[`PUBLIC_BENEFIT_COVENANT.md`](PUBLIC_BENEFIT_COVENANT.md).

## Openness machinery, and its limits

- **Licensing notices** are checked in continuous integration (license
  lint), and a dependency audit and a CycloneDX software bill of materials
  are produced by CI on every run. Status: *Internally validated*. The SBOM
  is currently a CI artifact; publishing it with each release is a recorded
  follow-on.
- **Contributor rights:** contributions are accepted under the project's
  existing contribution terms ([`CONTRIBUTING.md`](CONTRIBUTING.md)). Whether
  to adopt a Developer Certificate of Origin or a contributor license
  agreement is **under consideration** and undecided; neither is in force,
  and this charter adopts neither. See
  [`CONTRIBUTOR_PARTICIPATION.md`](CONTRIBUTOR_PARTICIPATION.md).
- **Patent posture** is stated factually in
  [`INTELLECTUAL_PROPERTY_POLICY.md`](INTELLECTUAL_PROPERTY_POLICY.md): no
  patent filings exist, and the operative patent terms are MPL-2.0's own.
- **No undisclosed mandatory proprietary dependency:** the Commons does not
  require ChessmanOS or any other proprietary component to run, to verify
  evidence, or to be forked. Optional external services (for example, an AI
  provider for the hosted demo's advisor) are not required for the Commons'
  core functionality; the public demo runs a deterministic template advisor.
