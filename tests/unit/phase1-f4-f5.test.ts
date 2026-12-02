// SPDX-License-Identifier: MPL-2.0
// v23 Phase 1 (F4/F5) attack tests. Written as attacks first: production
// startup with a file signer, a package signed by a key the root never
// certified, and a key used outside its purpose must all FAIL; the fixes
// above make them fail for the right reason, and v2 back-compat still passes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { generateKeyPairSync, sign as edSign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { AwsKmsEd25519Signer, FileKeyStoreAsyncSigner, FileKeyStoreSigner, signerForKeyStore, signerFromConfig } from "../../src/server/crypto/signer.js";
import { startTestTsaServer, TsaClient } from "../../src/server/crypto/tsa.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { KeyServiceSigner, startKeyService, type KeyServiceHandle } from "../../src/server/crypto/key-service.js";
import { TestRootSigner, entryFor, signKeysetStatement, verifyKeysetStatement } from "../../src/server/crypto/keyset.js";
import { signPayloadForPurpose, verifyEnvelope } from "../../src/server/crypto/signing.js";
import { loadConfig } from "../../src/server/config.js";
import { jsonLogger, type AppContext } from "../../src/server/context.js";
import { openAppAsync } from "../../src/server/app.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { clearAsyncEventSignerCache } from "../../src/server/events.js";
import { buildEvidencePackageV2 } from "../../src/server/proofspine/export-v2.js";
import { verifySignedTreeHead } from "../../src/server/proofspine/transparency-log.js";
import { FileTransport } from "../../src/server/transports/transports.js";
import { ManualClock } from "../../src/server/util.js";
import { verifyPackage } from "../../core/verify-core.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { if (existsSync(join(dir, "package.json"))) return dir; dir = dirname(dir); }
  throw new Error("repo root not found");
}
const ROOT = findRoot();
const NOW = "2026-12-01T00:00:00.000Z";
function tempKeyStore() {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-phase1-"));
  return KeyStore.initialize(join(dir, "keys"), null, NOW).store;
}
function withProduction<T>(fn: () => T): T {
  const prev = process.env["NODE_ENV"]; process.env["NODE_ENV"] = "production";
  try { return fn(); } finally { if (prev === undefined) delete process.env["NODE_ENV"]; else process.env["NODE_ENV"] = prev; }
}

test("F4: production guard refuses a file signer at every construction site", async () => {
  const ks = tempKeyStore();
  withProduction(() => {
    assert.throws(() => signerFromConfig({ backend: "file", fileStore: ks }), /refusing file keystore in production/);
    assert.throws(() => signerForKeyStore(ks), /refusing file keystore in production/);
  });
  // App startup site (app.ts): production + no key service/KMS/PKCS#11 -> refuse.
  const dir = mkdtempSync(join(tmpdir(), "aletheia-phase1-app-"));
  const config = loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" }, { cookieSecure: false });
  const store = new SqliteStore(new Database(config.dbPath, 2000));
  const prev = process.env["NODE_ENV"]; process.env["NODE_ENV"] = "production";
  const prevKs = process.env["KEY_SERVICE_URL"]; delete process.env["KEY_SERVICE_URL"];
  try {
    await assert.rejects(() => openAppAsync({ config, storeOverride: store, worker: false }), /refusing file keystore in production/);
  } finally {
    if (prev === undefined) delete process.env["NODE_ENV"]; else process.env["NODE_ENV"] = prev;
    if (prevKs !== undefined) process.env["KEY_SERVICE_URL"] = prevKs;
    await store.close().catch(() => undefined);
  }
});

test("F4: Replit demo configuration routes signing through the key service, no file signer", () => {
  const script = readFileSync(join(ROOT, "deploy", "replit-run.sh"), "utf8");
  assert.match(script, /demo-key-service\.mjs/);
  assert.match(script, /KEY_SERVICE_/);
  assert.match(script, /NODE_ENV="\$\{NODE_ENV:-production\}"/);
  assert.doesNotMatch(script, /ALETHEIA_SIGNING_BACKEND=file/);
  assert.ok(script.indexOf("demo-key-service") < script.lastIndexOf("npm run start"), "key service starts before the app");
});

test("F4: AWS KMS Ed25519 adapter signs via a stub KMS endpoint (live AWS blocked on OWNER account)", async () => {
  const pair = generateKeyPairSync("ed25519");
  const jwk = pair.publicKey.export({ format: "jwk" }) as { x: string };
  const raw = Buffer.from(jwk.x, "base64url");
  // Minimal SPKI DER: fixed Ed25519 prefix + raw key.
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]);
  const seen: Record<string, unknown>[] = [];
  const server = createServer((req, res) => {
    let data = ""; req.on("data", (c) => { data += c; });
    req.on("end", () => {
      const body = JSON.parse(data) as Record<string, unknown>; seen.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      if ((req.headers["x-amz-target"] as string)?.includes("GetPublicKey")) res.end(JSON.stringify({ PublicKey: spki.toString("base64"), KeySpec: "ECC_NIST_EDWARDS25519" }));
      else res.end(JSON.stringify({ Signature: edSign(null, Buffer.from(String(body["Message"]), "base64"), pair.privateKey).toString("base64") }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  try {
    const addr = server.address() as { port: number };
    const kms = new AwsKmsEd25519Signer({ keyId: "alias/aletheia-test", endpoint: `http://127.0.0.1:${addr.port}/` });
    assert.equal(await kms.initialize(), true);
    const msg = new TextEncoder().encode("phase1 aws kms stub test");
    const { signature } = await kms.signAsync(msg);
    assert.equal(signature.length, 64);
    assert.equal(seen[1]?.["SigningAlgorithm"], "ED25519_SHA_512");
    assert.equal(seen[1]?.["MessageType"], "RAW");
  } finally { await new Promise<void>((ok) => server.close(() => ok())); }
});

test("F5: root-signed keyset certifies a release key; uncertified and purpose-violating keys fail (JS verifier)", async () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
  const trusted = JSON.parse(readFileSync(join(ROOT, "evidence", "v18", "synthetic-v17-public-keys.json"), "utf8"));
  const root = new TestRootSigner(); // TEST-ONLY root, generated at test time
  const entries = (trusted.keys as { keyId: string }[]).map((k) => entryFor(trusted.keys.find((x: { keyId: string }) => x.keyId === k.keyId), "release"));
  const stmt = signKeysetStatement(root, { issuer: "TEST-ONLY", issuedAt: NOW, entries });
  assert.equal(verifyKeysetStatement(stmt, stmt.rootFingerprint).valid, true);
  // Certified package verifies under --root-fingerprint mode.
  const ok = await verifyPackage(structuredClone(pkg), { keysetStatement: stmt, rootFingerprint: stmt.rootFingerprint });
  assert.equal(ok.valid, true, JSON.stringify(ok.checks.filter((c: { severity: string }) => c.severity === "error")));
  // Uncertified: drop one entry — signatures by that key must fail.
  const partial = signKeysetStatement(root, { issuer: "TEST-ONLY", issuedAt: NOW, entries: entries.slice(1) });
  const bad = await verifyPackage(structuredClone(pkg), { keysetStatement: partial, rootFingerprint: partial.rootFingerprint });
  assert.equal(bad.valid, false);
  // Purpose violation: certify the same keys for checkpoint only.
  const wrongPurpose = signKeysetStatement(root, { issuer: "TEST-ONLY", issuedAt: NOW, entries: entries.map((e) => ({ ...e, purpose: "checkpoint" as const })) });
  const violated = await verifyPackage(structuredClone(pkg), { keysetStatement: wrongPurpose, rootFingerprint: wrongPurpose.rootFingerprint });
  assert.equal(violated.valid, false);
  assert.ok(JSON.stringify(violated.checks).includes("KEY_PURPOSE_VIOLATION"), JSON.stringify(violated.checks.slice(0, 5)));
  // Wrong root pin fails.
  const wrongPin = await verifyPackage(structuredClone(pkg), { keysetStatement: stmt, rootFingerprint: "00".repeat(32) });
  assert.equal(wrongPin.valid, false);
  // v2/v1 back-compat: the same package via --trusted-keys still verifies.
  const legacy = await verifyPackage(structuredClone(pkg), { trustedKeys: trusted });
  assert.equal(legacy.valid, true);
});

test("F5: purpose-bound signing — a checkpoint-domain signature is not a release signature (server side)", () => {
  const ks = tempKeyStore();
  const payload = { schema: "aletheia.verification-manifest/v2", x: 1 };
  const env = signPayloadForPurpose(ks, payload, NOW, "checkpoint");
  // The signing key is presented as release-certified: purpose mismatch.
  const releaseKeys = ks.list().map((k) => ({ ...k, purpose: "release" }));
  assert.equal(verifyEnvelope(env, releaseKeys).reason, "KEY_PURPOSE_VIOLATION");
  const checkpointKeys = ks.list().map((k) => ({ ...k, purpose: "checkpoint" }));
  assert.equal(verifyEnvelope(env, checkpointKeys).reason, "KEY_PURPOSE_VIOLATION"); // schema is a release record
});

// ---------------------------------------------------------------------------
// F4 positive paths (CI #141 / #142): production WITH a remote backend
// configured must WORK — startup succeeds and the evidence-package export
// succeeds — while the refusal tests above cover production without one.
// The key service is a REAL SoftHSM2-backed service (same provisioning as
// tests/unit/key-service.test.ts; TEST-ONLY PINs, temp token).

const KS_LIBRARY = "/usr/lib/softhsm/libsofthsm2.so";
const KS_PIN = "4242";
const KS_SO_PIN = "4343";
const KS_AUTH = "phase1-test-bearer-token-do-not-use-in-production";
let ksWorkDir = "";
let ksService: KeyServiceHandle | null = null;

before(async () => {
  ksWorkDir = mkdtempSync(join(tmpdir(), "aletheia-phase1-ks-"));
  mkdirSync(join(ksWorkDir, "tokens"), { recursive: true });
  writeFileSync(
    join(ksWorkDir, "softhsm2.conf"),
    `directories.tokendir = ${join(ksWorkDir, "tokens")}\nobjectstore.backend = file\nlog.level = ERROR\nslots.phantom = false\nslots.removable = false\n`,
  );
  process.env["SOFTHSM2_CONF"] = join(ksWorkDir, "softhsm2.conf");
  const env = { ...process.env, SOFTHSM2_CONF: join(ksWorkDir, "softhsm2.conf") };
  const initOut = execFileSync(
    "softhsm2-util",
    ["--init-token", "--slot", "0", "--label", "phase1-test-token", "--pin", KS_PIN, "--so-pin", KS_SO_PIN],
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

/** Production mode with the test key service configured; returns a restore function. */
function useProductionKeyService(svc: KeyServiceHandle | null = ksService): () => void {
  assert.ok(svc, "key service not started");
  const saved: Record<string, string | undefined> = {};
  const set = (k: string, v: string) => {
    saved[k] = process.env[k];
    process.env[k] = v;
  };
  set("NODE_ENV", "production");
  set("KEY_SERVICE_URL", svc.url);
  set("KEY_SERVICE_TOKEN", KS_AUTH);
  set("KEY_SERVICE_KEY_ID", svc.keyId);
  clearAsyncEventSignerCache();
  return () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    clearAsyncEventSignerCache();
  };
}

test("F4: production + key service configured -> app startup succeeds (openAppAsync)", async () => {
  assert.ok(ksService);
  const dir = mkdtempSync(join(tmpdir(), "aletheia-phase1-startup-"));
  const config = loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" }, { cookieSecure: false });
  // The release keystore exists before serve (deployment init creates it).
  KeyStore.initialize(config.keyDir, config.keyPassphrase, NOW);
  const store = new SqliteStore(new Database(config.dbPath, 2000));
  const restore = useProductionKeyService();
  try {
    const app = await openAppAsync({ config, storeOverride: store, worker: false });
    assert.ok(app.context.keystore.activeKeyId.startsWith("ed25519:"));
    await app.close();
  } finally {
    restore();
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("F4: production + key service configured -> evidence-package export succeeds; tree head signed by the key service", async () => {
  assert.ok(ksService);
  const dir = mkdtempSync(join(tmpdir(), "aletheia-phase1-export-"));
  const config = loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    {
      passwordHash: { N: 1024, r: 8, p: 1 },
      cookieSecure: false,
      runWorkerInProcess: false,
      dbBusyTimeoutMs: 2000,
      sessionTtlMinutes: 7 * 24 * 60,
      sessionIdleMinutes: 24 * 60,
      institutionName: "Test Legal Aid (synthetic)",
    },
  );
  // WP2: the export signs through the key service, whose key is valid
  // from the service's real start time — the app clock must not precede
  // it (SIGNED_OUTSIDE_KEY_VALIDITY), so this test clocks from real now.
  const clock = new ManualClock(new Date().toISOString());
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(ROOT, "migrations"), NOW);
  const keystore = KeyStore.initialize(config.keyDir, null, NOW).store;
  const eventKeys = KeyStore.initialize(join(config.keyDir, "matter-events"), null, NOW).store;
  const store = new SqliteStore(db);
  store.bindMatterEventSigner(eventKeys);
  const app = {
    config,
    db,
    store,
    keystore,
    releaseSigner: new FileKeyStoreAsyncSigner(keystore),
    clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: new FileTransport(join(dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  try {
    await store.run(
      "INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)",
      "usr_cw_phase1",
      "cw-phase1@test.invalid",
      "Case Worker",
      NOW,
      NOW,
    );
    await store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", "usr_cw_phase1", "caseworker", "usr_cw_phase1", NOW);
    const matter = await createMatterAsync(
      app,
      { title: "Phase 1 production export matter", category: "housing", clientName: "Jordan Example", description: "Synthetic matter for the production export test.", isSynthetic: true },
      { kind: "user", userId: "usr_cw_phase1" },
    );
    const restore = useProductionKeyService(ksService);
    try {
      // WP2: a production app built by openAppAsync carries the key
      // service as its releaseSigner; this manual context models that by
      // attaching an initialised KeyServiceSigner before exporting.
      // The service is backed by the REAL SoftHSM2 token above: the
      // export's release records exceed 1024 bytes, which the provider
      // now signs single-shot via scripts/pkcs11-sign-helper.py (the
      // pkcs11-tool C_SignUpdate chunking limit that previously forced
      // this test onto a software test provider is fixed — see
      // tests/unit/pkcs11-provider-large-sign.test.ts).
      const prodClient = new KeyServiceSigner({ url: ksService!.url, authToken: KS_AUTH, keyId: ksService!.keyId });
      assert.equal(await prodClient.initialize(), true);
      (app as { releaseSigner: unknown }).releaseSigner = prodClient;
      const f6 = await productionExportInputs(keystore);
      const pkg = await buildEvidencePackageV2(app, matter.id, "full", "usr_cw_phase1", { tsaClients: f6.tsaClients, checkpoint: f6.checkpoint }).finally(() => f6.close());
      assert.ok(pkg.transparencyLog, "export must carry a transparency log entry");
      assert.equal(pkg.transparencyLog.sth.signature.keyId, ksService!.keyId, "tree head must be signed by the key service key, not the file keystore");
      const client = new KeyServiceSigner({ url: ksService!.url, authToken: KS_AUTH, keyId: ksService!.keyId });
      assert.equal(await client.initialize(), true);
      assert.equal(verifySignedTreeHead(pkg.transparencyLog.sth, client.activeKeyMetadata().publicKey), true);
      // WP2 (supersedes the ADR 037 residual): the manifest is now a
      // purpose-bound release signature by the key service, NOT the file
      // keystore — the residual sync path this comment used to record is
      // closed. Verified against the service key's public metadata.
      assert.equal(pkg.manifest.signature.keyId, ksService!.keyId);
      assert.equal(pkg.manifest.signature.purpose, "release");
      assert.equal(verifyEnvelope(pkg.manifest, [client.activeKeyMetadata()]).valid, true);
    } finally {
      restore();
    }
  } finally {
    await store.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
});
