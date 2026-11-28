// Unit tests for TOTP (RFC 6238) — verified against the RFC 6238 Appendix B
// SHA-1 test vectors (secret "12345678901234567890"), truncated to 6 digits.

import { test } from "node:test";
import assert from "node:assert/strict";
import { base32Decode, base32Encode, generateTotpSecret, otpauthUrl, totpCode, verifyTotp } from "../../src/server/auth/totp.js";

// "12345678901234567890" in base32.
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

const VECTORS: [number, string][] = [
  // [unix seconds, RFC 6238 8-digit code] — we assert the last 6 digits.
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

test("RFC 6238 SHA-1 vectors (6-digit truncation)", () => {
  for (const [seconds, eight] of VECTORS) {
    assert.equal(totpCode(SECRET, seconds * 1000), eight.slice(2), `T=${seconds}`);
  }
});

test("base32 round-trips and rejects garbage", () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]+$/);
  assert.equal(base32Encode(base32Decode(secret)), secret);
  assert.equal(base32Decode(SECRET).toString("ascii"), "12345678901234567890");
  assert.throws(() => base32Decode("not!base32"), /invalid base32/);
  assert.throws(() => base32Decode(""), /invalid base32/);
});

test("verify accepts the current step and neighbours, rejects the rest", () => {
  const now = 1_700_000_000_000;
  const current = totpCode(SECRET, now);
  assert.equal(verifyTotp(SECRET, current, now), Math.floor(now / 1000 / 30));
  assert.notEqual(verifyTotp(SECRET, totpCode(SECRET, now - 30_000), now), null, "previous step accepted");
  assert.notEqual(verifyTotp(SECRET, totpCode(SECRET, now + 30_000), now), null, "next step accepted");
  assert.equal(verifyTotp(SECRET, totpCode(SECRET, now - 60_000), now), null, "two steps out rejected");
  assert.equal(verifyTotp(SECRET, totpCode(SECRET, now + 60_000), now), null);
  assert.equal(verifyTotp(SECRET, "000000", now), null);
  assert.equal(verifyTotp(SECRET, "12345", now), null, "short code rejected");
  assert.equal(verifyTotp(SECRET, "abcdef", now), null, "non-numeric rejected");
  assert.notEqual(verifyTotp(SECRET, totpCode(SECRET, now), now, 0), null, "zero window still accepts current step");
  assert.equal(verifyTotp(SECRET, totpCode(SECRET, now - 30_000), now, 0), null, "zero window rejects neighbour");
});

test("otpauth URL is well-formed", () => {
  const url = otpauthUrl(SECRET, "caseworker@test.invalid");
  assert.ok(url.startsWith("otpauth://totp/Aletheia%20ProofOS:caseworker%40test.invalid?"));
  assert.ok(url.includes(`secret=${SECRET}`));
});
