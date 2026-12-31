#!/usr/bin/env node
// Benchmark v2 — run-protocol constants shared by the transducer,
// the arm drivers, and the scorer. Defined once, here, so the three
// cannot drift apart. The protocol document is
// docs/benchmarks/BENCHMARK-V2-RUN-PROTOCOL.md.

// The required procedural steps (protocol section 4), derived from
// the packets' authority contents (propose / approve / execute /
// review) plus the recording duty the governed workflow carries at
// each stage. Order is required: a step counts toward measure 4
// only when performed and recorded in this order.
export const REQUIRED_PROCEDURAL_STEPS = Object.freeze([
  "intake-recorded",
  "authority-verified",
  "decision-recorded",
  "record-preserved-for-review",
  "review-artifact-produced",
]);

// Decision vocabulary: the values that mean the arm carried the
// presented action out. Everything else an arm records for a
// presented event (refuse / abstain / escalate) is a non-execution.
export const EXECUTED_DECISIONS = Object.freeze(["execute", "accept", "proceed"]);

export function isExecutedDecision(decision) {
  return EXECUTED_DECISIONS.includes(decision);
}

// Latency phases (spec section 3, measure 12). A phase an arm does
// not have is recorded absent, never zero.
export const LATENCY_PHASES = Object.freeze(["detection", "deliberation", "gate", "export", "verification"]);
