// SPDX-License-Identifier: MPL-2.0
// Resource allocation (RL-9, backlog 18A) — the §7
// no-execution-path property, tested as a property of the shipped
// artefacts, not as a comment: the allocation module exposes no
// route, connector, or Governed Execution registration capable of
// effecting a transfer, purchase, employment action, or financial
// commitment. Its routes are record/read/amend/withdraw over
// advisory records; its module imports nothing from the execution
// layer; and none of its exports is an execution verb.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as allocation from "../../src/server/domain/resource-allocation.js";

function root(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

test("§7: the allocation module imports no execution machinery", () => {
  const source = readFileSync(join(root(), "src/server/domain/resource-allocation.ts"), "utf8");
  for (const forbidden of ["governed-execution", "connectors", "dispatchOrder", "authorizeOrder", "createOrder"]) {
    assert.ok(!source.includes(forbidden), `resource-allocation.ts must not reference ${forbidden}`);
  }
  const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  for (const specifier of imports) {
    assert.ok(
      ["../db/store.js", "../crypto/hash.js", "../util.js", "./aoda.js"].includes(specifier as string),
      `unexpected import in resource-allocation.ts: ${specifier}`,
    );
  }
});

test("§7: no exported member of the allocation module is an execution verb", () => {
  const executionVerbs = [/execut/i, /dispatch/i, /transfer/i, /purchase/i, /pay/i, /commitFunds/i, /hire/i, /terminate/i];
  for (const name of Object.keys(allocation)) {
    for (const verb of executionVerbs) {
      assert.ok(!verb.test(name), `export "${name}" looks like an execution path`);
    }
  }
});

test("§7: the allocation routes are advisory record operations only", () => {
  const routes = readFileSync(join(root(), "src/server/routes.ts"), "utf8");
  const section = routes.slice(routes.indexOf("Resource allocation exercises"), routes.indexOf("Governed Execution (directive §9"));
  assert.ok(section.length > 0, "the resource-allocation route section exists");
  const methods = [...section.matchAll(/method: "([A-Z]+)"/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(methods)].sort(), ["GET", "POST"]);
  const paths = [...section.matchAll(/path: "([^"]+)"/g)].map((match) => match[1] as string);
  assert.ok(paths.length >= 5);
  for (const path of paths) {
    assert.ok(path?.startsWith("/api/v1/resource-allocation/"), `unexpected allocation route ${path}`);
    assert.ok(!/execute|dispatch|transfer|purchase|pay/.test(path), `allocation route ${path} looks like an execution path`);
  }
  for (const suffix of ["", "/:exerciseKey", "/:exerciseKey/versions", "/:exerciseKey/amend", "/:exerciseKey/withdraw"]) {
    assert.ok(paths.some((path) => path === `/api/v1/resource-allocation/exercises${suffix}`), `missing route for suffix "${suffix}"`);
  }
});
