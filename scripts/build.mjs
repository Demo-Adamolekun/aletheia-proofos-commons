// Build: type-check and compile the server (tsc), type-check the React web
// client (tsconfig.web.json), bundle the React app and the downloadable
// verifier (esbuild), and verify the servable artifacts exist.
// Usage: node scripts/build.mjs [--coverage]
//   or: ALETHEIA_BUILD_COVERAGE=1 node scripts/build.mjs
//        (npm run build:coverage)
//
// Coverage mode (--coverage / ALETHEIA_BUILD_COVERAGE=1) builds the web
// bundle NON-minified WITH its sourcemap (dist/web/assets/app.js.map), so
// scripts/convert-client-coverage-branch.mjs (v8-to-istanbul) can map V8 JS
// coverage back to web/src. The production build is unchanged and remains
// the default: minified, no sourcemap. Nothing else differs between the
// modes — same entry, same target, same NODE_ENV=production define — so the
// coverage measurement is of the production-shaped bundle, not a dev build.
//
// The web bundle is load-bearing for correctness, not cosmetic: the server
// only serves static files (and only returns 400 for a malformed static
// path, instead of 404) when dist/web/index.html exists. A build that
// silently skipped the bundle used to leave the server answering 404 for
// every static path, including malformed ones. This script therefore FAILS
// LOUDLY if the bundle or its entry artifacts are missing after esbuild.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeTsaFixtures } from "./decode-tsa-fixtures.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

// The binary CMS TSA fixtures (.der/.tsr) are not committed (the push
// path is text-only); their base64 text is. Regenerate + hash-verify
// them first so every test run sees the real fixtures, never an ENOENT.
decodeTsaFixtures();

function mustExist(path, what) {
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new Error(`[build] FAILED: ${what} missing after build: ${path}`);
  }
}

rmSync(join(root, "dist"), { recursive: true, force: true });

console.log("[build] tsc (strict type-check + compile: server, core, tests)");
const tsc = require.resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "-p", join(root, "tsconfig.json")], { stdio: "inherit", cwd: root });

console.log("[build] tsc (strict type-check: React web client, no emit)");
execFileSync(process.execPath, [tsc, "-p", join(root, "tsconfig.web.json"), "--noEmit"], { stdio: "inherit", cwd: root });

const esbuild = await import("esbuild");
const web = join(root, "dist", "web");
mkdirSync(join(web, "assets"), { recursive: true });
mkdirSync(join(web, "downloads"), { recursive: true });

// Coverage mode: non-minified bundle + sourcemap, for V8 JS-coverage
// conversion. Default (production) is unchanged: minified, no sourcemap.
const COVERAGE_BUILD = process.argv.includes("--coverage") || process.env.ALETHEIA_BUILD_COVERAGE === "1";
if (COVERAGE_BUILD) console.log("[build] coverage mode: non-minified web bundle with sourcemap");

// Web entry is TypeScript now (web/src/main.tsx); accept the legacy .jsx
// entry only as a fallback so a missing entry can never silently skip the
// bundle — if neither exists, the build fails below instead of producing a
// dist/ with no servable app.
const entry = existsSync(join(root, "web", "src", "main.tsx"))
  ? join(root, "web", "src", "main.tsx")
  : join(root, "web", "src", "main.jsx");
console.log(`[build] esbuild web app (${entry})`);
await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: !COVERAGE_BUILD,
  sourcemap: COVERAGE_BUILD,
  format: "esm",
  target: ["es2022"],
  outfile: join(web, "assets", "app.js"),
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".js": "jsx" },
  logLevel: "warning",
});
copyFileSync(join(root, "web", "index.html"), join(web, "index.html"));
copyFileSync(join(root, "web", "src", "styles.css"), join(web, "assets", "styles.css"));

// Clinic logo shown on the sign-in screen and in the app header
// (web/assets/ is the source-asset folder for files the bundle does not
// process; the server serves everything under dist/web/).
const logoSrc = join(root, "web", "assets", "sblc-logo.png");
if (existsSync(logoSrc)) copyFileSync(logoSrc, join(web, "assets", "sblc-logo.png"));

// The server decides static serving (and the 400-vs-404 behaviour for
// malformed static paths) from the presence of dist/web/index.html.
mustExist(join(web, "index.html"), "web app shell (dist/web/index.html)");
mustExist(join(web, "assets", "app.js"), "bundled web app (dist/web/assets/app.js)");
mustExist(join(web, "assets", "styles.css"), "web stylesheet (dist/web/assets/styles.css)");
if (COVERAGE_BUILD) mustExist(join(web, "assets", "app.js.map"), "coverage sourcemap (dist/web/assets/app.js.map)");

if (existsSync(join(root, "verifier", "aletheia-verify.mjs"))) {
  console.log("[build] esbuild single-file verifier for download");
  await esbuild.build({
    entryPoints: [join(root, "verifier", "aletheia-verify.mjs")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: ["node20"],
    outfile: join(web, "downloads", "aletheia-verify.mjs"),
    banner: { js: "// Aletheia ProofOS v20 offline verifier (bundled, zero dependencies). Source: verifier/ in the repository." },
    logLevel: "warning",
  });
  copyFileSync(join(root, "verifier", "python", "aletheia_verify.py"), join(web, "downloads", "aletheia_verify.py"));
  mustExist(join(web, "downloads", "aletheia-verify.mjs"), "downloadable JS verifier");
  mustExist(join(web, "downloads", "aletheia_verify.py"), "downloadable Python verifier");
}
// Verification laboratory samples (Phase 1): the public lab page verifies
// and tampers with the flagship sample package entirely in the browser, so
// the build serves the sample, its trusted-keys file and the test TSA root
// pin alongside the app. The test fixtures remain the single source; these
// are build outputs, copied fresh on every build, and the build fails
// loudly if a fixture is missing rather than shipping a lab with no sample.
console.log("[build] copy verification-laboratory samples");
const flagshipDir = join(root, "tests", "fixtures", "flagship");
copyFileSync(join(flagshipDir, "flagship-package.json"), join(web, "assets", "flagship-package.json"));
copyFileSync(join(flagshipDir, "flagship-trusted-keys.json"), join(web, "assets", "flagship-trusted-keys.json"));
const tsaManifest = JSON.parse(readFileSync(join(root, "tests", "fixtures", "tsa", "manifest.json"), "utf8"));
writeFileSync(join(web, "assets", "flagship-tsa-pin.json"), `${JSON.stringify({ tsaRootFingerprint: tsaManifest.fingerprints.rootCa }, null, 2)}\n`);
mustExist(join(web, "assets", "flagship-package.json"), "verification-laboratory sample package");
mustExist(join(web, "assets", "flagship-trusted-keys.json"), "verification-laboratory trusted keys");
mustExist(join(web, "assets", "flagship-tsa-pin.json"), "verification-laboratory TSA root pin");
console.log("[build] done");
