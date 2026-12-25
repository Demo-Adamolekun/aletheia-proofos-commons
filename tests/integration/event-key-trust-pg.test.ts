// N1 regression (2026-12-24): chain authentication must succeed for events
// signed by a key that only the gate's verification TRUST set knows — the
// persisted event-key history — even when the live signer no longer holds
// it. This is the exact failure the live demo hit after its key-service
// token was replaced: the gate authenticates the whole system chain, the
// previous key's public metadata existed nowhere the gate reads, and every
// gate evaluation failed with MATTER_EVENT_BAD_SIGNATURE.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database (same gate as postgres-http-gate.test.ts); otherwise each test
// passes with a recorded skip.

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  KeyStore,
  eventKeyHistoryPath,
  eventKeysForPublication,
  mergeKeyMetadataForTrust,
  persistEventKeyHistory,
  readEventKeyHistory,
  unionKeyMetadata,
  type KeyMetadata,
} from "../../src/server/crypto/keystore.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { SYSTEM_SCOPE } from "../../src/server/events.js";
import { appendEventPg, requireAuthenticatedChainPg, requireAuthenticatedChainsPg } from "../../src/server/proofspine/events-pg.js";
import { executeProtectedActionPg, previewGatePg, type PgGateDeps } from "../../src/server/proofspine/execution-pg.js";
import { runPreflightPg } from "../../src/server/proofspine/preflight-pg.js";
import { seedPgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

test("chain authentication trusts a historical key carried only by the trust union", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-event-trust-"));
  const pg = new PostgresDatabase({ connectionString: url, max: 4 });
  await pg.connect();
  try {
    await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), "2026-01-01T00:00:00.000Z");
    // The "previous" key: signed the chains, then its signer was replaced.
    const oldKeys = KeyStore.initialize(join(dir, "old"), null, "2026-01-01T00:00:00.000Z").store;
    // The "current" key: all the replaced signer knows.
    const liveKeys = KeyStore.initialize(join(dir, "live"), null, "2026-01-01T00:00:00.000Z").store;
    const matterScope = "matter:mat_trust_fixture";
    await pg.transaction(async (client) => {
      await appendEventPg(client, oldKeys, {
        scope: SYSTEM_SCOPE, type: "system.seeded",
        actor: { kind: "system", userId: null },
        payload: { fixture: true }, occurredAt: "2026-01-02T00:00:00.000Z",
      });
      await appendEventPg(client, oldKeys, {
        scope: matterScope, type: "matter.created",
        actor: { kind: "system", userId: null },
        payload: { fixture: true }, occurredAt: "2026-01-02T00:01:00.000Z",
      });
    });
    const liveOnly: { list(): KeyMetadata[] } = { list: () => liveKeys.list() };
    const trustUnion: { list(): KeyMetadata[] } = { list: () => unionKeyMetadata(liveKeys.list(), oldKeys.list()) };
    await pg.transaction(async (client) => {
      // Live keys alone: the historical attestations are unverifiable —
      // the N1 failure, reproduced.
      await assert.rejects(
        () => requireAuthenticatedChainPg(client, liveOnly, SYSTEM_SCOPE),
        (err: unknown) => (err as { code?: string }).code === "SYSTEM_EVENT_BAD_SIGNATURE",
      );
      // The trust union (live + persisted history): both chains
      // authenticate, through the gate's own entry point.
      await requireAuthenticatedChainPg(client, trustUnion, SYSTEM_SCOPE);
      await requireAuthenticatedChainsPg(client, trustUnion, matterScope);
    });
  } finally {
    await pg.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Defect 2 follow-up (2026-12-24), Cause 1: EVERY gate path must
// authenticate chains against the same trust set. Before this fix,
// previewGatePg, runPreflightPg and currentSnapshotHashPg judged chains
// against the live signer alone, so a matter whose chain was signed by a
// retired key previewed (and preflighted, hence released) as
// 503 MATTER_EVENT_BAD_SIGNATURE while execution — which already used
// the trust set — accepted the same chain. This test seeds a complete
// gate scenario with a key that is then retired out of the live signer,
// and asserts preview / preflight / execute parity.
test("preview, preflight and execute authenticate a retired-key chain identically", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-gate-parity-"));
  const pg = new PostgresDatabase({ connectionString: url, max: 6 });
  await pg.connect();
  try {
    await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), "2026-01-01T00:00:00.000Z");
    const oldKeys = KeyStore.initialize(join(dir, "old"), null, "2026-01-01T00:00:00.000Z").store;
    const liveKeys = KeyStore.initialize(join(dir, "live"), null, "2026-01-01T00:00:00.000Z").store;
    const releaseKeys = KeyStore.initialize(join(dir, "release"), null, "2026-01-01T00:00:00.000Z").store;
    const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
    assert.ok(kek);
    // The whole scenario (system + matter chains) is signed by the old key.
    const fx = await seedPgGateFixture({ pg, eventKeys: oldKeys, contentKek: kek });
    // The old key is now retired and known only to history; the live
    // signer holds an unrelated key.
    const retiredOld: KeyMetadata[] = oldKeys.list().map((k) => ({ ...k, status: "retired" as const }));
    const eventTrust: { list(): KeyMetadata[] } = { list: () => mergeKeyMetadataForTrust(liveKeys.list(), retiredOld) };
    const releaseSigner = new FileKeyStoreAsyncSigner(releaseKeys);
    const liveOnlyDeps: PgGateDeps = { pg, keys: { releaseSigner, eventKeys: liveKeys }, contentKek: kek };
    const trustDeps: PgGateDeps = { pg, keys: { releaseSigner, eventKeys: liveKeys, eventTrust }, contentKek: kek };

    // Discrimination: without the trust set, preview hits the exact
    // production failure (this is what the live demo returned as 503).
    await assert.rejects(
      () => previewGatePg(liveOnlyDeps, fx.actionId, fx.caseworkerId),
      (err: unknown) => (err as { code?: string }).code === "MATTER_EVENT_BAD_SIGNATURE",
    );
    // With the trust set, preview returns a named-checks evaluation…
    const preview = await previewGatePg(trustDeps, fx.actionId, fx.caseworkerId);
    assert.equal(preview.decision, "PERMIT");
    assert.equal(preview.notAnAuthorization, true);
    assert.ok(preview.checks.length > 0, "preview returns named checks, not an error");
    // …preflight (the release path) authenticates the same chain…
    const preflight = await runPreflightPg(trustDeps, { actionId: fx.actionId, requesterId: fx.caseworkerId, releaseProfileRef: null });
    assert.equal(preflight.predictedDecision, "PERMIT");
    // …and execution agrees with preview on the same chain: parity.
    const res = await executeProtectedActionPg(trustDeps, {
      actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
      requestId: "req-defect2-parity", idempotencyKey: `defect2-parity-${fx.actionId.slice(4, 12)}`,
    });
    assert.equal(res.decision, preview.decision);
    assert.ok(res.executionId);
  } finally {
    await pg.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Defect 2 follow-up (2026-12-24), Cause 2: the republish regression.
// A key's recorded validity window must survive a later service start
// restamping validFrom: history records K with validFrom T0; K signs at
// T1; a republish then reports K with validFrom T2 > T1. Chain
// authentication must still pass, the history file must still record
// T0, and the published trusted set must still carry T0.
test("republish regression: a restamped validFrom cannot invalidate same-day signatures", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-window-regression-"));
  const pg = new PostgresDatabase({ connectionString: url, max: 4 });
  await pg.connect();
  try {
    await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), "2026-01-01T00:00:00.000Z");
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    const t0 = iso(now - 3600_000); // recorded window opens an hour ago
    const t1 = iso(now); // signatures are made now
    const t2 = iso(now + 3600_000); // a republish restamps validFrom an hour into the future
    const liveKeys = KeyStore.initialize(join(dir, "live"), null, t0).store;
    const historyPath = eventKeyHistoryPath(join(dir, "keydir"));
    // First attach records the true window.
    persistEventKeyHistory(historyPath, liveKeys.list(), "Test Institution", t0);
    assert.equal(readEventKeyHistory(historyPath)[0]?.validFrom, t0);
    // K signs at T1 under the recorded window.
    const matterScope = "matter:mat_window_fixture";
    await pg.transaction(async (client) => {
      await appendEventPg(client, liveKeys, {
        scope: SYSTEM_SCOPE, type: "system.seeded",
        actor: { kind: "system", userId: null },
        payload: { fixture: true }, occurredAt: t1,
      });
      await appendEventPg(client, liveKeys, {
        scope: matterScope, type: "matter.created",
        actor: { kind: "system", userId: null },
        payload: { fixture: true }, occurredAt: t1,
      });
    });
    // The republish: the live list now reports K with validFrom T2.
    const restamped: KeyMetadata[] = liveKeys.list().map((k) => ({ ...k, validFrom: t2 }));
    // Discrimination: judged against the restamped entry alone, the
    // T1 signatures are outside the window — the production failure.
    await pg.transaction(async (client) => {
      await assert.rejects(
        () => requireAuthenticatedChainPg(client, { list: () => restamped }, SYSTEM_SCOPE),
        (err: unknown) => (err as { code?: string }).code === "SYSTEM_EVENT_BAD_SIGNATURE",
      );
    });
    // The republish attach persists the restamped report into history:
    // the recorded window must NOT move.
    persistEventKeyHistory(historyPath, restamped, "Test Institution", t2);
    assert.equal(readEventKeyHistory(historyPath)[0]?.validFrom, t0, "history still records T0 after the restamp attach");
    // Gate attach builds the trust set with the trust merge: recorded
    // window wins, and both chains authenticate.
    const trust: { list(): KeyMetadata[] } = {
      list: () => mergeKeyMetadataForTrust(restamped, readEventKeyHistory(historyPath)),
    };
    assert.equal(trust.list()[0]?.validFrom, t0);
    await pg.transaction(async (client) => {
      await requireAuthenticatedChainPg(client, trust, SYSTEM_SCOPE);
      await requireAuthenticatedChainsPg(client, trust, matterScope);
    });
    // The published trusted set carries the recorded window too.
    const published = eventKeysForPublication({
      store: { eventKeys: { list: () => readEventKeyHistory(historyPath) } },
      pgGate: { keys: { eventKeys: { list: () => restamped }, eventTrust: trust } },
    });
    assert.equal(published?.list().find((k) => k.keyId === liveKeys.list()[0]?.keyId)?.validFrom, t0);
  } finally {
    await pg.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
