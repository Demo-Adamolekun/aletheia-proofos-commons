// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC count single-sourcing tests.
//
// The RFC corpus in docs/rfcs/ is the ONE source of the RFC count. The
// registry (docs/rfcs/registry.json, src/server/rfc-registry.ts) is
// generated from those documents; README.md and site/index.html carry the
// count inside <!-- rfc-count --> markers stamped by
// scripts/generate-rfc-count.mjs; the console's Specifications page
// renders the count live from the registry it serves. These tests are the
// drift gate: add or remove an RFC document without regenerating and
// re-stamping, and this suite fails. (The figure previously read "63" in
// prose while the corpus held 64 documents, and 65 once RFC-067 was
// published while this change was in review; 66 once RFC-063 was
// published — PR #152 landed it without extending this pin, the same
// registry-growth pin fix PR #146's union carries.)

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { RFC_REGISTRY } from "../../src/server/rfc-registry.js";

function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}
const root = findRoot();

const stampedCounts = (rel: string): number[] => {
  const text = readFileSync(join(root, rel), "utf8");
  return [...text.matchAll(/<!-- rfc-count -->(\d+)<!-- \/rfc-count -->/g)].map((m) => Number(m[1]));
};

describe("rfc count single-sourcing", () => {
  test("stamped surfaces match a fresh stamping (generator --check)", () => {
    const out = execFileSync(process.execPath, [join(root, "scripts", "generate-rfc-count.mjs"), "--check"], { cwd: root, encoding: "utf8" });
    assert.match(out, /OK: RFC count/);
  });

  test("the count is the number of RFC documents on disk, and the registry agrees", () => {
    const docs = readdirSync(join(root, "docs", "rfcs")).filter((f) => /^\d{3}-[a-z0-9][a-z0-9-]*\.md$/.test(f));
    assert.equal(RFC_REGISTRY.rfcs.length, docs.length);
    // The published sequence is RFC-001–RFC-062 plus RFC-063, RFC-067,
    // RFC-069, RFC-071 and RFC-075: RFC-064–066, RFC-068, RFC-070 and
    // RFC-072 have no documents in this tree (recorded in
    // tests/unit/rfc-registry.test.ts), so the count of what exists — not
    // the highest number — is the figure.
    // (Pin extended 65 → 66 for RFC-063's arrival via PR #152, disclosed in
    // PR #146's union — the same registry-growth pin class as PR #138/#154;
    // main applied the same alignment in PR #157. Extended 66 → 67 for
    // RFC-075's arrival via this PR, same pin class. Extended 67 → 68 for
    // RFC-073's publication with the PCA build on 2026-12-24, same class.)
    assert.equal(docs.length, 68);
  });

  test("README and the landing page carry the derived count, never a bare stale figure", () => {
    for (const rel of ["README.md", "site/index.html"]) {
      const counts = stampedCounts(rel);
      assert.ok(counts.length > 0, `${rel} carries no rfc-count stamp`);
      for (const n of counts) assert.equal(n, RFC_REGISTRY.rfcs.length, `${rel} stamp disagrees with the registry`);
      const prose = readFileSync(join(root, rel), "utf8").replace(/<!-- rfc-count -->\d+<!-- \/rfc-count -->/g, "");
      assert.ok(!/\b63 (Requests for Comments|numbered design documents)/.test(prose), `${rel} still states the stale figure outside the stamp`);
    }
  });

  test("the console Specifications page renders its count from the registry, not a literal", () => {
    // Read as text, not imported: the layer graph forbids tests importing
    // web/ modules (same pattern as tests/unit/product-version.test.ts).
    const specs = readFileSync(join(root, "web", "src", "pages", "Specs.tsx"), "utf8");
    assert.ok(specs.includes(`t("specs.countLine", { count: String(registry.rfcs.length) })`), "Specs page does not derive its count from the registry");
    const i18n = readFileSync(join(root, "web", "src", "i18n.tsx"), "utf8");
    assert.ok(i18n.includes(`"specs.countLine": "This registry lists {count} Requests for Comments."`), "EN specs.countLine drifted");
    assert.ok(i18n.includes(`"specs.countLine": "Este registro enumera {count} solicitudes de comentarios (RFC)."`), "ES specs.countLine drifted");
  });
});
