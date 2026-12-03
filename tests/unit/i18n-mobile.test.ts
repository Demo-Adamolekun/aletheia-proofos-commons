// i18n mobile extraction tests (Phase One M0.3, AUDIT-DELTA §1.5).
//
// The locale data is shared web+mobile via extraction, not import:
// scripts/generate-i18n-json.mjs emits mobile/src/i18n/en.json and
// es.json from web/src/i18n.tsx (STRINGS) and web/src/messages.ts (the
// gate reason/check/status label tables). These tests prove
//   (a) the emitted files hold en/es key parity AND {placeholder} parity,
//       in the STRINGS section and in every messages table;
//   (b) the emitted files match a fresh regeneration (drift gate);
//   (c) the messages.ts source tables themselves are in en/es parity —
//       closing the gap the audit recorded: tests/unit/i18n.test.ts
//       covers i18n.tsx only, and messages.ts was previously unchecked.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Repo root, found by walking up to package.json (works from src/ and dist/, node and bun). */
function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const root = findRoot();

interface LocaleFile {
  locale: string;
  strings: Record<string, string>;
  messages: Record<string, Record<string, string>>;
}

function loadLocale(lang: "en" | "es"): LocaleFile {
  const path = join(root, "mobile", "src", "i18n", `${lang}.json`);
  assert.ok(existsSync(path), `${path} missing — run: node scripts/generate-i18n-json.mjs`);
  return JSON.parse(readFileSync(path, "utf8")) as LocaleFile;
}

function placeholders(s: string): string[] {
  return [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]!).sort();
}

function assertTableParity(en: Record<string, string>, es: Record<string, string>, where: string): void {
  const missing = Object.keys(en).filter((k) => !(k in es));
  assert.deepEqual(missing, [], `${where}: Spanish is missing keys: ${missing.join(", ")}`);
  const extra = Object.keys(es).filter((k) => !(k in en));
  assert.deepEqual(extra, [], `${where}: Spanish has keys with no English source: ${extra.join(", ")}`);
  const bad = Object.keys(en).filter((k) => JSON.stringify(placeholders(en[k]!)) !== JSON.stringify(placeholders(es[k]!)));
  assert.deepEqual(bad, [], `${where}: placeholder mismatch (en vs es): ${bad.join(", ")}`);
  for (const [lang, table] of [["en", en], ["es", es]] as const) {
    for (const [k, v] of Object.entries(table)) {
      assert.notEqual(v.trim(), "", `${where} ${lang}:${k} is empty`);
    }
  }
}

describe("i18n mobile extraction (emitted en.json / es.json)", () => {
  test("emitted files: STRINGS key + placeholder parity, real table sizes", () => {
    const en = loadLocale("en");
    const es = loadLocale("es");
    assert.equal(en.locale, "en");
    assert.equal(es.locale, "es");
    assert.ok(Object.keys(en.strings).length > 20, `expected a real string table, got ${Object.keys(en.strings).length} en keys`);
    assertTableParity(en.strings, es.strings, "emitted strings");
  });

  test("emitted files: every messages table has key + placeholder parity", () => {
    const en = loadLocale("en");
    const es = loadLocale("es");
    assert.deepEqual(Object.keys(es.messages).sort(), Object.keys(en.messages).sort(), "messages table groups differ between locales");
    for (const group of Object.keys(en.messages)) {
      assert.ok(Object.keys(en.messages[group]!).length > 0, `messages.${group} is empty`);
      assertTableParity(en.messages[group]!, es.messages[group]!, `emitted messages.${group}`);
    }
  });

  test("emitted files match a fresh regeneration (generator --check)", () => {
    const out = execFileSync(process.execPath, [join(root, "scripts", "generate-i18n-json.mjs"), "--check"], { cwd: root, encoding: "utf8" });
    assert.match(out, /OK: locale files match their sources/);
  });
});

// --- (c) messages.ts source parity, read as text like i18n.test.ts does ---

// The messages.ts tables: each exported EN table has a non-exported ES twin.
const MESSAGE_TABLES: Array<[string, string]> = [
  ["CHECK_LABELS", "CHECK_LABELS_ES"],
  ["REASONS", "REASONS_ES"],
  ["ACTION_LABELS", "ACTION_LABELS_ES"],
  ["STATUS_LABELS", "STATUS_LABELS_ES"],
  ["ORIGIN_LABELS", "ORIGIN_LABELS_ES"],
  ["ROLE_LABELS", "ROLE_LABELS_ES"],
  ["CATEGORY_LABELS", "CATEGORY_LABELS_ES"],
  ["RECIPIENT_LABELS", "RECIPIENT_LABELS_ES"],
  ["FINDING_LABELS", "FINDING_LABELS_ES"],
];

const messagesSrc = readFileSync(join(root, "web", "src", "messages.ts"), "utf8");

/** One table's entries, parsed from its object literal (brace-matched, string-aware). */
function sourceTable(name: string): Map<string, string> {
  const decl = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*:\\s*Record<string,\\s*string>\\s*=\\s*\\{`).exec(messagesSrc);
  assert.ok(decl, `no ${name} table in messages.ts`);
  let i = decl.index + decl[0].length;
  let depth = 1;
  let inString = false;
  let end = -1;
  for (; i < messagesSrc.length; i += 1) {
    const ch = messagesSrc[i]!;
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  assert.notEqual(end, -1, `unterminated ${name} table`);
  const body = messagesSrc.slice(decl.index + decl[0].length, end);
  const out = new Map<string, string>();
  for (const m of body.matchAll(/(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_$][A-Za-z0-9_$-]*))\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    out.set(m[1] ?? m[2]!, m[3]!);
  }
  assert.ok(out.size > 0, `${name} parsed to zero entries`);
  return out;
}

describe("messages.ts source parity (en/es label tables)", () => {
  test("every EN table and its ES twin hold the same keys with the same placeholders", () => {
    for (const [enName, esName] of MESSAGE_TABLES) {
      const en = sourceTable(enName);
      const es = sourceTable(esName);
      const missing = [...en.keys()].filter((k) => !es.has(k));
      assert.deepEqual(missing, [], `${enName}/${esName}: Spanish is missing keys: ${missing.join(", ")}`);
      const extra = [...es.keys()].filter((k) => !en.has(k));
      assert.deepEqual(extra, [], `${enName}/${esName}: Spanish has keys with no English source: ${extra.join(", ")}`);
      const bad = [...en.keys()].filter((k) => JSON.stringify(placeholders(en.get(k)!)) !== JSON.stringify(placeholders(es.get(k)!)));
      assert.deepEqual(bad, [], `${enName}/${esName}: placeholder mismatch (en vs es): ${bad.join(", ")}`);
    }
  });

  test("emitted messages match the messages.ts source tables exactly", () => {
    const groupOf: Record<string, string> = {
      CHECK_LABELS: "checkLabels",
      REASONS: "reasons",
      ACTION_LABELS: "actionLabels",
      STATUS_LABELS: "statusLabels",
      ORIGIN_LABELS: "originLabels",
      ROLE_LABELS: "roleLabels",
      CATEGORY_LABELS: "categoryLabels",
      RECIPIENT_LABELS: "recipientLabels",
      FINDING_LABELS: "findingLabels",
    };
    for (const lang of ["en", "es"] as const) {
      const emitted = loadLocale(lang);
      for (const [enName, esName] of MESSAGE_TABLES) {
        const source = sourceTable(lang === "en" ? enName : esName);
        assert.deepEqual(emitted.messages[groupOf[enName]!]!, Object.fromEntries(source), `${lang} messages.${groupOf[enName]} differs from messages.ts ${lang === "en" ? enName : esName}`);
      }
    }
  });
});
