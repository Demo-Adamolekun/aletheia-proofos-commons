// Security lint for Aletheia ProofOS v20 — zero-dependency static checks.
//
// This is deliberately not a full ESLint setup: the project has no lint
// toolchain and adding one (eslint + plugins) would pull a large dependency
// tree into a security-sensitive, minimal-dependency codebase. Instead this
// script enforces the small set of invariants the project actually relies on
// and fails the build (exit 1) when one is violated:
//   1. No dynamic code execution or raw-HTML injection sinks in shipped code
//      (eval, new Function, innerHTML/outerHTML, document.write,
//      dangerouslySetInnerHTML). The server renders no HTML from input and
//      the React client never injects markup.
//   2. No child-process use outside scripts/ (the server must never spawn
//      subprocesses; build/test tooling in scripts/ is the only exception).
//   3. No source maps in the servable web bundle (dist/web must not leak
//      source via *.map; the test suite asserts app.js.map is a 404).
//   4. No committed-looking secrets in shipped code (long quoted
//      credential-shaped literals assigned to key/token/password names).
//   5. package.json pins Node >= 22.13 and a package-lock.json is committed.
//   6. No `http://` remote URL in shipped code other than loopback/example
//      (the app must not phone home; the only remote fetch target is the
//      same origin).
//
// Usage: node scripts/security-lint.mjs   (also: npm run lint:security)

import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, extname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const failures = [];
const notes = [];

function fail(msg) {
  failures.push(msg);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const s = statSync(p);
    if (s.isDirectory()) {
      if (entry === "node_modules" || entry === "dist" || entry === ".git") continue;
      walk(p, out);
    } else if ([".ts", ".tsx", ".js", ".jsx", ".mjs"].includes(extname(p))) {
      out.push(p);
    }
  }
  return out;
}

const shipped = walk(join(root, "src")).concat(walk(join(root, "core")), walk(join(root, "web", "src")));
const scripts = walk(join(root, "scripts"));
const verifier = walk(join(root, "verifier"));

// 1. Injection / dynamic-code sinks in shipped code.
const sinkPatterns = [
  [/\beval\s*\(/, "eval("],
  [/\bnew\s+Function\s*\(/, "new Function("],
  [/\.innerHTML\s*=/, "innerHTML assignment"],
  [/\.outerHTML\s*=/, "outerHTML assignment"],
  [/dangerouslySetInnerHTML/, "dangerouslySetInnerHTML"],
  [/\bdocument\.write\s*\(/, "document.write("],
];
for (const file of shipped) {
  const text = readFileSync(file, "utf8");
  for (const [re, name] of sinkPatterns) {
    if (re.test(text)) fail(`${relative(root, file)}: forbidden sink ${name}`);
  }
}

// 2. No child processes in shipped server/core/web code (scripts/ exempt).
//    Narrow, named exception (recorded 2026-11-23, v20 TSA finish):
//    src/server/crypto/pkcs11-cli-provider.ts shells out to `pkcs11-tool`
//    (OpenSC) — that is the file's entire purpose. It is the SoftHSM
//    workstream's PKCS#11 provider, NOT part of the TSA/CMS work: no native
//    PKCS#11 FFI binding is bundled, so the CLI is the only way to reach a
//    real token, and it is exercised end-to-end against SoftHSM2 2.6.1
//    (evidence/v20/crypto-softhsm-sign.log). It is loaded only when the
//    operator configures the `pkcs11` signing backend (dynamic provider
//    import in src/server/crypto/signer.ts); it is not on the evidence or
//    verification path, and no verifier or TSA code path spawns a process.
//    Known limitation, stated in the file's own header: the PIN travels on
//    the child process's argv (visible to the same UID while the call runs),
//    which is why a native binding is preferable in a production deployment.
//    Do NOT extend this list without recording the same justification here.
const CHILD_PROCESS_ALLOWLIST = new Set(["src/server/crypto/pkcs11-cli-provider.ts"]);
for (const file of [...shipped, ...verifier]) {
  const text = readFileSync(file, "utf8");
  if (/from\s+["']node:child_process["']/.test(text) || /require\(\s*["']child_process["']\s*\)/.test(text)) {
    const rel = relative(root, file);
    if (CHILD_PROCESS_ALLOWLIST.has(rel)) {
      notes.push(`${rel}: child_process use (allowed: PKCS#11 CLI provider — see rule 2 exception above)`);
    } else {
      fail(`${rel}: child_process use outside scripts/`);
    }
  }
}
for (const file of scripts) {
  const text = readFileSync(file, "utf8");
  if (/from\s+["']node:child_process["']/.test(text)) notes.push(`${relative(root, file)}: child_process use (allowed: build/test tooling)`);
}

// 3. No source maps in the servable bundle.
const webDist = join(root, "dist", "web");
if (existsSync(webDist)) {
  const maps = walk(webDist).filter((f) => f.endsWith(".map"));
  if (maps.length > 0) fail(`dist/web contains source map(s): ${maps.map((m) => relative(root, m)).join(", ")}`);
} else {
  notes.push("dist/web not built yet; source-map check skipped (run npm run build first)");
}

// 4. Credential-shaped literals in shipped code (allowlist: test fixtures are not shipped).
const secretRe = /(api[_-]?key|secret|password|private[_-]?key)\s*[:=]\s*["'][A-Za-z0-9+/=_-]{16,}["']/i;
for (const file of shipped) {
  const text = readFileSync(file, "utf8");
  const m = secretRe.exec(text);
  if (m) fail(`${relative(root, file)}: credential-shaped literal (${m[1]})`);
}

// 5. Engine pin + lockfile.
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const engines = String(pkg.engines?.node ?? "");
if (!/^>=22\.13/.test(engines)) fail(`package.json engines.node is ${JSON.stringify(engines)}; expected >=22.13.x`);
if (!existsSync(join(root, "package-lock.json"))) fail("package-lock.json is missing (run npm install and commit it)");
const ts = pkg.devDependencies?.typescript;
if (!/^\d+\.\d+\.\d+$/.test(String(ts ?? ""))) fail(`typescript devDependency is not exactly pinned: ${JSON.stringify(ts)}`);

// 6. No remote http(s):// URLs in shipped code, other than:
//      - loopback / example domains (exempt), and
//      - the documented optional Anthropic advisor endpoint
//        (https://api.anthropic.com), which the server only contacts when an
//        administrator explicitly configures the Anthropic advisor, and
//      - mozilla.org, which appears only inside the MPL-2.0 Exhibit A
//        license notice in source-file headers (v23 Phase 0, F1). It is
//        comment text, never fetched; the exception exists so the
//        canonical license notice can be carried verbatim.
//      - santabarbaralegalclinic.com, the official website of
//        the Santa Barbara Legal Clinic, which builds and stewards this
//        software. (The Clinic's own domain was connected to its site
//        on 2026-12-27; before that, the live Replit address was the
//        one used.) It appears only as the target of a user-clicked
//        link in the console (sign-in page and top bar); the app never
//        fetches it.
//      - demo-adamolekun.github.io, this project's own documentation
//        site (the landing page published from this repository's site/
//        directory). It appears only as the target of the guided tour's
//        user-clicked pilot-program link; the app never fetches it.
//      - aletheiaproofos.com, this project's own canonical demo domain
//        (see src/server/http/canonical-host.ts). It appears only as
//        the verification doorway's published URL constant
//        (web/src/verify-url.ts) — the address the landing page's QR
//        code encodes; the app never fetches it.
//    Template-built URLs (http://${...}) are not literals and are skipped:
//    the only such site builds the listen URL from the configured host.
//    Anything else remote is a phone-home risk and fails the lint.
const ALLOWED_REMOTE_HOSTS = new Set(["api.anthropic.com", "mozilla.org", "santabarbaralegalclinic.com", "demo-adamolekun.github.io", "aletheiaproofos.com"]);
for (const file of shipped) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/https?:\/\/[A-Za-z0-9][^\s"'`)]+/g)) {
    const url = m[0];
    let host = "";
    try {
      host = new URL(url).hostname;
    } catch {
      continue;
    }
    if (ALLOWED_REMOTE_HOSTS.has(host)) continue;
    if (/localhost|127\.0\.0\.1|\.example\b|example\.com|w3\.org/.test(url)) continue;
    fail(`${relative(root, file)}: remote URL ${url}`);
  }
}

for (const n of notes) console.log(`[lint:security] note: ${n}`);
if (failures.length > 0) {
  for (const f of failures) console.error(`[lint:security] FAIL: ${f}`);
  console.error(`[lint:security] ${failures.length} violation(s)`);
  process.exit(1);
}
console.log(`[lint:security] ok: ${shipped.length} shipped files, ${scripts.length} scripts checked, no violations`);
