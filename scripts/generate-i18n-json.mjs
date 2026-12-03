// scripts/generate-i18n-json.mjs
//
// Generates the mobile locale artifacts from the web client's string
// sources (Phase One M0.3, AUDIT-DELTA §1.5). The locale DATA is shared
// web+mobile, but its sources live in TypeScript files intermingled with
// runtime code — web/src/i18n.tsx (the flat STRINGS table) and
// web/src/messages.ts (the gate reason / check / status label tables) —
// so mobile consumes GENERATED JSON, never an import of those files.
// The JSON is DERIVED, never hand-maintained: every key and value comes
// out of the sources, and the extraction is fail-closed like
// scripts/generate-rfc-registry.mjs — any of these makes the generator
// exit 1 without writing:
//
//   - a STRINGS language block or a messages.ts table that cannot be
//     located, is unterminated, or contains anything the entry parser
//     does not account for (the residue check: after removing every
//     parsed entry, only commas and whitespace may remain);
//   - a duplicate key inside one block/table;
//   - an en/es key-set mismatch in STRINGS or in any messages.ts table
//     pair, or a {placeholder}-set mismatch on any shared key;
//   - an empty value.
//
//   node scripts/generate-i18n-json.mjs           regenerate both outputs
//   node scripts/generate-i18n-json.mjs --check   exit 1 if either output
//                                                  differs from a fresh
//                                                  regeneration (drift gate)
//
// Outputs (deterministic, no timestamps, keys in source order):
//   mobile/src/i18n/en.json
//   mobile/src/i18n/es.json
//
// Each file carries two sections mirroring the two sources:
//   "strings"  — the STRINGS table from web/src/i18n.tsx (flat keys)
//   "messages" — the label tables from web/src/messages.ts, grouped by
//                table (checkLabels, reasons, actionLabels, statusLabels,
//                originLabels, roleLabels, categoryLabels,
//                recipientLabels, findingLabels)
//
// Extraction scope note: messages.ts also exports accessor functions
// (reason, checkLabel, …) and a locale-aware date formatter (when). Those
// are runtime code, not data, and are intentionally NOT extracted; the
// mobile client re-implements the same fallback semantics (current
// language → English → the code itself) against this JSON. Every data
// table in messages.ts IS extracted — there is no remainder.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const I18N_SRC = join(ROOT, "web", "src", "i18n.tsx");
const MESSAGES_SRC = join(ROOT, "web", "src", "messages.ts");
const OUT_DIR = join(ROOT, "mobile", "src", "i18n");

// The messages.ts tables, as [EN export name, ES twin name, JSON group].
// The ES twins are the non-exported `const X_ES` beside each export.
const MESSAGE_TABLES = [
  ["CHECK_LABELS", "CHECK_LABELS_ES", "checkLabels"],
  ["REASONS", "REASONS_ES", "reasons"],
  ["ACTION_LABELS", "ACTION_LABELS_ES", "actionLabels"],
  ["STATUS_LABELS", "STATUS_LABELS_ES", "statusLabels"],
  ["ORIGIN_LABELS", "ORIGIN_LABELS_ES", "originLabels"],
  ["ROLE_LABELS", "ROLE_LABELS_ES", "roleLabels"],
  ["CATEGORY_LABELS", "CATEGORY_LABELS_ES", "categoryLabels"],
  ["RECIPIENT_LABELS", "RECIPIENT_LABELS_ES", "recipientLabels"],
  ["FINDING_LABELS", "FINDING_LABELS_ES", "findingLabels"],
];

function fail(message) {
  console.error(`[i18n-json] FAILED: ${message}`);
  process.exit(1);
}

/** Decode one double-quoted string-literal body exactly (JSON rules). */
function decode(raw, where) {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    fail(`${where}: string literal is not decodable without ambiguity: "${raw.slice(0, 60)}"`);
  }
}

// One `"key": "value"` or `key: "value"` entry. Values in both sources are
// single string literals (a value may sit on the line after its key).
const ENTRY_RE = /(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_$][A-Za-z0-9_$-]*))\s*:\s*"((?:[^"\\]|\\.)*)"/g;

/**
 * Parse the entries of one object-literal body into an ordered Map.
 * Fail-closed: a duplicate key, an empty value, or any residue the entry
 * parser did not account for aborts the whole generation.
 */
function parseEntries(body, where) {
  const out = new Map();
  for (const m of body.matchAll(ENTRY_RE)) {
    const key = m[1] !== undefined ? decode(m[1], where) : m[2];
    const value = decode(m[3], where);
    if (out.has(key)) fail(`${where}: duplicate key "${key}"`);
    if (value.trim() === "") fail(`${where}: key "${key}" has an empty value`);
    out.set(key, value);
  }
  const residue = body.replace(ENTRY_RE, "").replace(/[\s,]/g, "");
  if (residue !== "") fail(`${where}: unparsed content remains after entry extraction: "${residue.slice(0, 80)}" — extraction would not be data-faithful`);
  if (out.size === 0) fail(`${where}: parsed to zero entries`);
  return out;
}

function placeholders(s) {
  return [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
}

/** The parity discipline of tests/unit/i18n.test.ts, enforced at codegen. */
function assertParity(en, es, where) {
  const missing = [...en.keys()].filter((k) => !es.has(k));
  if (missing.length) fail(`${where}: es is missing keys: ${missing.join(", ")}`);
  const extra = [...es.keys()].filter((k) => !en.has(k));
  if (extra.length) fail(`${where}: es has keys with no en source: ${extra.join(", ")}`);
  const bad = [...en.keys()].filter((k) => JSON.stringify(placeholders(en.get(k))) !== JSON.stringify(placeholders(es.get(k))));
  if (bad.length) fail(`${where}: placeholder mismatch (en vs es): ${bad.join(", ")}`);
}

/** STRINGS block for one language, located the parity test's own way. */
function stringsBlock(src, lang) {
  const decl = src.indexOf("export const STRINGS");
  if (decl === -1) fail("web/src/i18n.tsx: STRINGS declaration not found");
  const start = src.indexOf(`${lang}: {`, decl);
  if (start === -1) fail(`web/src/i18n.tsx: no ${lang} block in STRINGS`);
  const end = src.indexOf("\n  },", start);
  if (end === -1) fail(`web/src/i18n.tsx: unterminated ${lang} block in STRINGS`);
  return src.slice(src.indexOf("{", start) + 1, end);
}

/** One messages.ts table literal, brace-matched with string awareness. */
function tableBody(src, name) {
  const decl = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*:\\s*Record<string,\\s*string>\\s*=\\s*\\{`).exec(src);
  if (!decl) fail(`web/src/messages.ts: table ${name} not found`);
  let i = decl.index + decl[0].length; // just past the opening brace
  let depth = 1;
  let inString = false;
  for (; i < src.length; i += 1) {
    const ch = src[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return src.slice(decl.index + decl[0].length, i);
    }
  }
  fail(`web/src/messages.ts: table ${name} is unterminated`);
}

export function buildLocales() {
  if (!existsSync(I18N_SRC)) fail("web/src/i18n.tsx missing");
  if (!existsSync(MESSAGES_SRC)) fail("web/src/messages.ts missing");
  const i18nSrc = readFileSync(I18N_SRC, "utf8");
  const messagesSrc = readFileSync(MESSAGES_SRC, "utf8");

  const strings = {
    en: parseEntries(stringsBlock(i18nSrc, "en"), "i18n.tsx STRINGS.en"),
    es: parseEntries(stringsBlock(i18nSrc, "es"), "i18n.tsx STRINGS.es"),
  };
  assertParity(strings.en, strings.es, "i18n.tsx STRINGS");

  const messages = { en: {}, es: {} };
  for (const [enName, esName, group] of MESSAGE_TABLES) {
    const en = parseEntries(tableBody(messagesSrc, enName), `messages.ts ${enName}`);
    const es = parseEntries(tableBody(messagesSrc, esName), `messages.ts ${esName}`);
    assertParity(en, es, `messages.ts ${enName}/${esName}`);
    messages.en[group] = Object.fromEntries(en);
    messages.es[group] = Object.fromEntries(es);
  }

  const render = (lang) =>
    `${JSON.stringify(
      {
        locale: lang,
        generatedBy: "scripts/generate-i18n-json.mjs",
        source: ["web/src/i18n.tsx", "web/src/messages.ts"],
        strings: Object.fromEntries(strings[lang]),
        messages: messages[lang],
      },
      null,
      2,
    )}\n`;

  const counts = {
    strings: strings.en.size,
    messages: Object.values(messages.en).reduce((n, g) => n + Object.keys(g).length, 0),
    tables: MESSAGE_TABLES.length,
  };
  return { en: render("en"), es: render("es"), counts };
}

function main() {
  const check = process.argv.includes("--check");
  const { en, es, counts } = buildLocales();
  const files = [
    [join(OUT_DIR, "en.json"), en, "mobile/src/i18n/en.json"],
    [join(OUT_DIR, "es.json"), es, "mobile/src/i18n/es.json"],
  ];
  if (check) {
    const problems = files.filter(([path, text]) => !existsSync(path) || readFileSync(path, "utf8") !== text).map(([, , label]) => `${label} differs from a fresh regeneration`);
    if (problems.length) {
      for (const p of problems) console.error(`[i18n-json] DRIFT: ${p}`);
      process.exit(1);
    }
    console.log(`[i18n-json] OK: locale files match their sources (${counts.strings} STRINGS keys, ${counts.messages} messages keys across ${counts.tables} tables, per locale)`);
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  for (const [path, text] of files) writeFileSync(path, text);
  console.log(`[i18n-json] wrote mobile/src/i18n/en.json and mobile/src/i18n/es.json (${counts.strings} STRINGS keys, ${counts.messages} messages keys across ${counts.tables} tables, per locale)`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
