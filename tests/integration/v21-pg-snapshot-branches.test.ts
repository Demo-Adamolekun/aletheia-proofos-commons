// PostgreSQL snapshot / event-chain branches (v21 testing slice, V18-TEST-001).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database.
// Otherwise each test passes with a recorded skip.
//
// What this proves against real PostgreSQL 16 (direct PG fixture, no HTTP):
//   * getContentPg: envelope without a KEK fails closed; plaintext legacy
//     rows are accepted (intact / tampered) and a missing hash returns null;
//   * buildSnapshotPg: a missing policy activation and a missing policy
//     version both fail closed (POLICY_UNAVAILABLE); a policy definition
//     that cannot be hashed (non-finite number) yields integrityVerified
//     false instead of throwing; an unknown requester snapshots as
//     inactive with no roles; a consent whose record hash no longer
//     verifies snapshots with an empty scope, no recipient, grantedAt =
//     evaluatedAt and expiresAt null;
//   * requireAuthenticatedChainPg: a missing attestation, an unparseable
//     attestation, an attestation that does not match its event, and an
//     attestation with a bad signature are each rejected with their exact
//     code (matter and system scopes). The CHAIN_TOO_LARGE branch is NOT
//     covered: listEventsPg and the COUNT read the same table in the same
//     transaction, so they cannot diverge through the public API.

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { newId } from "../../src/server/util.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { loadContentKek, encryptContent } from "../../src/server/crypto/envelope.js";
import { sha256Hex, sealRecord } from "../../src/server/crypto/hash.js";
import { buildSnapshotPg, getContentPg } from "../../src/server/proofspine/snapshot-pg.js";
import { requireAuthenticatedChainPg } from "../../src/server/proofspine/events-pg.js";
import { computeEventHash, attestationSchemaForScope, SYSTEM_SCOPE, type Actor } from "../../src/server/events.js";
import { signPayload } from "../../src/server/crypto/signing.js";
import { canonicalize } from "../../core/canonical.js";
import { seedPgGateFixture, type PgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

interface Ctx {
  pg: PostgresDatabase;
  keystore: KeyStore;
  eventKeys: KeyStore;
  kek: NonNullable<ReturnType<typeof loadContentKek>>;
}

let ctxPromise: Promise<Ctx> | null = null;

async function setup(t: { skip: (msg: string) => void }): Promise<Ctx | null> {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!ctxPromise) {
    ctxPromise = (async () => {
      const pg = new PostgresDatabase({ connectionString: url, max: 12 });
      await pg.connect();
      await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      const migrations = await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
      assert.ok(migrations.applied.length + migrations.verified.length >= 5);
      const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-snapshot-"));
      const keystore = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
      const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, new Date().toISOString()).store;
      const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
      assert.ok(kek);
      return { pg, keystore, eventKeys, kek };
    })();
  }
  return ctxPromise;
}

async function snapshotFor(ctx: Ctx, fx: PgGateFixture, overrides: { requesterId?: string; evaluatedAt?: string } = {}) {
  const evaluatedAt = overrides.evaluatedAt ?? new Date().toISOString();
  return ctx.pg.transaction((client) =>
    buildSnapshotPg(
      client,
      { eventKeys: ctx.eventKeys, contentKek: ctx.kek, evaluatedAt },
      { actionId: fx.actionId, phase: "execute", requesterId: overrides.requesterId ?? fx.caseworkerId },
    ),
  );
}

test("pg snapshot: getContentPg envelope without a KEK fails closed", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  await assert.rejects(
    ctx.pg.transaction((client) => getContentPg(client, fx.contentHash, null)),
    (e: unknown) => (e as { code?: string }).code === "CONTENT_KEY_UNAVAILABLE",
  );
});

test("pg snapshot: getContentPg plaintext fallback (intact, tampered, missing)", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const body = "Synthetic plaintext legacy content, no redaction findings.";
  const hash = sha256Hex(body);
  const now = new Date().toISOString();
  await ctx.pg.run("INSERT INTO contents (sha256, body, created_at) VALUES ($1,$2,$3)", [hash, body, now]);
  const intact = await ctx.pg.transaction((client) => getContentPg(client, hash, ctx.kek));
  assert.deepEqual(intact, { body, intact: true });
  // A plaintext row whose body no longer matches its hash is reported, not trusted.
  const tamperedHash = sha256Hex("a different body");
  await ctx.pg.run("INSERT INTO contents (sha256, body, created_at) VALUES ($1,$2,$3)", [tamperedHash, body, now]);
  const tampered = await ctx.pg.transaction((client) => getContentPg(client, tamperedHash, ctx.kek));
  assert.deepEqual(tampered, { body, intact: false });
  const missing = await ctx.pg.transaction((client) => getContentPg(client, "f".repeat(64), ctx.kek));
  assert.equal(missing, null);
});

test("pg snapshot: missing policy activation and missing policy version fail closed", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  // Part A — no activation row at all. The fixture always activates a
  // policy, so rebuild the schema bare and insert only the rows a snapshot
  // needs (user, matter, content, action). Empty event chains authenticate
  // trivially, so the snapshot reaches the policy lookup and fails closed.
  await ctx.pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migratePostgres(ctx.pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
  const now = new Date().toISOString();
  const userId = newId("usr");
  await ctx.pg.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES ($1,$2,$3,'x','active',$4,$4)", [userId, `bare-${userId.slice(4, 12)}@test.invalid`, "Bare User", now]);
  const matterId = newId("mat");
  await ctx.pg.run("INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES ($1,$2,$3,'housing','Jordan Example','Synthetic test.','open',1,$4,$5,$5)", [matterId, `MAT-BARE-${matterId.slice(4, 10)}`, "Bare matter", userId, now]);
  const body = "Synthetic bare content. No client data.";
  const hash = sha256Hex(body);
  await ctx.pg.run("INSERT INTO contents (sha256, body, created_at) VALUES ($1,$2,$3)", [hash, body, now]);
  const actionId = newId("act");
  await ctx.pg.run(
    "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES ($1,$2,'send_client_notice','Bare action','submitted',1,$3,$4,$5,$6,$6)",
    [actionId, matterId, hash, JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), userId, now],
  );
  await assert.rejects(
    ctx.pg.transaction((client) =>
      buildSnapshotPg(client, { eventKeys: ctx.eventKeys, contentKek: ctx.kek, evaluatedAt: now }, { actionId, phase: "execute", requesterId: userId }),
    ),
    (e: unknown) => (e as { code?: string }).code === "POLICY_UNAVAILABLE",
  );

  // Part B — activation points at a version that was never stored. The FK
  // from policy_activations to policy_versions forbids a dangling
  // activation, and both tables are append-only, so drop the guard trigger
  // and the FK in this disposable database, then restore everything: the
  // version row, the activation, the FK and both triggers.
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const versionRow = await ctx.pg.get<Record<string, unknown>>("SELECT * FROM policy_versions WHERE policy_id = 'release-policy' AND version = 1");
  const activationRow = await ctx.pg.get<Record<string, unknown>>("SELECT * FROM policy_activations WHERE policy_id = 'release-policy' ORDER BY seq DESC LIMIT 1");
  assert.ok(versionRow && activationRow);
  try {
    await ctx.pg.exec("DROP TRIGGER policy_activations_no_change ON policy_activations");
    await ctx.pg.exec("DROP TRIGGER policy_versions_no_change ON policy_versions");
    await ctx.pg.exec("ALTER TABLE policy_activations DROP CONSTRAINT policy_activations_policy_id_version_fkey");
    await ctx.pg.run("DELETE FROM policy_activations WHERE policy_id = 'release-policy'");
    await ctx.pg.run("DELETE FROM policy_versions WHERE policy_id = 'release-policy' AND version = 1");
    await ctx.pg.run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ('release-policy', 1, NULL, $1)", [now]);
    await assert.rejects(snapshotFor(ctx, fx), (e: unknown) => (e as { code?: string }).code === "POLICY_UNAVAILABLE");
  } finally {
    await ctx.pg.run("DELETE FROM policy_activations WHERE policy_id = 'release-policy'");
    await ctx.pg.run(
      "INSERT INTO policy_versions (policy_id, version, definition_hash, record_json, record_hash, created_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [versionRow.policy_id, versionRow.version, versionRow.definition_hash, versionRow.record_json, versionRow.record_hash, versionRow.created_by, versionRow.created_at],
    );
    await ctx.pg.run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ($1,$2,$3,$4)", [
      activationRow.policy_id, activationRow.version, activationRow.activated_by, activationRow.activated_at,
    ]);
    await ctx.pg.exec("ALTER TABLE policy_activations ADD CONSTRAINT policy_activations_policy_id_version_fkey FOREIGN KEY (policy_id, version) REFERENCES policy_versions(policy_id, version)");
    await ctx.pg.exec("CREATE TRIGGER policy_activations_no_change BEFORE UPDATE OR DELETE ON policy_activations FOR EACH ROW EXECUTE FUNCTION forbid_change()");
    await ctx.pg.exec("CREATE TRIGGER policy_versions_no_change BEFORE UPDATE OR DELETE ON policy_versions FOR EACH ROW EXECUTE FUNCTION forbid_change()");
  }
});

test("pg snapshot: an unknown requester snapshots as inactive with no roles", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const { snapshot } = await snapshotFor(ctx, fx, { requesterId: "usr_does_not_exist" });
  assert.equal(snapshot.requester.active, false);
  assert.deepEqual(snapshot.requester.roles, []);
});

test("pg snapshot: a consent whose record hash no longer verifies snapshots empty", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const now = new Date().toISOString();
  const consentRecord = {
    schema: "aletheia.consent/v1",
    id: `cns_${fx.actionId.slice(4, 12)}`,
    matterId: fx.matterId,
    subjectName: "Jordan Example",
    scope: ["send_client_notice"],
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    method: "written",
    evidenceReference: "synthetic",
    grantedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2027-01-01T00:00:00.000Z",
    recordedBy: fx.caseworkerId,
    recordedAt: now,
  };
  const sealed = sealRecord(consentRecord);
  // Store the record under a WRONG hash (all zeroes): the record no longer
  // verifies, so the snapshot must not trust any of it. (consents is
  // append-only, so the broken hash is inserted, not updated into place.)
  await ctx.pg.run(
    "INSERT INTO consents (id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5)",
    [consentRecord.id, fx.matterId, sealed.json, "0".repeat(64), now],
  );
  const evaluatedAt = "2026-11-20T15:00:00.000Z";
  const { snapshot } = await snapshotFor(ctx, fx, { evaluatedAt });
  assert.equal(snapshot.consents.length, 1);
  const c = snapshot.consents[0];
  assert.ok(c);
  assert.equal(c.integrity.recordHashValid, false);
  assert.deepEqual(c.scope, []);
  assert.equal(c.recipient, null);
  assert.equal(c.grantedAt, evaluatedAt);
  assert.equal(c.expiresAt, null);
});

/** Insert one chain-valid event (hashes computed with computeEventHash) plus
 *  an attestation of the requested flavour. The event row is real; only the
 *  attestation is wrong. event_attestations is append-only, so a bad
 *  attestation is inserted, never updated into place. */
async function insertManualEvent(
  ctx: Ctx,
  scope: string,
  attestation: "none" | "garbage" | "mismatch" | "bad-sig",
): Promise<void> {
  const head = await ctx.pg.get<{ seq: number; event_hash: string }>(
    "SELECT seq, event_hash FROM events WHERE scope = $1 ORDER BY seq DESC LIMIT 1",
    [scope],
  );
  const seq = head ? Number(head.seq) + 1 : 1;
  const payload = { note: `synthetic event ${scope} seq ${seq}` };
  const payloadJson = canonicalize(payload);
  const eventId = newId("evt");
  const occurredAt = new Date().toISOString();
  const actor: Actor = { kind: "system", userId: null };
  const base = {
    scope, seq, eventId, type: "test.synthetic", occurredAt, actor,
    payloadHash: sha256Hex(payloadJson), subjectHash: null,
    prevHash: head ? head.event_hash : null,
  };
  const eventHash = computeEventHash(base);
  await ctx.pg.run(
    "INSERT INTO events (scope, seq, event_id, event_type, occurred_at, actor_json, payload_json, payload_hash, subject_hash, prev_hash, event_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
    [scope, seq, eventId, "test.synthetic", occurredAt, canonicalize(actor), payloadJson, base.payloadHash, null, base.prevHash, eventHash],
  );
  if (attestation === "none") return;
  const schema = attestationSchemaForScope(scope);
  let envelopeJson: string;
  if (attestation === "garbage") {
    envelopeJson = "not json";
  } else if (attestation === "mismatch") {
    // Signed correctly, but for seq 999: payload does not match the event.
    envelopeJson = canonicalize(signPayload(ctx.eventKeys, { schema, scope, seq: 999, eventId, eventHash }, occurredAt));
  } else {
    // Flip a character in the MIDDLE of the signature value: the last
    // base64url character may only carry padding bits, so flipping it can
    // decode to identical bytes (a flake: the corrupted signature then
    // still verifies). A middle character's bits are all significant.
    const good = JSON.parse(canonicalize(signPayload(ctx.eventKeys, { schema, scope, seq, eventId, eventHash }, occurredAt))) as { signature: { value: string } };
    const v = good.signature.value;
    good.signature.value = v.slice(0, 10) + (v[10] === "A" ? "B" : "A") + v.slice(11);
    envelopeJson = canonicalize(good);
  }
  await ctx.pg.run("INSERT INTO event_attestations (scope, seq, event_hash, envelope_json) VALUES ($1,$2,$3,$4)", [scope, seq, eventHash, envelopeJson]);
}

test("pg snapshot: an unhashable policy definition yields integrityVerified false, not a throw", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const row = await ctx.pg.get<{ definition_hash: string; record_json: string; record_hash: string; created_by: string | null; created_at: string }>(
    "SELECT definition_hash, record_json, record_hash, created_by, created_at FROM policy_versions WHERE policy_id = 'release-policy' AND version = 1",
  );
  assert.ok(row);
  // 1e999 parses to Infinity, which canonicalize() refuses: openRecord
  // reports valid false and recordHash() throws inside getActivePolicyPg,
  // so defOk is false and the snapshot carries integrityVerified false.
  // policy_versions is append-only, so publish the broken definition as a
  // NEW version 2 (with a later activation) instead of updating v1. v2
  // stays the active policy afterwards; no later test asserts policy v1.
  assert.match(row.record_json, /"requiredApprovals":1/);
  const tampered = row.record_json.replace('"requiredApprovals":1', '"requiredApprovals":1e999');
  const now = new Date().toISOString();
  await ctx.pg.run(
    "INSERT INTO policy_versions (policy_id, version, definition_hash, record_json, record_hash, created_by, created_at) VALUES ('release-policy', 2, $1, $2, $3, $4, $5)",
    [row.definition_hash, tampered, row.record_hash, row.created_by, now],
  );
  await ctx.pg.run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ('release-policy', 2, NULL, $1)", [now]);
  const { policy } = await snapshotFor(ctx, fx);
  assert.equal(policy.version, 2);
  assert.equal(policy.integrityVerified, false);
  // The snapshot still builds: the gate, not the snapshot, denies on it.
  assert.equal(policy.policyId, "release-policy");
});

test("pg events: requireAuthenticatedChainPg rejects each attestation failure with its exact code", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const scope = `matter:${fx.matterId}`;
  // Baseline: the seeded chains authenticate.
  await ctx.pg.transaction((client) => requireAuthenticatedChainPg(client, ctx.eventKeys, scope));
  await ctx.pg.transaction((client) => requireAuthenticatedChainPg(client, ctx.eventKeys, SYSTEM_SCOPE));

  // Each tamper case gets a FRESH matter scope with one hand-built event,
  // so cases cannot interfere with each other or with the seeded chains.
  const freshScope = () => `matter:${newId("mat")}`;
  const check = (s: string, code: string) =>
    assert.rejects(
      ctx.pg.transaction((client) => requireAuthenticatedChainPg(client, ctx.eventKeys, s)),
      (e: unknown) => (e as { code?: string }).code === code,
    );

  // 1. Missing attestation row -> MATTER_EVENT_UNSIGNED.
  const s1 = freshScope();
  await insertManualEvent(ctx, s1, "none");
  await check(s1, "MATTER_EVENT_UNSIGNED");

  // 2. Unparseable attestation JSON -> MATTER_EVENT_BAD_SIGNATURE.
  const s2 = freshScope();
  await insertManualEvent(ctx, s2, "garbage");
  await check(s2, "MATTER_EVENT_BAD_SIGNATURE");

  // 3. Attestation payload that does not match its event -> BAD_SIGNATURE.
  const s3 = freshScope();
  await insertManualEvent(ctx, s3, "mismatch");
  await check(s3, "MATTER_EVENT_BAD_SIGNATURE");

  // 4. Attestation with a corrupted signature value -> BAD_SIGNATURE.
  const s4 = freshScope();
  await insertManualEvent(ctx, s4, "bad-sig");
  await check(s4, "MATTER_EVENT_BAD_SIGNATURE");

  // 5. System scope uses the SYSTEM_ codes: append a system event with no
  // attestation. This test runs LAST in the file: the unattested system
  // event stays in the shared system chain afterwards.
  await insertManualEvent(ctx, SYSTEM_SCOPE, "none");
  await check(SYSTEM_SCOPE, "SYSTEM_EVENT_UNSIGNED");
});

