// Computation receipts on the science client (docs/COMPUTATION_RECEIPTS.md).
//
// The client believes a measurement or optimization result only when it
// carries a receipt whose envelope hash recomputes and whose algorithm
// binding matches the endpoint. These tests pin: a real service receipt
// passes (the pinned fixture is an actual advisor-science response, also
// verified by the service's own suite), and every tampering or omission
// surfaces as an invalid_response result — a result is never believed
// in part.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { AdvisorScienceClient, type ScienceObservation } from "../../src/server/advisor/science-client.js";
import { packageRoot } from "../../src/server/app.js";
import { effectReceiptFixture, optimizeReceiptFixture } from "../helpers/science-receipts.js";

const OBSERVATIONS: ScienceObservation[] = [
  { group: "comparison", outcome: 1, covariates: {} },
  { group: "comparison", outcome: 2, covariates: {} },
  { group: "intervention", outcome: 4, covariates: {} },
  { group: "intervention", outcome: 5, covariates: {} },
];

function clientReturning(payload: unknown): AdvisorScienceClient {
  return new AdvisorScienceClient({
    baseUrl: "http://science.invalid",
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) }),
  });
}

const effectPayload = {
  interventionCount: 3, comparisonCount: 3,
  interventionMean: 5, comparisonMean: 2,
  interventionStd: 1, comparisonStd: 1,
  meanDifference: 3, welchT: 3.674, welchPValue: 0.021,
  hedgesG: 2.449, bootstrapCi95: [1.0, 5.0], bootstrapResamples: 2000, seed: 20261226,
  adjustedEffect: { coefficient: 3, stdError: 0.816, tValue: 3.674, pValue: 0.021, ci95: [0.7, 5.3], covariates: [], rSquared: 0.77 },
  receipt: effectReceiptFixture,
};

test("a measurement result with a verifying receipt is returned with the receipt", async () => {
  const result = await clientReturning(effectPayload).interventionEffect({ observations: OBSERVATIONS });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.receipt.algorithmId, "aletheia.measurement.intervention-effect");
  assert.equal(result.value.receipt.receiptHash, effectReceiptFixture.receiptHash);
  assert.equal(result.value.receipt.randomSeed, 20261226);
});

test("the pinned real-service receipt verifies through the client", async () => {
  const fixture = JSON.parse(readFileSync(join(packageRoot(), "tests", "fixtures", "science-receipt-intervention-effect.json"), "utf8")) as Record<string, unknown>;
  const result = await clientReturning(fixture).interventionEffect({ observations: OBSERVATIONS });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const receipt = fixture["receipt"] as Record<string, unknown>;
  assert.equal(result.value.receipt.receiptHash, receipt["receiptHash"]);
  assert.equal(result.value.receipt.algorithmId, "aletheia.measurement.intervention-effect");
});

test("a missing receipt makes the whole response invalid", async () => {
  const { receipt: _receipt, ...withoutReceipt } = effectPayload;
  const result = await clientReturning(withoutReceipt).interventionEffect({ observations: OBSERVATIONS });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "invalid_response");
});

test("a tampered receipt hash makes the whole response invalid", async () => {
  const forged = { ...effectPayload, receipt: { ...effectReceiptFixture, receiptHash: "0".repeat(64) } };
  const result = await clientReturning(forged).interventionEffect({ observations: OBSERVATIONS });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "invalid_response");
});

test("a tampered envelope field makes the whole response invalid", async () => {
  const forged = { ...effectPayload, receipt: { ...effectReceiptFixture, algorithmVersion: "9.9.9" } };
  const result = await clientReturning(forged).interventionEffect({ observations: OBSERVATIONS });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "invalid_response");
});

test("a receipt for the other computation does not validate this one", async () => {
  const crossed = { ...effectPayload, receipt: optimizeReceiptFixture };
  const result = await clientReturning(crossed).interventionEffect({ observations: OBSERVATIONS });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "invalid_response");
});

test("an optimization result with a verifying receipt is returned with the receipt", async () => {
  const optimizePayload = {
    status: "optimal", selectedIds: ["x"], objectiveValue: 5,
    totalBenefit: 5, totalAdjustedBenefit: 5, totalCost: 1, totalRisk: 1,
    budget: 5, riskCap: 5, uncertaintyPenalty: 1,
    candidates: [{ id: "x", adjustedBenefit: 5, selected: true, excluded: false }],
    receipt: optimizeReceiptFixture,
  };
  const result = await clientReturning(optimizePayload).resolutionOptimize({
    candidates: [{ id: "x", benefit: 5, cost: 1, risk: 1, uncertainty: 0 }],
    budget: 5,
    riskCap: 5,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.receipt.algorithmId, "aletheia.resolution.optimize");
  assert.equal(result.value.receipt.randomSeed, null);
});
