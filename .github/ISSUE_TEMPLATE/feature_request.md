---
name: Feature request
about: Propose a new capability or improvement for Aletheia ProofOS Commons
title: "[feature] "
labels: ["enhancement"]
assignees: []
---

## What should this do?

<!-- A clear description of the capability, in plain language first,
then in technical terms if needed. -->

## Why does it matter?

<!-- Which problem does it solve, and for whom? A small legal-aid clinic?
A reviewer? An operator? -->

## What it must NOT do

<!-- The governing principle is: "Brain may improve; Proof Spine must
authorize." If your feature touches authorization, the release gate,
crypto, the evidence format, or the key service, say so here — it will
need a reviewer who has read `docs/THREAT_MODEL.md` and
`docs/CRYPTOGRAPHY.md` §9. -->

- [ ] This feature does not let an advisor, a client, or a shortcut
      authorize a release.
- [ ] This feature does not weaken any verification gate silently
      (Trivy, coverage floors, double-build identity).

## What is out of scope by design

<!-- The following are correctly absent and are research proposals, not
features: zero-knowledge proofs, blockchain anchoring, formal
verification of critical flows, "trustless" operation. If your request
is one of these, please use the research-question template instead and
frame it in `docs/ROADMAP.md` terms (Guaranteed vs Aspirational). -->

## Alternatives considered

<!-- What else could solve the problem, and why this proposal is better? -->

## Verification

<!-- How would we know this works? What test, check, or evidence would
prove it — and which document (`docs/VERIFICATION.md`,
`docs/LIMITATIONS.md`) would need updating in the same pull request? -->
