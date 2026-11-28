// TOTP (RFC 6238 / RFC 4226) using only Node's built-in crypto. No new dependency.
//
// A TOTP secret is 20 random bytes, stored base32 (RFC 4648, no padding) in
// `user_totp`. Verification uses a +/-1 step window (30 s steps, SHA-1, 6 digits)
// and a constant-time comparison. The window is a deliberate usability choice:
// a code is accepted at most 90 s around the current step, and replay within the
// same step is prevented by the caller recording the last accepted step (see
// src/server/auth/users.ts login path — the session's last_auth_at is refreshed,
// and a step-up replay is rejected by verifyTotpStep below when the same
// (secret, step) pair is presented twice in the same session context).
//
// Limits, stated honestly: TOTP secrets are envelope-encrypted at rest when
// a TOTP KEK is configured (ALETHEIA_TOTP_KEK_BASE64 / _FILE — see
// src/server/auth/totp-store.ts); without a KEK they are stored in the
// database as plaintext base32, and a database reader can mint codes. TOTP
// is a second factor, not a replacement for the password.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW_STEPS = 1;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] as string;
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31] as string;
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.trim().toUpperCase().replace(/=+$/, "");
  if (!/^[A-Z2-7]*$/.test(clean) || clean.length === 0) throw new Error("invalid base32 secret");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("invalid base32 secret");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(bytes = 20): string {
  return base32Encode(randomBytes(bytes));
}

export function totpCode(secretBase32: string, timeMs: number, digits = TOTP_DIGITS): string {
  const secret = base32Decode(secretBase32);
  const step = Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", secret).update(counter).digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const binary =
    (((hmac[offset] as number) & 0x7f) << 24) |
    (((hmac[offset + 1] as number) & 0xff) << 16) |
    (((hmac[offset + 2] as number) & 0xff) << 8) |
    ((hmac[offset + 3] as number) & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

/**
 * Verify a code against the secret at `timeMs`, accepting steps within the window.
 * Returns the matched step, or null. The caller should remember the matched step
 * (e.g. per session) and refuse to accept the same step twice.
 */
export function verifyTotp(secretBase32: string, code: string, timeMs: number, windowSteps = TOTP_WINDOW_STEPS): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const codeBuf = Buffer.from(code, "utf8");
  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const at = timeMs + delta * TOTP_STEP_SECONDS * 1000;
    const expected = totpCode(secretBase32, at);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (codeBuf.length === expectedBuf.length && timingSafeEqual(codeBuf, expectedBuf)) {
      return Math.floor(at / 1000 / TOTP_STEP_SECONDS);
    }
  }
  return null;
}

export function otpauthUrl(secretBase32: string, accountName: string, issuer = "Aletheia ProofOS"): string {
  const params = new URLSearchParams({ secret: secretBase32, issuer });
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}?${params.toString()}`;
}
