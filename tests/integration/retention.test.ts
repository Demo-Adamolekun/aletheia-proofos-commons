// Retention and legal-hold integration tests (v19 WS5, V18-OPS-006).
// One active hold per matter, second hold is a 409, release records
// released_at instead of deleting, and purge eligibility stays false while
// a hold is active (and while the matter is open). There is no
// matter-deletion path in this product; these tests assert the decision
// inputs a future purge implementation must consult.
//
// Async-only (v21 full cutover): the HTTP routes run on the Async
// retention variants, and the direct domain check uses
// assertNotUnderHoldAsync on the store. The Postgres purge test at the
// bottom runs only when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database; it re-proves the retention drill's purge semantics in the
// suite (hold -> 409, app role -> 42501, migrator purge destroys content
// + envelope rows while keeping signed hashes and valid chains).

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";
import { assertNotUnderHoldAsync, matterContentHashesAsync, placeLegalHoldAsync, purgeMatterContentAsync, releaseLegalHoldAsync, retentionStatusAsync, setRetentionPolicyAsync } from "../../src/server/domain/retention.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore } from "../../src/server/db/store.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { seedPgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";
import { getContentAsync, getEncryptedContentAsync, putContentAsync, putEncryptedContentAsync } from "../../src/server/domain/contents.js";
import { listEventsPg, requireAuthenticatedChainsPg } from "../../src/server/proofspine/events-pg.js";
import { SYSTEM_SCOPE, verifyChain } from "../../src/server/events.js";
import { ManualClock } from "../../src/server/util.js";
import type { AppContext } from "../../src/server/context.js";

async function makeMatter(env: TestEnv): Promise<string> {
  const cw = await env.as("caseworker");
  const res = await cw.post("/api/matters", { title: "SYNTHETIC retention test", category: "housing", clientName: "Jordan Example", description: "synthetic", isSynthetic: true });
  assert.equal(res.status, 201, res.text);
  return res.body.matter.id as string;
}

describe("retention and legal holds", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestEnv();
  });
  after(async () => env.close());

  test("default policy is 7 years; admin can change it; invalid values rejected", async () => {
    const admin = await env.as("admin");
    const before = await admin.get("/api/admin/retention");
    assert.equal(before.status, 200);
    assert.equal(before.body.policy.retainYears, 7);
    assert.deepEqual(before.body.holds, []);

    const set = await admin.post("/api/admin/retention/policy", { retainYears: 10, note: "court order 2026-11" });
    assert.equal(set.status, 200);
    assert.equal(set.body.policy.retainYears, 10);
    assert.equal(set.body.policy.note, "court order 2026-11");

    const bad = await admin.post("/api/admin/retention/policy", { retainYears: 101 });
    assert.equal(bad.status, 400);

    const cw = await env.as("caseworker");
    const forbidden = await cw.post("/api/admin/retention/policy", { retainYears: 5 });
    assert.equal(forbidden.status, 403);
  });

  test("place a hold, second hold conflicts, release, then a new hold works", async () => {
    const admin = await env.as("admin");
    const matterId = await makeMatter(env);

    const placed = await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "Litigation hold — pending discovery" });
    assert.equal(placed.status, 201, placed.text);
    assert.equal(placed.body.hold.matterId, matterId);
    assert.equal(placed.body.hold.releasedAt, null);

    const second = await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "Another reason" });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, "LEGAL_HOLD_ACTIVE");

    const status = await admin.get(`/api/matters/${matterId}/retention`);
    assert.equal(status.status, 200);
    assert.equal(status.body.underHold, true);
    assert.equal(status.body.purgeEligible, false);

    // The hold blocks any purge/delete attempt at the domain layer.
    await assert.rejects(() => assertNotUnderHoldAsync(env.app.context.store, matterId), (e: unknown) => e instanceof Error && (e as { code?: string }).code === "LEGAL_HOLD_ACTIVE");

    const released = await admin.post(`/api/admin/matters/${matterId}/legal-hold/release`, {});
    assert.equal(released.status, 200);
    assert.ok(released.body.hold.releasedAt);
    assert.equal(released.body.hold.releasedBy, env.users.admin.id);

    // Release is recorded, not deleted: the history still lists the hold.
    const after = await admin.get("/api/admin/retention");
    const holds = after.body.holds.filter((h: { matterId: string }) => h.matterId === matterId);
    assert.equal(holds.length, 1);
    assert.ok(holds[0].releasedAt);

    // After release a fresh hold can be placed, and it blocks again.
    const again = await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "Re-held" });
    assert.equal(again.status, 201);
    await assert.rejects(() => assertNotUnderHoldAsync(env.app.context.store, matterId), (e: unknown) => e instanceof Error && (e as { code?: string }).code === "LEGAL_HOLD_ACTIVE");
  });

  test("releasing a hold that does not exist is a 404; hold needs a reason", async () => {
    const admin = await env.as("admin");
    const matterId = await makeMatter(env);
    const rel = await admin.post(`/api/admin/matters/${matterId}/legal-hold/release`, {});
    assert.equal(rel.status, 404);
    const noReason = await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "   " });
    assert.equal(noReason.status, 400);
  });

  test("open matter is never purge-eligible even without a hold", async () => {
    const admin = await env.as("admin");
    const matterId = await makeMatter(env);
    const status = await admin.get(`/api/matters/${matterId}/retention`);
    assert.equal(status.body.status, "open");
    assert.equal(status.body.purgeEligible, false);
    assert.equal(status.body.retainUntil, null);
  });
});

// ---------------------------------------------------------------------------
// Postgres crypto-shredding purge (migrator role), in the suite.
// ---------------------------------------------------------------------------

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const PG_APP_URL = process.env["ALETHEIA_TEST_POSTGRES_APP_URL"] ?? "";
const MIGRATIONS = join(process.cwd(), "migrations", "pg");

describe("retention purge on Postgres", () => {
  test("hold refuses 409, app role refuses 42501, migrator purge destroys content and keeps hashes", async (t) => {
    if (!PG_URL) {
      t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
      return;
    }
    const pg = new PostgresDatabase({ connectionString: PG_URL, max: 2 });
    await pg.connect();
    await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await pg.close();
    const keysDir = mkdtempSync(join(tmpdir(), "aletheia-retention-purge-keys-"));
    const { store: eventKeys } = KeyStore.initialize(keysDir, null, new Date().toISOString());
    const pgKek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
    assert.ok(pgKek);
    const store = new PostgresStore(PG_URL);
    await store.connect();
    store.bindMatterEventSigner(eventKeys);
    try {
      const mig = new PostgresDatabase({ connectionString: PG_URL, max: 2 });
      await mig.connect();
      await migratePostgres(mig, MIGRATIONS, new Date().toISOString());
      await mig.close();

      // roles.sql is NOT applied by migratePostgres (numbered migrations
      // only), and the DROP SCHEMA above destroyed the bootstrap grants it
      // installs. Without them the app role cannot even see the schema
      // ("permission denied for schema public"), so the 42501 check below
      // would fail with the wrong error. Re-apply the grant half of
      // roles.sql as the migrator (table owner), then re-assert the 008
      // revokes on append-only tables — the same privileges the retention
      // drill gets from applying roles.sql as superuser before migrating.
      for (const sql of [
        "GRANT USAGE ON SCHEMA public TO aletheia_app",
        "GRANT USAGE ON SCHEMA public TO aletheia_auditor",
        "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aletheia_app",
        "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO aletheia_app",
        "GRANT SELECT ON ALL TABLES IN SCHEMA public TO aletheia_auditor",
        "REVOKE ALL ON TABLE schema_migrations FROM aletheia_app",
        "GRANT SELECT ON TABLE schema_migrations TO aletheia_app",
        "REVOKE UPDATE, DELETE ON TABLE events, event_attestations, contents, recommendations, action_revisions, policy_versions, policy_activations, approvals, approval_revocations, consents, consent_revocations, redaction_reviews, gate_evaluations, export_receipts, replay_verifications, ledger_records, manifests FROM aletheia_app",
      ]) {
        await store.adapter.query(sql);
      }

      const fixture = await seedPgGateFixture({ pg: store.adapter, eventKeys, contentKek: pgKek });
      const nowIso = new Date().toISOString();
      const plainBody = "Synthetic purge-test body for the retention suite. No real client data.";
      const plainHash = await putContentAsync(store, plainBody, nowIso);
      await putEncryptedContentAsync(store, plainBody, pgKek, nowIso);
      const action2 = `act_${randomBytes(12).toString("hex")}`;
      await store.adapter.query(
        "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES ($1,$2,'send_client_notice','Purge test action','submitted',1,$3,$4,$5,$6,$6)",
        [action2, fixture.matterId, plainHash, JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), fixture.caseworkerId, nowIso],
      );
      const hashes = await matterContentHashesAsync(store, fixture.matterId);
      assert.ok(hashes.includes(plainHash), "the test content hash must be among the matter hashes");

      // Minimal AppContext for the hold/policy/status Async variants: they
      // only use app.store, app.clock and app.store.eventKeys.
      const app = { store, clock: new ManualClock(new Date().toISOString()) } as unknown as AppContext;
      const actor = { kind: "user" as const, userId: fixture.caseworkerId };

      // Hold first: the hold check runs before eligibility, so the purge
      // is refused 409 even though the matter is still open.
      await placeLegalHoldAsync(app, fixture.matterId, "Suite purge-test hold", actor);
      await assert.rejects(() => purgeMatterContentAsync(store, fixture.matterId, actor), (e: unknown) => (e as { code?: string }).code === "LEGAL_HOLD_ACTIVE");
      await releaseLegalHoldAsync(app, fixture.matterId, actor);
      // Hold released but the matter is still open: not eligible.
      await assert.rejects(() => purgeMatterContentAsync(store, fixture.matterId, actor), (e: unknown) => (e as { code?: string }).code === "PURGE_NOT_ELIGIBLE");

      // Close the matter the way the product does: a ledger record must
      // exist before matters_closed_check allows status -> 'closed'.
      // (No finalize endpoint exists for the raw store; the fixture chain
      // head stands in for the sealed head, and this is test scaffolding,
      // not a product path.)
      const head = await store.get<{ event_hash: string }>("SELECT event_hash FROM events WHERE scope = ? ORDER BY seq DESC LIMIT 1", `matter:${fixture.matterId}`);
      await store.adapter.query("INSERT INTO ledger_records (id, matter_id, envelope_json, envelope_hash, created_at) VALUES ($1,$2,'{}',$3,$4)",
        [`lgr_${randomBytes(12).toString("hex")}`, fixture.matterId, head?.event_hash ?? "", nowIso]);
      await store.adapter.query("UPDATE matters SET status = 'closed', updated_at = '2020-01-01T00:00:00.000Z' WHERE id = $1", [fixture.matterId]);
      await setRetentionPolicyAsync(app, 0, "purge test", actor);
      const status = await retentionStatusAsync(app, fixture.matterId);
      assert.equal(status.purgeEligible, true, "closed + retainYears 0 + no hold must be purge-eligible");

      // App-role purge must fail at the privilege check (42501) and change
      // nothing (only when the app URL is provided; the drill proves it
      // unconditionally with both roles).
      if (PG_APP_URL) {
        const appStore = new PostgresStore(PG_APP_URL);
        await appStore.connect();
        try {
          await assert.rejects(() => purgeMatterContentAsync(appStore, fixture.matterId, actor), (e: unknown) => (e as { code?: string }).code === "42501");
        } finally {
          await appStore.close();
        }
        assert.notEqual(await getContentAsync(store, plainHash), null, "content must survive the refused app-role purge");
      }

      const purged = await purgeMatterContentAsync(store, fixture.matterId, actor, new Date().toISOString());
      assert.ok(purged.purgedHashes.includes(plainHash));
      assert.ok(purged.contentRowsDeleted >= 1, "at least the test content row must be deleted");
      assert.ok(purged.envelopeRowsDeleted >= 1, "at least the test envelope row must be deleted");
      assert.equal(await getContentAsync(store, plainHash), null, "plaintext must be gone");
      assert.equal(await getEncryptedContentAsync(store, plainHash, pgKek), null, "envelope (wrapped DEK) must be gone");
      // The signed hash is kept: the action still references it.
      assert.equal((await store.get<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE id = ?", action2))?.payload_hash, plainHash);
      const triggers = await store.all<{ trigger_name: string }>(
        "SELECT DISTINCT trigger_name FROM information_schema.triggers WHERE trigger_name IN ('contents_no_change', 'content_envelopes_no_change')",
      );
      assert.equal(triggers.length, 2, "both append-only triggers must be restored");
      assert.ok(await store.get("SELECT 1 FROM events WHERE scope = 'system' AND event_type = 'matter.content_purged'"), "purge event must be recorded");
      // Both hash chains still verify after the purge.
      await store.adapter.transaction(async (client) => {
        await requireAuthenticatedChainsPg(client, eventKeys, `matter:${fixture.matterId}`);
        const mEv = await listEventsPg(client, `matter:${fixture.matterId}`);
        const sEv = await listEventsPg(client, SYSTEM_SCOPE);
        assert.equal(verifyChain(mEv).valid, true);
        assert.equal(verifyChain(sEv).valid, true);
      });
    } finally {
      await store.close();
    }
  });
});
