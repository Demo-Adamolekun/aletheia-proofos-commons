// Unit tests for the WebAuthn CBOR codec and authenticator-data parser.
// No browser, no hardware: structures are built here with a software P-256 key.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { decodeCbor, encodeCbor, parseAuthData } from "../../src/server/auth/webauthn.js";

test("CBOR round-trips ints, strings, bytes, arrays, maps, booleans and null", () => {
  const values: unknown[] = [0, 1, 23, 24, 255, 65535, 1_000_000, -1, -7, -1000, "", "hello", Buffer.from([0, 1, 2, 255]), [1, "two", Buffer.from("x")], new Map<unknown, unknown>([[1, 2], [-7, "sig"], ["fmt", "none"]]), true, false, null];
  for (const value of values) {
    const decoded = decodeCbor(encodeCbor(value));
    if (value instanceof Map) {
      assert.ok(decoded instanceof Map);
      assert.deepEqual([...(decoded as Map<unknown, unknown>).entries()], [...value.entries()]);
    } else if (Buffer.isBuffer(value)) {
      assert.ok(Buffer.isBuffer(decoded));
      assert.ok((decoded as Buffer).equals(value));
    } else {
      assert.deepEqual(decoded, value);
    }
  }
});

test("CBOR rejects truncated input, trailing bytes and unsupported types", () => {
  assert.throws(() => decodeCbor(Buffer.from([0x82, 0x01])), /truncated/);
  assert.throws(() => decodeCbor(Buffer.concat([encodeCbor(1), Buffer.from([0x01])])), /trailing/);
  assert.throws(() => decodeCbor(Buffer.from([0xfb, 0, 0, 0, 0, 0, 0, 0, 0])), /unsupported/);
  assert.throws(() => encodeCbor(1.5), /cannot encode/);
});

test("parseAuthData extracts rpIdHash, flags, counter and the COSE P-256 key", () => {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const x = Buffer.from(jwk.x as string, "base64url");
  const y = Buffer.from(jwk.y as string, "base64url");
  const rpIdHash = createHash("sha256").update("localhost").digest();
  const credentialId = Buffer.from("0123456789abcdef", "hex");
  const cose = encodeCbor(new Map<unknown, unknown>([[1, 2], [3, -7], [-1, 1], [-2, x], [-3, y]]));
  const authData = Buffer.concat([
    rpIdHash,
    Buffer.from([0x41]), // UP + AT
    Buffer.from([0, 0, 0, 7]),
    Buffer.alloc(16), // aaguid
    Buffer.from([0, credentialId.length]),
    credentialId,
    cose,
  ]);
  const parsed = parseAuthData(authData);
  assert.ok(parsed.rpIdHash.equals(rpIdHash));
  assert.equal(parsed.flags, 0x41);
  assert.equal(parsed.signCount, 7);
  assert.ok(parsed.credentialId?.equals(credentialId));
  const key = parsed.coseKey as Map<unknown, unknown>;
  assert.equal(key.get(1), 2);
  assert.equal(key.get(3), -7);
  assert.equal(key.get(-1), 1);
  assert.ok((key.get(-2) as Buffer).equals(x));
  assert.ok((key.get(-3) as Buffer).equals(y));
});

test("parseAuthData rejects short and truncated authenticator data", () => {
  assert.throws(() => parseAuthData(Buffer.alloc(10)), /too short/);
  const rpIdHash = createHash("sha256").update("localhost").digest();
  const truncated = Buffer.concat([rpIdHash, Buffer.from([0x41]), Buffer.from([0, 0, 0, 0])]);
  assert.throws(() => parseAuthData(truncated), /truncated/);
});
