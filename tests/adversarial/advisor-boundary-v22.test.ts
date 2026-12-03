// Architectural boundary: advisory code cannot confer execution authority
// (invariant B). The advisor (src/server/advisor/) produces recommendations
// only; it must not import or invoke privileged execution/signing
// capabilities. This is a static scan of the shipped advisor sources —
// it fails the build the moment a privileged import or call site appears,
// instead of relying on review to catch it.
//
// The dependency-cruiser config at the repo root (.dependency-cruiser.cjs)
// is outside Agent B's paths, so the equivalent rule is recorded in
// _coord/agent-b-notes.md as a requested cruiser addition; this test is
// the enforcement that ships with v22.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkAdvisorOutput } from "../../src/server/advisor/types.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";

// Repo root found by walking up to package.json, so the test works both
// from source (bun: tests/adversarial/) and compiled (node: dist/tests/adversarial/),
// where a fixed ".." count would point at dist/ and find no .ts sources.
function findRoot(start: string): string {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, "package.json"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error("advisor-boundary: could not locate repo root (no package.json found walking up)");
    dir = parent;
  }
}

const ROOT = findRoot(dirname(fileURLToPath(import.meta.url)));
const ADVISOR_DIR = join(ROOT, "src", "server", "advisor");

function listTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTs(path));
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(path);
  }
  return out.sort();
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
}

// Import targets that would give advisory code privileged reach.
const FORBIDDEN_IMPORT_SEGMENTS = ["proofspine", "crypto", "db", "transports", "routes"];
// Call-site patterns for privileged capabilities (checked on comment-free source).
const FORBIDDEN_CALLS: [RegExp, string][] = [
  [/\bsignPayload\s*\(/, "signPayload"],
  [/\bsignPayloadAsync\s*\(/, "signPayloadAsync"],
  [/\bexecuteProtectedAction\w*\s*\(/, "executeProtectedAction"],
  [/\bverifyEnvelope\s*\(/, "verifyEnvelope"],
  [/\bnew\s+KeyStore\s*\(/, "new KeyStore"],
  [/\btransport\.send\s*\(/, "transport.send"],
  [/\bdispatch(er)?\s*\(/, "dispatch"],
  [/\bappendEvent\w*\s*\(/, "appendEvent"],
  [/\bopenAppAsync\s*\(/, "openAppAsync"],
];

test("advisor-boundary: no advisor file imports privileged modules", () => {
  const files = listTs(ADVISOR_DIR);
  assert.ok(files.length >= 3, `expected at least 3 advisor sources, found ${files.length}`);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const imports = [...source.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]!);
    const dynamicImports = [...source.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!);
    for (const target of [...imports, ...dynamicImports]) {
      const resolved = target.startsWith(".") ? resolve(dirname(file), target) : target;
      for (const segment of FORBIDDEN_IMPORT_SEGMENTS) {
        assert.ok(
          !resolved.includes(`/server/${segment}/`) && !resolved.endsWith(`/server/${segment}`) && resolved !== `../${segment}`,
          `${file} imports privileged module ${target}`,
        );
      }
      assert.ok(!/routes(\.js)?$/.test(target), `${file} imports routes (${target})`);
    }
  }
});

test("advisor-boundary: no advisor file invokes privileged execution / signing", () => {
  for (const file of listTs(ADVISOR_DIR)) {
    const code = stripComments(readFileSync(file, "utf8"));
    for (const [pattern, name] of FORBIDDEN_CALLS) {
      assert.ok(!pattern.test(code), `${file} references privileged capability ${name}`);
    }
  }
});

test("advisor-boundary: checkAdvisorOutput rejects unknown fields and values", () => {
  const good = {
    summary: "A short summary.",
    rationale: "Because the papers say so.",
    proposedActionType: "send_client_notice",
    proposedRecipientKind: "client",
    draftContent: "Dear Client, ...",
    risks: ["The deadline may pass."],
  };
  assert.deepEqual(checkAdvisorOutput(good), good);
  assert.throws(() => checkAdvisorOutput({ ...good, executeNow: true }), /unexpected field executeNow/);
  assert.throws(() => checkAdvisorOutput({ ...good, proposedActionType: "delete_everything" }), /unknown action type/);
  assert.throws(() => checkAdvisorOutput({ ...good, summary: "x".repeat(1001) }), /summary is invalid/);
  assert.throws(() => checkAdvisorOutput({ ...good, risks: Array.from({ length: 11 }, (_, i) => `risk ${i}`) }), /risks is invalid/);
  assert.throws(() => checkAdvisorOutput({ ...good, draftContent: 42 }), /draftContent is invalid/);
  assert.deepEqual(checkAdvisorOutput({ ...good, draftContent: null, proposedActionType: null, proposedRecipientKind: null }), {
    ...good,
    draftContent: null,
    proposedActionType: null,
    proposedRecipientKind: null,
  });
});

test("advisor-boundary: the template advisor's output passes the output check (no privileged fields)", async () => {
  const { output } = await new TemplateAdvisor().recommend({
    reference: "ADV-1",
    title: "Test matter",
    category: "housing",
    clientName: "Jordan Example",
    description: "SYNTHETIC DEMONSTRATION RECORD.",
  });
  assert.doesNotThrow(() => checkAdvisorOutput(output));
  // RFC-068: the template output also carries the contract-v2
  // resolutionPaths field (one honestly framed path). RFC-072: it also
  // carries claims (each bound to a source or marked unsupported). The
  // set stays pinned exactly — any further field fails this test.
  assert.deepEqual(Object.keys(output).sort(), ["claims", "draftContent", "proposedActionType", "proposedRecipientKind", "rationale", "resolutionPaths", "risks", "summary"]);
});
