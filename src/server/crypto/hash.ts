import { createHash } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** SHA-256 of the canonical JSON form of a value. This is how every record in v17 is identified. */
export function recordHash(value: unknown): string {
  return sha256Hex(canonicalize(value));
}

/** Store a record as canonical JSON plus its hash. */
export function sealRecord(value: unknown): { json: string; hash: string } {
  const json = canonicalize(value);
  return { json, hash: sha256Hex(json) };
}

/**
 * Re-check a stored record: the JSON must already be canonical and must hash to the stored hash.
 * Returns the parsed record, or null if the row has been altered.
 */
export function openRecord<T>(json: string, storedHash: string): { record: T; valid: boolean } {
  let record: T;
  try {
    record = JSON.parse(json) as T;
  } catch {
    return { record: {} as T, valid: false };
  }
  let valid = false;
  try {
    valid = canonicalize(record) === json && sha256Hex(json) === storedHash;
  } catch {
    valid = false;
  }
  return { record, valid };
}
