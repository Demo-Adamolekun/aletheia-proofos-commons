// Named-finalizer exclusivity (B2). The release chain has exactly one
// finalizer per step, and this test proves it stays that way:
//
//   * finalizeMatterAsync — the only function that seals a
//     MatterLedgerRecord — may be called only from the finalize route.
//   * issueReceiptAsync / issueReceiptPg — the only functions that issue an
//     ExportReceipt — may be called only from their dispatcher.
//   * persistEvaluationAsync / persistEvaluationPg — the only functions that
//     persist a gate evaluation — may be called only from the dispatcher /
//     the Postgres execution path.
//
// Two layers: (1) call-site enumeration — every source file that mentions a
// finalizer must be its definition file or a registered caller; (2) write
// exclusivity — the INSERT statements for the three chain tables may appear
// only in their spine modules. The advisor tree (src/server/advisor) is
// asserted to reference none of it: advisory output can never finalize,
// receipt, or evaluate (advisory-never-authority). The scanner is exercised
// against a synthetic violating tree first, so the test is known to have
// teeth.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();

interface FinalizerRule {
  name: string;
  definedIn: string;
  allowedCallers: string[];
}

const FINALIZERS: FinalizerRule[] = [
  { name: "finalizeMatterAsync", definedIn: "src/server/proofspine/ledger.ts", allowedCallers: ["src/server/routes.ts"] },
  { name: "issueReceiptAsync", definedIn: "src/server/proofspine/records.ts", allowedCallers: ["src/server/proofspine/dispatcher.ts"] },
  { name: "issueReceiptPg", definedIn: "src/server/proofspine/records-pg.ts", allowedCallers: ["src/server/proofspine/dispatcher-pg.ts"] },
  { name: "persistEvaluationAsync", definedIn: "src/server/proofspine/records.ts", allowedCallers: ["src/server/proofspine/dispatcher.ts"] },
  {
    name: "persistEvaluationPg",
    definedIn: "src/server/proofspine/records-pg.ts",
    allowedCallers: ["src/server/proofspine/dispatcher-pg.ts", "src/server/proofspine/execution-pg.ts"],
  },
];

const WRITE_RULES: { table: string; allowedFiles: string[] }[] = [
  { table: "ledger_records", allowedFiles: ["src/server/proofspine/ledger.ts"] },
  { table: "export_receipts", allowedFiles: ["src/server/proofspine/records.ts", "src/server/proofspine/records-pg.ts"] },
  { table: "gate_evaluations", allowedFiles: ["src/server/proofspine/records.ts", "src/server/proofspine/records-pg.ts"] },
];

function scanTree(files: Map<string, string>): string[] {
  const violations: string[] = [];
  for (const rule of FINALIZERS) {
    for (const [path, content] of files) {
      if (!content.includes(rule.name)) continue;
      if (path === rule.definedIn) continue;
      if (!rule.allowedCallers.includes(path)) violations.push(`${rule.name} is referenced by ${path}, which is not a registered caller`);
    }
  }
  for (const rule of WRITE_RULES) {
    const needle = `INSERT INTO ${rule.table}`;
    for (const [path, content] of files) {
      if (content.includes(needle) && !rule.allowedFiles.includes(path)) {
        violations.push(`${needle} appears in ${path}, outside its spine module(s)`);
      }
    }
  }
  return violations;
}

function loadSourceTree(): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith(".ts")) files.set(relative(ROOT, full).split("\\").join("/"), readFileSync(full, "utf8"));
    }
  };
  walk(join(ROOT, "src"));
  return files;
}

test("B2 scanner has teeth: a planted finalizer call outside the registry is detected", () => {
  const files = new Map<string, string>([
    ["src/server/proofspine/ledger.ts", "export async function finalizeMatterAsync() {}"],
    ["src/server/advisor/template.ts", "import { finalizeMatterAsync } from \"../proofspine/ledger.js\"; void finalizeMatterAsync;"],
    ["src/server/advisor/anthropic.ts", "await store.run(\"INSERT INTO ledger_records (id) VALUES (?)\", id);"],
  ]);
  const violations = scanTree(files);
  assert.equal(violations.length, 2, violations.join(" | "));
});

test("B2: only the named finalizers can finalize, receipt, and evaluate — call sites match the registry exactly", () => {
  const files = loadSourceTree();
  assert.deepEqual(scanTree(files), []);
  // The registry is exact, not a subset: every registered caller really does
  // reference its finalizer (a stale registry entry fails here).
  for (const rule of FINALIZERS) {
    assert.ok(files.get(rule.definedIn)?.includes(`function ${rule.name}`), `${rule.name} must be defined in ${rule.definedIn}`);
    for (const caller of rule.allowedCallers) {
      assert.ok(files.get(caller)?.includes(rule.name), `${caller} is registered as a caller of ${rule.name} but does not reference it`);
    }
  }
});

test("B2: the advisor tree references no finalizer and writes no chain table (advisory never authority)", () => {
  const files = loadSourceTree();
  const advisorFiles = [...files.keys()].filter((p) => p.startsWith("src/server/advisor/"));
  assert.ok(advisorFiles.length > 0, "advisor tree must exist for this test to mean anything");
  for (const path of advisorFiles) {
    const content = files.get(path) ?? "";
    for (const rule of FINALIZERS) assert.ok(!content.includes(rule.name), `${path} references ${rule.name}`);
    for (const rule of WRITE_RULES) assert.ok(!content.includes(`INSERT INTO ${rule.table}`), `${path} writes ${rule.table}`);
  }
});
