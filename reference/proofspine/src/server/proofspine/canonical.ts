/**
 * Canonical JSON and content hashing.
 *
 * Every Proof Spine record is identified by the SHA-256 of its canonical JSON,
 * so anyone who holds the same record computes the same hash. These rules are
 * shared, byte for byte, by the server and both offline verifiers:
 *
 *   - objects: keys sorted by UTF-16 code units, no insignificant whitespace;
 *   - strings: escaped exactly as JSON.stringify escapes them; lone surrogates
 *     are rejected;
 *   - numbers: safe integers only (no fractions or exponents; -0 is written 0);
 *   - containers: nested at most MAX_DEPTH deep.
 */
import { createHash } from 'node:crypto';

/** A content hash: `sha256:` followed by 64 lowercase hex digits. */
export type Hash = `sha256:${string}`;

export const MAX_DEPTH = 32;

export class CanonicalizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanonicalizationError';
  }
}

export function canonicalize(value: unknown): string {
  return encode(value, 0);
}

/** `level` is the number of containers that enclose `value`. */
function encode(value: unknown, level: number): string {
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) throw new CanonicalizationError(`not a safe integer: ${value}`);
      return String(value);
    case 'string':
      return quote(value);
    case 'object': {
      if (value === null) return 'null';
      if (level >= MAX_DEPTH) throw new CanonicalizationError(`nested deeper than ${MAX_DEPTH}`);
      if (Array.isArray(value)) return `[${value.map((item) => encode(item, level + 1)).join(',')}]`;
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new CanonicalizationError('only plain objects have a canonical form');
      }
      const record = value as Record<string, unknown>;
      const members = Object.keys(record)
        .sort()
        .map((key) => `${quote(key)}:${encode(record[key], level + 1)}`);
      return `{${members.join(',')}}`;
    }
    default:
      throw new CanonicalizationError(`a ${typeof value} has no canonical form`);
  }
}

function quote(text: string): string {
  if (!text.isWellFormed()) throw new CanonicalizationError('string contains a lone surrogate');
  return JSON.stringify(text);
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export function canonicalBytes(value: unknown): Buffer {
  return Buffer.from(canonicalize(value), 'utf8');
}

/** The identity of a record: SHA-256 over its canonical JSON. */
export function hashOf(value: unknown): Hash {
  return `sha256:${sha256Hex(canonicalize(value))}`;
}
