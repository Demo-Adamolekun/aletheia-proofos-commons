// V19 unit tests for src/server/crypto — the async password path, malformed
// stored hashes, dummy hashes and record sealing branches the earlier suite
// did not reach. No server, no database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, verifyPasswordAsync, dummyHash, MAX_CONCURRENT_CHECKS, MAX_QUEUED_CHECKS } from "../../src/server/crypto/passwords.js";
import { sha256Hex, recordHash, sealRecord, openRecord } from "../../src/server/crypto/hash.js";
import { AppError } from "../../src/server/util.js";

const PARAMS = { N: 1024, r: 8, p: 1 };

test("verifyPassword: malformed stored hashes fail closed instead of throwing", () => {
  for (const stored of ["", "scrypt", "scrypt$1024$8", "scrypt$1024$8$1$AA$BB$CC", "bcrypt$1024$8$1$AA$BB", "scrypt$xx$8$1$AA$BB", "scrypt$1024$8$1", "plaintext-password"]) {
    assert.equal(verifyPassword("a sufficiently long password", stored), false, stored);
  }
  const h = hashPassword("a sufficiently long password", PARAMS);
  assert.equal(verifyPassword("a sufficiently long password", h), true);
  assert.equal(verifyPassword("a sufficiently long passworD", h), false);
  // NFKC: a password with a compatibility character verifies under its normalized form.
  const h2 = hashPassword("ﬁnancial password", PARAMS);
  assert.equal(verifyPassword("financial password", h2), true);
});

test("verifyPasswordAsync: correct, wrong and malformed inputs; dummy hashes are salted and unusable", async () => {
  const h = hashPassword("a sufficiently long password", PARAMS);
  assert.equal(await verifyPasswordAsync("a sufficiently long password", h), true);
  assert.equal(await verifyPasswordAsync("wrong password here", h), false);
  assert.equal(await verifyPasswordAsync("a sufficiently long password", "not-a-hash"), false);
  const d1 = dummyHash(PARAMS);
  const d2 = dummyHash(PARAMS);
  assert.match(d1, /^scrypt\$1024\$8\$1\$/);
  assert.notEqual(d1, d2);
  assert.equal(await verifyPasswordAsync("whatever password", d1), false);
});

test("verifyPasswordAsync: the bounded queue refuses overload with 429 instead of piling up", async () => {
  // Production-cost checks are slow enough that 25 simultaneous calls cannot
  // drain before the queue fills: 2 running + 16 queued = 18 capacity.
  const slow = { N: 65536, r: 8, p: 1 };
  const h = hashPassword("a sufficiently long password", slow);
  const calls = Array.from({ length: MAX_CONCURRENT_CHECKS + MAX_QUEUED_CHECKS + 7 }, () => verifyPasswordAsync("a sufficiently long password", h));
  const results = await Promise.allSettled(calls);
  const rejected429 = results.filter((r) => r.status === "rejected" && r.reason instanceof AppError && r.reason.status === 429);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  assert.ok(rejected429.length >= 1, `expected at least one 429, got ${results.map((r) => (r.status === "rejected" ? String(r.reason) : "ok")).join(",")}`);
  assert.ok(fulfilled.every((r) => r.status === "fulfilled" && r.value === true));
  assert.equal(rejected429.length + fulfilled.length, calls.length);
});

test("hash: record hashes are deterministic; seal/open detect tampering and non-canonical JSON", () => {
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(recordHash({ b: 1, a: 2 }), recordHash({ a: 2, b: 1 }));
  assert.notEqual(recordHash({ a: 2 }), recordHash({ a: 3 }));
  const sealed = sealRecord({ id: "x", n: 1 });
  assert.equal(sealed.json, '{"id":"x","n":1}');
  assert.equal(openRecord(sealed.json, sealed.hash).valid, true);
  assert.deepEqual(openRecord(sealed.json, sealed.hash).record, { id: "x", n: 1 });
  assert.equal(openRecord('{"id":"x","n":2}', sealed.hash).valid, false, "tampered value");
  assert.equal(openRecord('{"n":1,"id":"x"}', sealed.hash).valid, false, "non-canonical key order");
  assert.equal(openRecord('{"id":"x","n":1} ', sealed.hash).valid, false, "trailing whitespace is not canonical");
  assert.equal(openRecord("not json", sealed.hash).valid, false, "invalid JSON");
  assert.equal(openRecord(sealed.json, "0".repeat(64)).valid, false, "wrong stored hash");
  assert.equal(openRecord('{"id":"x","n":1.5}', sealed.hash).valid, false, "non-canonical number");
});
