// FI-2 — configuration validators, preview, activation gate, diff.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  canActivate,
  diffConfigurations,
  previewConfiguration,
  validateConfiguration,
  type ConfigurationSnapshot,
} from "../../src/server/founder/config-validators.js";

const base: ConfigurationSnapshot = {
  departments: ["Operations"],
  assignedBundles: ["decision-maker", "institutional-administrator"],
  approvalChains: [{ actionClass: "procurement", steps: ["decision-maker"] }],
  policyRequirements: [],
  workflowStates: ["open", "decided"],
  workflowInitialState: "open",
  workflowTransitions: [{ from: "open", to: "decided" }],
};

describe("FI-2 config validators", () => {
  test("a sound configuration validates clean and can activate", () => {
    assert.deepEqual(validateConfiguration(base), []);
    assert.equal(previewConfiguration(base, false).activatable, true);
  });
  test("missing authority is blocking", () => {
    const bad: ConfigurationSnapshot = {
      ...base,
      approvalChains: [{ actionClass: "hiring", steps: ["compliance-officer"] }],
    };
    const results = validateConfiguration(bad);
    assert.ok(results.some((r) => r.code === "missing-authority" && r.severity === "blocking"));
    assert.equal(canActivate(results, true), false);
  });
  test("circular approval dependency is blocking", () => {
    const bad: ConfigurationSnapshot = {
      ...base,
      approvalChains: [
        { actionClass: "a", steps: ["decision-maker"], requiresActionClasses: ["b"] },
        { actionClass: "b", steps: ["decision-maker"], requiresActionClasses: ["a"] },
      ],
    };
    assert.ok(validateConfiguration(bad).some((r) => r.code === "circular-approval"));
  });
  test("contradictory requirements warn and need recorded acknowledgment", () => {
    const bad: ConfigurationSnapshot = {
      ...base,
      policyRequirements: [
        { policyId: "P1", actionClass: "procurement", kind: "minimum-approvers", value: "1" },
        { policyId: "P2", actionClass: "procurement", kind: "minimum-approvers", value: "2" },
      ],
    };
    const results = validateConfiguration(bad);
    assert.ok(results.some((r) => r.code === "contradictory-requirements" && r.severity === "warning"));
    assert.equal(canActivate(results, false), false);
    assert.equal(canActivate(results, true), true);
  });
  test("unreachable state is blocking", () => {
    const bad: ConfigurationSnapshot = { ...base, workflowStates: ["open", "decided", "archived"] };
    assert.ok(validateConfiguration(bad).some((r) => r.code === "unreachable-state"));
  });
  test("diff reports added and removed entries per section", () => {
    const diff = diffConfigurations(base, { ...base, departments: ["Operations", "Legal"] });
    assert.deepEqual(diff.find((d) => d.section === "departments")?.added, ["Legal"]);
  });
});
