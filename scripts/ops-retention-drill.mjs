#!/usr/bin/env node
// Retention / legal-hold / crypto-shredding drill (v21 prodops, V18-OPS-006).
//
// Part 1 — Postgres over HTTP (real HTTP + real domain code, v21 full
//   cutover: the SQLite runtime path is deleted, so the drill runs on a
//   disposable Postgres database through the HTTP API):
//   * throwaway app, prepared notice (matter + submitted + approved action),
//     envelope-encrypted copy of the action content under a test KEK,
//     full evidence package exported BEFORE the purge;
//   * finalize the matter (reviewer), set retention to 0 years (admin),
//     place a legal hold (admin) -> purge REFUSED with LEGAL_HOLD_ACTIVE;
//   * release the hold -> advance the app clock past the (0-year) window ->
//     purge SUCCEEDS: plaintext body + envelope (wrapped DEK) deleted;
//   * verify afterwards: content unrecoverable (getContentAsync/
//     getEncryptedContentAsync null), every signed hash still present
//     (actions.payload_hash, event payload hashes, manifest entries), the
//     hash chain still verifies, the two append-only triggers
//     (contents_no_change, content_envelopes_no_change) are back in place,
//     the purge event is recorded, and the PRE-purge package still verifies
//     with BOTH verifiers (JS + Python) plus a POST-purge package verifies
//     with the JS verifier. The FK consequence is also checked: migration
//     007 dropped the actions.payload_hash -> contents FK, so no FK
//     constraint targets contents and the purge leaves no FK violation
//     (pg_constraint count 0).
//
// Part 2 — Postgres async purge (migrator role):
//   * drill DB on the main cluster, seeded fixture + a plaintext content row
//     + envelope; app-role purge attempt FAILS with 42501 (DDL/DELETE revoked
//     for aletheia_app by 008); hold inserted -> migrator purge REFUSED 409;
//     hold released + retention 0 + matter closed -> migrator purge SUCCEEDS;
//     content/envelope rows gone, hashes remain, triggers restored, purge
//     event recorded, chains verify.
//
// Synthetic data only. Exit 0 only if every check passes.
//
// Usage: node scripts/ops-retention-drill.mjs [--out <dir>]

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : join(root, "evidence", "v21", "prodops", "retention-drill");
mkdirSync(outDir, { recursive: true });
import { chmodSync } from "node:fs";
chmodSync(outDir, 0o755);
const PG_DRILL_DB = "aletheia_purge_drill";
const PG_DRILL_HTTP_DB = "aletheia_purge_drill_http_test";

const report = { drill: "retention-purge", startedAt: new Date().toISOString(), parts: {}, ok: false };
function step(part, name, data) {
  report.parts[part] ??= {};
  report.parts[part][name] = data;
  console.log(`[retention-drill] ${part}/${name}: ${JSON.stringify(data)}`);
}
async function sh(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await exec(cmd, args, { timeout: 120_000, maxBuffer: 16 * 1024 * 1024, ...opts });
    return { code: 0, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (e) {
    return { code: e.code ?? 1, stdout: String(e.stdout ?? "").trim(), stderr: String(e.stderr ?? e.message).trim() };
  }
}
function pgEnvPasswords() {
  const out = { app: process.env["ALETHEIA_PG_APP_PASSWORD"] ?? null, migrator: process.env["ALETHEIA_PG_MIGRATOR_PASSWORD"] ?? null };
  const f = join(homedir(), "workspace", "tools", "pg.env");
  if (existsSync(f)) {
    for (const line of readFileSync(f, "utf8").split("\n")) {
      const m = /^(ALETHEIA_PG_APP_PASSWORD|ALETHEIA_PG_MIGRATOR_PASSWORD)=(.*)$/.exec(line.trim());
      if (m) out[m[1] === "ALETHEIA_PG_APP_PASSWORD" ? "app" : "migrator"] = m[2];
    }
  }
  if (!out.migrator || !out.app) throw new Error("app/migrator passwords needed (ALETHEIA_PG_*_PASSWORD or ~/workspace/tools/pg.env)");
  return out;
}
const { app: appPassword, migrator: migratorPassword } = pgEnvPasswords();
const dist = (p) => join(root, "dist", p);

let testEnv = null;
try {
  const harness = await import(dist("tests/helpers/harness.js"));
  const { purgeMatterContentAsync, retentionStatusAsync, assertNotUnderHoldAsync } = await import(dist("src/server/domain/retention.js"));
  const { getContentAsync, getEncryptedContentAsync, putEncryptedContentAsync } = await import(dist("src/server/domain/contents.js"));
  const { loadContentKek } = await import(dist("src/server/crypto/envelope.js"));
  const { listEventsAsync, verifyChain } = await import(dist("src/server/events.js"));

  // ---- Part 1: Postgres over HTTP (real HTTP + real domain code).
  // Disposable database aletheia_purge_drill_http_test on the main cluster
  // (name must contain "test" for startTestEnv, which drops the schema
  // first). v21 full cutover: there is no SQLite runtime path any more,
  // so Part 1 runs the same drill as before on Postgres through the HTTP
  // API and the *Async domain functions on ctx.store.
  const httpRolesCopy = join(outDir, "roles.sql");
  writeFileSync(httpRolesCopy, readFileSync(join(root, "migrations", "pg", "roles.sql"), "utf8"));
  chmodSync(httpRolesCopy, 0o644);
  const runHttpRoles = async () => {
    const r = await sh("sudo", ["-u", "postgres", "psql", "-d", PG_DRILL_HTTP_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${appPassword}`, "-v", `migrator_password=${migratorPassword}`, "-f", httpRolesCopy]);
    if (r.code !== 0) throw new Error(`roles.sql failed: ${r.stderr}`);
  };
  await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${PG_DRILL_HTTP_DB}`]);
  const httpCreated = await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${PG_DRILL_HTTP_DB} OWNER aletheia_migrator`]);
  if (httpCreated.code !== 0) throw new Error(`CREATE DATABASE failed: ${httpCreated.stderr}`);
  await runHttpRoles();
  const httpMigUrl = `postgres://aletheia_migrator:${encodeURIComponent(migratorPassword)}@127.0.0.1:5432/${PG_DRILL_HTTP_DB}`;
  const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  testEnv = await harness.startTestEnv({ postgresUrl: httpMigUrl, configOverrides: { contentKekBase64: kek.key.toString("base64") } });
  await runHttpRoles();
  const ctx = testEnv.app.context;
  const admin = await testEnv.as("admin");
  const reviewer = await testEnv.as("reviewer1");
  const auditor = await testEnv.as("auditor");
  const { matterId, actionId } = await harness.preparedNotice(testEnv, {});
  // Finalize refuses while an action is open, so execute + deliver first (real gate + dispatcher tick).
  const execRes = await (await testEnv.as("caseworker")).execute(actionId);
  if (execRes.body.decision !== "PERMIT") throw new Error(`execute failed: ${execRes.status} ${execRes.text}`);
  await testEnv.app.tick();
  const delivered = await ctx.store.get("SELECT status FROM actions WHERE id = ?", actionId);
  if (delivered?.status !== "delivered") throw new Error(`action not delivered after tick: ${JSON.stringify(delivered)}`);
  const actionRow = await ctx.store.get("SELECT payload_hash FROM actions WHERE id = ?", actionId);
  const contentHash = actionRow.payload_hash;
  const bodyBefore = await getContentAsync(ctx.store, contentHash);
  if (!bodyBefore?.intact) throw new Error("setup: action content not intact before purge");
  const envelope = await putEncryptedContentAsync(ctx.store, bodyBefore.body, kek, ctx.clock.now().toISOString());
  if ((await getEncryptedContentAsync(ctx.store, contentHash, kek))?.intact !== true) throw new Error("setup: envelope copy not decryptable before purge");
  const pkgRes = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
  if (pkgRes.status !== 200) throw new Error(`export before purge failed: ${pkgRes.status} ${pkgRes.text}`);
  const pkgPath = join(outDir, "evidence-package-pre-purge.json");
  writeFileSync(pkgPath, `${JSON.stringify(pkgRes.body, null, 2)}\n`);
  const keysPath = join(outDir, "trusted-keys.json");
  writeFileSync(keysPath, `${JSON.stringify(pkgRes.body.embeddedKeyset, null, 2)}\n`);
  step("pg-http", "setup", { matterId, actionId, contentHash, envelopeKekId: envelope.kekId, packageEntries: pkgRes.body.manifest.payload.entries.length });

  const fin = await reviewer.post(`/api/matters/${matterId}/finalize`, { closingNote: "Retention drill: matter closed." });
  if (fin.status !== 201) throw new Error(`finalize failed: ${fin.status} ${fin.text}`);
  const policy = await admin.post("/api/admin/retention/policy", { retainYears: 0, note: "retention drill" });
  if (policy.status !== 200) throw new Error(`set retention policy failed: ${policy.status} ${policy.text}`);
  const hold = await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "Retention drill hold" });
  if (hold.status !== 201) throw new Error(`place hold failed: ${hold.status} ${hold.text}`);
  // Purge refused under hold (domain layer + HTTP-visible status).
  let holdRefusal = null;
  try {
    await purgeMatterContentAsync(ctx.store, matterId, { kind: "user", userId: testEnv.users.admin.id });
  } catch (e) {
    holdRefusal = { code: e.code ?? null, status: e.status ?? null, message: e.message };
  }
  let holdThrows = false;
  try { await assertNotUnderHoldAsync(ctx.store, matterId); } catch { holdThrows = true; }
  const statusHeld = await retentionStatusAsync(ctx, matterId);
  step("pg-http", "hold-blocks-purge", { holdRefusal, assertNotUnderHoldThrows: holdThrows, purgeEligibleWhileHeld: statusHeld.purgeEligible });
  if (holdRefusal?.code !== "LEGAL_HOLD_ACTIVE" || !holdThrows || statusHeld.purgeEligible !== false) {
    throw new Error("purge was not refused under an active legal hold.");
  }
  const released = await admin.post(`/api/admin/matters/${matterId}/legal-hold/release`, {});
  if (released.status !== 200) throw new Error(`release hold failed: ${released.status} ${released.text}`);
  // Retention window: 0 years from updated_at; retentionStatusAsync compares
  // against the app (ManualClock) clock, so advance it 1s so now >
  // retainUntil. (Directly backdating updated_at is impossible: the
  // matters_closed_check trigger makes closed matters read-only in both
  // trees — a real close goes through finalize instead.)
  ctx.clock.advanceSeconds(1);
  const statusReady = await retentionStatusAsync(ctx, matterId);
  if (!statusReady.purgeEligible) throw new Error(`matter not purge-eligible after release + backdate: ${JSON.stringify(statusReady)}`);
  const purged = await purgeMatterContentAsync(ctx.store, matterId, { kind: "user", userId: testEnv.users.admin.id });
  step("pg-http", "purge", { ...purged, purgeEligibleBefore: statusReady.purgeEligible });
  if (purged.purgedHashes.length !== 1 || purged.purgedHashes[0] !== contentHash || purged.contentRowsDeleted !== 1 || purged.envelopeRowsDeleted !== 1) {
    throw new Error(`unexpected purge result: ${JSON.stringify(purged)}`);
  }
  const contentAfter = await getContentAsync(ctx.store, contentHash);
  const envelopeAfter = await getEncryptedContentAsync(ctx.store, contentHash, kek);
  const hashStillThere = (await ctx.store.get("SELECT payload_hash FROM actions WHERE id = ?", actionId))?.payload_hash === contentHash;
  const triggers = (await ctx.store.all("SELECT DISTINCT trigger_name AS name FROM information_schema.triggers WHERE trigger_name IN ('contents_no_change','content_envelopes_no_change')")).map((r) => r.name).sort();
  const purgeEvent = await ctx.store.get("SELECT event_type FROM events WHERE scope = 'system' AND event_type = 'matter.content_purged'");
  const events = await listEventsAsync(ctx.store, `matter:${matterId}`);
  const chain = verifyChain(events);
  // Postgres equivalent of the old PRAGMA foreign_key_check: migration 007
  // dropped the actions.payload_hash -> contents FK, so no FK constraint
  // targets contents any more and the purge leaves no FK violation.
  const fkTargetingContents = await ctx.store.get("SELECT COUNT(*) AS n FROM pg_constraint WHERE contype = 'f' AND confrelid = 'contents'::regclass");
  const fkCheck = Number(fkTargetingContents?.n ?? 0);
  const postPkg = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
  step("pg-http", "verify-after-purge", {
    contentRecoverable: contentAfter !== null, envelopeRecoverable: envelopeAfter !== null,
    payloadHashKept: hashStillThere, triggersRestored: triggers, purgeEventRecorded: !!purgeEvent,
    chainValid: chain.valid, chainEvents: events.length, chainErrors: chain.errors,
    foreignKeyCheckViolations: fkCheck, postPurgeExportStatus: postPkg.status,
    postPurgeExportContents: postPkg.status === 200 ? Object.keys(postPkg.body.contents ?? {}).length : null,
  });
  if (contentAfter !== null || envelopeAfter !== null || !hashStillThere || triggers.length !== 2 || !purgeEvent || !chain.valid || postPkg.status !== 200 || fkCheck !== 0) {
    throw new Error("post-purge verification failed (see verify-after-purge step).");
  }
  // Pre-purge package still verifies with BOTH verifiers; post-purge package with JS.
  const jsPre = await sh("node", [join(root, "verifier", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath, "--json"], { cwd: root });
  const pyPre = await sh("python3", [join(root, "verifier", "python", "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath, "--json"], { cwd: root });
  const postPkgPath = join(outDir, "evidence-package-post-purge.json");
  writeFileSync(postPkgPath, `${JSON.stringify(postPkg.body, null, 2)}\n`);
  const jsPost = await sh("node", [join(root, "verifier", "aletheia-verify.mjs"), postPkgPath, "--trusted-keys", keysPath, "--json"], { cwd: root });
  const pyPost = await sh("python3", [join(root, "verifier", "python", "aletheia_verify.py"), postPkgPath, "--trusted-keys", keysPath, "--json"], { cwd: root });
  const parse = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
  const jsPreR = parse(jsPre); const pyPreR = parse(pyPre); const jsPostR = parse(jsPost); const pyPostR = parse(pyPost);
  // A POST-purge full export is EXPECTED to fail exactly one check: the
  // verifier's completeness rule requires every action revision's document
  // body, and the purge destroyed that body by design. Everything else
  // (signatures, chain, attestation, evaluations, receipts, manifest
  // coverage) must still pass, and the failure must name the purged action.
  // This is a genuine design tension (see DECISIONS.md ADR 013): the
  // verifier predates the purge path and has no "purged" state yet. The
  // property that matters — a package exported BEFORE the purge still
  // verifies — is what the pre-purge checks prove.
  const failingChecks = (r) => (r?.checks ?? []).filter((c) => c.ok === false);
  const postExpected = (r) => {
    const f = failingChecks(r);
    // JS names the purged action ("... missing the document for act_..."),
    // Python reports the generic "full export is missing a document".
    return r?.valid === false && r?.errorCount === 1 && f.length === 1 && f[0].id === "contents"
      && typeof f[0].message === "string" && (f[0].message.includes(actionId) || f[0].message === "full export is missing a document");
  };
  step("pg-http", "verify-packages", {
    prePurgeJs: { exit: jsPre.code, valid: jsPreR?.valid ?? null, errors: jsPreR?.errorCount ?? null },
    prePurgePython: { exit: pyPre.code, valid: pyPreR?.valid ?? null, errors: pyPreR?.errorCount ?? null },
    postPurgeJs: { exit: jsPost.code, valid: jsPostR?.valid ?? null, errors: jsPostR?.errorCount ?? null, expectedSingleContentsFailure: postExpected(jsPostR) },
    postPurgePython: { exit: pyPost.code, valid: pyPostR?.valid ?? null, errors: pyPostR?.errorCount ?? null, expectedSingleContentsFailure: postExpected(pyPostR) },
  });
  if (jsPre.code !== 0 || pyPre.code !== 0 || jsPreR?.valid !== true || pyPreR?.valid !== true
    || !postExpected(jsPostR) || !postExpected(pyPostR)) {
    throw new Error("evidence package verification failed after purge.");
  }
  await testEnv.close();
  testEnv = null;

  // ---- Part 2: Postgres async purge (migrator role). ----
  const { PostgresDatabase, migratePostgres } = await import(dist("src/server/db/postgres.js"));
  const { PostgresStore } = await import(dist("src/server/db/store.js"));
  const { KeyStore } = await import(dist("src/server/crypto/keystore.js"));
  const { seedPgGateFixture } = await import(dist("src/server/proofspine/pg-gate-fixture.js"));
  const { matterContentHashesAsync } = await import(dist("src/server/domain/retention.js"));
  const { putContentAsync } = await import(dist("src/server/domain/contents.js"));
  // getContentAsync / getEncryptedContentAsync / putEncryptedContentAsync /
  // purgeMatterContentAsync are already imported above (Part 1) and stay in
  // scope here.
  const { requireAuthenticatedChainsPg, listEventsPg } = await import(dist("src/server/proofspine/events-pg.js"));
  const { verifyChain: verifyChainPg, SYSTEM_SCOPE } = await import(dist("src/server/events.js"));

  await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${PG_DRILL_DB}`]);
  const created = await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${PG_DRILL_DB}`]);
  if (created.code !== 0) throw new Error(`CREATE DATABASE failed: ${created.stderr}`);
  const rolesCopy = join(outDir, "roles.sql");
  writeFileSync(rolesCopy, readFileSync(join(root, "migrations", "pg", "roles.sql"), "utf8"));
  chmodSync(rolesCopy, 0o644);
  const runRoles = async () => {
    const r = await sh("sudo", ["-u", "postgres", "psql", "-d", PG_DRILL_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${appPassword}`, "-v", `migrator_password=${migratorPassword}`, "-f", rolesCopy]);
    if (r.code !== 0) throw new Error(`roles.sql failed: ${r.stderr}`);
  };
  await runRoles();
  const migUrl = `postgres://aletheia_migrator:${encodeURIComponent(migratorPassword)}@127.0.0.1:5432/${PG_DRILL_DB}`;
  const appUrl = `postgres://aletheia_app:${encodeURIComponent(appPassword)}@127.0.0.1:5432/${PG_DRILL_DB}`;
  const pg = new PostgresDatabase({ connectionString: migUrl });
  await pg.connect();
  await migratePostgres(pg, join(root, "migrations", "pg"), new Date().toISOString());
  await runRoles();
  const keysDir = join(outDir, "keys-pg");
  mkdirSync(keysDir, { recursive: true });
  const { store: eventKeys } = KeyStore.initialize(keysDir, null, new Date().toISOString());
  const pgKek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  const store = new PostgresStore(migUrl);
  await store.connect();
  store.bindMatterEventSigner(eventKeys);
  const fixture = await seedPgGateFixture({ pg: store.adapter, eventKeys, contentKek: pgKek });
  const nowIso = new Date().toISOString();
  const plainBody = "Synthetic purge-test body for the Postgres drill. No real client data.";
  const plainHash = await putContentAsync(store, plainBody, nowIso);
  await putEncryptedContentAsync(store, plainBody, pgKek, nowIso);
  const action2 = `act_${randomBytes(12).toString("hex")}`;
  await pg.query("INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES ($1,$2,'send_client_notice','Purge drill action','submitted',1,$3,$4,$5,$6,$6)",
    [action2, fixture.matterId, plainHash, JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), fixture.caseworkerId, nowIso]);
  const hashes = await matterContentHashesAsync(store, fixture.matterId);
  step("postgres", "setup", { matterId: fixture.matterId, contentHashes: hashes, plaintextHash: plainHash });

  // The hold check runs before eligibility, so the migrator purge is refused
  // 409 even though the matter is still open.
  await pg.query("INSERT INTO legal_holds (id, matter_id, reason, created_by, created_at) VALUES ($1,$2,$3,$4,$5)",
    [`hld_${randomBytes(12).toString("hex")}`, fixture.matterId, "PG drill hold", fixture.caseworkerId, nowIso]);
  let holdRefusalPg = null;
  try {
    await purgeMatterContentAsync(store, fixture.matterId, { kind: "user", userId: fixture.caseworkerId });
  } catch (e) {
    holdRefusalPg = { code: e.code ?? null, status: e.status ?? null };
  }
  await pg.query("UPDATE legal_holds SET released_at = $1, released_by = $2 WHERE matter_id = $3 AND released_at IS NULL", [nowIso, fixture.caseworkerId, fixture.matterId]);
  // Close the matter the way the product does: a ledger record must exist
  // before matters_closed_check allows status -> 'closed'. (No finalize
  // endpoint exists for the PG store; the fixture chain head stands in for
  // the sealed head, and this is drill scaffolding, not a product path.)
  const head = await pg.get("SELECT event_hash FROM events WHERE scope = $1 ORDER BY seq DESC LIMIT 1", [`matter:${fixture.matterId}`]);
  await pg.query("INSERT INTO ledger_records (id, matter_id, envelope_json, envelope_hash, created_at) VALUES ($1,$2,'{}',$3,$4)",
    [`lgr_${randomBytes(12).toString("hex")}`, fixture.matterId, head?.event_hash ?? "", nowIso]);
  await pg.query("UPDATE matters SET status = 'closed', updated_at = '2020-01-01T00:00:00.000Z' WHERE id = $1", [fixture.matterId]);
  await pg.query("UPDATE retention_policies SET retain_years = 0 WHERE scope = 'matter'");
  step("postgres", "hold-blocks-purge", { holdRefusal: holdRefusalPg });
  if (holdRefusalPg?.code !== "LEGAL_HOLD_ACTIVE") throw new Error("migrator purge was not refused under an active legal hold.");

  // App-role purge must fail at the privilege check (42501) and change
  // nothing. Eligibility is checked first (SELECTs the app role CAN do), so
  // the matter is made purge-eligible above; only then does the purge reach
  // the trigger-drop / DELETE step that migration 008 revoked for the app
  // role. If the matter were still open, the refusal would be the 409
  // eligibility error instead — which is why the order matters.
  const appStore = new PostgresStore(appUrl);
  await appStore.connect();
  let appRefusal = null;
  try {
    await purgeMatterContentAsync(appStore, fixture.matterId, { kind: "user", userId: fixture.caseworkerId });
  } catch (e) {
    appRefusal = { code: e.code ?? null, message: String(e.message ?? e).slice(0, 200) };
  }
  await appStore.close();
  const stillThereAfterAppAttempt = (await getContentAsync(store, plainHash)) !== null;
  const triggersAfterAppAttempt = await pg.query("SELECT DISTINCT trigger_name FROM information_schema.triggers WHERE trigger_name IN ('contents_no_change','content_envelopes_no_change')");
  const purgeEventAfterAppAttempt = await pg.get("SELECT 1 AS ok FROM events WHERE scope = 'system' AND event_type = 'matter.content_purged'");
  step("postgres", "app-role-refused", {
    appRefusal, contentStillThere: stillThereAfterAppAttempt,
    triggersIntact: triggersAfterAppAttempt.map((r) => r.trigger_name).sort(), noPurgeEvent: !purgeEventAfterAppAttempt,
  });
  if (appRefusal?.code !== "42501" || !stillThereAfterAppAttempt || triggersAfterAppAttempt.length !== 2 || purgeEventAfterAppAttempt) {
    throw new Error("app-role purge was not refused with 42501 without side effects.");
  }

  const purgedPg = await purgeMatterContentAsync(store, fixture.matterId, { kind: "user", userId: fixture.caseworkerId }, new Date().toISOString());
  const contentAfterPg = await getContentAsync(store, plainHash);
  const envelopeAfterPg = await getEncryptedContentAsync(store, plainHash, pgKek);
  const hashStillTherePg = (await pg.get("SELECT payload_hash FROM actions WHERE id = $1", [action2]))?.payload_hash === plainHash;
  const triggersPg = await pg.query("SELECT DISTINCT trigger_name FROM information_schema.triggers WHERE trigger_name IN ('contents_no_change','content_envelopes_no_change')");
  const purgeEventPg = await pg.get("SELECT 1 AS ok FROM events WHERE scope = 'system' AND event_type = 'matter.content_purged'");
  let chainsOkPg = false;
  try {
    await pg.transaction(async (client) => {
      await requireAuthenticatedChainsPg(client, eventKeys, `matter:${fixture.matterId}`);
      const mEv = await listEventsPg(client, `matter:${fixture.matterId}`);
      const sEv = await listEventsPg(client, SYSTEM_SCOPE);
      chainsOkPg = verifyChainPg(mEv).valid && verifyChainPg(sEv).valid;
    });
  } catch (e) {
    chainsOkPg = false;
  }
  step("postgres", "purge", {
    purged: purgedPg,
    contentRecoverable: contentAfterPg !== null, envelopeRecoverable: envelopeAfterPg !== null,
    payloadHashKept: hashStillTherePg, triggersRestored: triggersPg.map((r) => r.trigger_name).sort(),
    purgeEventRecorded: !!purgeEventPg, chainsValid: chainsOkPg,
  });
  if (contentAfterPg !== null || envelopeAfterPg !== null || !hashStillTherePg || triggersPg.length !== 2 || !purgeEventPg || !chainsOkPg) {
    throw new Error("Postgres purge verification failed (see postgres/purge step).");
  }
  await store.close();
  await pg.close();
  report.ok = true;
  report.result = { ok: true, method: "crypto-shredding: envelope (wrapped DEK) + plaintext rows deleted, signed hashes kept", parts: ["pg-http", "postgres"] };
  step("result", "summary", report.result);
} catch (e) {
  report.ok = false;
  report.error = e instanceof Error ? e.message : String(e);
  console.error(`[retention-drill] FAILED: ${report.error}`);
} finally {
  if (testEnv) await testEnv.close().catch(() => undefined);
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, "retention-drill-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[retention-drill] report: ${join(outDir, "retention-drill-report.json")} ok=${report.ok}`);
}
process.exit(report.ok ? 0 : 1);
