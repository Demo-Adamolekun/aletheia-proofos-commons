// RFC-071 — Selective Disclosure parity vectors. One real evidence package
// is built in a test environment; reveals are generated from it and checked
// by BOTH verifiers (the JavaScript core in-process and as its CLI, and the
// Python verifier as a separate process). Every vector must produce the
// identical verdict — and for failures, the identical failing check — in
// both implementations; divergence on any vector is a release-blocking
// defect for this feature (RFC-071, standing both-verifiers rule).
//
// Vectors: ordinary entry verified; redacted entry revealed with its salt
// verified against its salted commitment; entry not in the manifest
// (reveal.entry); tampered inclusion path (reveal.inclusion); substituted
// checkpoint (reveal.checkpoint); wrong salt (reveal.commitment); a second
// entry's salt present (reveal.shape — malformed on its face); a profile
// that does not accept reveals (unverifiable-by-policy, not a failure of
// the artefact); and a leakage scan of the artefact against its allowlist.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyReveal } from "../../core/verify-core.js";
import { buildReveal, REVEAL_FIELDS, REVEAL_ENTRY_FIELDS, REVEAL_PROOF_FIELDS, REVEAL_COMMITMENT_FIELDS } from "../../core/reveal.js";
import { canonicalize } from "../../core/canonical.js";
import { sha256Hex } from "../../src/server/crypto/hash.js";
import { commitValue } from "../../src/server/crypto/commitments.js";
import { buildEvidencePackageV2, type EvidencePackageV2 } from "../../src/server/proofspine/export-v2.js";
import { packageRoot } from "../../src/server/app.js";
import { preparedNotice, startTestEnv } from "../helpers/harness.js";

const JS_CLI = join(packageRoot(), "verifier", "aletheia-verify.mjs");
const PY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-reveal-"));
let counter = 0;

const SECRET = "Amina Example"; // the original value behind the salted commitment; never in the package

interface RevealReport {
  valid: boolean;
  revealVerdict: string;
  checks: { id: string; ok: boolean; severity: string; message: string }[];
}

function writeJson(value: unknown): string {
  counter += 1;
  const p = join(scratch, `reveal-${counter}.json`);
  writeFileSync(p, JSON.stringify(value));
  return p;
}

function jsCliReveal(reveal: unknown, keys: unknown, opts: { profile?: string; pkg?: unknown } = {}): { status: number; report: RevealReport } {
  const args = [JS_CLI, "reveal", writeJson(reveal), "--profile", opts.profile ?? "standard", "--trusted-keys", writeJson(keys), "--json"];
  if (opts.pkg) args.push("--package", writeJson(opts.pkg));
  const res = spawnSync(process.execPath, args, { encoding: "utf8", env: { PATH: process.env["PATH"] ?? "" } });
  assert.ok(res.status === 0 || res.status === 1, `JS verifier CLI failed to run: ${res.stderr}`);
  return { status: res.status, report: JSON.parse(res.stdout) as RevealReport };
}

function pyCliReveal(reveal: unknown, keys: unknown, opts: { profile?: string; pkg?: unknown } = {}): { status: number; report: RevealReport } {
  const args = ["-I", PY, "reveal", writeJson(reveal), "--profile", opts.profile ?? "standard", "--trusted-keys", writeJson(keys), "--json"];
  if (opts.pkg) args.push("--package", writeJson(opts.pkg));
  const res = spawnSync("python3", args, { encoding: "utf8", env: {} });
  assert.ok(res.status === 0 || res.status === 1, `Python verifier failed to run: ${res.stderr}`);
  return { status: res.status, report: JSON.parse(res.stdout) as RevealReport };
}

function failingCheck(report: RevealReport): string {
  const failed = report.checks.filter((c) => !c.ok && c.severity === "error");
  assert.equal(failed.length, 1, `expected exactly one failing check, got ${JSON.stringify(report.checks)}`);
  return failed[0]!.id;
}

function scanKeys(value: unknown, allowed: Set<string>, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => scanKeys(v, allowed, `${path}[${i}]`));
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      assert.ok(allowed.has(k), `leakage scan: key ${path}.${k} is not on the reveal allowlist`);
      scanKeys(v, allowed, `${path}.${k}`);
    }
  }
}

test("RFC-071: selective disclosure — parity vectors in both verifiers", async () => {
  const env = await startTestEnv();
  try {
    const { matterId } = await preparedNotice(env);
    const commitment = commitValue(SECRET);
    // Export twice: the second package's transparency-log leaf has a
    // non-empty inclusion path (a one-leaf log proves inclusion trivially).
    await buildEvidencePackageV2(env.app.context, matterId, "full", env.users.caseworker.id, {});
    const pkg: EvidencePackageV2 = await buildEvidencePackageV2(env.app.context, matterId, "full", env.users.caseworker.id, {
      saltedCommitments: [commitment],
    });
    assert.ok(pkg.transparencyLog, "the package must carry a transparency log for reveals to anchor to");
    assert.ok(pkg.transparencyLog.inclusionProof.length > 0, "the second export's inclusion path is non-empty");
    const auditor = await env.as("auditor");
    const trusted = (await auditor.get("/api/keys/trusted")).body;

    const manifestPayload = pkg.manifest.payload as unknown as {
      manifestId: string;
      generatedBy: string;
      entries: { collection: string; id: string; sha256: string }[];
    };
    const entry = manifestPayload.entries.find((e) => e.collection === "ledgerRecords") ?? manifestPayload.entries[0]!;
    const record = (pkg.records[entry.collection] ?? []).find(
      (r) => sha256Hex(canonicalize(r)) === entry.sha256,
    ) as Record<string, unknown>;
    assert.ok(record, "the entry's record is in the package");

    // ---- positive: ordinary entry -------------------------------------
    const ordinary = buildReveal({
      pkg,
      collection: entry.collection,
      entryId: entry.id,
      content: record,
      revealedBy: manifestPayload.generatedBy,
      nowIso: new Date().toISOString(),
    });
    const coreReport = (await verifyReveal(ordinary, { trustedKeys: trusted, profile: "standard" })) as RevealReport;
    assert.equal(coreReport.revealVerdict, "verified", JSON.stringify(coreReport.checks));
    const jsOrd = jsCliReveal(ordinary, trusted);
    const pyOrd = pyCliReveal(ordinary, trusted);
    assert.equal(jsOrd.report.revealVerdict, "verified", JSON.stringify(jsOrd.report.checks));
    assert.equal(pyOrd.report.revealVerdict, "verified", JSON.stringify(pyOrd.report.checks));
    assert.equal(jsOrd.status, 0);
    assert.equal(pyOrd.status, 0);

    // ---- leakage scan ---------------------------------------------------
    const allowed = new Set([...REVEAL_FIELDS, ...REVEAL_ENTRY_FIELDS, ...REVEAL_PROOF_FIELDS, ...REVEAL_COMMITMENT_FIELDS]);
    // The manifest and checkpoint are signed envelopes whose own shapes are
    // governed by the package format, and entry.content is the one entry
    // being disclosed (opaque to the scan): the scan covers the reveal's
    // own structural fields — entry, proof, commitment — field by field.
    scanKeys(
      { ...ordinary, manifest: undefined, checkpoint: undefined, entry: { ...ordinary.entry, content: null } },
      allowed,
      "reveal",
    );
    // Leakage: no unrevealed record's content appears anywhere in the
    // artefact. (The manifest itself — the package's public commitment
    // surface, listing every entry's id and hash — is carried by design;
    // what must not leak is content and salts.)
    const revealText = JSON.stringify(ordinary);
    const manifestText = JSON.stringify(pkg.manifest);
    const revealedText = JSON.stringify(record);
    const stringsOf = (value: unknown, out: string[]): void => {
      if (typeof value === "string") {
        if (value.length >= 24) out.push(value);
      } else if (Array.isArray(value)) value.forEach((v) => stringsOf(v, out));
      else if (typeof value === "object" && value !== null) Object.values(value).forEach((v) => stringsOf(v, out));
    };
    for (const e of manifestPayload.entries) {
      if (e.collection === entry.collection && e.id === entry.id) continue;
      const other = (pkg.records[e.collection] ?? []).find((r) => sha256Hex(canonicalize(r)) === e.sha256);
      if (!other) continue;
      const strings: string[] = [];
      stringsOf(other, strings);
      for (const s of strings) {
        if (manifestText.includes(s) || revealedText.includes(s)) continue;
        assert.ok(!revealText.includes(s), `leakage: unrevealed content from ${e.collection}:${e.id} appears in the reveal`);
      }
    }

    // ---- positive: redacted entry with its salt -------------------------
    const redacted = buildReveal({
      pkg,
      collection: entry.collection,
      entryId: entry.id,
      content: SECRET,
      salt: commitment.salt,
      commitment,
      revealedBy: manifestPayload.generatedBy,
      nowIso: new Date().toISOString(),
    });
    const jsRed = jsCliReveal(redacted, trusted, { pkg });
    const pyRed = pyCliReveal(redacted, trusted, { pkg });
    assert.equal(jsRed.report.revealVerdict, "verified", JSON.stringify(jsRed.report.checks));
    assert.equal(pyRed.report.revealVerdict, "verified", JSON.stringify(pyRed.report.checks));

    // ---- negatives (identical failing check in both verifiers) ----------
    const notInManifest = structuredClone(ordinary) as typeof ordinary;
    notInManifest.entry.entryRef = "rec_does_not_exist";
    assert.equal(failingCheck(jsCliReveal(notInManifest, trusted).report), "reveal.entry");
    assert.equal(failingCheck(pyCliReveal(notInManifest, trusted).report), "reveal.entry");

    const tamperedPath = structuredClone(ordinary) as typeof ordinary;
    const path0 = tamperedPath.inclusionProof.path[0]!;
    tamperedPath.inclusionProof.path[0] = (path0.startsWith("0") ? "1" : "0") + path0.slice(1);
    assert.equal(failingCheck(jsCliReveal(tamperedPath, trusted).report), "reveal.inclusion");
    assert.equal(failingCheck(pyCliReveal(tamperedPath, trusted).report), "reveal.inclusion");
    // The same negative against the compiled core directly: the CLI vectors
    // above load the SOURCE core (verifier/aletheia-verify.mjs imports
    // ../core), so only a direct import pins the built verifier that the
    // mutation gate plants defects into.
    const coreTampered = (await verifyReveal(tamperedPath, { trustedKeys: trusted, profile: "standard" })) as RevealReport;
    assert.equal(failingCheck(coreTampered), "reveal.inclusion");

    const wrongCheckpoint = structuredClone(ordinary) as typeof ordinary;
    wrongCheckpoint.checkpoint.rootHash = "0".repeat(64);
    wrongCheckpoint.checkpointRef = "0".repeat(64);
    assert.equal(failingCheck(jsCliReveal(wrongCheckpoint, trusted).report), "reveal.checkpoint");
    assert.equal(failingCheck(pyCliReveal(wrongCheckpoint, trusted).report), "reveal.checkpoint");

    const wrongSalt = structuredClone(redacted) as typeof redacted;
    wrongSalt.entry.salt = commitValue("some other value").salt;
    wrongSalt.entry.commitment = { ...commitment, salt: wrongSalt.entry.salt };
    assert.equal(failingCheck(jsCliReveal(wrongSalt, trusted, { pkg }).report), "reveal.commitment");
    assert.equal(failingCheck(pyCliReveal(wrongSalt, trusted, { pkg }).report), "reveal.commitment");

    const secondSalt = { ...structuredClone(ordinary), salts: [commitValue("x").salt] } as Record<string, unknown>;
    assert.equal(failingCheck(jsCliReveal(secondSalt, trusted).report), "reveal.shape");
    assert.equal(failingCheck(pyCliReveal(secondSalt, trusted).report), "reveal.shape");

    // ---- profile governance ---------------------------------------------
    const jsPolicy = jsCliReveal(ordinary, trusted, { profile: "public" });
    const pyPolicy = pyCliReveal(ordinary, trusted, { profile: "public" });
    assert.equal(jsPolicy.report.revealVerdict, "unverifiable-by-policy");
    assert.equal(pyPolicy.report.revealVerdict, "unverifiable-by-policy");
    assert.equal(jsPolicy.status, 1);
    assert.equal(pyPolicy.status, 1);

    // ---- holder-side generation (aletheia reveal) ------------------------
    const pkgPath = writeJson(pkg);
    const outPath = join(scratch, "reveal-from-cli.json");
    const cli = spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", join(packageRoot(), "dist", "src", "server", "cli.js"), "reveal", "--package", pkgPath, "--entry", entry.id, "--collection", entry.collection, "--out", outPath],
      { encoding: "utf8", env: { PATH: process.env["PATH"] ?? "", ALETHEIA_DATA_DIR: scratch } },
    );
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stderr, /Selective disclosure:/, "the disclosure notice is printed before generation");
    const fromCli = JSON.parse(readFileSync(outPath, "utf8")) as unknown;
    assert.equal(jsCliReveal(fromCli, trusted).report.revealVerdict, "verified");
    assert.equal(pyCliReveal(fromCli, trusted).report.revealVerdict, "verified");
  } finally {
    await env.close();
  }
});
