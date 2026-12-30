// Generalised import-graph verification (B4, corpus mining 2026-12-02).
//
// The architecture tests check specific point rules well (who may write
// executions, who may call the gate), and dependency-cruiser checks the
// top-level layer rules for shipped code. What neither did: verify the
// layer graph as a whole, over the whole tree, in the test suite — so a
// NEW cross-layer import of a kind not yet imagined passed silently, and
// import cycles were only a lint warning. This test builds the real module
// graph from the sources and checks it against a declared layer graph:
//
//   core     -> core
//   verifier -> core, verifier
//   src      -> core, src
//   web      -> web            (+ the one documented exception below)
//   tests    -> core, src, tests
//   scripts  -> tooling: any in-repo layer (not shipped; cycle-checked)
//
// The exceptions, each documented where it is declared below: the
// client's Verify page may import core/verify-core.js (offline evidence
// checking in the browser; mirrors .dependency-cruiser.cjs), and the
// guided demo's unit test may import the guide's pure journey state
// model — a dependency-free module the build spec's test plan (§10)
// requires unit tests for, with no other route to it that respects the
// layer graph. Nothing else crosses layers.
//
// Cycles: the strongly connected components of the graph must equal the
// recorded set below exactly. A new cycle — or an existing cycle growing —
// fails. The set was measured on the tree when this test was written; the
// components live inside src/server and correspond to the cycles the
// boundary waiver records for dependency-cruiser's no-circular warning.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { packageRoot } from "../../src/server/app.js";

type Layer = "core" | "verifier" | "src" | "web" | "tests" | "scripts";

const ALLOWED: Record<Layer, readonly Layer[]> = {
  core: ["core"],
  verifier: ["core", "verifier"],
  src: ["core", "src"],
  web: ["web"],
  tests: ["core", "src", "tests"],
  scripts: ["core", "verifier", "src", "web", "tests", "scripts"],
};

/** The documented cross-layer edges outside the table. */
const EXCEPTION_EDGES = new Set([
  "web/src/pages/Verify.tsx -> core/verify-core.js",
  // Guided demo Slice A: the spec's §10 unit tests exercise the pure
  // journey state model directly. The model imports nothing at all
  // (no DOM, no React, no server code), so the edge carries no layer
  // coupling beyond the model itself.
  "tests/unit/guide-journey.test.ts -> web/src/guide/journey.ts",
  // CN-UX navigation build: the navigation unit test pins the pure
  // navigation model directly. The model imports nothing at all
  // (no DOM, no React, no server code — labels are plain i18n key
  // strings), so the edge carries no layer coupling beyond the
  // model itself, on the guide-journey precedent above.
  "tests/unit/navigation.test.ts -> web/src/navigation.ts",
]);

/** Recorded import cycles (strongly connected components, sorted). */
const WAIVED_CYCLES: string[][] = [
  [
    "src/server/advisor/types.ts",
    "src/server/auth/security-log.ts",
    "src/server/auth/totp-store.ts",
    "src/server/auth/users.ts",
    "src/server/context.ts",
    "src/server/domain/actions.ts",
    "src/server/domain/contradictions.ts",
    "src/server/domain/manual-path.ts",
    "src/server/domain/matters.ts",
    "src/server/mail/mailer.ts",
    "src/server/proofspine/execution-pg.ts",
    "src/server/proofspine/records-pg.ts",
    "src/server/proofspine/records.ts",
    "src/server/proofspine/snapshot-pg.ts",
    "src/server/proofspine/snapshot-proof-objects.ts",
    "src/server/transports/types.ts",
  ],
  ["src/server/crypto/key-service.ts", "src/server/crypto/revocation.ts", "src/server/crypto/signer.ts"],
  ["src/server/db/store.ts", "src/server/events.ts", "src/server/proofspine/migration-checkpoint.ts"],
  ["src/server/proofspine/dispatcher-pg.ts", "src/server/proofspine/dispatcher.ts"],
];

const EXTS = [".ts", ".tsx", ".js", ".mjs", ".cjs"];
const TOPS = ["core", "src", "web", "verifier", "tests", "scripts", "sdk"] as const;

function layerOf(rel: string): Layer {
  // The Runtime SDK (sdk/) is a client library over the API surface: it
  // imports nothing in-repo outside itself, so it sits in the src layer
  // for graph purposes and its files are collected via TOPS below.
  if (rel.startsWith("sdk/")) return "src";
  if (rel.startsWith("core/")) return "core";
  if (rel.startsWith("verifier/")) return "verifier";
  if (rel.startsWith("web/")) return "web";
  if (rel.startsWith("tests/")) return "tests";
  if (rel.startsWith("scripts/")) return "scripts";
  return "src";
}

function collectFiles(rootDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === "dist") continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (EXTS.some((x) => e.name.endsWith(x))) out.push(relative(rootDir, p));
    }
  };
  for (const top of TOPS) {
    try {
      walk(join(rootDir, top));
    } catch {
      // A layer directory may be absent in a fixture tree.
    }
  }
  return out.sort();
}

/** Source with comments removed, so prose about imports does not count as code. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const IMPORT_RE = /(?:import|export)[^"']*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|require\s*\(\s*["']([^"']+)["']\s*\)/g;

export interface GraphReport {
  layerViolations: string[];
  unresolved: string[];
  cycles: string[][];
}

export function checkImportGraph(rootDir: string): GraphReport {
  const files = collectFiles(rootDir);
  const fileSet = new Set(files);
  const resolveImport = (fromRel: string, spec: string): string | null => {
    if (!spec.startsWith(".")) return null; // bare specifier: node builtin or npm package
    let rel = relative(rootDir, resolve(rootDir, dirname(fromRel), spec));
    if (rel.startsWith("dist/")) rel = rel.slice("dist/".length); // scripts import the built tree; map back to sources
    const candidates = [rel, ...EXTS.map((e) => rel + e), ...EXTS.map((e) => join(rel, `index${e}`))];
    const mapped = candidates.flatMap((c) => [c, c.replace(/\.js$/, ".ts"), c.replace(/\.js$/, ".tsx"), c.replace(/\.mjs$/, ".ts")]);
    for (const c of mapped) if (fileSet.has(c)) return c;
    return `UNRESOLVED:${rel}`;
  };

  const graph = new Map<string, Set<string>>();
  const layerViolations: string[] = [];
  const unresolved: string[] = [];
  for (const rel of files) {
    const text = code(readFileSync(join(rootDir, rel), "utf8"));
    const targets = new Set<string>();
    for (const m of text.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (!spec) continue;
      const target = resolveImport(rel, spec);
      if (target === null) continue;
      if (target.startsWith("UNRESOLVED:")) {
        unresolved.push(`${rel} -> ${spec}`);
        continue;
      }
      if (target !== rel) targets.add(target);
      const edge = `${rel} -> ${target}`;
      if (!EXCEPTION_EDGES.has(edge) && !ALLOWED[layerOf(rel)].includes(layerOf(target))) {
        layerViolations.push(`${edge} (${layerOf(rel)} may not import ${layerOf(target)})`);
      }
    }
    graph.set(rel, targets);
  }

  // Tarjan's algorithm: strongly connected components with more than one
  // member are import cycles.
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const strongconnect = (v: string): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!index.has(w)) {
        strongconnect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const scc: string[] = [];
      let w = "";
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1) cycles.push(scc.sort());
    }
  };
  for (const v of graph.keys()) if (!index.has(v)) strongconnect(v);
  cycles.sort((a, b) => a.join("\n").localeCompare(b.join("\n")));

  return { layerViolations: layerViolations.sort(), unresolved: unresolved.sort(), cycles };
}

test("the whole-tree import graph respects the declared layer graph", () => {
  const report = checkImportGraph(packageRoot());
  assert.deepEqual(report.unresolved, [], "every relative import resolves to a source file");
  assert.deepEqual(report.layerViolations, [], "no cross-layer imports outside the declared graph");
});

test("import cycles are exactly the recorded set — no new cycle, no grown cycle", () => {
  const report = checkImportGraph(packageRoot());
  assert.deepEqual(report.cycles, WAIVED_CYCLES);
});

test("the checker catches planted violations (fixture tree)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-import-graph-"));
  try {
    const write = (rel: string, text: string): void => {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), text);
    };
    // A clean mini-tree passes.
    write("core/leaf.js", "export const leaf = 1;\n");
    write("src/uses.ts", "import { leaf } from \"../core/leaf.js\";\nexport const x = leaf;\n");
    let report = checkImportGraph(dir);
    assert.deepEqual(report.layerViolations, []);
    assert.deepEqual(report.cycles, []);

    // A cross-layer import of a kind the point rules never named: core
    // reaching up into the server.
    write("core/bad.js", "import { x } from \"../src/uses.ts\";\nexport const bad = x;\n");
    // A brand-new import cycle inside src.
    write("src/a.ts", "import { b } from \"./b.js\";\nexport const a = b;\n");
    write("src/b.ts", "import { a } from \"./a.js\";\nexport const b = a;\n");
    report = checkImportGraph(dir);
    assert.ok(
      report.layerViolations.some((v) => v.startsWith("core/bad.js -> src/uses.ts")),
      `planted cross-layer import is caught: ${report.layerViolations.join("; ")}`,
    );
    assert.ok(
      report.cycles.some((c) => c.includes("src/a.ts") && c.includes("src/b.ts")),
      `planted cycle is caught: ${JSON.stringify(report.cycles)}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
