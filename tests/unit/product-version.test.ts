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

  test("web client version module is the product version from package.json", () => {
    // Read as text, not imported: the layer graph (tests/integration/
    // import-graph.test.ts) forbids tests importing web/ modules.
    const webModule = readFileSync(join(root, "web", "src", "product-version.ts"), "utf8");
    const match = webModule.match(/export const PRODUCT_VERSION = "([^"]+)";/);
    assert.ok(match, "web/src/product-version.ts does not declare PRODUCT_VERSION");
    assert.equal(match[1], pkgVersion);
  });

  test("web chrome strings take the version from the generated module, not a literal", () => {
    const i18n = readFileSync(join(root, "web", "src", "i18n.tsx"), "utf8");
    // Both locales carry the {version} placeholder in the two chrome strings;
    // the placeholder is substituted at render time from the generated module.
    assert.equal(i18n.split(`"app.version": "Aletheia ProofOS v{version}"`).length - 1, 2);
    assert.ok(i18n.includes(`"app.poweredBy": "Powered by Aletheia ProofOS v{version}`), "EN poweredBy placeholder drifted");
    assert.ok(i18n.includes(`"app.poweredBy": "Impulsado por Aletheia ProofOS v{version}`), "ES poweredBy placeholder drifted");
    assert.ok(!/Aletheia ProofOS v\d/.test(i18n), "a hardcoded product version literal is back in web/src/i18n.tsx");
    const app = readFileSync(join(root, "web", "src", "App.tsx"), "utf8");
    assert.equal(app.split(`t("app.poweredBy", { version: PRODUCT_VERSION })`).length - 1, 2);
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
