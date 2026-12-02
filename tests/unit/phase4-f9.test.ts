// SPDX-License-Identifier: MPL-2.0
// v23 Phase 4 (F9) tests: frozen v3 conformance vectors, verifier
// profiles (strict has NO warning state), one-line verdict +
// plain-language report, strict PASS on the demo export and strict
// FAIL on a plain v2 package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyPackage } from "../../core/verify-core.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { try { readFileSync(join(dir, "package.json")); return dir; } catch { dir = dirname(dir); } }
  throw new Error("repo root not found");
}
const root = findRoot();
const readJson = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));

test("F9: all frozen v3 conformance vectors pass in the JS verifier", async () => {
  const vectors = readJson("docs/spec/vectors/v3-conformance-vectors.json");
  assert.ok(vectors.count >= 200, `expected >=200 vectors, got ${vectors.count}`);
  assert.equal(vectors.cases.length, vectors.count);
  for (const c of vectors.cases) {
    const report = await verifyPackage(structuredClone(c.package), { trustedKeys: structuredClone(c.trustedKeys), ...(c.options ?? {}) });
    assert.equal(report.valid, c.expect.valid, `${c.id}: valid=${report.valid}, expected ${c.expect.valid}`);
    if (c.expect.errorIncludes) {
      const joined = report.checks.map((x: { id: string; message: string }) => `${x.id} ${x.message}`).join(" ");
      assert.ok(joined.includes(c.expect.errorIncludes), `${c.id}: expected error containing ${c.expect.errorIncludes}`);
    }
    assert.equal(typeof report.oneLineVerdict, "string");
    assert.equal(report.oneLineVerdict.split("\n").length, 1, `${c.id}: verdict must be one line`);
    assert.ok(report.plainReport.length > 0, `${c.id}: plain-language report missing`);
  }
});

test("F9: strict PASS on the demo export (test root); strict FAIL on a plain v2 package", async () => {
  const demo = readJson("docs/spec/vectors/f9-strict-demo.json");
  const rep = await verifyPackage(structuredClone(demo.package), {
    keysetStatement: demo.keyset, rootFingerprint: demo.rootFingerprint,
    revocationStatement: demo.revocationStatement, revocationList: demo.revocationList,
    witnessVkeys: demo.witnessVkeys, pinnedTsaPublicKeys: demo.pinnedTsaPublicKeys,
    profile: "strict", nowMs: demo.strictNowMs,
  });
  assert.equal(rep.valid, true, JSON.stringify(rep.checks.filter((c: { ok: boolean }) => !c.ok)));
  assert.equal(rep.verdict, "PASS");
  assert.equal(rep.warningCount, 0, "strict must have no warning state");

  const plain = readJson("evidence/v19/conformance/v2-001.json");
  const trusted = readJson("evidence/v19/conformance/trusted-keys.json");
  const strictPlain = await verifyPackage(structuredClone(plain), { trustedKeys: trusted, profile: "strict" });
  assert.equal(strictPlain.valid, false, "strict on a plain v2 package must FAIL, not warn");
  assert.equal(strictPlain.verdict, "FAIL");
  assert.equal(strictPlain.warningCount, 0, "strict must have no warning state even when failing");
  assert.ok(strictPlain.checks.some((c: { id: string }) => c.id === "profile.strict"));

  const legacy = await verifyPackage(structuredClone(plain), { trustedKeys: trusted, profile: "legacy" });
  assert.equal(legacy.valid, true, "v2 package must keep verifying under legacy");
  assert.ok(legacy.warningCount > 0 && legacy.verdict === "PASS WITH WARNINGS", "legacy warnings must name what the package lacks");
});

test("F9: frozen schemas and normative spec exist; draft is superseded", () => {
  for (const f of ["evidence-package-v3.schema.json", "hash-field.schema.json", "signature-field.schema.json", "keyset-statement.schema.json", "revocation-statement.schema.json", "renewal-record.schema.json"]) {
    const schema = readJson(`docs/spec/schemas/${f}`);
    assert.ok(schema.$id, f);
  }
  const spec = readFileSync(join(root, "docs/spec/EVIDENCE_FORMAT_V3.md"), "utf8");
  for (const term of ["KEY_PURPOSE_VIOLATION", "VALID_BEFORE_COMPROMISE", "profile.strict", "MUST", "oneLineVerdict"]) {
    assert.ok(spec.includes(term), `spec missing ${term}`);
  }
  const draft = readJson("docs/spec/v3-draft-schema.json");
  assert.ok(String(draft.status).includes("SUPERSEDED"), "v3 draft must be marked superseded/frozen");
});
