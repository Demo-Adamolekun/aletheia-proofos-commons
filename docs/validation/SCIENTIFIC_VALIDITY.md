# Scientific Validity — A Standing Statement

**EX-8 validation document set**

This statement separates two questions that are easy to merge and must not
be. It is a standing document: it changes when the underlying position
changes, and it is cited by the artefacts it bounds.

**Software correctness** asks whether the code does what its specification
says. It is answerable by tests, model checks, verifier agreement, and
recorded runs, and the project's validation record — the test matrix, the
baseline comparison, the evaluation gate — is evidence of exactly this
kind.

**Scientific validity** asks whether the project's models measure what
they claim to measure about real organizations: whether AOCA's rule
classes capture institutional non-compliance as it actually occurs,
whether AODA's criteria and weights track what institutions have reason
to value, whether the advisor-science predictive functions predict real
outcomes. These questions are answerable only by empirical study against
real-world records and outcomes, under appropriate governance. **No such
study has been performed, and nothing in this repository is evidence of
scientific validity.** Every model in the running system is experimental,
and is labelled experimental wherever its outputs are recorded.

## What the evidence does and does not establish, per component

- **AOCA.** Established: the detector implements its specified rule
  classes deterministically and, on the synthetic financial corpus,
  separates the generator's violation classes from compliant records
  without error (`docs/validation/BASELINE_COMPARISON.md`). Not
  established: that the class taxonomy is complete for any real
  institution, or that detection performance transfers to records the
  generator did not shape.
- **AODA.** Established: the computation implements its specified method
  — constraint filtering, weighted utility with full decomposition,
  Pareto comparison, sensitivity analysis, abstention — over
  human-supplied recorded inputs, reproducibly. Not established: that
  the eight criteria, or any particular weights, are the right ones for
  any institution. The weights are inputs an institution records, not
  findings the system produces.
- **Advisor-science predictive functions** (recurrence, remediation
  outcome, forecast error). Established: the functions were built and
  evaluated under the service's baseline-admission rule on synthetic
  data, and abstain to interpretable baselines where the rule requires
  (claims register CR-068). Not established: predictive accuracy against
  any real institution's future.
- **Organizational Integrity Index (OII) and AOPA.** These are research
  programmes. No OII score is computed in the running system, and no
  AOPA run has been executed; there is nothing yet for a validity claim
  to attach to, and none is made (claims register CR-031, CR-032).

## The labelling discipline

- Results measured on synthetic data are reported as synthetic-data
  results, with the corpus named.
- An experimental model's output is recorded as a model output, never as
  an observed fact; the four labels — observed fact, computational
  prediction, hypothesis, independently verified event — are kept
  distinct in the records that carry them.
- A benchmark figure is a claim about the benchmark. It becomes a claim
  about an institution only when a study on that institution's records
  supports it, and no such study exists yet.

## The evaluation gate's place

The CB-03 evaluation gate (`eval-gates/gates.json`, `scripts/eval-gate.mjs`)
re-runs the verification suites on every change and fails the build on a
regression. It is a software-correctness instrument: it keeps yesterday's
correctness evidence from silently expiring. It says nothing about
scientific validity, and it must never be cited as though a passing gate
validates the science. The two records are kept in separate documents for
exactly this reason.

## What would change this position

- A pre-registered evaluation of a component against real institutional
  records, with the records' governance and the study's protocol
  published alongside the result.
- Independent replication of a published result by a party who did not
  produce it.
- For the software claims, the commissioned hands-on evaluation by an
  external evaluator — which, when it completes, strengthens the
  correctness record. It would not by itself establish scientific
  validity, and it will not be described as doing so.

Until one of the first two exists, the correct summary of the project's
scientific position is the one this statement gives: the software's
behaviour is verified to the extent the validation record shows; the
science is experimental and unvalidated.
