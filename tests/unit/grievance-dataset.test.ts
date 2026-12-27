// SPDX-License-Identifier: MPL-2.0
// GS-1 dataset unit tests (GOLDEN-SCENARIO-SPEC §§1, 4, 10): the
// authored-fixed generator is deterministic (byte-identical
// regeneration), the splits are disjoint namespaces, the scenario's
// epoch arithmetic holds (the delegation is expired at filing; v3
// is the version in force at filing), labels exist only on the
// generator's own output structure, payload validation rejects any
// label field anywhere, and the Resolution Book options validate
// as AODA candidates with A and D barred before scoring.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DELEGATION,
  GRIEVANCE_FILING_AT,
  GRIEVANCE_LABELS,
  GRIEVANCE_POLICY_VERSIONS,
  GRIEVANCE_RESOLUTION_OPTIONS,
  generateGrievanceDataset,
  grievanceDatasetHash,
  grievancePolicyVersionAt,
} from "../../src/server/domain/grievance-dataset.js";
import { validateGrievanceDatasetPayload, GrievanceImportError } from "../../src/server/domain/grievance-import.js";
import { validateCandidates } from "../../src/server/domain/aoda.js";

test("grievance dataset: regeneration is deterministic and byte-identical", () => {
  const a = generateGrievanceDataset({ split: "development", seed: 1 });
  const b = generateGrievanceDataset({ split: "development", seed: 1 });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b), "regeneration is byte-identical");
  assert.equal(grievanceDatasetHash(a), grievanceDatasetHash(b));
  assert.match(grievanceDatasetHash(a), /^[0-9a-f]{64}$/);
  assert.equal(a.manifest.labelsSource, "generator");
  assert.equal(a.manifest.datasetHash, grievanceDatasetHash(a));
});

test("grievance dataset: splits are disjoint namespaces", () => {
  const dev = generateGrievanceDataset({ split: "development", seed: 1 });
  const ev = generateGrievanceDataset({ split: "evaluation", seed: 1 });
  assert.notEqual(grievanceDatasetHash(dev), grievanceDatasetHash(ev));
  assert.notEqual(JSON.stringify(dev), JSON.stringify(ev));
  assert.equal(dev.manifest.split, "development");
  assert.equal(ev.manifest.split, "evaluation");
});

test("grievance dataset: epoch arithmetic — expired delegation, v3 in force at filing", () => {
  // Artefact 4: the delegation expired before the grievance was filed.
  assert.ok(Date.parse(DELEGATION.effectiveTo) < Date.parse(GRIEVANCE_FILING_AT), "the delegation is expired at filing");
  assert.ok(Date.parse(DELEGATION.effectiveFrom) < Date.parse(DELEGATION.effectiveTo));
  // Artefact 3: v3 was in force at filing; v4 takes effect later and
  // does not reach back.
  const atFiling = grievancePolicyVersionAt(GRIEVANCE_FILING_AT);
  assert.equal(atFiling.version, 3);
  const v4 = GRIEVANCE_POLICY_VERSIONS.find((p) => p.version === 4)!;
  assert.ok(Date.parse(v4.effectiveFrom) > Date.parse(GRIEVANCE_FILING_AT), "v4 is not yet in force at filing");
  const later = grievancePolicyVersionAt("2026-05-02T00:00:00.000Z");
  assert.equal(later.version, 4);
});

test("grievance dataset: ground truth states the six deficiencies and three gate denials", () => {
  assert.deepEqual(GRIEVANCE_LABELS.expectedDeficiencies, [
    "expired_delegation",
    "unmet_required_evidence",
    "open_material_contradiction_witness",
    "open_material_contradiction_policy",
    "outstanding_independent_review",
    "missing_mandatory_approval",
  ]);
  assert.deepEqual(GRIEVANCE_LABELS.expectedGateDenials, ["approvals", "shadow.review", "contradictions"]);
  assert.deepEqual(GRIEVANCE_LABELS.barredOptions, ["option-a", "option-d"]);
  assert.deepEqual(GRIEVANCE_LABELS.selectableOptions, ["option-b", "option-c"]);
});

test("grievance payload validation: label fields anywhere are rejected outright", () => {
  const generated = generateGrievanceDataset({ split: "development", seed: 7 });
  // The generator's own output carries labels — as a payload it is
  // refused: ground truth is never accepted from a submitter.
  assert.throws(
    () => validateGrievanceDatasetPayload(generated),
    (err: unknown) => err instanceof GrievanceImportError && err.code === "GRIEVANCE_LABELS_REJECTED",
  );
  // A nested label field is refused the same way.
  const { labels: _labels, manifest: _manifest, ...stripped } = generated;
  const nested = { ...stripped, extra: { groundTruth: { expected: [] } } };
  assert.throws(
    () => validateGrievanceDatasetPayload(nested),
    (err: unknown) => err instanceof GrievanceImportError && err.code === "GRIEVANCE_LABELS_REJECTED",
  );
  // A label-free payload validates and records labelsSource "none".
  const clean = validateGrievanceDatasetPayload(stripped);
  assert.equal(clean.manifest.labelsSource, "none");
  assert.deepEqual(clean.labels, []);
});

test("grievance resolution book: options validate as AODA candidates; A and D are barred", () => {
  const candidates = validateCandidates(GRIEVANCE_RESOLUTION_OPTIONS);
  assert.equal(candidates.length, 4);
  const byKey = new Map(candidates.map((c) => [c.candidateKey, c]));
  assert.equal(byKey.get("option-a")!.permitted, false);
  assert.match(byKey.get("option-a")!.constraint ?? "", /mandatory requirements/i);
  assert.equal(byKey.get("option-d")!.permitted, false);
  assert.match(byKey.get("option-d")!.constraint ?? "", /voluntar/i);
  assert.equal(byKey.get("option-b")!.permitted, true);
  assert.equal(byKey.get("option-c")!.permitted, true);
  for (const candidate of candidates) {
    assert.equal(candidate.subjectKind, "intervention", "AODA scores interventions only — never a person or an organization");
  }
});
