// CN-AI (26C) — the executed advisory-airlock coverage audit, as a
// tree sweep, plus the live-fire audit's record.
//
// AI_CONSOLIDATION.md §1 scoped its completeness claim: until a
// tree-level import sweep for provider SDKs ran, the touchpoint
// inventory was complete only for the advisor substrate and its
// consumers. This test is that sweep, and the airlock direction
// check beside it:
//
//   1. No provider SDK is imported anywhere in the tree, and the
//      provider's API host is named only in the advisor adapter
//      and the configuration defaults — language models are reached
//      only through the provider-independent advisor interface
//      (§3's consistent model interface).
//   2. The modules that decide and execute — gate authorization,
//      the dispatcher, Governed Execution, the Constitution
//      Engine evaluator — import no advisor module at all. The
//      advisory layer's outputs are not inputs to them; that is
//      the airlock (§4), checked in the import graph, which is
//      where a future touchpoint would have to cross it.
//
// The behavioural half of the audit — an adversarial advisor
// failing to move release state while a human release completes —
// is the live-fire suite in tests/integration/advisory-airlock
// .test.ts (PostgreSQL), executed for this increment and recorded
// in AI_CONSOLIDATION.md §6; it runs in CI wherever
// ALETHEIA_TEST_POSTGRES_URL is set.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const root = findRoot();
const rel = (p: string) => relative(root, p).replaceAll("\\", "/");

function walk(dir: string, extensions: string[]): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "dist") continue;
      out.push(...walk(full, extensions));
    } else if (extensions.some((e) => entry.endsWith(e))) out.push(full);
  }
  return out;
}

const PROVIDER_HOST = "api.anthropic.com";

/** True when the text names the provider host as a hostname token —
 *  the host itself or a subdomain of it — rather than as an arbitrary
 *  substring (a longer hostname that merely contains the string, such
 *  as another provider's domain, does not name this host). */
function namesProviderHost(text: string): boolean {
  return text
    .split(/[^A-Za-z0-9.-]+/)
    .map((tok) => tok.replace(/^\.+|\.+$/g, ""))
    .some((tok) => tok === PROVIDER_HOST || tok.endsWith(`.${PROVIDER_HOST}`));
}

const PROVIDER_SDKS = ["@anthropic-ai/", "openai", "@google/generative-ai", "@google-cloud/aiplatform", "cohere-ai", "@mistralai/", "@aws-sdk/client-bedrock"];
const PROVIDER_HOST_ALLOWED = new Set(["src/server/advisor/anthropic-advisor.ts", "src/server/config.ts", "scripts/security-lint.mjs", "tests/unit/ai-touchpoint-sweep.test.ts"]);

/** Modules that decide or execute: none may import the advisory layer. */
const DECIDING_MODULES = [
  "src/server/proofspine/authorization.ts",
  "src/server/proofspine/authorization-pg.ts",
  "src/server/proofspine/dispatcher.ts",
  "src/server/proofspine/dispatcher-pg.ts",
  "src/server/proofspine/execution.ts",
  "src/server/proofspine/execution-pg.ts",
  "src/server/domain/constitution-engine.ts",
  "src/server/domain/governed-execution.ts",
];

describe("CN-AI advisory-airlock coverage audit (tree sweep)", () => {
  test("no provider SDK is imported anywhere, and the provider host is named only at the adapter and configuration", () => {
    const files = [
      ...walk(join(root, "src"), [".ts"]),
      ...walk(join(root, "core"), [".js"]),
      ...walk(join(root, "web", "src"), [".ts", ".tsx"]),
      ...walk(join(root, "verifier"), [".mjs", ".js"]),
      ...walk(join(root, "scripts"), [".mjs"]),
    ];
    const sdkHits: string[] = [];
    const hostHits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const sdk of PROVIDER_SDKS) {
        if (new RegExp(`(?:from\\s+|import\\s*\\(|require\\()\\s*["'][^"']*${sdk.replace("/", "\\/")}`).test(text)) sdkHits.push(`${rel(file)} imports ${sdk}`);
      }
      if (namesProviderHost(text) && !PROVIDER_HOST_ALLOWED.has(rel(file))) hostHits.push(rel(file));
    }
    assert.deepEqual(sdkHits, [], `provider SDK imports outside the advisor adapter: ${sdkHits.join(", ")}`);
    assert.deepEqual(hostHits, [], `provider host named outside the adapter/configuration: ${hostHits.join(", ")}`);
  });

  test("deciding and executing modules import no advisor module (the airlock, in the import graph)", () => {
    for (const file of DECIDING_MODULES) {
      const text = readFileSync(join(root, file), "utf8");
      const imports = [...text.matchAll(/(?:from\s+|import\s*\()\s*["']([^"']+)["']/g)].map((m) => m[1]!);
      const advisorImports = imports.filter((i) => i.includes("advisor/") || i.includes("advisor.js"));
      assert.deepEqual(advisorImports, [], `${file} imports the advisory layer: ${advisorImports.join(", ")}`);
    }
  });

  test("every advisor-module consumer is one of the recorded touchpoint consumers", () => {
    // The recorded consumers of the advisor substrate (AI_CONSOLIDATION
    // §1): the app wiring, the context, the recommendation and
    // deliberation domains, action proposals (advisory origin), the
    // retrieval snapshot provenance, the airlock audit itself, and
    // the routes that serve them. A new consumer is a new touchpoint
    // surface: it must be recorded in AI_CONSOLIDATION.md and added
    // here in the same change.
    const allowed = new Set([
      "src/server/app.ts",
      "src/server/cli.ts",
      "src/server/context.ts",
      "src/server/routes.ts",
      "src/server/domain/action-proposals.ts",
      "src/server/domain/advisory-deliberation.ts",
      "src/server/domain/recommendations.ts",
      "src/server/domain/retrieval-snapshots.ts",
      "src/server/proofspine/advisory-airlock.ts",
      "src/server/http/advisor-rate-limit.ts",
      "src/server/advisor/anthropic-advisor.ts",
      "src/server/advisor/orchestrator.ts",
      "src/server/advisor/roles.ts",
      "src/server/advisor/science-client.ts",
      "src/server/advisor/template-advisor.ts",
      "src/server/advisor/tools.ts",
      "src/server/advisor/types.ts",
    ]);
    const consumers = new Set<string>();
    for (const file of walk(join(root, "src"), [".ts"])) {
      const text = readFileSync(file, "utf8");
      if (/(?:from\s+|import\s*\()\s*["'][^"']*advisor\//.test(text) || /(?:from\s+|import\s*\()\s*["'][^"']*advisor\.js/.test(text)) consumers.add(rel(file));
    }
    const unrecorded = [...consumers].filter((c) => !allowed.has(c));
    assert.deepEqual(unrecorded, [], `advisor consumers not recorded in AI_CONSOLIDATION.md §1: ${unrecorded.join(", ")}`);
  });
});
