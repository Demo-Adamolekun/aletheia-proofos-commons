// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Phase 1 durable fix (2026-12-31): startup signer-trust hardening.
// The defect class, proven by two live incidents: an instance can
// attach to a Postgres system of record while signing events with an
// ephemeral/local file signer — a shell seed run minted key 45f0ca8d
// into the production history, and a vanished instance's key
// a8cd7ab9 orphaned four production events when its key directory
// disappeared, because its public metadata never reached the
// production trust set (key-service list + <keyDir>/event-key-history).
// These tests pin the three startup behaviours that close the class:
//   1. production posture without KEY_SERVICE_URL refuses to start —
//      at config load, and at deployment init BEFORE any key material
//      is minted (serve-time refusal is pinned by WP2 N02);
//   2. production posture WITH the key service starts (init + serve);
//   3. a local event signer is recorded into event-key-history.json at
//      startup (not only at Postgres-gate attach), a key minted by
//      that startup is announced loudly, and startup validation
//      catches a signer absent from the recorded trust set.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { initializeDeploymentAsync, openAppAsync } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import type { Logger } from "../../src/server/context.js";
import { startKeyService, type KeyServiceHandle } from "../../src/server/crypto/key-service.js";
import { KeyStore, eventKeyHistoryPath, readEventKeyHistory } from "../../src/server/crypto/keystore.js";
import { assertEventSignerTrusted, recordLocalEventSignerAtStartup } from "../../src/server/crypto/startup-trust.js";
import { Database } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";
import { clearAsyncEventSignerCache } from "../../src/server/events.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { if (existsSync(join(dir, "package.json"))) return dir; dir = dirname(dir); }
  throw new Error("repo root not found");
}
const ROOT = findRoot();

const ENV_KEYS = ["NODE_ENV", "KEY_SERVICE_URL", "KEY_SERVICE_TOKEN", "KEY_SERVICE_KEY_ID"] as const;
function saveEnv(): () => void {
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  return () => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
    clearAsyncEventSignerCache();
  };
}
function clearKeyServiceEnv(): void {
  delete process.env["KEY_SERVICE_URL"];
  delete process.env["KEY_SERVICE_TOKEN"];
  delete process.env["KEY_SERVICE_KEY_ID"];
  clearAsyncEventSignerCache();
}

function captureLogger(): { logger: Logger; warns: string[]; infos: string[] } {
  const warns: string[] = [];
  const infos: string[] = [];
  const logger: Logger = {
    info: (m) => { infos.push(m); },
    warn: (m) => { warns.push(m); },
    error: () => {},
  };
  return { logger, warns, infos };
}

function testConfig(dir: string) {
  return loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false, dbBusyTimeoutMs: 2000 },
  );
}

// ---------------------------------------------------------------------------
// Key service under test: the REAL startKeyService over a REAL SoftHSM2
// token provisioned fresh in a temp dir (same harness pattern as
// tests/unit/wp2-release-signer.test.ts; TEST-ONLY PINs). When the
// SoftHSM2 library is absent the service stays null and the key-service
// tests skip, as in the v21 suites.
// ---------------------------------------------------------------------------
const KS_LIBRARY = "/usr/lib/softhsm/libsofthsm2.so";
const KS_PIN = "4242";
const KS_SO_PIN = "4343";
const KS_AUTH = "startup-trust-test-bearer-do-not-use-in-production";
let ksWorkDir = "";
let ksService: KeyServiceHandle | null = null;

before(async () => {
  if (!existsSync(KS_LIBRARY)) return;
  try {
    ksWorkDir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-ks-"));
    mkdirSync(join(ksWorkDir, "tokens"), { recursive: true });
    writeFileSync(
      join(ksWorkDir, "softhsm2.conf"),
      `directories.tokendir = ${join(ksWorkDir, "tokens")}\nobjectstore.backend = file\nlog.level = ERROR\nslots.phantom = false\nslots.removable = false\n`,
    );
    process.env["SOFTHSM2_CONF"] = join(ksWorkDir, "softhsm2.conf");
    const env = { ...process.env, SOFTHSM2_CONF: join(ksWorkDir, "softhsm2.conf") };
    const initOut = execFileSync(
      "softhsm2-util",
      ["--init-token", "--slot", "0", "--label", "startup-trust-test-token", "--pin", KS_PIN, "--so-pin", KS_SO_PIN],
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
  } catch {
    ksService = null;
  }
});

after(async () => {
  if (ksService) await ksService.close();
  clearAsyncEventSignerCache();
  if (ksWorkDir) rmSync(ksWorkDir, { recursive: true, force: true });
  delete process.env["SOFTHSM2_CONF"];
});

function useProductionKeyService(): void {
  assert.ok(ksService, "key service not started");
  process.env["NODE_ENV"] = "production";
  process.env["KEY_SERVICE_URL"] = ksService.url;
  process.env["KEY_SERVICE_TOKEN"] = KS_AUTH;
  process.env["KEY_SERVICE_KEY_ID"] = ksService.keyId;
  clearAsyncEventSignerCache();
}

// --- 1. Production without KEY_SERVICE_URL refuses to start -----------------

test("production config without KEY_SERVICE_URL is refused, naming KEY_SERVICE_URL", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-cfg-"));
  try {
    assert.throws(
      () => loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "production", ALETHEIA_POSTGRES_URL: "postgres://unused.invalid/db" }),
      (e: unknown) => e instanceof Error && e.message.includes("KEY_SERVICE_URL") && e.message.includes("file signing backend in production"),
    );
    // With the key service configured the same production config loads.
    const ok = loadConfig({
      ALETHEIA_DATA_DIR: dir,
      NODE_ENV: "production",
      ALETHEIA_POSTGRES_URL: "postgres://unused.invalid/db",
      KEY_SERVICE_URL: "http://127.0.0.1:9",
      KEY_SERVICE_TOKEN: "t",
      KEY_SERVICE_KEY_ID: "ed25519:00",
    });
    assert.equal(ok.postgresUrl, "postgres://unused.invalid/db");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("production init without KEY_SERVICE_URL refuses BEFORE minting any key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-init-"));
  const restore = saveEnv();
  const config = testConfig(dir);
  const store = new SqliteStore(new Database(config.dbPath, 2000));
  try {
    clearKeyServiceEnv();
    process.env["NODE_ENV"] = "production";
    await assert.rejects(
      () => initializeDeploymentAsync(config, null, undefined, captureLogger().logger, { storeOverride: store }),
      (e: unknown) => e instanceof Error && e.message.includes("KEY_SERVICE_URL is not set") && e.message.includes("deployment init"),
    );
    // The refusal fired before any key material was created: no release
    // keyset, no matter-event keyset, no history file.
    assert.equal(existsSync(join(config.keyDir, "keyset.json")), false, "no release keyset may be minted by a refused init");
    assert.equal(existsSync(join(config.keyDir, "matter-events", "keyset.json")), false, "no event keyset may be minted by a refused init");
    assert.equal(existsSync(eventKeyHistoryPath(config.keyDir)), false, "no history file may be written by a refused init");
  } finally {
    restore();
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 2. Production with the key service starts ------------------------------

test("production init with the key service succeeds and creates no file event keystore", async (t) => {
  if (!ksService) { t.skip("SoftHSM2 library not present; no real key service was run."); return; }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-initks-"));
  const restore = saveEnv();
  const config = testConfig(dir);
  const store = new SqliteStore(new Database(config.dbPath, 2000));
  try {
    useProductionKeyService();
    const result = await initializeDeploymentAsync(config, null, undefined, captureLogger().logger, { storeOverride: store });
    assert.equal(result.keyCreated, true);
    assert.equal(existsSync(join(config.keyDir, "matter-events")), false, "key-service init must not create a file matter-event keystore");
  } finally {
    restore();
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("production serve with the key service starts; the release signer is the service", async (t) => {
  if (!ksService) { t.skip("SoftHSM2 library not present; no real key service was run."); return; }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-serveks-"));
  const restore = saveEnv();
  const config = testConfig(dir);
  KeyStore.initialize(config.keyDir, null, new Date().toISOString());
  const store = new SqliteStore(new Database(config.dbPath, 2000));
  try {
    useProductionKeyService();
    const app = await openAppAsync({ config, storeOverride: store, worker: false, logger: captureLogger().logger });
    assert.equal(app.context.releaseSigner?.backend, "key-service");
    assert.equal(app.context.releaseSigner?.activeKeyId, ksService.keyId);
    await app.close();
  } finally {
    restore();
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 3. Dev posture: mint + persist + loud log ------------------------------

test("dev startup records the file event signer into event-key-history.json and announces a minted key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-dev-"));
  const restore = saveEnv();
  const config = testConfig(dir);
  KeyStore.initialize(config.keyDir, null, new Date().toISOString());
  try {
    clearKeyServiceEnv();
    process.env["NODE_ENV"] = "test";
    const first = captureLogger();
    const store1 = new SqliteStore(new Database(config.dbPath, 2000));
    const app1 = await openAppAsync({ config, storeOverride: store1, worker: false, logger: first.logger });
    const eventKeyset = JSON.parse(readFileSync(join(config.keyDir, "matter-events", "keyset.json"), "utf8")) as { keys: { keyId: string }[] };
    const eventKeyId = eventKeyset.keys[0]?.keyId as string;
    assert.ok(eventKeyId?.startsWith("ed25519:"));
    // Recorded at startup — before any Postgres gate could attach (this
    // app runs on a SqliteStore, so no gate ever attaches).
    const history = readEventKeyHistory(eventKeyHistoryPath(config.keyDir));
    assert.ok(history.some((k) => k.keyId === eventKeyId), "the event signer's public metadata must be in event-key-history.json after startup");
    // The mint was announced loudly, naming the key.
    assert.ok(
      first.warns.some((w) => w.includes("NEW SIGNING KEY CREATED") && w.includes(eventKeyId)),
      `expected a NEW SIGNING KEY warning naming ${eventKeyId}, got: ${JSON.stringify(first.warns)}`,
    );
    await app1.close();
    await store1.close().catch(() => undefined);

    // Second startup over the same keyDir: the key already exists, so
    // nothing is minted and nothing is announced — and the recorded
    // history still validates the signer silently.
    const second = captureLogger();
    const store2 = new SqliteStore(new Database(config.dbPath, 2000));
    const app2 = await openAppAsync({ config, storeOverride: store2, worker: false, logger: second.logger });
    assert.equal(second.warns.some((w) => w.includes("NEW SIGNING KEY CREATED")), false, "an existing key must not be announced as newly created");
    assert.equal(second.warns.some((w) => w.includes("startup trust check")), false, "a recorded signer must pass startup validation silently");
    await app2.close();
    await store2.close().catch(() => undefined);
  } finally {
    restore();
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 4. Startup validation catches an unrecorded signer ---------------------

test("assertEventSignerTrusted catches a signer absent from the recorded trust set", () => {
  const signerDir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-signer-"));
  const keyDir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-keydir-"));
  try {
    const signer = KeyStore.initialize(signerDir, null, new Date().toISOString()).store;
    const cap = captureLogger();
    // Dev posture: loud warning, no throw.
    assertEventSignerTrusted({ keyDir, keyId: signer.activeKeyId, production: false, log: cap.logger, signerKind: "file matter-event keystore" });
    assert.ok(cap.warns.some((w) => w.includes("startup trust check") && w.includes(signer.activeKeyId)), `expected a trust warning, got ${JSON.stringify(cap.warns)}`);
    // Production posture: startup error.
    assert.throws(
      () => assertEventSignerTrusted({ keyDir, keyId: signer.activeKeyId, production: true, log: cap.logger, signerKind: "file matter-event keystore" }),
      /refusing to start in production/,
    );
    // Recording the signer (what startup does for the signer actually
    // used) makes the same validation pass silently.
    const cap2 = captureLogger();
    const outcome = recordLocalEventSignerAtStartup({
      keyDir,
      signer,
      created: false,
      issuer: "Test (synthetic)",
      nowIso: new Date().toISOString(),
      production: false,
      log: cap2.logger,
    });
    assert.equal(outcome.recorded, true);
    assert.equal(cap2.warns.length, 0, `a recorded signer must validate silently, got ${JSON.stringify(cap2.warns)}`);
    assert.ok(readEventKeyHistory(eventKeyHistoryPath(keyDir)).some((k) => k.keyId === signer.activeKeyId));
  } finally {
    rmSync(signerDir, { recursive: true, force: true });
    rmSync(keyDir, { recursive: true, force: true });
  }
});

test("a minted key is announced with its key ID and its history-only verifiability", () => {
  const signerDir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-mint-"));
  const keyDir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-mintkd-"));
  try {
    const signer = KeyStore.initialize(signerDir, null, new Date().toISOString()).store;
    const cap = captureLogger();
    const outcome = recordLocalEventSignerAtStartup({
      keyDir,
      signer,
      created: true,
      issuer: "Test (synthetic)",
      nowIso: new Date().toISOString(),
      production: false,
      log: cap.logger,
    });
    assert.equal(outcome.created, true);
    assert.equal(outcome.recorded, true);
    const announcement = cap.warns.find((w) => w.includes("NEW SIGNING KEY CREATED"));
    assert.ok(announcement, `expected the mint announcement, got ${JSON.stringify(cap.warns)}`);
    assert.ok(announcement.includes(signer.activeKeyId), "the announcement names the key ID");
    assert.ok(announcement.includes("verify only against that event-key history"), "the announcement states the history-only verifiability");
  } finally {
    rmSync(signerDir, { recursive: true, force: true });
    rmSync(keyDir, { recursive: true, force: true });
  }
});

test("an unrecordable signer is a production startup error and a loud dev warning", () => {
  const signerDir = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-bad-"));
  const scratch = mkdtempSync(join(tmpdir(), "aletheia-startup-trust-badkd-"));
  try {
    const signer = KeyStore.initialize(signerDir, null, new Date().toISOString()).store;
    // A "keyDir" that is a regular file: the history path beneath it can
    // never be written, so persistence deterministically fails.
    const fileKeyDir = join(scratch, "not-a-directory");
    writeFileSync(fileKeyDir, "occupied");
    assert.throws(
      () => recordLocalEventSignerAtStartup({
        keyDir: fileKeyDir, signer, created: false, issuer: "Test (synthetic)",
        nowIso: new Date().toISOString(), production: true, log: captureLogger().logger,
      }),
      /could not be recorded/,
    );
    const cap = captureLogger();
    const outcome = recordLocalEventSignerAtStartup({
      keyDir: fileKeyDir, signer, created: false, issuer: "Test (synthetic)",
      nowIso: new Date().toISOString(), production: false, log: cap.logger,
    });
    assert.equal(outcome.recorded, false);
    assert.ok(cap.warns.some((w) => w.includes("could not be persisted")), `expected a persistence warning, got ${JSON.stringify(cap.warns)}`);
    assert.ok(cap.warns.some((w) => w.includes("startup trust check")), `expected a trust warning, got ${JSON.stringify(cap.warns)}`);
  } finally {
    rmSync(signerDir, { recursive: true, force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
});
