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
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KeyStore, unionKeyMetadata, type KeyMetadata } from "../../src/server/crypto/keystore.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { SYSTEM_SCOPE } from "../../src/server/events.js";
import { appendEventPg, requireAuthenticatedChainPg, requireAuthenticatedChainsPg } from "../../src/server/proofspine/events-pg.js";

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
