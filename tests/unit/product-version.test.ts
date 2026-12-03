// Product version single-sourcing tests (Phase 0.5).
//
// package.json is the ONE source of the product version. Everything else
// either imports a constant GENERATED from it (src/server/product-version.ts,
// verifier/product-version.mjs, the marked block in
// verifier/python/aletheia_verify.py — see scripts/generate-version.mjs) or
// is a checked literal (Dockerfile OCI label, docker-compose image tags,
// verifier banner majors). These tests are the drift gate: change the
// version in package.json without regenerating/updating the consumers and
// this suite fails.
//
// NOT covered, deliberately: the release-gate ENGINE version
// (core/gate-decision.js, "17.0.0") is a decision-engine spec version
// embedded in signed gate-evaluation payloads — a distinct version domain
// that must not be unified with the product version. The same applies to
// the evidence-package format versions (aletheia.evidence-package/v1, /v2)
// and the gate input schema (aletheia.gate-input/v1).

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PRODUCT_VERSION } from "../../src/server/product-version.js";
import { VERSION } from "../../src/server/routes.js";
import { ENGINE } from "../../core/gate-decision.js";

function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}
const root = findRoot();
const pkgVersion = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version;

describe("product version single-sourcing", () => {
  test("generated outputs match package.json (generator --check)", () => {
    const out = execFileSync(process.execPath, [join(root, "scripts", "generate-version.mjs"), "--check"], { cwd: root, encoding: "utf8" });
    assert.match(out, /OK: product version/);
  });

  test("server VERSION is the product version from package.json", () => {
    assert.equal(PRODUCT_VERSION, pkgVersion);
    assert.equal(VERSION, pkgVersion);
  });

  test("package-lock.json agrees with package.json", () => {
    const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")) as { version: string; packages: Record<string, { version?: string }> };
    assert.equal(lock.version, pkgVersion);
    assert.equal(lock.packages[""]?.version, pkgVersion);
  });

  test("Python verifier generated constant agrees", () => {
    const py = readFileSync(join(root, "verifier", "python", "aletheia_verify.py"), "utf8");
    assert.ok(py.includes(`PRODUCT_VERSION = "${pkgVersion}"`), "python PRODUCT_VERSION drifted");
    assert.ok(py.includes(`Aletheia ProofOS v${pkgVersion.split(".")[0]} --`), "python banner major drifted");
  });

  test("Node verifier banner major agrees", () => {
    const js = readFileSync(join(root, "verifier", "aletheia-verify.mjs"), "utf8");
    assert.ok(js.includes(`Aletheia ProofOS v${pkgVersion.split(".")[0]} —`), "node verifier banner major drifted");
  });

  test("Dockerfile OCI version label and docker-compose image tags agree", () => {
    const dockerfile = readFileSync(join(root, "Dockerfile"), "utf8");
    assert.ok(dockerfile.includes(`org.opencontainers.image.version="${pkgVersion}"`), "Dockerfile label drifted");
    const compose = readFileSync(join(root, "docker-compose.yml"), "utf8");
    assert.ok(compose.includes(`aletheia-proofos-commons:${pkgVersion}`), "docker-compose image tag drifted");
  });

  test("ENGINE version is a distinct domain and is NOT the product version", () => {
    // Guard against a future "unify everything" edit: ENGINE is embedded in
    // signed gate-evaluation payloads and replayed by both verifiers.
    assert.equal(ENGINE.version, "17.0.0");
    assert.notEqual(ENGINE.version, pkgVersion);
  });
});
