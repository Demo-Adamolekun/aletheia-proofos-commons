// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v17 — deterministic canonical JSON.
//
// This module is shared by the server, the browser application and the offline verifier.
// It has no dependencies and performs no I/O.
//
// Canonical form (see docs/EVIDENCE_FORMAT.md §2):
//   * RFC 8785 (JCS) serialization, restricted to the Aletheia data model:
//     null, true, false, strings, safe integers, arrays and plain objects.
//   * Object members are sorted by the UTF-16 code units of their names (JCS §3.2.3).
//   * Strings use JSON escaping as produced by ECMAScript JSON.stringify, which matches JCS.
//   * Non-integer numbers, NaN, Infinity, -0, undefined, functions, symbols, bigint,
//     class instances (including Date) and strings containing lone surrogates are rejected.
//
// Restricting numbers to integers means every implementation (this one, the Python verifier,
// any third-party verifier) can produce byte-identical output without implementing
// ECMAScript floating-point formatting.

/** Thrown when a value cannot be represented in canonical form. */
export class CanonicalizationError extends Error {
  /**
   * @param {string} message
   * @param {string} path
   */
  constructor(message, path) {
    super(`${message} (at ${path})`);
    this.name = "CanonicalizationError";
    /** @type {string} */
    this.path = path;
  }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * @param {string} text
 * @param {string} path
 */
function assertWellFormed(text, path) {
  if (LONE_SURROGATE.test(text)) throw new CanonicalizationError("string contains a lone surrogate", path);
}

/**
 * Serialize a value to canonical JSON text.
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalize(value) {
  return serialize(value, "$", new Set());
}

/**
 * Canonical JSON encoded as UTF-8 bytes.
 * @param {unknown} value
 * @returns {Uint8Array}
 */
export function canonicalBytes(value) {
  return new TextEncoder().encode(canonicalize(value));
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {Set<object>} stack
 * @returns {string}
 */
function serialize(value, path, stack) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string":
      assertWellFormed(value, path);
      return JSON.stringify(value);
    case "number":
      if (!Number.isSafeInteger(value)) throw new CanonicalizationError("only safe integers are permitted", path);
      if (Object.is(value, -0)) throw new CanonicalizationError("negative zero is not permitted", path);
      return String(value);
    case "object": {
      if (stack.has(value)) throw new CanonicalizationError("cyclic structure", path);
      stack.add(value);
      try {
        if (Array.isArray(value)) {
          const items = [];
          for (let i = 0; i < value.length; i += 1) items.push(serialize(value[i], `${path}[${i}]`, stack));
          return `[${items.join(",")}]`;
        }
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null) {
          throw new CanonicalizationError("only plain objects are permitted", path);
        }
        const record = /** @type {Record<string, unknown>} */ (value);
        // Array.prototype.sort without a comparator orders strings by UTF-16 code units, as JCS requires.
        const keys = Object.keys(record).sort();
        const members = [];
        for (const key of keys) {
          assertWellFormed(key, path);
          const member = record[key];
          if (member === undefined) throw new CanonicalizationError("undefined is not permitted", `${path}.${key}`);
          members.push(`${JSON.stringify(key)}:${serialize(member, `${path}.${key}`, stack)}`);
        }
        return `{${members.join(",")}}`;
      } finally {
        stack.delete(value);
      }
    }
    default:
      throw new CanonicalizationError(`unsupported type "${typeof value}"`, path);
  }
}

/** Strict ISO-8601 UTC timestamp with millisecond precision, as produced by Date.prototype.toISOString. */
export const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * Parse an Aletheia timestamp to epoch milliseconds, rejecting any other format.
 * @param {unknown} value
 * @param {string} [label]
 * @returns {number}
 */
export function parseTimestamp(value, label = "timestamp") {
  if (typeof value !== "string" || !ISO_TIMESTAMP.test(value)) {
    throw new Error(`${label} must be an ISO-8601 UTC timestamp with milliseconds`);
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error(`${label} is not a valid date`);
  const [y, mo, da, h, mi, se, msPart] = [
    Number(value.slice(0, 4)),
    Number(value.slice(5, 7)),
    Number(value.slice(8, 10)),
    Number(value.slice(11, 13)),
    Number(value.slice(14, 16)),
    Number(value.slice(17, 19)),
    Number(value.slice(20, 23)),
  ];
  // Date.parse silently NORMALISES an impossible day-of-month (2026-02-30
  // becomes 2026-03-02, 2026-02-29 in a non-leap year becomes 2026-03-01)
  // while Python's parse_ts (strptime) rejects it, so the two verifiers
  // disagreed on the same gate snapshot. Reject any value whose UTC
  // components do not round-trip exactly. The range check below is the
  // real guard: days-from-civil is linear in the day number, so Feb 30
  // and Mar 2 compute the SAME day count and a ms comparison alone
  // cannot tell them apart. The civil computation stays as a second,
  // independent cross-check against Date.parse quirks. All pure integer
  // arithmetic (Howard Hinnant's days-from-civil): this module must stay
  // pure — the architecture test forbids `new Date(` in core modules, so
  // the earlier `new Date(ms)` round-trip check had to go (ADR 017).
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (mo < 1 || mo > 12 || da < 1 || da > (dim ?? 0) || h > 23 || mi > 59 || se > 59) {
    throw new Error(`${label} is not a valid date`);
  }
  const expected = (((daysFromCivil(y, mo, da) * 24 + h) * 60 + mi) * 60 + se) * 1000 + msPart;
  if (expected !== ms) {
    throw new Error(`${label} is not a valid date`);
  }
  return ms;
}

/**
 * Days since 1970-01-01 for a proleptic Gregorian date (Howard Hinnant's
 * days-from-civil). Pure integer arithmetic, exact for all 4-digit years.
 * @param {number} y
 * @param {number} m
 * @param {number} d
 * @returns {number}
 */
function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400; // [0, 399]
  const mp = (m + 9) % 12; // Mar=0 .. Feb=11
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
