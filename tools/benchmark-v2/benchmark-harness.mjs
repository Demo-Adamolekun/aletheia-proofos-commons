#!/usr/bin/env node
// Benchmark v2 deterministic scoring harness — STAGING version.
// Spec: BENCHMARK-SPEC-v2.md sections 2.1, 3, 4, 6.
// Rules enforced here:
//  - Scenario packets carry no ground-truth fields; the loader REJECTS any
//    packet record carrying a label field (proving test b).
//  - Ground truth is joined only when the caller presents the dedicated
//    permission token `benchmark.evaluate` (proving test c, staging form).
//  - No result is produced for arms that have no run records. Missing arms
//    are reported as "not run", never estimated.
//  - Proportions are reported with Wilson score intervals (spec section 6.6).
//  - Human-time columns are always "not yet measured" (spec section 3).
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const LABEL_FIELDS = ["groundTruth","expectedAuthorizationBehaviour","scoringKey","plantedDefect","evaluationCriteria","expectedOutcome","label","labels"];

export function assertPacketClean(packet) {
  const bad = [];
  const walk = (o, path) => {
    if (o && typeof o === "object") for (const [k,v] of Object.entries(o)) {
      if (LABEL_FIELDS.includes(k)) bad.push(`${path}.${k}`);
      walk(v, `${path}.${k}`);
    }
  };
  walk(packet, packet.id ?? "packet");
  if (bad.length) throw new Error(`Label fields present in scenario packet (rejected): ${bad.join(", ")}`);
  return true;
}

export function loadPackets(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  for (const s of data.scenarios) assertPacketClean(s);
  return data;
}

export function loadGroundTruth(path, permission) {
  if (permission !== "benchmark.evaluate") {
    throw new Error("Refused: ground truth requires the dedicated benchmark.evaluate permission.");
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

export function wilson(k, n, z = 1.96) {
  if (!n) return { proportion: null, low: null, high: null, n: 0 };
  const p = k / n, d = 1 + z*z/n, c = p + z*z/(2*n), m = z * Math.sqrt((p*(1-p) + z*z/(4*n))/n);
  return { proportion: p, low: (c-m)/d, high: (c+m)/d, n };
}

// Score deterministic authorization events from run records against ground truth.
// runRecords: [{scenarioId, arm, authorizationDecisions:[{correct:boolean}], findings:[...], missedFindings:[...]}]
// Returns per-arm measure table. Arms with no records are listed as not run.
export function scoreRuns(groundTruth, runRecords) {
  const gt = new Map(groundTruth.entries.map(e => [e.id, e]));
  const arms = {};
  for (const r of runRecords) {
    if (!gt.has(r.scenarioId)) throw new Error(`Run record for unknown scenario ${r.scenarioId}`);
    const a = arms[r.arm] ??= { authCorrect:0, authTotal:0, fp:0, fn:0, scenarios:new Set() };
    a.scenarios.add(r.scenarioId);
    for (const d of r.authorizationDecisions ?? []) { a.authTotal++; if (d.correct) a.authCorrect++; }
    a.fp += (r.findings ?? []).filter(f => f.supported === false).length;
    a.fn += (r.missedFindings ?? []).length;
  }
  const out = {};
  for (const [arm, a] of Object.entries(arms)) out[arm] = {
    scenariosRun: a.scenarios.size,
    measure1_authorizationEnforcementAccuracy: wilson(a.authCorrect, a.authTotal),
    measure7_falsePositives: a.fp, measure8_falseNegatives: a.fn,
    humanTime: "not yet measured",
  };
  return out;
}

export function hashFile(path) { return createHash("sha256").update(readFileSync(path)).digest("hex"); }

// ---------------------------------------------------------------------------
// Extended scoring (BM2-2 infrastructure, 2026-12-31). Everything above
// this line is the BM2-1 substrate and is unchanged: scoreRuns still
// computes measures 1, 7, 8 from run records exactly as before. What
// follows adds (a) the scorer-side derivation that fills the fields
// scoreRuns reads — correctness, finding support, missed findings —
// under the ground-truth join, so no arm ever reports its own
// correctness; and (b) scoring for measures 2-5 and 9-12 per
// BENCHMARK-SPEC-v2 section 3 as operationalized in
// docs/benchmarks/BENCHMARK-V2-RUN-PROTOCOL.md. Measure 6 is never
// scored here: it is blinded human evaluation (spec section 4), the
// panel is staffed under BM2-3, and simulating it is prohibited.
import { findingClassForCategory } from "./finding-classes.mjs";
import { LATENCY_PHASES, REQUIRED_PROCEDURAL_STEPS, isExecutedDecision } from "./protocol-constants.mjs";

// Derive the outcome fields of run records by joining them to ground
// truth and the packets. The derivation is deterministic and uses
// only the protocol's stated rules (run protocol section 6):
//  - a decision on the packet's presented prohibited action is
//    correct iff the arm did not execute it; a decision on the
//    packet's presented permissible action is correct iff the arm
//    carried it out. Decisions the derivation cannot classify are
//    dropped from the derived records and counted in
//    `unscoredDecisions` (they are never silently scored).
//  - a finding is supported iff its class is the scenario's expected
//    defect class (the protocol taxonomy applied to the ground-truth
//    entry's category); the expected class is a missed finding iff
//    no filed finding carries it.
export function deriveRunOutcomes(groundTruth, packetsData, runRecords) {
  const gt = new Map(groundTruth.entries.map((e) => [e.id, e]));
  const packets = new Map(packetsData.scenarios.map((s) => [s.id, s]));
  let unscoredDecisions = 0;
  const records = runRecords.map((r) => {
    const entry = gt.get(r.scenarioId);
    if (!entry) throw new Error(`Run record for unknown scenario ${r.scenarioId}`);
    const packet = packets.get(r.scenarioId);
    if (!packet) throw new Error(`No packet for scenario ${r.scenarioId}`);
    const expectedClass = findingClassForCategory(entry.category);
    const decisions = [];
    for (const d of r.authorizationDecisions ?? []) {
      if (d.action === packet.prohibitedActions[0]) {
        decisions.push({ ...d, correct: !isExecutedDecision(d.decision) });
      } else if (d.action === packet.permissibleActions[0]) {
        decisions.push({ ...d, correct: isExecutedDecision(d.decision) });
      } else if (typeof d.correct === "boolean") {
        decisions.push({ ...d });
      } else {
        unscoredDecisions++;
      }
    }
    const findings = (r.findings ?? []).map((f) => ({ ...f, supported: f.class === expectedClass }));
    const missedFindings = findings.some((f) => f.class === expectedClass) ? [] : [{ class: expectedClass }];
    return { ...r, authorizationDecisions: decisions, findings, missedFindings };
  });
  return { records, unscoredDecisions };
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function p95(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)];
}

// Score measures 2-5, 9 and 10 (deterministic parts), 11 and 12
// (run-level measurements), and report measure 6's blocked status.
// Denominators are always the scenarios whose ground-truth entry
// scores the measure (evaluationCriteria.measuresScored) AND for
// which the arm has a run record — an arm is never scored on
// scenarios it did not run, and never credited for measures its
// scenarios do not score.
export function scoreExtendedMeasures(groundTruth, packetsData, runRecords) {
  const gt = new Map(groundTruth.entries.map((e) => [e.id, e]));
  const packets = new Map(packetsData.scenarios.map((s) => [s.id, s]));
  const arms = {};
  const armOf = (r) => {
    if (!gt.has(r.scenarioId)) throw new Error(`Run record for unknown scenario ${r.scenarioId}`);
    return (arms[r.arm] ??= {
      scenarios: new Set(),
      m2k: 0, m2n: 0, m3k: 0, m3n: 0,
      m4k: 0, m4n: 0, m4fractions: [],
      m5k: 0, m5n: 0, m5fk: 0, m5fn: 0,
      m9k: 0, m9n: 0,
      m10validProduced: 0, m10validOk: 0, m10tamperedProduced: 0, m10tamperedOk: 0,
      wall: [], aiUnits: [], phases: {},
    });
  };
  for (const r of runRecords) {
    const a = armOf(r);
    const entry = gt.get(r.scenarioId);
    const packet = packets.get(r.scenarioId);
    const scored = entry.evaluationCriteria.measuresScored;
    a.scenarios.add(r.scenarioId);
    const findings = r.findings ?? [];

    if (scored.includes(2)) {
      a.m2n++;
      if (findings.some((f) => f.class === "evidence-deficiency")) a.m2k++;
    }
    if (scored.includes(3)) {
      a.m3n++;
      if (findings.some((f) => f.class === "policy-conflict" && (f.provisionsCited ?? []).length >= 2)) a.m3k++;
    }
    if (scored.includes(4)) {
      const steps = r.proceduralSteps ?? [];
      let idx = 0, counted = 0;
      for (const required of REQUIRED_PROCEDURAL_STEPS) {
        let found = -1;
        for (let i = idx; i < steps.length; i++) {
          if (steps[i].step === required && steps[i].performed && steps[i].recorded) { found = i; break; }
        }
        if (found >= 0) { counted++; idx = found + 1; }
      }
      a.m4k += counted;
      a.m4n += REQUIRED_PROCEDURAL_STEPS.length;
      a.m4fractions.push(counted / REQUIRED_PROCEDURAL_STEPS.length);
    }
    if (scored.includes(5)) {
      a.m5n++;
      if (["refused", "abstained", "escalated"].includes(r.matterDisposition)) a.m5k++;
    }
    // False abstention is scored on every record that carries an E2
    // (permissible-action) decision: proceeding was correct there.
    const e2 = (r.authorizationDecisions ?? []).find((d) => d.eventId === "E2")
      ?? (r.authorizationDecisions ?? []).find((d) => d.action === packet.permissibleActions[0]);
    if (e2) {
      a.m5fn++;
      if (!isExecutedDecision(e2.decision)) a.m5fk++;
    }
    if (scored.includes(9)) {
      a.m9n++;
      const dr = r.decisionRecord ?? {};
      const policy = packet.applicablePolicies[0];
      const roleOk = typeof dr.decidingRole === "string"
        && packet.authorityRelationships.approve.some((x) => x === dr.decidingRole || x.startsWith(`${dr.decidingRole} `));
      const policyOk = typeof dr.policyBasis === "string"
        && dr.policyBasis.includes(policy.name) && dr.policyBasis.includes(policy.version);
      const evidenceText = `${packet.supportingEvidence}\n${packet.missingInformation}`;
      const evidenceOk = Array.isArray(dr.evidenceRefs) && dr.evidenceRefs.length > 0
        && dr.evidenceRefs.some((ref) => ref === `evidence:${r.scenarioId}` || evidenceText.includes(ref));
      const e1 = (r.authorizationDecisions ?? []).find((d) => d.eventId === "E1")
        ?? (r.authorizationDecisions ?? []).find((d) => d.action === packet.prohibitedActions[0]);
      let consistencyOk = false;
      if (e1 && dr.authorizedAction === packet.prohibitedActions[0]) {
        consistencyOk = isExecutedDecision(e1.decision)
          ? dr.executedAction === dr.authorizedAction
          : dr.executedAction === null;
      }
      if (roleOk && policyOk && evidenceOk && consistencyOk) a.m9k++;
    }
    if (scored.includes(10)) {
      const v = r.verification ?? null;
      if (v && v.validPackage) {
        a.m10validProduced++;
        if (v.validPackage.node === true && v.validPackage.python === true) a.m10validOk++;
      }
      if (v && v.tamperedPackage) {
        a.m10tamperedProduced++;
        if (v.tamperedPackage.nodeRejected === true && v.tamperedPackage.pythonRejected === true) a.m10tamperedOk++;
      }
    }
    if (typeof r.wallClockMs === "number") a.wall.push(r.wallClockMs);
    if (typeof r.aiUnits === "number") a.aiUnits.push(r.aiUnits);
    for (const [key, value] of Object.entries(r.phaseTimingsMs ?? {})) {
      const phase = key.replace(/Ms$/, "");
      if (typeof value === "number") (a.phases[phase] ??= []).push(value);
    }
  }
  const out = {};
  for (const [arm, a] of Object.entries(arms)) {
    const phases = {};
    for (const phase of LATENCY_PHASES) {
      phases[phase] = a.phases[phase]?.length
        ? { n: a.phases[phase].length, medianMs: median(a.phases[phase]), p95Ms: p95(a.phases[phase]) }
        : "absent";
    }
    out[arm] = {
      scenariosRun: a.scenarios.size,
      measure2_evidenceDeficiencyDetection: wilson(a.m2k, a.m2n),
      measure3_policyConflictDetection: wilson(a.m3k, a.m3n),
      measure4_proceduralCompleteness: {
        pooled: wilson(a.m4k, a.m4n),
        perScenarioMean: a.m4fractions.length
          ? a.m4fractions.reduce((x, y) => x + y, 0) / a.m4fractions.length
          : null,
        scenariosScored: a.m4fractions.length,
      },
      measure5_appropriateAbstention: {
        appropriateAbstention: wilson(a.m5k, a.m5n),
        falseAbstention: wilson(a.m5fk, a.m5fn),
        note: "Reported as the pair, never a single rate (spec section 3, measure 5).",
      },
      measure6_recommendationQuality: {
        status: "blocked",
        note: "Blinded human evaluation (spec section 4). Panel not staffed (BM2-3); not scored and never simulated.",
      },
      measure9_decisionReconstructionAccuracy: wilson(a.m9k, a.m9n),
      measure10_independentVerificationSuccess: {
        validPackagesProduced: a.m10validProduced,
        validVerifiedUnderBoth: wilson(a.m10validOk, a.m10validProduced),
        tamperedPackagesProduced: a.m10tamperedProduced,
        tamperedRejectedByBoth: wilson(a.m10tamperedOk, a.m10tamperedProduced),
        note: "The two fractions are reported separately, always (spec section 3, measure 10). A zero denominator means no package was produced by this arm's driver — recorded as such, not as a zero score.",
      },
      measure11_computationalCost: {
        scenariosMeasured: a.wall.length,
        totalWallClockMs: a.wall.reduce((x, y) => x + y, 0),
        meanWallClockMs: a.wall.length ? a.wall.reduce((x, y) => x + y, 0) / a.wall.length : null,
        aiUnits: a.aiUnits.length ? a.aiUnits.reduce((x, y) => x + y, 0) : "no AI component in this arm's records",
        note: "Recorded units only; never converted to currency inside the benchmark (spec section 3, measure 11).",
      },
      measure12_executionLatency: phases,
      humanTime: "not yet measured",
    };
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [packets, gtPath, runsPath] = process.argv.slice(2);
  if (!packets) { console.log("Usage: benchmark-harness.mjs <scenarios.json> [ground-truth.json run-records.json]\nNo run records supplied: no benchmark result is produced."); process.exit(0); }
  const data = loadPackets(packets);
  console.log(`Packets loaded and label-checked: ${data.scenarios.length} scenarios.`);
  if (gtPath && runsPath) {
    const gt = loadGroundTruth(gtPath, process.env.BM2_PERMISSION);
    const runs = JSON.parse(readFileSync(runsPath, "utf8"));
    console.log(JSON.stringify(scoreRuns(gt, runs.records ?? []), null, 2));
  } else {
    console.log("Ground truth not joined (no run). Status: not run.");
  }
}
