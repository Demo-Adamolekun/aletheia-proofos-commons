// Aletheia ProofOS v21 — ADVERSARIAL key-service review.
//
// The real key service talks to a PKCS#11 token (SoftHSM). These tests
// drive the REAL startKeyService / KeyServiceClient against a fake
// in-memory provider module (written to a temp dir at test time) that
// implements the same provider interface (openSession/findKey/sign/
// closeSession/generateKeyPair) — no SoftHSM, no hardware, no private key
// material ever leaves the provider.
//
// Run (do NOT run the full suite or a build in the shared repo):
//   ./node_modules/.bin/esbuild tests/adversarial/key-service-adversarial-v21.test.ts \
//     --bundle --platform=node --format=esm \
//     --outfile=/tmp/advrun/key-service-adversarial-v21.test.mjs
//   ALETHEIA_REPO_ROOT=$PWD node --test /tmp/advrun/key-service-adversarial-v21.test.mjs
// (The repo pipeline compiles this file with tsc to dist/ instead.)
//
// NOTE (coordinator, 2026-11-23): the rotation flake recorded in ADR 012
// is already diagnosed and FIXED in source (ADR 013) and is covered by the
// existing test (c) in tests/unit/key-service.test.ts — this file does NOT
// re-test it and does NOT touch pkcs11-cli-provider.ts or key-service.ts.
// NOTE (coordinator, 2026-11-23, ADR 015): observation D from the crypto
// review — KeyServiceSigner.initialize() trusted the server-provided
// keyId — IS fixed in key-service.ts (derive-and-compare) and IS covered
// by the last test in this file.

import assert from "node:assert/strict";
import { generateKeyPairSync, createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { KeyServiceSigner, startKeyService, type KeyServiceHandle } from "../../src/server/crypto/key-service.js";
import { signPayloadAsync, verifyEnvelope } from "../../src/server/crypto/signing.js";

const AUTH_TOKEN = "adv-test-token-please-rotate";
const B64U = (s: string) => Buffer.from(s, "utf8").toString("base64url");

// Fake in-memory PKCS#11 provider: Ed25519 keys live in a module-local
// Map, never in a file, and are addressed by label exactly as the CLI
// provider is addressed (label + id). Pre-provisions the "adv-key" the
// service expects at startup.
const PROVIDER_SRC = [
  'import { generateKeyPairSync, sign as edSign, createHash } from "node:crypto";',
  "const keys = new Map();",
  'function keyIdFor(raw) { return "ed25519:" + createHash("sha256").update(raw).digest("hex").slice(0, 32); }',
  'function rawOf(pub) { const jwk = pub.export({ format: "jwk" }); return Buffer.from(jwk.x, "base64url"); }',
  "export function openSession(_lib, _slot, _pin) { return {}; }",
  "export function findKey(_session, label) {",
  "  const e = keys.get(label);",
  '  if (!e) throw new Error("fake provider: no key labelled " + label);',
  "  return { keyId: e.keyId, publicKeyRaw: e.publicKeyRaw, id: e.id, label };",
  "}",
  "export function sign(_session, keyHandle, message) {",
  "  const e = keys.get(keyHandle.label);",
  '  if (!e) throw new Error("fake provider: unknown key handle");',
  "  return edSign(null, message, e.privateKey);",
  "}",
  "export function closeSession(_s) {}",
  "export function generateKeyPair(_session, label, id) {",
  "  const pair = generateKeyPairSync(\"ed25519\");",
  "  const raw = rawOf(pair.publicKey);",
  "  keys.set(label, { privateKey: pair.privateKey, publicKeyRaw: raw, keyId: keyIdFor(raw), id });",
  "  return { id, label };",
  "}",
  'generateKeyPair({}, "adv-key", "01");',
].join("\n");

interface StartedService {
  service: KeyServiceHandle;
  dir: string;
  client(): KeyServiceSigner;
}

async function startService(): Promise<StartedService> {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-adv-key-svc-"));
  const providerPath = join(dir, "fake-provider.mjs");
  writeFileSync(providerPath, PROVIDER_SRC);
  const service = await startKeyService({
    libraryPath: "/nonexistent/libsofthsm2.so",
    slot: 0,
    pin: "test-pin",
    keyLabel: "adv-key",
    providerModulePath: providerPath,
    authToken: AUTH_TOKEN,
  });
  return {
    service,
    dir,
    client: () => new KeyServiceSigner({ url: service.url, keyId: service.keyId, authToken: AUTH_TOKEN }),
  };
}

async function http(
  url: string,
  init?: RequestInit,
): Promise<{ status: number; text: string; json: any }> {
  const res = await fetch(url, init);
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON body; leave null.
  }
  return { status: res.status, text, json };
}

const auth = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}` });
const jsonHeaders = (token: string): Record<string, string> => ({ ...auth(token), "content-type": "application/json" });

test("key service: sign/verify round trip; tampered message rejected; client holds no private material", async (t) => {
  const { service, dir, client } = await startService();
  t.after(async () => {
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const c = client();
  assert.equal(await c.initialize(), true);
  const msg = new TextEncoder().encode("adversarial test message");
  const sig = await c.signAsync(msg);
  assert.equal(sig.keyId, service.keyId);
  assert.equal(c.verify(msg, sig.signature), true);
  assert.equal(c.verify(new TextEncoder().encode("adversarial test messagf"), sig.signature), false, "tampered message verified");
  // The service key's validFrom is its start time (wall clock), so sign
  // with a current timestamp, not a fixed 2026-06 date.
  const nowIso = new Date().toISOString();
  const env = await signPayloadAsync(c, { schema: "aletheia.test/v1", value: "hello" }, nowIso);
  const keys = await c.listAsync();
  assert.deepEqual(verifyEnvelope(env, keys), { valid: true, reason: "OK" });
  const dumped = JSON.stringify({ client: c, keys });
  assert.ok(!/privateKey/i.test(dumped), "client state must not contain private key material");
  assert.ok(keys.every((k) => !("privateKey" in k)), "listed key metadata must not contain a private key");
});

test("key service: private key export is refused on every path and method", async (t) => {
  const { service, dir } = await startService();
  t.after(async () => {
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const [method, path] of [
    ["GET", "/export"],
    ["GET", "/export/abc"],
    ["GET", "/export/"],
    ["POST", "/export"],
    ["PUT", "/export"],
    ["DELETE", "/export"],
    ["POST", "/export/abc"],
  ] as const) {
    const r = await http(`${service.url}${path}`, { method, headers: auth(AUTH_TOKEN) });
    assert.equal(r.status, 403, `${method} ${path} returned ${r.status}: ${r.text}`);
    assert.equal(r.json?.error, "KEY_EXPORT_REFUSED", `${method} ${path}: ${r.text}`);
  }
  // Unauthenticated requests fail closed before the export check.
  const unauth = await http(`${service.url}/export`);
  assert.equal(unauth.status, 401, `/export without a token returned ${unauth.status}`);
  const wrongToken = await http(`${service.url}/export`, { headers: auth("wrong-token") });
  assert.equal(wrongToken.status, 401);
  const unauthKeys = await http(`${service.url}/keys`);
  assert.equal(unauthKeys.status, 401);
  const wrongKeys = await http(`${service.url}/keys`, { headers: auth("wrong-token") });
  assert.equal(wrongKeys.status, 401);
  // The one public endpoint is /health, and it exposes no key material.
  const health = await http(`${service.url}/health`);
  assert.equal(health.status, 200);
  assert.ok(!/privateKey/i.test(health.text));
});

test("key service: retired key cannot sign, revoked key cannot sign, unknown key 404s", async (t) => {
  const { service, dir, client } = await startService();
  t.after(async () => {
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const c = client();
  assert.equal(await c.initialize(), true);
  const oldKeyId = service.keyId;
  const rotated = await c.rotate();
  assert.notEqual(rotated.newKeyId, oldKeyId);
  assert.equal(rotated.retiredKeyId, oldKeyId);
  const msgB64u = B64U("adversarial test message");
  // Retired key: client-side and HTTP-side.
  const oldClient = new KeyServiceSigner({ url: service.url, keyId: oldKeyId, authToken: AUTH_TOKEN });
  assert.equal(await oldClient.initialize(), true, "retired key metadata must still be fetchable");
  await assert.rejects(() => oldClient.signAsync(new TextEncoder().encode("x")), /KEY_NOT_ACTIVE/, "retired key signed via the client");
  const retiredRes = await http(`${service.url}/sign`, {
    method: "POST",
    headers: jsonHeaders(AUTH_TOKEN),
    body: JSON.stringify({ keyId: oldKeyId, messageB64u: msgB64u }),
  });
  assert.equal(retiredRes.status, 403, `retired key /sign returned ${retiredRes.status}: ${retiredRes.text}`);
  assert.equal(retiredRes.json?.error, "KEY_NOT_ACTIVE");
  // Revoke the retired key; it must now be refused as revoked, not merely inactive.
  await c.revoke(oldKeyId, "adversarial test revocation");
  const revokedRes = await http(`${service.url}/sign`, {
    method: "POST",
    headers: jsonHeaders(AUTH_TOKEN),
    body: JSON.stringify({ keyId: oldKeyId, messageB64u: msgB64u }),
  });
  assert.equal(revokedRes.status, 403, `revoked key /sign returned ${revokedRes.status}: ${revokedRes.text}`);
  assert.equal(revokedRes.json?.error, "KEY_REVOKED");
  await assert.rejects(() => oldClient.signAsync(new TextEncoder().encode("x")), /KEY_REVOKED/, "revoked key signed via the client");
  // Unknown key: 404, not a signing attempt.
  const unknownRes = await http(`${service.url}/sign`, {
    method: "POST",
    headers: jsonHeaders(AUTH_TOKEN),
    body: JSON.stringify({ keyId: "ed25519:00000000000000000000000000000000", messageB64u: msgB64u }),
  });
  assert.equal(unknownRes.status, 404, `unknown key /sign returned ${unknownRes.status}`);
  assert.equal(unknownRes.json?.error, "UNKNOWN_KEY");
  // The new key still signs and verifies. Note: rotate() does NOT repoint
  // the client — it keeps the key it was configured with, so a fresh
  // client for the new keyId is required (see key-service.ts).
  const newClient = new KeyServiceSigner({ url: service.url, keyId: rotated.newKeyId, authToken: AUTH_TOKEN });
  assert.equal(await newClient.initialize(), true);
  const sig = await newClient.signAsync(new TextEncoder().encode("after rotation"));
  assert.equal(newClient.verify(new TextEncoder().encode("after rotation"), sig.signature), true);
});

test("key service: rotation + revocation end to end (fake token backend)", async (t) => {
  const { service, dir, client } = await startService();
  t.after(async () => {
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const c = client();
  assert.equal(await c.initialize(), true);
  const nowIso = new Date().toISOString();
  const envBefore = await signPayloadAsync(c, { schema: "aletheia.test/v1", value: "before-rotation" }, nowIso);
  const rotated = await c.rotate();
  const keysAfterRotate = await c.listAsync();
  assert.deepEqual(
    verifyEnvelope(envBefore, keysAfterRotate),
    { valid: true, reason: "OK" },
    "records signed before rotation must stay verifiable after rotation",
  );
  const list = await c.revoke(rotated.retiredKeyId, "adversarial test revocation");
  assert.equal(list.entries.some((e) => e.keyId === rotated.retiredKeyId), true, "revocation list must name the revoked key");
  const keysAfterRevoke = await c.listAsync();
  const res = verifyEnvelope(envBefore, keysAfterRevoke);
  assert.equal(res.valid, false, "envelope from a revoked key must stop verifying");
  assert.equal(res.reason, "KEY_REVOKED");
  // The rotated-in key signs (via a fresh client for the new keyId).
  const newClient = new KeyServiceSigner({ url: service.url, keyId: rotated.newKeyId, authToken: AUTH_TOKEN });
  assert.equal(await newClient.initialize(), true);
  const envAfter = await signPayloadAsync(newClient, { schema: "aletheia.test/v1", value: "after-rotation" }, new Date().toISOString());
  assert.equal(envAfter.signature.keyId, rotated.newKeyId);
  assert.deepEqual(verifyEnvelope(envAfter, keysAfterRevoke), { valid: true, reason: "OK" });
});

test("key service: revoking the active key auto-rotates and the service keeps signing", async (t) => {
  const { service, dir, client } = await startService();
  t.after(async () => {
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const c = client();
  assert.equal(await c.initialize(), true);
  await c.revoke(service.keyId, "adversarial test revocation of the active key");
  const keys = await c.listAsync();
  const live = keys.find((k) => k.status === "active" && k.keyId !== service.keyId);
  assert.ok(live, "a new key must become active after revoking the active key");
  const liveClient = new KeyServiceSigner({ url: service.url, keyId: live.keyId, authToken: AUTH_TOKEN });
  assert.equal(await liveClient.initialize(), true);
  const msg = new TextEncoder().encode("after auto-rotate");
  const sig = await liveClient.signAsync(msg);
  assert.equal(liveClient.verify(msg, sig.signature), true);
  // The revoked former active key cannot sign any more, via either path.
  await assert.rejects(() => c.signAsync(msg), /KEY_REVOKED/);
  const r = await http(`${service.url}/sign`, {
    method: "POST",
    headers: jsonHeaders(AUTH_TOKEN),
    body: JSON.stringify({ keyId: service.keyId, messageB64u: B64U("after auto-rotate") }),
  });
  assert.equal(r.status, 403);
  assert.equal(r.json?.error, "KEY_REVOKED");
});

test("key service: initialize() rejects a server-provided keyId that does not match the returned public key (ADR 015)", async (t) => {
  const pair = generateKeyPairSync("ed25519");
  const raw = Buffer.from(pair.publicKey.export({ format: "jwk" }).x as string, "base64url");
  const derived = `ed25519:${createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
  const publicKey = raw.toString("base64url");
  // Fake key-service endpoint serving whatever keyId the test configures.
  let servedKeyId = derived;
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        keyId: servedKeyId,
        alg: "Ed25519",
        publicKey,
        fingerprint: "00".repeat(32),
        status: "active",
        validFrom: new Date().toISOString(),
        validUntil: null,
        revokedAt: null,
        revocationReason: null,
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  // Control: matching keyId initializes.
  const good = new KeyServiceSigner({ url, authToken: AUTH_TOKEN, keyId: derived });
  assert.equal(await good.initialize(), true);
  assert.equal(good.activeKeyId, derived);
  // Attack: the server claims a different keyId for the same public key.
  // Before ADR 015 initialize() returned true and adopted the wrong id.
  servedKeyId = "ed25519:00000000000000000000000000000000";
  const bad = new KeyServiceSigner({ url, authToken: AUTH_TOKEN, keyId: servedKeyId });
  assert.equal(await bad.initialize(), false);
  assert.equal(bad.available, false);
});
