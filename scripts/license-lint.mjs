#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// license-lint.mjs — F1 (v23 Phase 0). Guards the license headers of the
// files outsiders most need to reuse.
//
// Scope: project source files under src/, core/, verifier/, scripts/,
// tests/, web/, tools/, deploy/ and examples/ with extensions
// .ts/.tsx/.js/.mjs/.cjs/.py, excluding node_modules, dist, .git and
// generated coverage output.
//
// Rules:
//   1. TAGGED_FILES (below) are the files that carry a license header.
//      Each must contain the tag "SPDX-License-Identifier: MPL-2.0" AND
//      the MPL-2.0 Exhibit A notice sentence. A stripped or altered
//      header in any of them fails the lint.
//   2. No in-scope file may carry an SPDX tag for any other license,
//      and no in-scope file may contain the forbidden not-licensed
//      token (see FORBIDDEN below; it is spelled indirectly so this
//      script does not trip its own scan).
// Files outside TAGGED_FILES currently carry no header at all; adding a
// file to the tagged set is a deliberate act — add its path to
// TAGGED_FILES in the same change that adds its header.
//
// Usage: node scripts/license-lint.mjs [repo-root]
// Exit: 0 = pass, 1 = violations listed on stdout.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] ? resolve(process.argv[2]) : resolve(scriptDir, "..");

const SCAN_DIRS = ["src", "core", "verifier", "scripts", "tests", "web", "tools", "deploy", "examples"];
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".py"]);
const EXCLUDED_DIRS = new Set(["node_modules", "dist", ".git", "coverage", "coverage-client"]);

const TAGGED_FILES = [
  "core/canonical.js",
  "core/cms.js",
  "core/gate-decision.js",
  "core/shadow-review.js",
  "src/server/domain/shadow-review.ts",
  "core/merkle-log.js",
  "core/policy.js",
  "core/redaction-scan.js",
  "core/rule-templates.js",
  "core/subtle.js",
  "core/verify-core.js",
  "scripts/license-lint.mjs",
  "src/server/domain/constitution.ts",
  "scripts/pkcs11-sign-helper.py",
  "verifier/python/aletheia_verify.py",
  "verifier/python/merkle_log.py",
  "verifier/python/test_merkle_log.py",
];

const REQUIRED_TAG = "SPDX-License-Identifier: MPL-2.0";
const REQUIRED_NOTICE = "This Source Code Form is subject to the terms of the Mozilla Public";
// Spelled indirectly: the literal token must never appear in any
// in-scope file, including this one.
const FORBIDDEN = "UN" + "LICENSED";
// Built indirectly so this script's own source does not match it. The
// capture is limited to SPDX identifier characters (letters, digits,
// ".", "+", "-") so a quoted occurrence of a valid tag in prose or code
// still reads as that tag.
const SPDX_PATTERN = new RegExp("SPDX-License-Identifier:" + "\\s*([A-Za-z0-9.+\\-]+)", "g");

function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name)) yield* walk(full);
    } else if (entry.isFile() && EXTENSIONS.has(extname(entry.name))) {
      yield full;
    }
  }
}

const violations = [];
let scanned = 0;

for (const dir of SCAN_DIRS) {
  for (const file of walk(join(root, dir))) {
    scanned += 1;
    const rel = relative(root, file);
    const text = readFileSync(file, "utf8");
    if (text.includes(FORBIDDEN)) {
      violations.push(`${rel}: contains the forbidden not-licensed token`);
    }
    for (const match of text.matchAll(SPDX_PATTERN)) {
      if (match[1] !== "MPL-2.0") {
        violations.push(`${rel}: SPDX tag is "${match[1]}", not MPL-2.0`);
      }
    }
  }
}

for (const rel of TAGGED_FILES) {
  const full = join(root, rel);
  let text;
  try {
    if (!statSync(full).isFile()) throw new Error("not a file");
    text = readFileSync(full, "utf8");
  } catch {
    violations.push(`${rel}: tagged file is missing`);
    continue;
  }
  if (!text.includes(REQUIRED_TAG)) {
    violations.push(`${rel}: missing required tag "${REQUIRED_TAG}"`);
  }
  if (!text.includes(REQUIRED_NOTICE)) {
    violations.push(`${rel}: missing the MPL-2.0 Exhibit A notice`);
  }
}

if (violations.length > 0) {
  console.log(`license-lint: FAIL (${violations.length} violation(s))`);
  for (const v of violations) console.log(`  - ${v}`);
  process.exit(1);
}
console.log(
  `license-lint: PASS — ${scanned} source files scanned, ${TAGGED_FILES.length} tagged files carry MPL-2.0 + Exhibit A, no forbidden token, no non-MPL SPDX tags.`,
);
