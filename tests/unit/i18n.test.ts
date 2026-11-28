// i18n parity test (v19 WS5, V18-UI-004).
// The web client is bundled, not compiled to importable modules, so this test
// reads web/src/i18n.tsx as text and checks the STRINGS literal directly:
// every key present in English must exist in Spanish with the same
// {placeholder} set, and vice versa. A missing key would surface in the UI
// as an untranslated English fallback (or a raw key) for Spanish users.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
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

const src = readFileSync(join(findRoot(), "web", "src", "i18n.tsx"), "utf8");

function block(lang: "en" | "es"): Map<string, string> {
  // STRINGS = { en: { ... }, es: { ... } }; take the object literal for one language.
  const start = src.indexOf(`${lang}: {`);
  assert.notEqual(start, -1, `no ${lang} block in i18n.tsx`);
  const end = src.indexOf("\n  },", start);
  assert.notEqual(end, -1, `unterminated ${lang} block`);
  const text = src.slice(start, end);
  const out = new Map<string, string>();
  for (const m of text.matchAll(/"((?:[^"\\]|\\.)*)":\s*"((?:[^"\\]|\\.)*)"/g)) {
    out.set(m[1]!, m[2]!);
  }
  return out;
}

function placeholders(s: string): string[] {
  return [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]!).sort();
}

describe("i18n string parity (en/es)", () => {
  test("every English key has a Spanish translation with the same placeholders", () => {
    const en = block("en");
    const es = block("es");
    assert.ok(en.size > 20, `expected a real string table, got ${en.size} en keys`);
    const missing = [...en.keys()].filter((k) => !es.has(k));
    assert.deepEqual(missing, [], `Spanish is missing keys: ${missing.join(", ")}`);
    const extra = [...es.keys()].filter((k) => !en.has(k));
    assert.deepEqual(extra, [], `Spanish has keys with no English source: ${extra.join(", ")}`);
    const bad = [...en.keys()].filter((k) => JSON.stringify(placeholders(en.get(k)!)) !== JSON.stringify(placeholders(es.get(k)!)));
    assert.deepEqual(bad, [], `placeholder mismatch (en vs es): ${bad.join(", ")}`);
  });

  test("no value is empty and no key leaks its own name as the translation", () => {
    for (const [lang, map] of [["en", block("en")], ["es", block("es")]] as const) {
      for (const [k, v] of map) {
        assert.notEqual(v.trim(), "", `${lang}:${k} is empty`);
        assert.notEqual(v, k, `${lang}:${k} renders as its own key`);
      }
    }
  });
});
