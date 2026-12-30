// SPDX-License-Identifier: MPL-2.0
// The Alder Creek wrap (SB-1): the pack wraps the Section 10 dataset
// — it references the dataset's institution, org key, schema, and
// policy versions by import, and generates no transaction records of
// its own (SANDBOX-SPEC §1, pack 5: no second bank dataset).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FINANCIAL_DATASET_SCHEMA,
  FINANCIAL_GENERATOR_VERSION,
  FINANCIAL_INSTITUTION,
  FINANCIAL_ORG_KEY,
  FINANCIAL_POLICY_VERSIONS,
} from "../../src/server/domain/financial-dataset.js";
import { ALDER_CREEK_PACK, generateAlderCreekPack } from "../../src/server/domain/sandbox-alder-creek.js";
import { validatePackDefinition } from "../../src/server/domain/sandbox-pack.js";

test("alder creek: the wrap references the Section 10 dataset by its own constants", () => {
  assert.ok(ALDER_CREEK_PACK.datasetWrap);
  assert.equal(ALDER_CREEK_PACK.datasetWrap?.institution, FINANCIAL_INSTITUTION);
  assert.equal(ALDER_CREEK_PACK.datasetWrap?.orgKey, FINANCIAL_ORG_KEY);
  assert.equal(ALDER_CREEK_PACK.datasetWrap?.datasetSchema, FINANCIAL_DATASET_SCHEMA);
  assert.equal(ALDER_CREEK_PACK.datasetWrap?.generatorVersion, FINANCIAL_GENERATOR_VERSION);
  assert.equal(ALDER_CREEK_PACK.displayName, FINANCIAL_INSTITUTION);
});

test("alder creek: policy versions are the dataset's versions, inherited not restated", () => {
  const policy = ALDER_CREEK_PACK.policies[0];
  assert.ok(policy);
  assert.equal(policy.versions.length, FINANCIAL_POLICY_VERSIONS.length);
  for (const [i, version] of policy.versions.entries()) {
    const source = FINANCIAL_POLICY_VERSIONS[i]!;
    assert.equal(version.version, String(source.version));
    assert.equal(version.effectiveFrom, source.effectiveFrom);
    assert.equal(version.effectiveTo, source.effectiveTo);
    assert.equal(version.superseded, source.version === 1);
  }
});

test("alder creek: the wrap generates no transaction records of its own", () => {
  const pack = generateAlderCreekPack(3);
  assert.ok(!("transactions" in pack.records), "the pack records carry no transactions collection");
  assert.ok(!("transactions" in pack.manifest.recordCounts), "the manifest counts no transactions");
  assert.ok(!JSON.stringify(pack.records).includes("amountCents"), "no transaction-shaped fields anywhere in the wrap's records");
  assert.equal(pack.records.historicalDecisions.length, 0, "the wrapper authors no historical decisions; the dataset's records are the history");
  assert.deepEqual(validatePackDefinition(ALDER_CREEK_PACK), []);
});
