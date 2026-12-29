// SPDX-License-Identifier: MPL-2.0
//
// Decision Receipt DR-1 — unit tests for issuance, verification,
// tamper detection, fail-closed issuance, and append-only,
// idempotent storage. Store tests use an in-memory SQLite
// database with migration 037 applied; if the tree's test
// harness provides a shared in-memory-db helper, use it instead
// (reconcile at landing, per LANDING.md step 2).

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";

import {
  canonicalJson,
  decisionReceiptRecordHash,
  issueDecisionReceipt,
  verifyDecisionReceipt,
  type DecisionReceipt,
} from "../../src/server/domain/decision-receipt.js";
import { DecisionReceiptStore } from "../../src/server/domain/decision-receipt-store.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

function issue(overrides: Partial<Parameters<typeof issueDecisionReceipt>[0]> = {}): DecisionReceipt {
  return issueDecisionReceipt(
    {
      receiptId: "11111111-1111-4111-8111-111111111111",
      tenantId: "tenant-1",
      matterId: "matter-1",
      matterReference: "M-2026-000001",
      decisionId: "decision-1",
      outcome: "approved",
      issuedAt: "2026-12-27T00:00:00.000Z",
      bindings: {
        evaluationHash: HASH_A,
        decidedBy: { actorId: "user-1", role: "deciding-officer" },
        policyVersion: "constitution/7",
        chainHeadHash: HASH_B,
      },
      ...overrides,
    },
    { privateKey, keyId: "key-1" },
  );
}

describe("decision receipt issuance and verification", () => {
  it("issues a receipt whose signature verifies against the public key", () => {
    const receipt = issue();
    assert.equal(receipt.format, "aletheia.decision-receipt/v1");
    const { format: _f, recordHash: _h, signature: _s, signingKeyId: _k, ...payload } = receipt;
    assert.equal(receipt.recordHash, decisionReceiptRecordHash(payload));
    const result = verifyDecisionReceipt(receipt, publicKey);
    assert.equal(result.valid, true, JSON.stringify(result.checks));
  });

  it("detects a tampered outcome", () => {
    const receipt = issue();
    const tampered = { ...receipt, outcome: "denied" };
    assert.equal(verifyDecisionReceipt(tampered, publicKey).valid, false);
  });

  it("detects a tampered binding", () => {
    const receipt = issue();
    const tampered = { ...receipt, chainHeadHash: HASH_A };
    assert.equal(verifyDecisionReceipt(tampered, publicKey).valid, false);
  });

  it("rejects a signature made by a different key", () => {
    const receipt = issue();
    assert.equal(verifyDecisionReceipt(receipt, other.publicKey).valid, false);
  });

  it("is deterministic under canonical key ordering", () => {
    assert.equal(canonicalJson({ b: 1, a: { d: 4, c: 3 } }), canonicalJson({ a: { c: 3, d: 4 }, b: 1 }));
  });

  it("fails closed when a binding is missing", () => {
    assert.throws(
      () =>
        issue({
          bindings: {
            evaluationHash: "",
            decidedBy: { actorId: "user-1", role: "deciding-officer" },
            policyVersion: "constitution/7",
            chainHeadHash: HASH_B,
          },
        }),
      /missing binding evaluationHash/,
    );
  });

  it("fails closed when a binding hash is malformed", () => {
    assert.throws(
      () =>
        issue({
          bindings: {
            evaluationHash: "not-a-hash",
            decidedBy: { actorId: "user-1", role: "deciding-officer" },
            policyVersion: "constitution/7",
            chainHeadHash: HASH_B,
          },
        }),
      /not a SHA-256 hex digest/,
    );
  });

  it("carries no score fields", () => {
    const receipt = issue();
    for (const key of Object.keys(receipt)) {
      assert.ok(!/score|index|rating/i.test(key), `unexpected score-like field ${key}`);
    }
  });
});

describe("decision receipt store (migration 040, in-memory SQLite)", () => {
  function store() {
    const db = new Database(":memory:");
    migrate(db, join(ROOT, "migrations"), "2026-12-27T00:00:00.000Z");
    return { db, receipts: new DecisionReceiptStore(new SqliteStore(db)) };
  }

  it("issues, reads back, and is idempotent per decision", async () => {
    const { receipts } = store();
    const first = await receipts.issue(issue());
    assert.equal(first.receiptId, "11111111-1111-4111-8111-111111111111");
    const again = await receipts.issue(issue({ receiptId: "22222222-2222-4222-8222-222222222222" }));
    assert.equal(again.receiptId, first.receiptId, "re-issuance returns the existing receipt, never a duplicate");
    assert.equal((await receipts.forMatter("tenant-1", "matter-1")).length, 1);
    assert.equal((await receipts.byId("tenant-1", first.receiptId))?.decisionId, "decision-1");
    assert.equal(await receipts.byId("other-tenant", first.receiptId), undefined, "reads are tenant-scoped");
  });

  it("refuses UPDATE and DELETE at the database (append-only)", async () => {
    const { db, receipts } = store();
    await receipts.issue(issue());
    assert.throws(
      () => db.run("UPDATE decision_receipts SET record_json = '{}' WHERE id = ?", "11111111-1111-4111-8111-111111111111"),
      /append-only/,
    );
    assert.throws(() => db.run("DELETE FROM decision_receipts WHERE id = ?", "11111111-1111-4111-8111-111111111111"), /append-only/);
  });

  it("fails a read whose stored hash does not recompute", async () => {
    const { db, receipts } = store();
    const receipt = await receipts.issue(issue());
    db.raw.exec("DROP TRIGGER decision_receipts_no_update");
    db.run("UPDATE decision_receipts SET record_hash = ? WHERE id = ?", "0".repeat(64), receipt.receiptId);
    await assert.rejects(() => receipts.byId("tenant-1", receipt.receiptId), /does not recompute/);
  });
});
