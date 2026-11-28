// Aletheia ProofOS v21 — separate key service (V18-EVID-003).
//
// These tests run against a REAL SoftHSM2 token, provisioned fresh in a
// temp dir for this file (token + Ed25519 keypair via softhsm2-util /
// pkcs11-tool; TEST ONLY PINs, never committed, temp dir deleted after).
// The key service holds the signing key on that token through the real
// Pkcs11Signer + pkcs11-cli-provider; the application-side client holds
// only the URL, bearer token and public metadata.
//
// Proven here: (a) a tampered message is rejected, (b) the app process
// cannot export the private key (every export endpoint answers 403
// KEY_EXPORT_REFUSED, and the client object carries no private material),
// (c) key rotation + revocation end to end with the signed revocation
// list (old signatures rejected once the key is revoked, new key keeps
// signing, revoking the active key auto-rotates so the list stays
// signable), (d) unauthenticated requests are rejected, (e) the
// production guard refuses a file keystore when NODE_ENV=production and
// KEY_SERVICE_URL selects the key service instead.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { verify as edVerify, createPublicKey } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { KeyServiceSigner, startKeyService, type KeyServiceHandle } from "../../src/server/crypto/key-service.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { isKeyRevoked, verifyRevocationListSignature } from "../../src/server/crypto/revocation.js";
import { signerFromConfig, signerFromEnv } from "../../src/server/crypto/signer.js";
import { signPayloadAsync, verifyEnvelope } from "../../src/server/crypto/signing.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/). Avoids importing app.js, which pulls the whole server graph. */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();
const LIBRARY = "/usr/lib/softhsm/libsofthsm2.so";
const PIN = "4242";
const SO_PIN = "4343";
const AUTH_TOKEN = "ks-test-bearer-token-do-not-use-in-production";
const PROVIDER = join(ROOT, "dist", "src", "server", "crypto", "pkcs11-cli-provider.js");

let workDir = "";
let slot = 0;
let service: KeyServiceHandle | null = null;

function softEnv(): NodeJS.ProcessEnv {
  return { ...process.env, SOFTHSM2_CONF: join(workDir, "softhsm2.conf") };
}

before(async () => {
  workDir = mkdtempSync(join(tmpdir(), "aletheia-key-service-"));
  mkdirSync(join(workDir, "tokens"), { recursive: true });
  writeFileSync(
    join(workDir, "softhsm2.conf"),
    `directories.tokendir = ${join(workDir, "tokens")}\nobjectstore.backend = file\nlog.level = ERROR\nslots.phantom = false\nslots.removable = false\n`,
  );
  process.env["SOFTHSM2_CONF"] = join(workDir, "softhsm2.conf");
  const initOut = execFileSync(
    "softhsm2-util",
    ["--init-token", "--slot", "0", "--label", "ks-test-token", "--pin", PIN, "--so-pin", SO_PIN],
    { encoding: "utf8", env: softEnv() },
  ) as string;
  const slotMatch = /slot (\d+)/.exec(initOut);
  assert.ok(slotMatch, `could not parse slot id from softhsm2-util output: ${initOut}`);
  slot = Number(slotMatch[1]);
  // NB: the initial key uses id "01" deliberately — rotation used to
  // generate its first key with the same id "01", and sign() selected by
  // id only, so it sometimes signed with the old key (flaky BAD_SIGNATURE,
  // ADR 013). Rotation now uses a random id and sign() selects by
  // label+id; keep this id "01" so the regression stays covered.
  execFileSync(
    "pkcs11-tool",
    ["--module", LIBRARY, "--slot", String(slot), "--login", "--pin", PIN, "--keypairgen", "--key-type", "EC:edwards25519", "--usage-sign", "--label", "ks-key", "--id", "01"],
    { encoding: "utf8", env: softEnv(), stdio: "pipe" },
  );
  service = await startKeyService({
    libraryPath: LIBRARY,
    slot,
    pin: PIN,
    keyLabel: "ks-key",
    providerModulePath: PROVIDER,
    authToken: AUTH_TOKEN,
  });
});

after(async () => {
  if (service) await service.close();
  if (workDir) rmSync(workDir, { recursive: true, force: true });
  delete process.env["SOFTHSM2_CONF"];
});

function clientFor(keyId: string): KeyServiceSigner {
  if (!service) throw new Error("key service not started");
  return new KeyServiceSigner({ url: service.url, authToken: AUTH_TOKEN, keyId });
}

async function http(path: string, opts: { method?: string; token?: string | null; body?: unknown } = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!service) throw new Error("key service not started");
  const res = await fetch(`${service.url}${path}`, {
    method: opts.method ?? "GET",
    headers: {
      ...(opts.token === null ? {} : { authorization: `Bearer ${opts.token ?? AUTH_TOKEN}` }),
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

test("key service signs via SoftHSM2; the client holds no private key material", async () => {
  assert.ok(service);
  const signer = clientFor(service.keyId);
  assert.equal(await signer.initialize(), true);
  assert.equal(signer.activeKeyId, service.keyId);
  const message = Buffer.from("Aletheia ProofOS v21 key-service sign test.", "utf8");
  const { signature } = await signer.signAsync(message);
  assert.equal(signature.length, 64);
  const meta = signer.activeKeyMetadata();
  const pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: meta.publicKey }, format: "jwk" });
  assert.equal(edVerify(null, message, pub, signature), true);
  // No private material anywhere the app process can see: the client
  // object, its metadata, and the service's key listing.
  assert.equal(JSON.stringify(signer).includes("private"), false);
  const keys = await signer.listAsync();
  assert.equal(keys.length, 1);
  assert.equal("privateKey" in keys[0]!, false);
  assert.equal(JSON.stringify(keys).includes("private"), false);
  // The synchronous Signer interface is not available for a remote service.
  assert.throws(() => signer.sign(message), /asynchronous: use signAsync/);
});

test("(a) a tampered message is rejected", async () => {
  assert.ok(service);
  const signer = clientFor(service.keyId);
  await signer.initialize();
  const message = Buffer.from("matter-event attestation payload", "utf8");
  const envelope = await signPayloadAsync(signer, { schema: "aletheia.matter-event-attestation/v1", scope: "matter:test", seq: 1, eventId: "evt-test", eventHash: "00".repeat(32) }, new Date().toISOString());
  const keys = await signer.listAsync();
  assert.deepEqual(verifyEnvelope(envelope, keys), { valid: true, reason: "OK" });
  const tampered = JSON.parse(JSON.stringify(envelope)) as typeof envelope;
  (tampered.payload as { seq: number }).seq = 2;
  assert.deepEqual(verifyEnvelope(tampered, keys), { valid: false, reason: "BAD_SIGNATURE" });
  const { signature } = await signer.signAsync(message);
  const tamperedMessage = Buffer.from(message);
  tamperedMessage[0] = tamperedMessage[0]! ^ 0x01;
  assert.equal(signer.verify(tamperedMessage, signature), false);
});

test("(b) the app process cannot export the private key; unauthenticated requests fail", async () => {
  assert.ok(service);
  const getExport = await http(`/export/${encodeURIComponent(service.keyId)}`);
  assert.equal(getExport.status, 403);
  assert.equal(getExport.body["error"], "KEY_EXPORT_REFUSED");
  const postExport = await http("/export", { method: "POST", body: { keyId: service.keyId } });
  assert.equal(postExport.status, 403);
  assert.equal(postExport.body["error"], "KEY_EXPORT_REFUSED");
  const noAuth = await http("/keys", { token: null });
  assert.equal(noAuth.status, 401);
  const wrongAuth = await http("/keys", { token: "wrong-token" });
  assert.equal(wrongAuth.status, 401);
  const unknownKey = await http("/sign", { method: "POST", body: { keyId: "ed25519:00000000000000000000000000000000", messageB64u: Buffer.from("x").toString("base64url") } });
  assert.equal(unknownKey.status, 404);
});

test("(c) key rotation + revocation end to end with the signed revocation list", async () => {
  assert.ok(service);
  const oldKeyId = service.keyId;
  const oldSigner = clientFor(oldKeyId);
  await oldSigner.initialize();
  // An attestation signed by the old key before rotation.
  const oldEnvelope = await signPayloadAsync(
    oldSigner,
    { schema: "aletheia.matter-event-attestation/v1", scope: "matter:test", seq: 1, eventId: "evt-old", eventHash: "11".repeat(32) },
    new Date().toISOString(),
  );
  // Rotate: a fresh key is generated ON THE TOKEN; the old key retires.
  const rotated = await oldSigner.rotate();
  assert.notEqual(rotated.newKeyId, oldKeyId);
  assert.equal(rotated.retiredKeyId, oldKeyId);
  const keysAfterRotate = await oldSigner.listAsync();
  assert.equal(keysAfterRotate.find((k) => k.keyId === oldKeyId)?.status, "retired");
  assert.equal(keysAfterRotate.find((k) => k.keyId === rotated.newKeyId)?.status, "active");
  // The retired key no longer signs.
  await assert.rejects(oldSigner.signAsync(Buffer.from("after rotation")), /KEY_NOT_ACTIVE/);
  // The new key signs.
  const newSigner = clientFor(rotated.newKeyId);
  assert.equal(await newSigner.initialize(), true);
  const newEnvelope = await signPayloadAsync(
    newSigner,
    { schema: "aletheia.matter-event-attestation/v1", scope: "matter:test", seq: 2, eventId: "evt-new", eventHash: "22".repeat(32) },
    new Date().toISOString(),
  );
  const keysNow = await newSigner.listAsync();
  assert.deepEqual(verifyEnvelope(newEnvelope, keysNow), { valid: true, reason: "OK" });
  // Revoke the old key: the list is signed by the new active key.
  const list = await newSigner.revoke(oldKeyId, "v21 key-service test revocation");
  assert.equal(isKeyRevoked(list, oldKeyId), true);
  assert.equal(isKeyRevoked(list, rotated.newKeyId), false);
  const checked = verifyRevocationListSignature(list, keysNow);
  assert.deepEqual(checked, { valid: true, reason: "OK" });
  // The old attestation is now rejected; the new one still verifies.
  const keysRevoked = await newSigner.listAsync();
  assert.equal(keysRevoked.find((k) => k.keyId === oldKeyId)?.status, "revoked");
  assert.deepEqual(verifyEnvelope(oldEnvelope, keysRevoked), { valid: false, reason: "KEY_REVOKED" });
  assert.deepEqual(verifyEnvelope(newEnvelope, keysRevoked), { valid: true, reason: "OK" });
  // The service's published list agrees.
  const published = await newSigner.verifyRevocationList(keysRevoked);
  assert.equal(published.valid, true);
  assert.equal(isKeyRevoked(published.list, oldKeyId), true);
  // Revoking the ACTIVE key auto-rotates first, so the list stays signable.
  const secondRotation = await newSigner.revoke(rotated.newKeyId, "revoke the active key");
  assert.equal(isKeyRevoked(secondRotation, rotated.newKeyId), true);
  const keysFinal = await newSigner.listAsync();
  const live = keysFinal.find((k) => k.status === "active");
  assert.ok(live, "a live active key must exist after revoking the active key");
  assert.notEqual(live.keyId, rotated.newKeyId);
  const liveSigner = clientFor(live.keyId);
  assert.equal(await liveSigner.initialize(), true);
  const liveEnvelope = await signPayloadAsync(
    liveSigner,
    { schema: "aletheia.matter-event-attestation/v1", scope: "matter:test", seq: 3, eventId: "evt-live", eventHash: "33".repeat(32) },
    new Date().toISOString(),
  );
  assert.deepEqual(verifyEnvelope(liveEnvelope, keysFinal), { valid: true, reason: "OK" });
});

test("production guard refuses a file keystore; KEY_SERVICE_URL selects the key service", async () => {
  const svc = service;
  assert.ok(svc);
  const dir = mkdtempSync(join(tmpdir(), "aletheia-key-service-guard-"));
  try {
    const { store } = KeyStore.initialize(dir, null, new Date().toISOString());
    const prev = process.env["NODE_ENV"];
    process.env["NODE_ENV"] = "production";
    try {
      assert.throws(() => signerFromConfig({ backend: "file", fileStore: store }), /refusing file keystore in production/);
      // The key-service backend is still selectable in production.
      const ks = signerFromConfig({
        backend: "key-service",
        keyService: { url: svc.url, authToken: AUTH_TOKEN, keyId: svc.keyId },
      });
      assert.equal(ks.backend, "key-service");
    } finally {
      if (prev === undefined) delete process.env["NODE_ENV"];
      else process.env["NODE_ENV"] = prev;
    }
    const fromEnv = signerFromEnv({
      ...process.env,
      KEY_SERVICE_URL: svc.url,
      KEY_SERVICE_TOKEN: AUTH_TOKEN,
      KEY_SERVICE_KEY_ID: svc.keyId,
    });
    assert.equal(fromEnv.backend, "key-service");
    assert.equal(await fromEnv.signer.initialize(), true);
    const unset = signerFromEnv({ ...process.env, KEY_SERVICE_URL: "" });
    assert.deepEqual(unset, { backend: "file", signer: null });
    assert.throws(
      () => signerFromEnv({ ...process.env, KEY_SERVICE_URL: svc.url, KEY_SERVICE_KEY_ID: svc.keyId }),
      /KEY_SERVICE_TOKEN or KEY_SERVICE_KEY_ID is missing/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bind host: loopback default refuses other local addresses; host 0.0.0.0 accepts them", async () => {
  // Regression test for the CI docker failure (runs #19/#20): the key
  // service binds 127.0.0.1 by default, and a socket bound to 127.0.0.1
  // refuses connections addressed to any other local address — so a
  // container reaching the host as host.docker.internal (the bridge
  // gateway IP) can never connect, and `init` fails with
  // EVENT_SIGNING_UNAVAILABLE. Binding 0.0.0.0 is the fix the CI
  // launcher opts into. 127.0.0.2 is the loopback stand-in for "another
  // local address": no container is needed to prove the socket semantics.
  assert.ok(service);
  const port = new URL(service.url).port;
  const refused = await fetch(`http://127.0.0.2:${port}/health`, { signal: AbortSignal.timeout(5000) }).then(
    () => "connected",
    (e: unknown) => (e as Error).cause ?? e,
  );
  assert.ok(
    refused instanceof Error && (refused as NodeJS.ErrnoException).code === "ECONNREFUSED",
    `loopback-bound service must refuse 127.0.0.2, got: ${String(refused)}`,
  );
  const wide = await startKeyService({
    libraryPath: LIBRARY,
    slot,
    pin: PIN,
    keyLabel: "ks-key",
    providerModulePath: PROVIDER,
    authToken: AUTH_TOKEN,
    host: "0.0.0.0",
  });
  try {
    const widePort = new URL(wide.url).port;
    const res = await fetch(`http://127.0.0.2:${widePort}/health`, { signal: AbortSignal.timeout(5000) });
    assert.equal(res.status, 200);
  } finally {
    await wide.close();
  }
});
