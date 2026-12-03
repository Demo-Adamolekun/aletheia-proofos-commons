#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// F6 (v23 Phase 2) — publish signed checkpoints to the public checkpoint
// repository. The target is CONFIGURABLE (ALETHEIA_CHECKPOINT_REPO,
// default Demo-Adamolekun/aletheia-proofos-checkpoints, created by the
// OWNER 2026-12-01, README commit 4faf141).
//
// This publication is OPERATOR-ADJACENT: the same operator that runs the
// log publishes its checkpoints. It detects backdating and history
// rewrites by anyone who does not also control the checkpoint repo's
// history, but it is NOT a substitute for independent C2SP witnesses —
// no witness operators exist yet; pilot institutions are to be
// recruited as cosigning witnesses in Phase 7 (ADR 041).
//
// Usage (CI, see .github/workflows/checkpoint-publish.yml):
//   node scripts/publish-checkpoint.mjs --from <dir-with-checkpoint-files>
// Environment:
//   CHECKPOINT_REPO_TOKEN  token with contents:write on the target repo
//   ALETHEIA_CHECKPOINT_REPO  owner/name (default above)
// The script clones the target repo into a temp dir, copies any new
// checkpoint files (named checkpoint-<treesize>-<yyyymmddHHMMSS>.txt)
// into checkpoints/, commits and pushes. It never force-pushes and
// never rewrites the target repo's history.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const fromIdx = args.indexOf("--from");
if (fromIdx < 0 || !args[fromIdx + 1]) {
  console.error("usage: publish-checkpoint.mjs --from <dir-with-checkpoint-files>");
  process.exit(2);
}
const fromDir = args[fromIdx + 1];
const repo = process.env["ALETHEIA_CHECKPOINT_REPO"] ?? "Demo-Adamolekun/aletheia-proofos-checkpoints";
const token = process.env["CHECKPOINT_REPO_TOKEN"];
if (!token) {
  console.error("CHECKPOINT_REPO_TOKEN is required (contents:write on the target repo)");
  process.exit(2);
}
const files = readdirSync(fromDir).filter((f) => /^checkpoint-\d+-[0-9TZ.-]+\.txt$/.test(f)).sort();
if (files.length === 0) {
  console.log("no checkpoint files to publish");
  process.exit(0);
}
const work = mkdtempSync(join(tmpdir(), "aletheia-checkpoint-publish-"));
const cloneDir = join(work, "repo");
execFileSync("git", ["clone", "--depth", "1", `https://x-access-token:${token}@github.com/${repo}.git`, cloneDir], { stdio: "inherit" });
const destDir = join(cloneDir, "checkpoints");
execFileSync("mkdir", ["-p", destDir]);
let added = 0;
for (const f of files) {
  const dest = join(destDir, f);
  if (!existsSync(dest)) { cpSync(join(fromDir, f), dest); added += 1; }
}
if (added === 0) { console.log("all checkpoints already published"); process.exit(0); }
execFileSync("git", ["-C", cloneDir, "add", "checkpoints"], { stdio: "inherit" });
execFileSync("git", ["-C", cloneDir, "-c", "user.name=aletheia-checkpoint-ci", "-c", "user.email=checkpoint-ci@aletheia.invalid", "commit", "-m", `Publish ${added} signed checkpoint(s) (F6, operator-adjacent)`], { stdio: "inherit" });
execFileSync("git", ["-C", cloneDir, "push", "origin", "HEAD"], { stdio: "inherit" });
console.log(`published ${added} checkpoint(s) to ${repo}`);
