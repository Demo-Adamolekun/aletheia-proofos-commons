// Unit tests for the crypto provider seam (core/subtle.js) — the seam that
// lets the shared verification core run on runtimes without WebCrypto
// (mobile Phase One) while defaulting to the platform implementation.
// These tests pin the seam's contract:
//   * with no provider injected, verification behaves exactly as before;
//   * an injected provider is actually used by BOTH verify-core.js and
//     cms.js (the seam is in the path, not decorative);
//   * a provider that returns wrong digests produces failed verifications,
//     never weaker ones (the seam moves execution, not rules);
//   * setSubtleProvider(null) restores the platform default;
//   * malformed providers are rejected at injection time.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getSubtle, setSubtleProvider } from "../../core/subtle.js";
import { verifyPackage } from "../../core/verify-core.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/, node and bun). */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const repoRoot = findRoot();
const specPkg = JSON.parse(
  readFileSync(join(repoRoot, "docs", "spec", "vectors", "spec-positive-01.json"), "utf8"),
);
const specKeys = JSON.parse(
  readFileSync(join(repoRoot, "docs", "spec", "vectors", "spec-trusted-keys.json"), "utf8"),
);

/** A provider that delegates to the platform SubtleCrypto and counts calls. */
function countingProvider() {
  const platform = globalThis.crypto.subtle;
  const counts = { digest: 0, importKey: 0, verify: 0 };
  const subtle = {
    digest: (...args: unknown[]) => {
      counts.digest += 1;
      return (platform.digest as (...a: unknown[]) => Promise<ArrayBuffer>)(...args);
    },
    importKey: (...args: unknown[]) => {
      counts.importKey += 1;
      return (platform.importKey as (...a: unknown[]) => Promise<unknown>)(...args);
    },
    verify: (...args: unknown[]) => {
      counts.verify += 1;
      return (platform.verify as (...a: unknown[]) => Promise<boolean>)(...args);
    },
  };
  return { provider: { subtle: subtle as unknown as SubtleCrypto }, counts };
}

test("default (no injection) is the platform SubtleCrypto and verifies as before", async () => {
  setSubtleProvider(null);
  assert.equal(getSubtle(), globalThis.crypto.subtle);
  const result = await verifyPackage(specPkg, { trustedKeys: specKeys });
  assert.equal(result.valid, true);
});

test("an injected provider is used by verify-core and verification still succeeds", async () => {
  const { provider, counts } = countingProvider();
  try {
    setSubtleProvider(provider);
    assert.equal(getSubtle(), provider.subtle);
    const result = await verifyPackage(specPkg, { trustedKeys: specKeys });
    assert.equal(result.valid, true);
    assert.ok(counts.digest > 0, "injected digest must be called");
    assert.ok(counts.importKey > 0, "injected importKey must be called");
    assert.ok(counts.verify > 0, "injected verify must be called");
  } finally {
    setSubtleProvider(null);
  }
});

test("a provider returning wrong digests fails verification (seam moves execution, not rules)", async () => {
  const platform = globalThis.crypto.subtle;
  const corrupting = {
    subtle: {
      digest: async (_alg: unknown, data: ArrayBuffer) => {
        const real = new Uint8Array(await platform.digest("SHA-256", data));
        const first = real[0];
        if (first === undefined) throw new Error("SHA-256 digest must not be empty");
        real[0] = first ^ 0xff;
        return real.buffer;
      },
      importKey: (...args: unknown[]) =>
        (platform.importKey as (...a: unknown[]) => Promise<unknown>)(...args),
      verify: (...args: unknown[]) =>
        (platform.verify as (...a: unknown[]) => Promise<boolean>)(...args),
    } as unknown as SubtleCrypto,
  };
  try {
    setSubtleProvider(corrupting);
    const result = await verifyPackage(specPkg, { trustedKeys: specKeys });
    assert.equal(result.valid, false);
  } finally {
    setSubtleProvider(null);
  }
});

test("setSubtleProvider(null) restores the platform default after injection", async () => {
  const { provider } = countingProvider();
  setSubtleProvider(provider);
  setSubtleProvider(null);
  assert.equal(getSubtle(), globalThis.crypto.subtle);
  const result = await verifyPackage(specPkg, { trustedKeys: specKeys });
  assert.equal(result.valid, true);
});

test("malformed providers are rejected at injection time", () => {
  assert.throws(() => setSubtleProvider({} as never), /subtle property/);
  assert.throws(() => setSubtleProvider(42 as never), /subtle property/);
  // A rejected injection must not disturb the current (default) provider.
  assert.equal(getSubtle(), globalThis.crypto.subtle);
});
