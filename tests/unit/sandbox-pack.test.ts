// SPDX-License-Identifier: MPL-2.0
// The Institutional Sandbox pack format (SB-1): determinism is the
// contract — same (pack version, seed) → byte-identical records and
// pack hash; different seeds → different records. Validation refuses
// unmarked personnel, baseline metrics that are not counts over pack
// records, and M0-quarantine field names. Ground truth is assigned by
// construction and must never appear in the operational records.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SANDBOX_PACK_GENERATOR_VERSION,
  SANDBOX_PACK_SCHEMA,
  generatePack,
  validatePackDefinition,
  type SandboxPackDefinition,
} from "../../src/server/domain/sandbox-pack.js";
import { UNIVERSITY_PACK, generateUniversityPack } from "../../src/server/domain/sandbox-university.js";

test("pack: manifest shape and counts computed from the pack's own records", () => {
  const pack = generatePack(UNIVERSITY_PACK, 7);
  assert.equal(pack.schema, SANDBOX_PACK_SCHEMA);
  assert.equal(pack.generatorVersion, SANDBOX_PACK_GENERATOR_VERSION);
  assert.equal(pack.manifest.schema, SANDBOX_PACK_SCHEMA);
  assert.equal(pack.manifest.isSyntheticData, true);
  assert.equal(pack.manifest.packId, "university");
  assert.equal(pack.manifest.seed, 7);
  assert.equal(pack.manifest.recordCounts["personnel"], pack.records.personnel.length);
  assert.equal(pack.manifest.recordCounts["historicalDecisions"], pack.records.historicalDecisions.length);
  // Baseline metrics are counts over the generated records.
  const byId = new Map(pack.manifest.baselineMetrics.map((m) => [m.id, m.value]));
  assert.equal(byId.get("metric:uni-personnel"), UNIVERSITY_PACK.personnel.length);
  assert.equal(byId.get("metric:uni-decisions"), UNIVERSITY_PACK.historicalDecisions.length);
  assert.equal(byId.get("metric:uni-superseded-decisions"), 1, "exactly one decision sits under the superseded UNI-GRIEVANCE 1.0");
  assert.equal(byId.get("metric:uni-challenges"), UNIVERSITY_PACK.challenges.length);
  assert.match(pack.manifest.packHash, /^[0-9a-f]{64}$/);
});

test("pack: determinism — same seed identical, different seed different", () => {
  const a = generateUniversityPack(42);
  const b = generatePack(UNIVERSITY_PACK, 42);
  assert.equal(a.manifest.packHash, b.manifest.packHash, "the pack module's generator is the shared generatePack path");
  assert.deepEqual(a.records, b.records);
  const c = generatePack(UNIVERSITY_PACK, 43);
  assert.notEqual(c.manifest.packHash, a.manifest.packHash);
  assert.notDeepEqual(c.records, a.records);
});

test("pack: the staged definitions validate clean", () => {
  assert.deepEqual(validatePackDefinition(UNIVERSITY_PACK), []);
});

test("pack: validation refuses personnel without the synthetic marking", () => {
  const broken: SandboxPackDefinition = {
    ...UNIVERSITY_PACK,
    personnel: UNIVERSITY_PACK.personnel.map((p, i) => (i === 0 ? { ...p, synthetic: false } : p)),
  };
  const problems = validatePackDefinition(broken);
  assert.ok(problems.some((p) => p.includes("lacks the synthetic marking")), problems.join("; "));
  assert.throws(() => generatePack(broken, 1), /failed validation/);
});

test("pack: validation refuses a baseline metric that is not a count over pack records", () => {
  const broken: SandboxPackDefinition = {
    ...UNIVERSITY_PACK,
    baselineMetricDefinitions: [
      ...UNIVERSITY_PACK.baselineMetricDefinitions,
      { id: "metric:bogus", label: "Average of nothing", kind: "average", collection: "personnel" },
    ],
  };
  const problems = validatePackDefinition(broken);
  assert.ok(problems.some((p) => p.includes("metric:bogus") && p.includes("not defined as a count")), problems.join("; "));
  assert.throws(() => generatePack(broken, 1), /failed validation/);
});

test("pack: validation refuses M0-quarantine field names anywhere in the definition", () => {
  const broken = {
    ...UNIVERSITY_PACK,
    challenges: [
      ...UNIVERSITY_PACK.challenges,
      { id: "challenge:x", title: "x", description: "x", patternIntegrityScore: 42 },
    ],
  } as unknown as SandboxPackDefinition;
  const problems = validatePackDefinition(broken);
  assert.ok(problems.some((p) => p.includes("M0-quarantine")), problems.join("; "));
  assert.throws(() => generatePack(broken, 1), /failed validation/);
});

test("pack: ground truth is isolated from the operational records", () => {
  const pack = generatePack(UNIVERSITY_PACK, 5);
  const operational = JSON.stringify(pack.records);
  for (const truth of pack.groundTruth) {
    assert.ok(truth.deficiencyClass, "each ground-truth entry is assigned by construction");
    assert.ok(!operational.includes(truth.deficiencyClass!), `label ${truth.deficiencyClass} must not travel in the operational records`);
  }
  assert.ok(!operational.includes("deficient"), "no label vocabulary in the operational records");
  assert.equal(pack.groundTruth.length, UNIVERSITY_PACK.historicalDecisions.length);
  assert.ok(pack.groundTruth.every((t) => t.deficient), "the university pack's three historical decisions are deficient by construction");
});
