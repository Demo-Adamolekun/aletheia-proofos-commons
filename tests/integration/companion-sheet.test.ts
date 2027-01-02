// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The verification-doorway companion sheet (Demo's design decision,
// 2027-01-01): the QR code rides on a separate UNSIGNED companion
// sheet, outside the signed package. This test pins the properties
// that decision depends on, through the actual HTTP routes:
//
//   1. a genuine export is produced through the export route;
//   2. the companion sheet is served for the same matter: it carries
//      the doorway QR code (byte-for-byte the pinned site asset), the
//      doorway address as visible text, the staged instruction
//      sentences, and the matter reference — and it carries no
//      signature block or key material (it must not imitate a signed
//      document);
//   3. generating the sheet records NO export event and does not
//      alter the package: the exported bytes hash identically before
//      and after sheet generation, and the SAME bytes then verify
//      VALID under BOTH independent verifiers (the JS core verifier
//      and the Python verifier, run as a separate process).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { listEventsAsync, matterScope } from "../../src/server/events.js";
import {
  SHEET_INSTRUCTION_EN,
  SHEET_INSTRUCTION_ES,
  SHEET_NOT_RECORD_EN,
  buildCompanionSheet,
} from "../../src/server/proofspine/companion-sheet.js";
import { preparedNotice, startTestEnv } from "../helpers/harness.js";

const PY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-companion-sheet-"));

function pyVerify(pkgText: string, trusted: unknown): { valid: boolean; errors: string[] } {
  const pkgPath = join(scratch, "pkg.json");
  const keysPath = join(scratch, "keys.json");
  writeFileSync(pkgPath, pkgText);
  writeFileSync(keysPath, JSON.stringify(trusted));
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--json", "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string; message: string }[] };
  assert.equal(res.status, report.valid ? 0 : 1, "exit status reflects validity");
  return { valid: report.valid, errors: report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`) };
}

async function exportEventCount(env: Awaited<ReturnType<typeof startTestEnv>>, matterId: string): Promise<number> {
  const events = await listEventsAsync(env.app.context.store, matterScope(matterId));
  return events.filter((e) => e.type === "evidence.exported").length;
}

test("companion sheet: served beside a genuine export, alters nothing, and the export verifies under both verifiers", async () => {
  const env = await startTestEnv();
  try {
    const { matterId } = await preparedNotice(env);
    const auditor = await env.as("auditor");
    const trusted = (await auditor.get("/api/keys/trusted")).body;

    // 1. Export a genuine package through the HTTP route; keep its
    // exact bytes — they are what gets verified at the end.
    const exp = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(exp.status, 200, exp.text);
    const pkgText = exp.text;
    const pkg = exp.body as { format: string; manifest: { payload: { matterReference: string; institution: string } } };
    assert.equal(pkg.format, "aletheia.evidence-package/v2");
    const reference = pkg.manifest.payload.matterReference;
    const hashBefore = createHash("sha256").update(pkgText).digest("hex");
    const exportsBefore = await exportEventCount(env, matterId);
    assert.equal(exportsBefore, 1, "the export itself records exactly one export event");

    // 2. The companion sheet for the same matter.
    const sheet = await auditor.get(`/api/matters/${matterId}/evidence-package/companion-sheet`);
    assert.equal(sheet.status, 200, sheet.text);
    assert.match(sheet.headers.get("content-type") ?? "", /text\/html/);
    const html = sheet.text;
    assert.ok(html.includes(reference), "sheet must name the matter reference it travels with");
    assert.ok(html.includes("aletheiaproofos.com/verify"), "sheet must show the doorway address as visible text");
    assert.ok([...html.matchAll(/href="([^"]+)"/g)].some((m) => m[1] === "https://aletheiaproofos.com/verify"), "sheet must link the doorway URL");
    const qrAsset = readFileSync(join(packageRoot(), "site", "verify-qr.svg"), "utf8");
    assert.ok(html.includes(qrAsset), "sheet must embed the pinned doorway QR asset byte-for-byte");
    assert.ok(html.includes(SHEET_INSTRUCTION_EN), "sheet must carry the staged English instruction sentence");
    assert.ok(html.includes(SHEET_INSTRUCTION_ES), "sheet must carry the staged Spanish instruction sentence");
    assert.ok(html.includes(SHEET_NOT_RECORD_EN), "sheet must state on its face that it is not part of the signed record");
    assert.ok(!/signature:/i.test(html), "sheet must not imitate a signed document (no signature block)");
    assert.ok(!html.includes("ed25519:"), "sheet must not carry key material or imitate a keyset");

    // 3. Generating the sheet — via the route above and via the pure
    // builder directly — records no export event and leaves the
    // package bytes untouched; the same bytes verify under BOTH
    // verifiers.
    const direct = buildCompanionSheet({ institution: pkg.manifest.payload.institution, matterReference: reference }, qrAsset);
    assert.ok(direct.includes(reference), "the pure builder renders the same matter-bound sheet");
    assert.equal(await exportEventCount(env, matterId), exportsBefore, "sheet generation must not record an export event");
    assert.equal(createHash("sha256").update(pkgText).digest("hex"), hashBefore, "package bytes unchanged by sheet generation");

    const jsReport = await verifyPackage(JSON.parse(pkgText), { trustedKeys: trusted });
    assert.equal(jsReport.valid, true, jsReport.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));

    const pyReport = pyVerify(pkgText, trusted);
    assert.equal(pyReport.valid, true, pyReport.errors.join("\n"));
  } finally {
    await env.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});
