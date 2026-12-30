// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// aoca-rule-class-battery.mjs — the Milestone 09 report artefact for
// the Section 10 AOCA rule classes: run the fixture battery in
// tests/helpers/aoca-rule-class-battery.ts (compiled to dist/) and
// write the per-class precision/recall report — AOCA against the
// simple-rule baseline, one comparable table across all six classes
// — to evidence/financial-benchmark/rule-class-battery.json,
// alongside the Section 12 dataset benchmark.
//
// The battery's fixtures are synthetic and constructed against the
// documented rule semantics; the tallies describe this battery, not
// field performance, and the artefact says so. The unit suite
// (tests/unit/aoca-rule-classes.test.ts) recomputes the battery live
// and fails if the artefact's tallies drift from it.
//
// Run after a build:  npm run build && node scripts/aoca-rule-class-battery.mjs

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { runRuleClassBattery, RULE_CLASS_FIXTURES } = await import(join(root, "dist", "tests", "helpers", "aoca-rule-class-battery.js"));

const report = runRuleClassBattery();
const artefact = {
  artefact: "aletheia.aoca-rule-class-battery/v1",
  generatedBy: "npm run build && node scripts/aoca-rule-class-battery.mjs",
  scope:
    "The six Section 10 AOCA rule classes (approval_sequence, role_conflict, approver_authority, exception_classification, evidence_completeness, incentive_pattern), each run against a naive simple rule for the same class over one shared fixture battery.",
  fixtures: {
    count: RULE_CLASS_FIXTURES.length,
    kind: "synthetic, constructed against the documented rule semantics; ground truth is stated in the battery beside each fixture and never enters the facts the evaluators read (label isolation)",
    reading: "The tallies describe this battery. They are not field performance: the fixtures are the constructions each class exists to separate, plus the boundary cases at each class's edge.",
  },
  causesAndObservations:
    "Causes are kept separate from observations throughout. Every class reports what the record shows — approvals and their order, levels, roles, exceptions, evidence references, timestamps. The incentive class reports a timing pattern only: that the counting approvals clustered inside the policy's window. It does not state why they clustered, and no fixture in this battery states a cause; deadline pressure, workload, and a genuine emergency produce the same timestamps. No class authorizes anything, and no score or optimization result in this report overrides a mandatory obligation.",
  classes: report.classes,
  fixtureResults: report.fixtures,
};

const outPath = join(root, "evidence", "financial-benchmark", "rule-class-battery.json");
writeFileSync(outPath, `${JSON.stringify(artefact, null, 2)}\n`);
console.log(`[aoca-rule-class-battery] wrote ${outPath} (${RULE_CLASS_FIXTURES.length} fixtures, ${Object.keys(report.classes).length} classes)`);
for (const [key, entry] of Object.entries(report.classes)) {
  console.log(`  ${key}: AOCA precision ${entry.aoca.precision} recall ${entry.aoca.recall} (FP ${entry.aoca.falsePositives}, FN ${entry.aoca.falseNegatives}); simple rule precision ${entry.simpleRule.precision} recall ${entry.simpleRule.recall} (FP ${entry.simpleRule.falsePositives}, FN ${entry.simpleRule.falseNegatives})`);
}
