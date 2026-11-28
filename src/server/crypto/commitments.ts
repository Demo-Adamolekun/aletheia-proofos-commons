// Aletheia ProofOS v19 — salted commitments for redacted / short-text items.
//
// Problem (V18-EVID-005): an unsalted SHA-256 of a short or predictable value
// (a name, a short phrase, a yes/no answer) can be reversed by dictionary
// attack, so the hash itself leaks content. A salted commitment binds the
// value without revealing it:
//
//   commitment = SHA-256( salt || 0x00 || UTF-8(canonical(value)) )
//   salt       = 32 random bytes, stored alongside the commitment
//
// The salt is NOT secret: it is published with the commitment (that is the
// point — a verifier who is later given the value and the salt can check the
// commitment, while an attacker who only has the commitment cannot brute-force
// short values, because each salt makes the dictionary attack per-item).
// The 0x00 separator prevents ambiguity between salt/value boundaries.
// `length` records the UTF-8 byte length of the canonical value so a verifier
// can reject a different-length preimage without learning the value.
//
// Format:
//   { alg: "sha256-salted-v1", salt: "<base64url 32 bytes>", hash: "<hex>", length: <int> }

import { randomBytes, createHash } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";

export interface SaltedCommitment {
  alg: "sha256-salted-v1";
  salt: string; // base64url, 32 bytes
  hash: string; // hex SHA-256
  length: number; // UTF-8 byte length of the canonical value
}

export function commitValue(value: unknown, salt?: Buffer): SaltedCommitment {
  const s = salt ?? randomBytes(32);
  if (s.length !== 32) throw new Error("salted commitment: salt must be 32 bytes");
  const canonical = canonicalize(value);
  const bytes = new TextEncoder().encode(canonical);
  const hash = createHash("sha256").update(s).update(new Uint8Array([0])).update(bytes).digest("hex");
  return { alg: "sha256-salted-v1", salt: s.toString("base64url"), hash, length: bytes.length };
}

/** Check a revealed value against a commitment. Returns false on any mismatch. */
export function verifyCommitment(commitment: SaltedCommitment, value: unknown): boolean {
  try {
    if (commitment.alg !== "sha256-salted-v1") return false;
    const salt = Buffer.from(commitment.salt, "base64url");
    if (salt.length !== 32) return false;
    const recomputed = commitValue(value, salt);
    return recomputed.hash === commitment.hash && recomputed.length === commitment.length;
  } catch {
    return false;
  }
}

/** Structural check only (no value needed): salt length, hash shape, length sanity. */
export function commitmentWellFormed(commitment: unknown): commitment is SaltedCommitment {
  if (typeof commitment !== "object" || commitment === null) return false;
  const c = commitment as Record<string, unknown>;
  if (c["alg"] !== "sha256-salted-v1") return false;
  if (typeof c["salt"] !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(c["salt"])) return false;
  if (typeof c["hash"] !== "string" || !/^[0-9a-f]{64}$/.test(c["hash"])) return false;
  if (typeof c["length"] !== "number" || !Number.isSafeInteger(c["length"]) || (c["length"] as number) < 0) return false;
  return true;
}
