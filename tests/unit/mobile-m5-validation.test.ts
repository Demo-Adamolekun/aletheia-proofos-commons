// Mobile M5 — conformance / adversarial / accessibility validation.
//
// M5 is the validation milestone recorded in the mobile programme
// (PHASE1-CONTINUATION: "M5 (conformance/adversarial/accessibility
// validation)"). This suite is its executable half:
//
//   * ADVERSARIAL: every tamper in the app's own TAMPERS catalogue,
//     applied to every sample, must fail verification in strict
//     (fail-closed) mode with the tamper's named check failing; a
//     package verified against EMPTY trust material must never be
//     valid; truncated and byte-flipped package bytes must surface
//     as a parse error or a failed verification — never a valid
//     result, never an unhandled crash.
//   * CONFORMANCE: the corpus-manifest agreement itself is M2/M4's
//     suite; M5 does not duplicate it — M5's contribution is the
//     adversarial and accessibility halves below, run over the same
//     pinned corpus and the same production mobile provider.
//   * ACCESSIBILITY (static half only): every Pressable in every
//     screen carries a visible text label or an accessibilityLabel,
//     so no interactive element is label-less to a screen reader.
//     This is a source-level check. On-device accessibility
//     behaviour (TalkBack / VoiceOver traversal, contrast on real
//     hardware, touch-target measurement) is NOT checked here and
//     remains M1-device-half territory — this suite does not claim
//     it.
//
// Like M2/M4, this suite runs under Node in CI. It makes no Hermes,
// emulator, or device claim, and no installable-build claim: none
// exists (see docs/mobile/MOBILE_M1_M5_M6.md).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const root = findRoot();
const corpusDir = join(root, "mobile", "conformance", "corpus");
const manifest = JSON.parse(readFileSync(join(corpusDir, "corpus-manifest.json"), "utf8")) as {
  items: { id: string; expected?: { valid: boolean } }[];
};

const subtle = (await import(pathToFileURL(join(root, "core", "subtle.js")).href)) as {
  setSubtleProvider: (p: { subtle: unknown } | null) => void;
};
const provider = (await import(pathToFileURL(join(root, "mobile", "src", "crypto", "subtle-provider.mjs")).href)) as {
  createMobileSubtle: () => unknown;
};
const app = (await import(pathToFileURL(join(root, "mobile", "src", "verification", "verify-samples.mjs")).href)) as {
  SAMPLES: { id: string; packageFile: string; trustedKeysFile: string; tsaManifestFile: string | null }[];
  TAMPERS: { id: string; expectedCheck: string }[];
  EvidenceJsonError: new (message: string) => Error;
  parsePackageBytes: (bytes: Uint8Array) => unknown;
  verifySample: (
    pkg: unknown,
    opts: { trustedKeys?: unknown; tsaRootFingerprint?: string; failClosed?: boolean },
  ) => Promise<{ valid: boolean; checks: { id: string; ok: boolean }[] }>;
  applyTamper: (pkg: unknown, tamperId: string) => unknown;
  clonePackage: (pkg: unknown) => unknown;
};

function loadSample(id: string) {
  const d = app.SAMPLES.find((s) => s.id === id);
  assert.ok(d, `SAMPLES has ${id}`);
  const readParsed = (rel: string): unknown =>
    app.parsePackageBytes(new Uint8Array(readFileSync(join(corpusDir, rel))));
  const pkg = readParsed(d.packageFile);
  const trustedKeys = readParsed(d.trustedKeysFile);
  let tsaRootFingerprint: string | undefined;
  if (d.tsaManifestFile) {
    const m = JSON.parse(readFileSync(join(corpusDir, d.tsaManifestFile), "utf8")) as {
      fingerprints: { rootCa: string };
    };
    tsaRootFingerprint = m.fingerprints.rootCa;
  }
  return { pkg, trustedKeys, tsaRootFingerprint };
}

async function withMobileProvider<T>(fn: () => Promise<T>): Promise<T> {
  subtle.setSubtleProvider({ subtle: provider.createMobileSubtle() });
  try {
    return await fn();
  } finally {
    subtle.setSubtleProvider(null);
  }
}

test("mobile M5 adversarial: every catalogued tamper fails closed on the flagship, with its named check failing", async () => {
  await withMobileProvider(async () => {
    const { pkg, trustedKeys, tsaRootFingerprint } = loadSample("flagship");
    for (const tamper of app.TAMPERS) {
      const tampered = app.applyTamper(pkg, tamper.id);
      const report = await app.verifySample(tampered, {
        trustedKeys,
        tsaRootFingerprint,
        failClosed: true,
      });
      assert.equal(report.valid, false, `flagship + ${tamper.id} must not verify`);
      const named = report.checks.find((c) => c.id === tamper.expectedCheck);
      assert.ok(named, `flagship + ${tamper.id}: named check ${tamper.expectedCheck} present`);
      assert.equal(named.ok, false, `flagship + ${tamper.id}: ${tamper.expectedCheck} must fail`);
    }
  });
});

test("mobile M5 adversarial: any tamper that changes another sample's bytes invalidates it", async () => {
  await withMobileProvider(async () => {
    for (const sample of app.SAMPLES) {
      if (sample.id === "flagship") continue;
      const { pkg, trustedKeys, tsaRootFingerprint } = loadSample(sample.id);
      for (const tamper of app.TAMPERS) {
        const tampered = app.applyTamper(pkg, tamper.id);
        if (JSON.stringify(tampered) === JSON.stringify(pkg)) continue; // no-op on this shape
        const report = await app.verifySample(tampered, {
          trustedKeys,
          tsaRootFingerprint,
          failClosed: true,
        });
        assert.equal(report.valid, false, `${sample.id} + ${tamper.id} changed the package and must not verify`);
      }
    }
  });
});

test("mobile M5 adversarial: no sample verifies against empty trust material", async () => {
  await withMobileProvider(async () => {
    for (const sample of app.SAMPLES) {
      const { pkg } = loadSample(sample.id);
      const report = await app.verifySample(pkg, { trustedKeys: [], failClosed: true });
      assert.equal(report.valid, false, `${sample.id} verified with no trusted keys`);
    }
  });
});

test("mobile M5 adversarial: truncated and byte-flipped package bytes never verify", async () => {
  await withMobileProvider(async () => {
    for (const sample of app.SAMPLES) {
      const raw = new Uint8Array(readFileSync(join(corpusDir, sample.packageFile)));
      const { trustedKeys, tsaRootFingerprint } = loadSample(sample.id);
      for (const mutated of [raw.slice(0, Math.floor(raw.length / 2)), flip(raw)]) {
        let parsed: unknown;
        try {
          parsed = app.parsePackageBytes(mutated);
        } catch (e) {
          assert.ok(e instanceof app.EvidenceJsonError, "parse failure is the named error type");
          continue;
        }
        const report = await app.verifySample(parsed, {
          trustedKeys,
          tsaRootFingerprint,
          failClosed: true,
        });
        assert.equal(report.valid, false, `${sample.id}: mutated bytes must not verify`);
      }
    }
  });
});

function flip(raw: Uint8Array): Uint8Array {
  const out = new Uint8Array(raw);
  const mid = Math.floor(out.length / 2);
  out[mid] = (out[mid] ?? 0) ^ 0xff;
  return out;
}

test("mobile M5 accessibility (static): no label-less interactive element in any screen", () => {
  const screensDir = join(root, "mobile", "src", "screens");
  const files = readdirSync(screensDir).filter((f) => f.endsWith(".tsx"));
  assert.ok(files.length > 0, "screens exist");
  for (const file of files) {
    const src = readFileSync(join(screensDir, file), "utf8");
    const blocks = src.split("<Pressable").slice(1);
    for (const block of blocks) {
      const element = block.split("</Pressable>")[0] ?? "";
      assert.ok(
        element.includes("accessibilityLabel") || element.includes("<Text"),
        `${file}: a Pressable has neither a text label nor an accessibilityLabel`,
      );
    }
  }
});
