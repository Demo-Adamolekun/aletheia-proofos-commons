// Password hashing with scrypt (node:crypto). Parameters are stored with each hash so they can be
// raised later without invalidating existing passwords.
// Format: scrypt$<N>$<r>$<p>$<salt base64url>$<hash base64url>
//
// The synchronous functions are for the command line and for setting passwords. Sign-in uses
// verifyPasswordAsync: at the production cost (N=2^17, r=8: 128 MiB and a few hundred milliseconds per
// check) a synchronous check would stop the whole server while it runs, so an unauthenticated flood of
// sign-in attempts could freeze every other request. The asynchronous check runs on libuv's thread
// pool, and at most MAX_CONCURRENT_CHECKS run at once (bounding memory); further attempts wait in a
// short queue, and when the queue is full the attempt is refused with 429 instead of piling up.

import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import type { PasswordHashParams } from "../config.js";
import { AppError } from "../util.js";

const KEY_LENGTH = 32;
export const MAX_CONCURRENT_CHECKS = 2;
export const MAX_QUEUED_CHECKS = 16;

function maxmem(params: PasswordHashParams): number {
  return 128 * params.N * params.r * 2;
}

export function hashPassword(password: string, params: PasswordHashParams): string {
  if (password.length < 12) throw new Error("Passwords must be at least 12 characters.");
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFKC"), salt, KEY_LENGTH, { ...params, maxmem: maxmem(params) });
  return ["scrypt", params.N, params.r, params.p, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

interface Parsed {
  params: PasswordHashParams;
  salt: Buffer;
  expected: Buffer;
}

function parse(stored: string): Parsed | null {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const params = { N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]) };
  if (![params.N, params.r, params.p].every(Number.isSafeInteger)) return null;
  return { params, salt: Buffer.from(parts[4] ?? "", "base64url"), expected: Buffer.from(parts[5] ?? "", "base64url") };
}

export function verifyPassword(password: string, stored: string): boolean {
  const p = parse(stored);
  if (!p) return false;
  const actual = scryptSync(password.normalize("NFKC"), p.salt, p.expected.length || KEY_LENGTH, { ...p.params, maxmem: maxmem(p.params) });
  return actual.length === p.expected.length && timingSafeEqual(actual, p.expected);
}

let running = 0;
const waiting: (() => void)[] = [];

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT_CHECKS) {
    if (waiting.length >= MAX_QUEUED_CHECKS) {
      throw new AppError(429, "TOO_MANY_SIGN_IN_ATTEMPTS", "Too many sign-in attempts are in progress. Try again in a moment.");
    }
    await new Promise<void>((resume) => waiting.push(resume)); // the finishing check hands its slot over
  } else {
    running += 1;
  }
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

/** Verify a password without blocking the event loop. Bounded concurrency; see the file comment. */
export function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  return slot(
    () =>
      new Promise<boolean>((resolve, reject) => {
        const p = parse(stored);
        if (!p) return resolve(false);
        scrypt(password.normalize("NFKC"), p.salt, p.expected.length || KEY_LENGTH, { ...p.params, maxmem: maxmem(p.params) }, (error, actual) => {
          if (error) return reject(error);
          resolve(actual.length === p.expected.length && timingSafeEqual(actual, p.expected));
        });
      }),
  );
}

/** A hash of a random password, used to spend the same time on unknown accounts as on real ones. */
export function dummyHash(params: PasswordHashParams): string {
  return hashPassword(randomBytes(24).toString("base64url"), params);
}
