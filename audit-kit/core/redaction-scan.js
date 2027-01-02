// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v17 — automated sensitive-data scan used by the redaction control.
//
// Purpose: a deterministic safety net that flags common identifiers in outgoing text so a
// human redaction reviewer must deal with each one. It is NOT a guarantee that a document is
// free of personal data. Regular expressions miss things (false negatives) and flag harmless
// text (false positives). The human review recorded by the application is the actual control.
//
// Portability rules (the Python verifier re-implements this file and must agree exactly):
//   * Before matching, a fixed table maps look-alike characters to ASCII one for one (Unicode
//     dashes to "-", Unicode spaces to " ", fullwidth and some other digits to "0"-"9", and a few
//     fullwidth punctuation marks). The mapping never changes the text's length, so offsets still
//     point into the original text.
//   * Patterns use only ASCII classes. No \s (JavaScript treats Unicode spaces as \s; Python
//     with re.ASCII does not). Spaces are written as [ \t].
//   * Findings are identified by "<category>#<ordinal>", where ordinal counts matches of that
//     category in document order starting at 1. Character offsets are returned for display
//     only and are never part of signed evidence (JavaScript and Python count them differently
//     for characters outside the Basic Multilingual Plane).
//
// Performance rule: every pattern must run in time linear in the length of the text, because the
// scan runs inside request handlers, inside the gate's write transaction and in both verifiers.
// Concretely: no two unbounded quantifiers may compete for the same characters (for example
// "[ \t]*[:#]?[ \t]*", which backtracks quadratically when the optional part is absent), and
// unbounded runs that precede a required character are bounded instead (the e-mail local part is
// at most 64 characters, as in RFC 5321). tests/unit/redaction-performance.test.ts enforces this
// on adversarial inputs at the maximum document size.

/** Categories in a fixed order. The order is part of the format. */
export const REDACTION_CATEGORIES = Object.freeze([
  "ssn",
  "payment_card",
  "bank_account",
  "alien_number",
  "date_of_birth",
  "phone",
  "email",
]);

/**
 * @typedef {Object} Detector
 * @property {string} category
 * @property {string} source   Regular expression source (ASCII-only constructs)
 * @property {boolean} ignoreCase
 * @property {((match: string) => boolean) | null} accept
 */

/**
 * Luhn checksum used to reduce false positives for payment card numbers.
 * @param {string} match
 * @returns {boolean}
 */
export function passesLuhn(match) {
  const digits = match.replace(/[^0-9]/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/**
 * Look-alike characters mapped to ASCII before scanning, one UTF-16 code unit to one. All entries are
 * in the Basic Multilingual Plane, so the mapping preserves length in JavaScript and in Python.
 * The table is part of the format: the Python verifier has the same table.
 * @type {Readonly<Record<string, string>>}
 */
export const LOOKALIKES = Object.freeze(
  (() => {
    /** @type {Record<string, string>} */
    const map = {};
    const range = (/** @type {number} */ first, /** @type {number} */ last, /** @type {(i: number) => string} */ to) => {
      for (let c = first; c <= last; c += 1) map[String.fromCharCode(c)] = to(c - first);
    };
    // Digits: fullwidth, Arabic-Indic, Extended Arabic-Indic, Devanagari, Bengali.
    for (const zero of [0xff10, 0x0660, 0x06f0, 0x0966, 0x09e6]) range(zero, zero + 9, (i) => String(i));
    // Dashes and minus signs.
    for (const c of [0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2212, 0xfe58, 0xfe63, 0xff0d]) map[String.fromCharCode(c)] = "-";
    // Spaces: no-break, en/em and other fixed-width spaces, narrow no-break, ideographic.
    for (const c of [0x00a0, 0x202f, 0x205f, 0x3000]) map[String.fromCharCode(c)] = " ";
    range(0x2000, 0x200a, () => " ");
    // Punctuation used inside identifiers.
    map["\uff0e"] = ".";
    map["\u2024"] = ".";
    map["\uff0f"] = "/";
    map["\u2215"] = "/";
    map["\uff20"] = "@";
    map["\uff08"] = "(";
    map["\uff09"] = ")";
    map["\uff0b"] = "+";
    map["\uff03"] = "#";
    map["\uff1a"] = ":";
    return map;
  })(),
);

const LOOKALIKE_RE = new RegExp(`[${Object.keys(LOOKALIKES).map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`).join("")}]`, "g");

/**
 * Map look-alike characters to ASCII. Same length as the input.
 * @param {string} text
 * @returns {string}
 */
export function normalizeForScan(text) {
  return text.replace(LOOKALIKE_RE, (ch) => LOOKALIKES[ch] ?? ch);
}

/** @type {readonly Detector[]} */
export const DETECTORS = Object.freeze([
  {
    // Formatted (3-2-4 with "-", "." or " "), or nine plain digits right after an SSN label.
    category: "ssn",
    source: String.raw`\b\d{3}[-. ]\d{2}[-. ]\d{4}\b|\b(?:SSN|SS#|social security(?: number| no\.?)?)(?:[ \t]*[:#])?[ \t]*\d{9}\b`,
    ignoreCase: true,
    accept: null,
  },
  { category: "payment_card", source: String.raw`\b(?:\d[ .-]?){12,18}\d\b`, ignoreCase: false, accept: passesLuhn },
  {
    category: "bank_account",
    source: String.raw`\b(?:account|acct)\.?(?:[ \t]*(?:no\.?|number|#))?(?:[ \t]*[:#])?[ \t]*\d(?:[- ]?\d){5,16}\b`,
    ignoreCase: true,
    accept: null,
  },
  { category: "alien_number", source: String.raw`\bA[- ]?\d{3}[- ]?\d{3}[- ]?\d{3}\b`, ignoreCase: false, accept: null },
  {
    category: "date_of_birth",
    source: String.raw`\b(?:DOB|D\.O\.B\.|date of birth|birth ?date|born(?:[ \t]+on)?)(?:[ \t]*[:\-])?[ \t]*\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}\b`,
    ignoreCase: true,
    accept: null,
  },
  {
    category: "phone",
    source: String.raw`(?<![\w-])(?:\+?1[ .-]?)?(?:\(\d{3}\)[ \t]?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\w-])`,
    ignoreCase: false,
    accept: null,
  },
  {
    category: "email",
    source: String.raw`\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}\b`,
    ignoreCase: false,
    accept: null,
  },
]);

/**
 * @typedef {Object} Finding
 * @property {string} category
 * @property {string} fingerprint  "<category>#<ordinal>"
 * @property {number} start        UTF-16 offset (display only)
 * @property {number} end          UTF-16 offset (display only)
 */

/**
 * Scan text and return findings ordered by category (in REDACTION_CATEGORIES order) then position.
 * @param {string} text
 * @returns {Finding[]}
 */
export function scanText(text) {
  if (typeof text !== "string") throw new TypeError("scanText expects a string");
  const normalized = normalizeForScan(text);
  /** @type {Finding[]} */
  const findings = [];
  for (const detector of DETECTORS) {
    const re = new RegExp(detector.source, detector.ignoreCase ? "gi" : "g");
    let ordinal = 0;
    for (const match of normalized.matchAll(re)) {
      const value = match[0];
      if (detector.accept && !detector.accept(value)) continue;
      ordinal += 1;
      const start = match.index ?? 0;
      findings.push({ category: detector.category, fingerprint: `${detector.category}#${ordinal}`, start, end: start + value.length });
    }
  }
  return findings;
}

/**
 * Findings without display offsets, as recorded in signed evidence.
 * @param {string} text
 * @returns {{category: string, fingerprint: string}[]}
 */
export function scanForEvidence(text) {
  return scanText(text).map((f) => ({ category: f.category, fingerprint: f.fingerprint }));
}

/**
 * Replace the given findings with a redaction marker. Overlapping findings are merged.
 * @param {string} text
 * @param {readonly Finding[]} findings
 * @returns {string}
 */
export function applyRedactions(text, findings) {
  const spans = findings
    .map((f) => ({ start: f.start, end: f.end, category: f.category }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  /** @type {{start: number, end: number, categories: string[]}[]} */
  const merged = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
      if (!last.categories.includes(span.category)) last.categories.push(span.category);
    } else {
      merged.push({ start: span.start, end: span.end, categories: [span.category] });
    }
  }
  let out = "";
  let cursor = 0;
  for (const span of merged) {
    out += text.slice(cursor, span.start) + `[REDACTED:${span.categories.join("+")}]`;
    cursor = span.end;
  }
  return out + text.slice(cursor);
}
