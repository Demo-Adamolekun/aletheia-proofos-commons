// CN-UX (19A) — the seven-function navigation model, pinned.
//
// web/src/navigation.ts is the console's principal navigation:
// seven functions in lifecycle order, existing pages grouped under
// them. This test pins the model to the tree so a page cannot land
// unplaced, a placed page cannot lose its dispatch route, and a
// navigation label cannot drift out of the string tables or back
// into architectural vocabulary (UX_NAVIGATION.md §3: architectural
// names appear inside their function, not as top-level navigation).

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ENTRY_COMPONENTS, NAV_FUNCTIONS, navHrefs } from "../../web/src/navigation.js";

function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const root = findRoot();
const read = (p: string) => readFileSync(join(root, p), "utf8");

/**
 * Page-level components: the exports of web/src/pages/*.tsx that
 * other web modules actually import. Sub-components exported for a
 * sibling page file's use within the same page (GateChecklist,
 * PolicyRules, …) are part of their importing page's placement, not
 * placements of their own.
 */
function pageExports(): Map<string, string> {
  const exported = new Map<string, string>();
  for (const file of readdirSync(join(root, "web", "src", "pages")).filter((f) => f.endsWith(".tsx"))) {
    const text = read(`web/src/pages/${file}`);
    for (const m of text.matchAll(/export (?:function|const) ([A-Z][A-Za-z0-9]*)/g)) exported.set(m[1]!, file);
  }
  const imported = new Set<string>();
  const webFiles: string[] = [];
  const collect = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) collect(full);
      else if (/\.tsx?$/.test(entry.name)) webFiles.push(full);
    }
  };
  collect(join(root, "web", "src"));
  for (const file of webFiles) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/import \{([^}]+)\} from "[^"]*pages\/[A-Za-z]+|import \{([^}]+)\} from "\.\/[A-Za-z]+"/g)) {
      const names = (m[1] ?? m[2] ?? "").split(",").map((s) => s.trim().split(" as ")[0]!.trim()).filter(Boolean);
      for (const n of names) if (exported.has(n)) imported.add(n);
    }
  }
  return new Map([...exported].filter(([name]) => imported.has(name)));
}

/** The en/es string tables from web/src/i18n.tsx, as key -> value. */
function stringTables(): { en: Map<string, string>; es: Map<string, string> } {
  const text = read("web/src/i18n.tsx");
  const tables: Record<string, Map<string, string>> = {};
  for (const lang of ["en", "es"] as const) {
    const start = text.indexOf(`  ${lang}: {`);
    assert.ok(start >= 0, `${lang} table found`);
    const body = text.slice(start, text.indexOf("\n  },", start));
    const map = new Map<string, string>();
    for (const m of body.matchAll(/"([^"]+)":\s*"((?:[^"\\]|\\.)*)"/g)) map.set(m[1]!, m[2]!);
    tables[lang] = map;
  }
  return tables as { en: Map<string, string>; es: Map<string, string> };
}

describe("CN-UX seven-function navigation model", () => {
  test("the seven functions appear exactly once, in lifecycle order", () => {
    assert.deepEqual(
      NAV_FUNCTIONS.map((f) => f.id),
      ["discover", "understand", "deliberate", "authorize", "execute", "verify", "improve"],
    );
  });

  test("every exported page component is placed in a function or the entry set", () => {
    const placed = new Set([...NAV_FUNCTIONS.flatMap((f) => f.components), ...ENTRY_COMPONENTS]);
    const unplaced = [...pageExports().entries()].filter(([name]) => !placed.has(name));
    assert.deepEqual(unplaced, [], `page components with no navigation placement: ${unplaced.map(([n, f]) => `${n} (${f})`).join(", ")}`);
    const phantom = [...placed].filter((name) => !pageExports().has(name));
    assert.deepEqual(phantom, [], `navigation model names components that do not exist: ${phantom.join(", ")}`);
  });

  test("every navigation href is a route App.tsx dispatches", () => {
    const app = read("web/src/App.tsx");
    const dispatched = new Set<string>();
    for (const m of app.matchAll(/parts\[0\] === "([a-z-]+)"/g)) dispatched.add(`/${m[1]}`);
    for (const m of app.matchAll(/path === "(\/[a-z-]+)"/g)) dispatched.add(m[1]!);
    dispatched.add("/matters"); // default and fallback route
    const dead = navHrefs().filter((h) => !dispatched.has(h));
    assert.deepEqual(dead, [], `navigation links with no dispatched route: ${dead.join(", ")}`);
  });

  test("every navigation label exists in both string tables and uses customer-facing words", () => {
    const { en, es } = stringTables();
    const keys = NAV_FUNCTIONS.flatMap((f) => [f.labelKey, ...f.links.map((l) => l.labelKey)]);
    for (const key of keys) {
      assert.ok(en.has(key), `en string missing for ${key}`);
      assert.ok(es.has(key), `es string missing for ${key}`);
      const value = en.get(key)!;
      assert.ok(!/proof spine|parliamentary|aoca/i.test(value), `navigation label ${key} uses architectural vocabulary: ${value}`);
    }
  });
});
