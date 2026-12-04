// RFC-069 — the `aletheia findings` CLI, run as a separate process exactly
// as an operator would run it. The register is a JSON file under the data
// dir; no database is involved (the register is operator-side tooling and
// is not a gate input).
//
// Proves: file → list → ack → resolve (with the fix-reference rule enforced
// by exit code), the acceptance path (rationale required), the export's
// field allowlist, and that a hand-edited history entry makes every
// subsequent command refuse the register (append-only, hash-chained).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageRoot } from "../../src/server/app.js";

const CLI = join(packageRoot(), "dist", "src", "server", "cli.js");

function cli(dir: string, args: string[]) {
  const res = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", CLI, ...args], {
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", ALETHEIA_DATA_DIR: dir },
  });
  return { code: res.status, out: res.stdout, err: res.stderr };
}

test("RFC-069: findings CLI lifecycle, enforcement, export allowlist, tamper refusal", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-findings-"));

  const filed = cli(dir, [
    "findings", "file",
    "--kind", "external_review", "--ref", "crypto-review-2026",
    "--subject", "pkg:demo-1", "--subject", "verifier:python",
    "--observed", "The Python verifier accepted a package the JavaScript verifier rejected.",
    "--expected", "Both verifiers agree on every package.",
    "--severity", "high", "--actor", "reviewer-external",
  ]);
  assert.equal(filed.code, 0, filed.err);
  const finding = JSON.parse(filed.out);
  assert.equal(finding.status, "raised");
  assert.equal(finding.subjectRefs.length, 2);
  const id: string = finding.findingId;

  const listed = cli(dir, ["findings", "list"]);
  assert.equal(listed.code, 0, listed.err);
  assert.equal(JSON.parse(listed.out).length, 1);
  assert.equal(JSON.parse(listed.out)[0].findingId, id);

  // Resolution before acknowledgement, and without a fix reference, fails.
  assert.equal(cli(dir, ["findings", "resolve", id, "--actor", "op-1", "--fix", "commit:abc"]).code, 1);
  assert.equal(cli(dir, ["findings", "ack", id, "--actor", "op-1"]).code, 0);
  assert.equal(cli(dir, ["findings", "resolve", id, "--actor", "op-1"]).code, 1, "no --fix, no resolution");
  const resolved = cli(dir, ["findings", "resolve", id, "--actor", "op-1", "--fix", "commit:abc123"]);
  assert.equal(resolved.code, 0, resolved.err);
  assert.equal(JSON.parse(resolved.out).status, "resolved");

  // Acceptance path on a second finding: rationale is required.
  const filed2 = cli(dir, [
    "findings", "file",
    "--kind", "operator", "--ref", "op-1",
    "--subject", "doc:limitations",
    "--observed", "A limitation is documented but not reachable from the verifier output.",
    "--expected", "The limitation is cited where the verdict is shown.",
    "--severity", "low", "--actor", "op-1",
  ]);
  assert.equal(filed2.code, 0, filed2.err);
  const id2: string = JSON.parse(filed2.out).findingId;
  assert.equal(cli(dir, ["findings", "ack", id2, "--actor", "op-1"]).code, 0);
  assert.equal(cli(dir, ["findings", "accept", id2, "--actor", "senior-1"]).code, 1, "no --rationale, no acceptance");
  const accepted = cli(dir, ["findings", "accept", id2, "--actor", "senior-1", "--rationale", "Accepted: documentation-only, reviewed 2026-12-02."]);
  assert.equal(accepted.code, 0, accepted.err);
  assert.equal(JSON.parse(accepted.out).status, "accepted_with_rationale");

  // Export: references and statements only, through the allowlist.
  const exported = cli(dir, ["findings", "export"]);
  assert.equal(exported.code, 0, exported.err);
  assert.ok(!exported.out.includes("dedupeKey") && !exported.out.includes("entryHash"), "export carries no internal integrity fields");
  assert.equal(JSON.parse(exported.out).length, 2);

  // A hand-edited history entry breaks the chain: the register refuses to load.
  const registerPath = join(dir, "findings-register.json");
  const original = readFileSync(registerPath, "utf8");
  writeFileSync(registerPath, original.replace("op-1", "op-9"));
  const refused = cli(dir, ["findings", "list"]);
  assert.equal(refused.code, 1, "a tampered register is refused");
  assert.match(refused.err, /history chain/);
});
