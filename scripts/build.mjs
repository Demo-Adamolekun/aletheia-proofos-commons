// Build: type-check and compile the server (tsc), type-check the React web
// client (tsconfig.web.json), bundle the React app and the downloadable
// verifier (esbuild), and verify the servable artifacts exist.
// Usage: node scripts/build.mjs
//
// The web bundle is load-bearing for correctness, not cosmetic: the server
// only serves static files (and only returns 400 for a malformed static
// path, instead of 404) when dist/web/index.html exists. A build that
// silently skipped the bundle used to leave the server answering 404 for
// every static path, including malformed ones. This script therefore FAILS
// LOUDLY if the bundle or its entry artifacts are missing after esbuild.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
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
  minify: true,
  sourcemap: false,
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

// The server decides static serving (and the 400-vs-404 behaviour for
// malformed static paths) from the presence of dist/web/index.html.
mustExist(join(web, "index.html"), "web app shell (dist/web/index.html)");
mustExist(join(web, "assets", "app.js"), "bundled web app (dist/web/assets/app.js)");
mustExist(join(web, "assets", "styles.css"), "web stylesheet (dist/web/assets/styles.css)");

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
console.log("[build] done");
