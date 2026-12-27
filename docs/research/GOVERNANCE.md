# Research Observatory — Governance Framework

The standing rules of the Santa Barbara Legal Clinic Institutional
Intelligence Research Observatory, adopted from the Research
Observatory specification (staged 2026-12-24). The Observatory is
governance, registry, and publication infrastructure for research
on computational organizational psychology and institutional
decision science. It is not a research-results generator: it makes
whatever research exists findable, checkable, and honestly
labelled — and makes research that does not exist impossible to
imply. An empty shelf is presented as an empty shelf. This document
is the companion governance record to `docs/research/RESEARCH_PROGRAM.md`,
which it does not replace.

## Programmes and workstreams

No programme exists in the Observatory without a workstream that
produces its data, and no workstream publishes research claims
outside the registry. A programme with no registered study is
displayed as a programme area, never as a body of findings. The
ten programmes and their workstreams are recorded in
`registry.json` beside this document.

## The registry

One record per study, with the thirteen fields and the status
lifecycle defined in the specification. Registry validation is
automated: no results without a prior analysis-plan hash; no
synthetic dataset rendered without its identity
(generator version, split, seed); no status transition skipping
`registered`; limitations mandatory and non-empty for any study
with results. A study that never progresses sits visibly at its
status; the registry does not remove abandoned studies.

## Data gates — synthetic first

The Observatory begins exclusively with synthetic datasets. Before
any real institutional research data, four gates, each a named
state recorded in the registry record itself, none of which the
platform can satisfy for itself:

1. **Agreements** — a research agreement with the institution
   exists, recorded by reference.
2. **Research consent** — the consent instrument covering the
   data's use in research exists and covers the study's design.
3. **Privacy review** — a named human reviewer has recorded a
   privacy review for the study.
4. **Ethics review** — applicable ethics review has occurred and
   is recorded by reference.

A study record lacking any gate state cannot transition to
collecting on real data; registry validation enforces this as a
data rule.

## Commercial / research separation

No customer operational data enters any research dataset. Research
datasets live in the benchmark and synthetic stores; customer
operational records live in tenant data with no export path into
a research store. The separation claim is the absence of a code
path, verified by boundary tests. Questionnaire and intake
responses are operational data for this purpose and are never a
research dataset, however anonymized, absent the gates above and
a specific agreement.

## Publication

Artefact types: research papers, technical reports, reproducibility
packages, benchmark reports, methodology documentation, negative
findings, corrections, and independent replication records. Every
published artefact links its registry record or records; the
registry links back. Negative findings are a publication type of
equal standing. Corrections are new versions linked to the
original, which remains reachable and marked corrected.
Independent replication records are first-class, whether they
confirm or contradict.

**The never-invent list (binding, enforced at publication
review):** no invented academic partnerships, research
participants, peer review, statistical significance, or scientific
validation. A publication may not say "peer-reviewed" without the
review, "significant" without the test, or "validated" without
the validation programme behind it, and may not name a partner
institution that has not agreed to be named.
