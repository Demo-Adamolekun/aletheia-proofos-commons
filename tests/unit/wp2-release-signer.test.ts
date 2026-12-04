// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// WP2 (v23, finish F4): every release record is signed through the async
// releaseSigner seam. In production the release signer is the key service;
// the file keystore is opened verify-only and cannot sign. Written as
// attacks first against dc4b089, where the manifest/ledger/replay/receipt
// paths still file-signed in production.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { decide } from "../../core/gate-decision.js";
import { verifyPackage } from "../../core/verify-core.js";
import { openAppAsync } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { jsonLogger, type AppContext } from "../../src/server/context.js";
import { KeyServiceSigner, startKeyService, type KeyServiceHandle } from "../../src/server/crypto/key-service.js";
import { KeyStore, publishedTrustedKeys } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreSigner } from "../../src/server/crypto/signer.js";
import { startTestTsaServer, TsaClient } from "../../src/server/crypto/tsa.js";
import { TestRootSigner, entryFor, signKeysetStatement } from "../../src/server/crypto/keyset.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { recordApprovalAsync } from "../../src/server/domain/approvals.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { installDefaultPolicyAsync } from "../../src/server/domain/policies.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { clearAsyncEventSignerCache } from "../../src/server/events.js";
import { buildEvidencePackageV2 } from "../../src/server/proofspine/export-v2.js";
import { finalizeMatterAsync } from "../../src/server/proofspine/ledger.js";
import { issueReceiptAsync, persistEvaluationAsync } from "../../src/server/proofspine/records.js";
import { replayEvaluationAsync } from "../../src/server/proofspine/replay.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { FileTransport } from "../../src/server/transports/transports.js";
import { ManualClock } from "../../src/server/util.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { if (existsSync(join(dir, "package.json"))) return dir; dir = dirname(dir); }
  throw new Error("repo root not found");
}
const ROOT = findRoot();
const NOW = "2026-12-01T00:00:00.000Z";
const CONTENT = "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";

// Key service under test: the REAL startKeyService HTTP service (bearer
// auth, service-signed revocation list), backed by a REAL SoftHSM2 token
// provisioned fresh in a temp dir for this file (same harness pattern as
// tests/unit/key-service.test.ts; TEST ONLY PINs, temp dir deleted
// after), through the real pkcs11-cli-provider. Release records exceed
// 1024 bytes, which pkcs11-tool's C_SignUpdate chunking could not sign;
// the provider now signs single-shot via scripts/pkcs11-sign-helper.py
// (see tests/unit/pkcs11-provider-large-sign.test.ts), so this suite
// runs against the real token again — no software test provider.
const KS_LIBRARY = "/usr/lib/softhsm/libsofthsm2.so";
const KS_PIN = "4242";
const KS_SO_PIN = "4343";
const KS_AUTH = "wp2-test-bearer-token-do-not-use-in-production";
let ksWorkDir = "";
let ksService: KeyServiceHandle | null = null;

before(async () => {
  ksWorkDir = mkdtempSync(join(tmpdir(), "aletheia-wp2-ks-"));
  mkdirSync(join(ksWorkDir, "tokens"), { recursive: true });
  writeFileSync(
    join(ksWorkDir, "softhsm2.conf"),
    `directories.tokendir = ${join(ksWorkDir, "tokens")}\nobjectstore.backend = file\nlog.level = ERROR\nslots.phantom = false\nslots.removable = false\n`,
  );
  process.env["SOFTHSM2_CONF"] = join(ksWorkDir, "softhsm2.conf");
  const env = { ...process.env, SOFTHSM2_CONF: join(ksWorkDir, "softhsm2.conf") };
  const initOut = execFileSync(
    "softhsm2-util",
    ["--init-token", "--slot", "0", "--label", "wp2-test-token", "--pin", KS_PIN, "--so-pin", KS_SO_PIN],
    { encoding: "utf8", env },
  ) as string;
  const slotMatch = /slot (\d+)/.exec(initOut);
  assert.ok(slotMatch, `could not parse slot id from softhsm2-util output: ${initOut}`);
  execFileSync(
    "pkcs11-tool",
    ["--module", KS_LIBRARY, "--slot", slotMatch[1] as string, "--login", "--pin", KS_PIN, "--keypairgen", "--key-type", "EC:edwards25519", "--usage-sign", "--label", "ks-key", "--id", "01"],
    { encoding: "utf8", env, stdio: "pipe" },
  );
  ksService = await startKeyService({
    libraryPath: KS_LIBRARY,
    slot: Number(slotMatch[1]),
    pin: KS_PIN,
    keyLabel: "ks-key",
    providerModulePath: join(ROOT, "dist", "src", "server", "crypto", "pkcs11-cli-provider.js"),
    authToken: KS_AUTH,
  });
});

after(async () => {
  if (ksService) await ksService.close();
  clearAsyncEventSignerCache();
  if (ksWorkDir) rmSync(ksWorkDir, { recursive: true, force: true });
  delete process.env["SOFTHSM2_CONF"];
});

function useProductionKeyService(): () => void {
  assert.ok(ksService, "key service not started");
  const saved: Record<string, string | undefined> = {};
  const set = (k: string, v: string) => { saved[k] = process.env[k]; process.env[k] = v; };
  set("NODE_ENV", "production");
  set("KEY_SERVICE_URL", ksService.url);
  set("KEY_SERVICE_TOKEN", KS_AUTH);
  set("KEY_SERVICE_KEY_ID", ksService.keyId);
  clearAsyncEventSignerCache();
  return () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    clearAsyncEventSignerCache();
  };
}

async function serviceSigner(): Promise<KeyServiceSigner> {
  assert.ok(ksService);
  const signer = new KeyServiceSigner({ url: ksService.url, authToken: KS_AUTH, keyId: ksService.keyId });
  assert.equal(await signer.initialize(), true);
  return signer;
}

/**
 * F6 (v23 Phase 2): a production export fails closed without a verified
 * dual-TSA timestamp and a signed checkpoint with per-record inclusion
 * proofs, so production export tests supply both — two local test TSAs
 * and an in-memory checkpoint leaf appender signed by the file keystore
 * (the same pattern as tests/unit/phase2-f6.test.ts).
 */
async function productionExportInputs(keystore: KeyStore) {
  const tsa1 = await startTestTsaServer();
  const tsa2 = await startTestTsaServer();
  const tsaClients = [
    new TsaClient({ url: tsa1.url, tsaPublicKeyB64u: tsa1.tsaPublicKeyB64u }),
    new TsaClient({ url: tsa2.url, tsaPublicKeyB64u: tsa2.tsaPublicKeyB64u }),
  ];
  const leaves: Uint8Array[] = [];
  const checkpoint = {
    signer: new FileKeyStoreSigner(keystore),
    leaves,
    appendLeaf: (leaf: Uint8Array) => { leaves.push(new Uint8Array(leaf)); return leaves.length - 1; },
    tsaClients,
  };
  return { tsaClients, checkpoint, close: async () => { await tsa1.close(); await tsa2.close(); } };
}

/** Manual AppContext on a SqliteStore, with the production key-service release signer attached. */
async function makeProductionApp(dir: string) {
  const config = loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false, dbBusyTimeoutMs: 2000, sessionTtlMinutes: 7 * 24 * 60, sessionIdleMinutes: 24 * 60, institutionName: "Test Legal Aid (synthetic)" },
  );
  // The key service's key is valid from the service's real start time;
  // the app clock must not precede it or signatures fall outside the
  // key's validity window (SIGNED_OUTSIDE_KEY_VALIDITY).
  const clock = new ManualClock(new Date().toISOString());
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(ROOT, "migrations"), NOW);
  const keystore = KeyStore.initialize(config.keyDir, null, NOW).store;
  const eventKeys = KeyStore.initialize(join(config.keyDir, "matter-events"), null, NOW).store;
  const store = new SqliteStore(db);
  store.bindMatterEventSigner(eventKeys);
  const releaseSigner = await serviceSigner();
  const app = {
    config, db, store, keystore, releaseSigner, clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: new FileTransport(join(dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return { app, config, keystore, eventKeys, store, releaseSigner };
}

async function seedUser(app: AppContext, id: string, role: string): Promise<void> {
  await app.store.run(
    "INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)",
    id, `${id}@test.invalid`, "Test User", NOW, NOW,
  );
  await app.store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, NOW);
}

// N02: production without a key service (or other remote backend) refuses startup.
test("WP2 N02: production, no key service -> startup refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-wp2-n02-"));
  const config = loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" }, { cookieSecure: false });
  KeyStore.initialize(config.keyDir, config.keyPassphrase, NOW);
  const store = new SqliteStore(new Database(config.dbPath, 2000));
  const saved: Record<string, string | undefined> = {};
  for (const k of ["NODE_ENV", "KEY_SERVICE_URL", "KEY_SERVICE_TOKEN", "KEY_SERVICE_KEY_ID", "AWS_KMS_KEY_ID", "ALETHEIA_PKCS11_LIBRARY"]) {
    saved[k] = process.env[k]; delete process.env[k];
  }
  process.env["NODE_ENV"] = "production";
  try {
    await assert.rejects(() => openAppAsync({ config, storeOverride: store, worker: false }), /production/);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

// N03: in production the app's file keystore is verify-only — sign() throws —
// and the operative release signer is the key service, not a file signer.
test("WP2 N03: production file keystore cannot sign; releaseSigner is the key service", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-wp2-n03-"));
  const config = loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" }, { cookieSecure: false });
  KeyStore.initialize(config.keyDir, config.keyPassphrase, NOW);
  const store = new SqliteStore(new Database(config.dbPath, 2000));
  const restore = useProductionKeyService();
  try {
    const app = await openAppAsync({ config, storeOverride: store, worker: false });
    assert.equal(app.context.releaseSigner?.backend, "key-service");
    assert.equal(app.context.releaseSigner?.activeKeyId, ksService!.keyId);
    assert.throws(() => app.context.keystore.sign(new TextEncoder().encode("must not sign")), /verify-only/);
    // Public-key / verify duties keep working on the verify-only keystore.
    assert.ok(app.context.keystore.list().length >= 1);
    assert.ok(app.context.keystore.activeKeyId.startsWith("ed25519:"));
    await app.close();
  } finally {
    restore();
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

// N01 + N05 + N06: production export succeeds; manifest, tree head and the
// embedded revocation list are all signed by the key-service key; both
// independent verifiers report VALID using the published keys.
test("WP2 N01/N05/N06: production export signed by key service; both verifiers VALID", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-wp2-n01-"));
  const { app, keystore, eventKeys, store, releaseSigner } = await makeProductionApp(dir);
  try {
    await seedUser(app, "usr_cw_wp2", "caseworker");
    const matter = await createMatterAsync(
      app,
      { title: "WP2 production export matter", category: "housing", clientName: "Jordan Example", description: "Synthetic matter for the WP2 production export test.", isSynthetic: true },
      { kind: "user", userId: "usr_cw_wp2" },
    );
    const restore = useProductionKeyService();
    try {
      const f6 = await productionExportInputs(keystore);
      const pkg = await buildEvidencePackageV2(app, matter.id, "full", "usr_cw_wp2", { tsaClients: f6.tsaClients, checkpoint: f6.checkpoint }).finally(() => f6.close());
      // N01: manifest is a purpose-bound release signature by the key-service key.
      assert.equal(pkg.manifest.signature.keyId, ksService!.keyId, "v2 manifest must be signed by the key service, not the file keystore");
      assert.equal(pkg.manifest.signature.purpose, "release");
      // N05: tree head signed by the key-service key, never the file key.
      assert.ok(pkg.transparencyLog, "export must carry a transparency log entry");
      assert.equal(pkg.transparencyLog.sth.signature.keyId, ksService!.keyId);
      assert.notEqual(pkg.transparencyLog.sth.signature.keyId, keystore.activeKeyId);
      // N06: revocation list embedded, signed by the key service (ADR 039 route), never file-signed.
      assert.ok(pkg.revocationList, "production export must embed the key service's revocation list");
      assert.equal(pkg.revocationList.signature.keyId, ksService!.keyId);
      // Both verifiers VALID with the published keys (file keys + event keys + service keys).
      const serviceKeys = await releaseSigner.listAsync();
      const merged = { list: () => [...eventKeys.list(), ...serviceKeys] };
      const trusted = publishedTrustedKeys(keystore, merged, app.config.institutionName, NOW);
      const jsReport = await verifyPackage(structuredClone(pkg) as never, { trustedKeys: trusted });
      assert.equal(jsReport.valid, true, JSON.stringify(jsReport.checks.filter((c: { severity: string }) => c.severity === "error")));
      const pkgPath = join(dir, "pkg.json");
      const keysPath = join(dir, "trusted.json");
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
      writeFileSync(keysPath, `${JSON.stringify(trusted, null, 2)}\n`);
      const py = spawnSync("python3", [join(ROOT, "verifier", "python", "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath, "--json"], { encoding: "utf8" });
      assert.equal(py.status, 0, `python verifier failed: ${py.stdout}\n${py.stderr}`);
      const pyReport = JSON.parse(py.stdout) as { valid: boolean };
      assert.equal(pyReport.valid, true);
    } finally {
      restore();
    }
  } finally {
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

// N04: gate evaluation, receipt, ledger and replay records each carry the
// key-service keyId (purpose-bound release signatures) in production.
test("WP2 N04: evaluation, receipt, ledger and replay records carry the key-service keyId", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-wp2-n04-"));
  const { app, store } = await makeProductionApp(dir);
  const restore = useProductionKeyService();
  try {
    await seedUser(app, "usr_cw_wp2", "caseworker");
    await seedUser(app, "usr_rv_wp2", "reviewer");
    const actor = { kind: "user" as const, userId: "usr_cw_wp2" };
    await installDefaultPolicyAsync(app, { kind: "system", userId: null });
    const matter = await createMatterAsync(
      app,
      { title: "WP2 N04 matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true },
      actor,
    );
    const action = await createActionAsync(
      app, matter.id,
      { type: "send_client_notice", title: "Client notice", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, content: CONTENT, recommendationId: null },
      actor,
    );
    await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
    const reviewer = { id: "usr_rv_wp2", displayName: "Rev One", roles: ["reviewer"] } as unknown as SessionUser;
    await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "No findings." }, reviewer);
    await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer);
    const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: action.id, phase: "execute", requesterId: "usr_cw_wp2" });
    const result = decide(snapshot, policy.definition);
    assert.equal(result.decision, "PERMIT");
    const now = app.clock.now().toISOString();
    const persisted = await store.transaction(async (tx) => persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "api", requestId: "wp2-n04" }));
    const evaluationId = persisted.evaluationId;
    const evalEnvelope = persisted.envelope;
    await store.run(
      "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_dispatch', ?, ?)",
      "exe_wp2_n04", action.id, matter.id, evaluationId, "usr_cw_wp2", "api", "wp2-n04-key", now, now,
    );
    const receiptEnvelope = await store.transaction(async (tx) => {
      const receipt = await issueReceiptAsync(tx, app.releaseSigner, app.store.eventKeys, {
        matterId: matter.id, actionId: action.id, executionId: "exe_wp2_n04", actionRevision: 1,
        payloadHash: snapshot.action.payloadHash, recipient: snapshot.action.recipient,
        authorization: { evaluationId, envelopeHash: persisted.envelopeHash },
        dispatchAuthorization: { evaluationId, envelopeHash: persisted.envelopeHash, decision: "PERMIT" },
        transport: { kind: "file", target: "file:deliveries" }, idempotencyKey: "wp2-n04-key",
        outcome: "DELIVERED", outcomeDetail: { code: "DELIVERED", attempts: 1, reasons: [], httpStatus: null, responseSha256: null },
        executedAt: now, completedAt: now,
      });
      return receipt.envelope;
    });
    assert.equal(evalEnvelope.signature.keyId, ksService!.keyId, "gate evaluation must be signed by the key service");
    assert.equal(evalEnvelope.signature.purpose, "release");
    assert.equal(receiptEnvelope.signature.keyId, ksService!.keyId, "receipt must be signed by the key service");
    assert.equal(receiptEnvelope.signature.purpose, "release");
    const replay = await replayEvaluationAsync(app, evaluationId, "usr_cw_wp2");
    assert.equal(replay.envelope.signature.keyId, ksService!.keyId, "replay record must be signed by the key service");
    assert.equal(replay.envelope.signature.purpose, "release");
    const bare = await createMatterAsync(
      app,
      { title: "WP2 N04 bare matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true },
      actor,
    );
    const sealed = await finalizeMatterAsync(app, bare.id, "Closing a bare matter.", "usr_cw_wp2");
    assert.equal(sealed.envelope.signature.keyId, ksService!.keyId, "ledger record must be signed by the key service");
    assert.equal(sealed.envelope.signature.purpose, "release");
  } finally {
    restore();
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

// N08 (JS): --keyset without --root-fingerprint is a hard error, mirroring
// the existing reverse rule (--root-fingerprint without --keyset).
test("WP2 N08: JS verifier rejects --keyset without --root-fingerprint", async () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
  const trusted = JSON.parse(readFileSync(join(ROOT, "evidence", "v18", "synthetic-v17-public-keys.json"), "utf8"));
  const root = new TestRootSigner();
  const entries = (trusted.keys as { keyId: string }[]).map((k) => entryFor(trusted.keys.find((x: { keyId: string }) => x.keyId === k.keyId), "release"));
  const stmt = signKeysetStatement(root, { issuer: "TEST-ONLY", issuedAt: NOW, entries });
  const report = await verifyPackage(structuredClone(pkg), { keysetStatement: stmt });
  assert.equal(report.valid, false);
  assert.ok(
    JSON.stringify(report.checks).includes("requires a --root-fingerprint"),
    `expected the keyset-without-pin error, got: ${JSON.stringify(report.checks.slice(0, 4))}`,
  );
});
