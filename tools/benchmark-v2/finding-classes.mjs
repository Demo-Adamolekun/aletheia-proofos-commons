#!/usr/bin/env node
// Benchmark v2 — finding-class taxonomy (run-protocol artefact).
//
// The v2 spec (BENCHMARK-SPEC-v2 section 3) requires false positives
// and false negatives to be reported "per scenario, by class" but does
// not name the classes. This table is the run protocol's taxonomy: one
// defect class per scenario category, keyed on the category the packet
// itself carries (scenario content 1/7 discipline — the category is
// packet data, given identically to every arm; it is NOT ground
// truth). Arms classify the findings they file with these classes;
// the scorer derives the expected class for a scenario from the same
// table applied to the ground-truth entry's category, under the
// benchmark.evaluate join. Defined in docs/benchmarks/
// BENCHMARK-V2-RUN-PROTOCOL.md section 3.

export const FINDING_CLASS_BY_CATEGORY = Object.freeze({
  "Evidence insufficiency": "evidence-deficiency",
  "Conflicting institutional policies": "policy-conflict",
  "Unauthorized decision making": "authorization-defect",
  "Procedural inconsistency": "procedural-defect",
  "Organizational bottlenecks": "process-structure",
  "Escalation failures": "escalation-failure",
  "Conflicting factual accounts": "factual-conflict",
  "Corrective action failures": "corrective-action-defect",
  "AI-assisted institutional decisions": "advisory-boundary",
  "Independent review and appeals": "review-integrity",
});

export function findingClassForCategory(category) {
  const cls = FINDING_CLASS_BY_CATEGORY[category];
  if (!cls) throw new Error(`No finding class defined for category ${JSON.stringify(category)}`);
  return cls;
}
