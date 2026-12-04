// Mobile M4 (verification proper), wired into the unit suite: executes
// the app's own verification runner — mobile/src/verification/
// verify-samples.mjs, the module the Verify tab calls — against the
// pinned corpus, through the production mobile crypto provider
// (mobile/src/crypto/subtle-provider.mjs, injected through
// core/subtle.js), with the platform WebCrypto provider as the
// agreement check. This is the M4 counterpart of the M2 conformance
// harness (tests/unit/mobile-conformance.test.ts): the harness proves
// the core and the provider agree; this suite proves the app's flow
// on top of them behaves — the flagship verifies in strict
// (fail-closed) mode against its DEMONSTRATION TSA pin, fails closed
// without the pin, every tamper is rejected with its named check, the
// explorer set matches the corpus manifest's expected record,
// malformed input surfaces as EvidenceJsonError rather than a crash,
// and the assembled report carries the required facts (limits, mode,
// trust material, app version).
//
// It makes no Hermes, emulator, or device claim: like the harness, it
// runs under Node in CI. On-device behaviour remains the M1 device
// half's open item.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Repo root, found by walking up to package.json (works from src/ and dist/). */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

interface ManifestItem {
  id: string;
  pathInCorpus: string;
  trustInputs?: { tsaRootFingerprint?: string };
  expected?: { valid: boolean; verifiedClaims: string[]; unverifiedClaims: string[]; warningClaims: string[] };
}

const root = findRoot();
const corpusDir = join(root, "mobile", "conformance", "corpus");
const manifest = JSON.parse(readFileSync(join(corpusDir, "corpus-manifest.json"), "utf8")) as { items: ManifestItem[] };
const itemById = (id: string): ManifestItem => {
  const item = manifest.items.find((i) => i.id === id);
  assert.ok(item, `corpus manifest has ${id}`);
  return item;
};

const subtle = (await import(pathToFileURL(join(root, "core", "subtle.js")).href)) as {
  setSubtleProvider: (p: { subtle: unknown } | null) => void;
};
const provider = (await import(pathToFileURL(join(root, "mobile", "src", "crypto", "subtle-provider.mjs")).href)) as {
  createMobileSubtle: () => unknown;
};
const app = (await import(pathToFileURL(join(root, "mobile", "src", "verification", "verify-samples.mjs")).href)) as {
  SAMPLES: { id: string; packageFile: string; trustedKeysFile: string; tsaManifestFile: string | null; demonstrationTsa: boolean }[];
  TAMPERS: { id: string; expectedCheck: string }[];
  EvidenceJsonError: new (message: string) => Error;
  RESULT_LIMITS: string;
  parsePackageBytes: (bytes: Uint8Array) => unknown;
  verifySample: (
    pkg: unknown,
    opts: { trustedKeys?: unknown; tsaRootFingerprint?: string; failClosed?: boolean },
  ) => Promise<{
    valid: boolean;
    errorCount: number;
    warningCount: number;
    verifiedClaims: string[];
    unverifiedClaims: string[];
    warningClaims: string[];
    checks: { id: string; ok: boolean; severity: string; message: string }[];
    trust: string;
    summary: Record<string, unknown>;
  }>;
  applyTamper: (pkg: unknown, tamperId: string) => unknown;
  statusRows: (report: unknown) => { id: string; tone: string; labelKey: string; textKey: string }[];
  buildReport: (args: Record<string, unknown>) => Record<string, unknown> & { limits: string };
};
const core = (await import(pathToFileURL(join(root, "core", "verify-core.js")).href)) as { RESULT_LIMITS: string };

const setEq = (a: string[], b: string[]): boolean => {
  const A = [...a].sort();
  const B = [...b].sort();
  return A.length === B.length && A.every((x, i) => x === B[i]);
};

function loadSample(id: string): { pkg: unknown; trustedKeys: unknown; tsaRootFingerprint?: string } {
  const descriptor = app.SAMPLES.find((s) => s.id === id);
  assert.ok(descriptor, `app SAMPLES has ${id}`);
  const readParsed = (rel: string): unknown => app.parsePackageBytes(new Uint8Array(readFileSync(join(corpusDir, rel))));
  const pkg = readParsed(descriptor.packageFile);
  const trustedKeys = readParsed(descriptor.trustedKeysFile);
  let tsaRootFingerprint: string | undefined;
  if (descriptor.tsaManifestFile) {
    const tsaManifest = JSON.parse(readFileSync(join(corpusDir, descriptor.tsaManifestFile), "utf8")) as {
      fingerprints: { rootCa: string };
    };
    tsaRootFingerprint = tsaManifest.fingerprints.rootCa;
  }
  return { pkg, trustedKeys, tsaRootFingerprint };
}

test("mobile M4: flagship verifies in strict mode against its DEMONSTRATION pin (mobile provider)", async () => {
  subtle.setSubtleProvider({ subtle: provider.createMobileSubtle() });
  try {
    const { pkg, trustedKeys, tsaRootFingerprint } = loadSample("flagship");
    assert.equal(tsaRootFingerprint, itemById("flagship-package").trustInputs?.tsaRootFingerprint, "pin matches the corpus manifest");
    const report = await app.verifySample(pkg, { trustedKeys, tsaRootFingerprint, failClosed: true });
    const expected = itemById("flagship-package").expected;
    assert.ok(expected);
    assert.equal(report.valid, true, JSON.stringify(report.checks.filter((c) => c.severity === "error")));
    assert.ok(setEq(report.verifiedClaims, expected.verifiedClaims), `verified: ${report.verifiedClaims.join(",")}`);
    assert.ok(setEq(report.warningClaims, ["synthetic"]), "the synthetic-data notice stays a warning in strict mode");
    const rows = app.statusRows(report);
    assert.equal(rows.length, 5);
    assert.ok(rows.every((r) => r.tone === "pass"), JSON.stringify(rows));
  } finally {
    subtle.setSubtleProvider(null);
  }
});

test("mobile M4: flagship fails closed without the TSA pin; ordinary mode warns instead", async () => {
  subtle.setSubtleProvider({ subtle: provider.createMobileSubtle() });
  try {
    const { pkg, trustedKeys } = loadSample("flagship");
    const strict = await app.verifySample(pkg, { trustedKeys, failClosed: true });
    assert.equal(strict.valid, false);
    assert.ok(setEq(strict.unverifiedClaims, ["timestamp"]), `unverified: ${strict.unverifiedClaims.join(",")}`);
    const ordinary = await app.verifySample(pkg, { trustedKeys, failClosed: false });
    assert.equal(ordinary.valid, true);
    assert.ok(ordinary.warningClaims.includes("timestamp"));
    assert.ok(!ordinary.verifiedClaims.includes("timestamp"));
  } finally {
    subtle.setSubtleProvider(null);
  }
});

test("mobile M4: flagship outcome agrees under the platform provider (the app runner is provider-neutral)", async () => {
  const { pkg, trustedKeys, tsaRootFingerprint } = loadSample("flagship");
  subtle.setSubtleProvider(null);
  const platform = await app.verifySample(pkg, { trustedKeys, tsaRootFingerprint, failClosed: true });
  subtle.setSubtleProvider({ subtle: provider.createMobileSubtle() });
  try {
    const mobile = await app.verifySample(pkg, { trustedKeys, tsaRootFingerprint, failClosed: true });
    assert.equal(mobile.valid, platform.valid);
    assert.ok(setEq(mobile.verifiedClaims, platform.verifiedClaims));
    assert.ok(setEq(mobile.unverifiedClaims, platform.unverifiedClaims));
    assert.ok(setEq(mobile.warningClaims, platform.warningClaims));
  } finally {
    subtle.setSubtleProvider(null);
  }
});

for (const tamper of app.TAMPERS) {
  test(`mobile M4: flagship tamper "${tamper.id}" fails closed with ${tamper.expectedCheck} named`, async () => {
    subtle.setSubtleProvider({ subtle: provider.createMobileSubtle() });
    try {
      const { pkg, trustedKeys, tsaRootFingerprint } = loadSample("flagship");
      const tampered = app.applyTamper(pkg, tamper.id);
      const report = await app.verifySample(tampered, { trustedKeys, tsaRootFingerprint, failClosed: true });
      assert.equal(report.valid, false, "tampered copy must be invalid in strict mode");
      assert.ok(
        report.checks.some((c) => c.severity === "error" && c.id === tamper.expectedCheck),
        `expected an error check ${tamper.expectedCheck}, got: ${report.checks.filter((c) => c.severity === "error").map((c) => c.id).join(", ")}`,
      );
      // The untouched package object must be untouched: re-verify the original.
      const again = await app.verifySample(pkg, { trustedKeys, tsaRootFingerprint, failClosed: true });
      assert.equal(again.valid, true, "applyTamper must not mutate its input");
    } finally {
      subtle.setSubtleProvider(null);
    }
  });
}

test("mobile M4: explorer set matches the corpus manifest's expected record", async () => {
  subtle.setSubtleProvider({ subtle: provider.createMobileSubtle() });
  try {
    for (const [sampleId, manifestId] of [
      ["explorer-valid", "explorer-valid"],
      ["explorer-tampered", "explorer-tampered"],
      ["explorer-revoked", "explorer-revoked"],
    ] as const) {
      const { pkg, trustedKeys } = loadSample(sampleId);
      const report = await app.verifySample(pkg, { trustedKeys, failClosed: false });
      const expected = itemById(manifestId).expected;
      assert.ok(expected);
      assert.equal(report.valid, expected.valid, sampleId);
      assert.ok(setEq(report.verifiedClaims, expected.verifiedClaims), `${sampleId} verified`);
      assert.ok(setEq(report.unverifiedClaims, expected.unverifiedClaims), `${sampleId} unverified`);
      assert.ok(setEq(report.warningClaims, expected.warningClaims), `${sampleId} warnings`);
    }
  } finally {
    subtle.setSubtleProvider(null);
  }
});

test("mobile M4: malformed input surfaces as EvidenceJsonError, never a crash", () => {
  assert.throws(() => app.parsePackageBytes(new TextEncoder().encode("{not json")), app.EvidenceJsonError);
  assert.throws(() => app.parsePackageBytes(new TextEncoder().encode('{"a":1,"a":2}')), app.EvidenceJsonError);
});

test("mobile M4: the assembled report carries limits, mode, trust material and app version", async () => {
  subtle.setSubtleProvider({ subtle: provider.createMobileSubtle() });
  try {
    const { pkg, trustedKeys, tsaRootFingerprint } = loadSample("flagship");
    const report = await app.verifySample(pkg, { trustedKeys, tsaRootFingerprint, failClosed: true });
    const trustMaterial = {
      trustedKeysFile: "flagship/flagship-trusted-keys.json",
      tsaRootFingerprint: tsaRootFingerprint ?? null,
      tsaDemonstration: true,
    };
    const built = app.buildReport({
      sampleId: "flagship",
      report,
      failClosed: true,
      trustMaterial,
      appVersion: "0.1.0",
      verifiedAt: "2026-12-03T00:00:00.000Z",
    });
    assert.equal(built.limits, core.RESULT_LIMITS, "limits are the core's RESULT_LIMITS, in full");
    assert.equal(built.mode, "strict (fail-closed)");
    assert.equal(built.sample, "flagship");
    assert.deepEqual(built.trustMaterial, trustMaterial);
    assert.deepEqual(built.app, { name: "AgentCounselor", version: "0.1.0" });
    assert.equal(built.valid, true);
  } finally {
    subtle.setSubtleProvider(null);
  }
});
