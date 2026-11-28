#!/usr/bin/env node
// Runtime layout smoke test.
//
// The Dockerfile's runtime stage copies only package.json, dist/, migrations/, core/ and verifier/
// (no node_modules). This script copies exactly that set into an empty temporary directory and then,
// using only that copy and production settings (NODE_ENV=production, production scrypt cost,
// Secure cookies), checks that:
//   1. `aletheia init` and `aletheia users add` work;
//   2. `aletheia serve` starts with the in-process dispatcher and serves the UI, its CSP header and
//      the verifier downloads;
//   3. one complete release works over HTTP: draft, submit, redaction review, approval, execute,
//      and delivery by the dispatcher to the file transport;
//   4. the exported evidence package verifies with the bundled Node verifier, with the downloaded
//      single-file verifier (run from an empty directory) and with the downloaded Python verifier,
//      against the trusted keys file exported by the CLI; and that a one-character change is rejected;
//   5. the server exits cleanly on SIGTERM; `verify-chains` and `backup` succeed afterwards.
//
// Usage: node scripts/runtime-smoke.mjs [--out evidence/runtime-smoke.txt]
// It does not need Docker; it tests the file layout and runtime behaviour, not the image build.

import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outIndex = process.argv.indexOf("--out");
const outFile = outIndex > 0 ? resolve(process.argv[outIndex + 1]) : null;
const lines = [];
const log = (line) => {
  lines.push(line);
  console.log(line);
};
const fail = (message) => {
  log(`FAIL: ${message}`);
  throw new Error(message);
};
const check = (condition, message) => {
  if (!condition) fail(message);
  log(`ok    ${message}`);
};

const root = mkdtempSync(join(tmpdir(), "aletheia-runtime-"));
const app = join(root, "app");
const data = join(root, "data");
const work = join(root, "work");
mkdirSync(app);
mkdirSync(work);
const PASSWORDS = { admin: `adm-${randomUUID()}`, staff: `stf-${randomUUID()}` };
const env = {
  PATH: process.env.PATH ?? "",
  HOME: root,
  NODE_ENV: "production",
  ALETHEIA_DATA_DIR: data,
  ALETHEIA_HOST: "127.0.0.1",
  ALETHEIA_PORT: "0",
  ALETHEIA_INSTITUTION_NAME: "Runtime Smoke Test Legal Aid (synthetic)",
  ALETHEIA_WORKER_INTERVAL_MS: "100",
};
const NODE = [process.execPath, "--disable-warning=ExperimentalWarning"];
const cli = (args, extraEnv = {}) => {
  const r = spawnSync(NODE[0], [...NODE.slice(1), "dist/src/server/cli.js", ...args], { cwd: app, env: { ...env, ...extraEnv }, encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

let server = null;
try {
  log(`Runtime layout smoke test, ${new Date().toISOString()}, node ${process.version}`);
  for (const entry of ["package.json", "dist", "migrations", "core", "verifier"]) cpSync(join(repo, entry), join(app, entry), { recursive: true });
  check(!existsSync(join(app, "node_modules")), "runtime copy contains no node_modules");
  let parent = root;
  let parentHasModules = false;
  while (parent !== dirname(parent)) {
    if (existsSync(join(parent, "node_modules"))) parentHasModules = true;
    parent = dirname(parent);
  }
  check(!parentHasModules, "no node_modules in any parent directory of the runtime copy");

  // 1. init and users
  const init = cli(["init", "--admin-email", "admin@smoke.invalid"], { ALETHEIA_ADMIN_PASSWORD: PASSWORDS.admin });
  check(init.code === 0 && /Signing key:\s+ed25519:[0-9a-f]{32} \(created\)/.test(init.out), "aletheia init created the database, signing key and administrator");
  for (const [email, name, roles] of [
    ["caseworker@smoke.invalid", "Casey Caseworker", "caseworker"],
    ["reviewer@smoke.invalid", "Riley Reviewer", "reviewer"],
    ["auditor@smoke.invalid", "Avery Auditor", "auditor"],
  ]) {
    const added = cli(["users", "add", "--email", email, "--name", name, "--roles", roles], { ALETHEIA_NEW_USER_PASSWORD: PASSWORDS.staff });
    check(added.code === 0, `aletheia users add ${email} (${roles})`);
  }

  // 2. serve
  server = spawn(NODE[0], [...NODE.slice(1), "dist/src/server/cli.js", "serve"], { cwd: app, env, stdio: ["ignore", "pipe", "pipe"] });
  let serverOutput = "";
  server.stdout.on("data", (d) => (serverOutput += d));
  server.stderr.on("data", (d) => (serverOutput += d));
  const exited = new Promise((ok) => server.on("exit", (code, signal) => ok({ code, signal })));
  let base = null;
  for (let i = 0; i < 100 && !base; i += 1) {
    const m = /listening on (http:\/\/[^\s]+)/.exec(serverOutput);
    if (m) base = m[1];
    else await new Promise((ok) => setTimeout(ok, 100));
  }
  check(base !== null, `aletheia serve started (${base})`);

  const health = await fetch(`${base}/api/health`);
  const healthBody = await health.json();
  check(health.status === 200 && healthBody.status === "ok", "GET /api/health returns 200 ok");
  const page = await fetch(`${base}/`);
  const html = await page.text();
  const csp = page.headers.get("content-security-policy") ?? "";
  check(page.status === 200 && html.includes('<div id="root">'), "GET / serves the application page");
  check(/(^|;\s*)script-src 'self'(;|$)/.test(csp) && !/unsafe/.test(csp), "the page carries a CSP that allows only same-origin scripts");
  const bundle = await fetch(`${base}/assets/app.js`);
  check(bundle.status === 200 && (await bundle.text()).length > 100_000, "GET /assets/app.js serves the bundled React application");
  const verifierJs = await fetch(`${base}/downloads/aletheia-verify.mjs`);
  const verifierJsText = await verifierJs.text();
  check(verifierJs.status === 200, "GET /downloads/aletheia-verify.mjs serves the single-file verifier");
  const verifierPy = await fetch(`${base}/downloads/aletheia_verify.py`);
  const verifierPyText = await verifierPy.text();
  check(verifierPy.status === 200, "GET /downloads/aletheia_verify.py serves the Python verifier");

  // 3. one release over HTTP
  const login = async (email, password) => {
    const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    const body = await res.json();
    const setCookie = res.headers.get("set-cookie") ?? "";
    if (res.status !== 200) fail(`login ${email}: ${res.status} ${JSON.stringify(body)}`);
    return { cookie: setCookie.split(";")[0], csrf: body.csrfToken, setCookie };
  };
  const call = async (who, method, path, body, headers = {}) => {
    const h = { cookie: who.cookie, ...headers };
    if (method !== "GET") h["x-csrf-token"] = who.csrf;
    if (body !== undefined) h["content-type"] = "application/json";
    const res = await fetch(`${base}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let parsed = text;
    try {
      parsed = JSON.parse(text);
    } catch {}
    return { status: res.status, body: parsed, text };
  };
  const first = await login("caseworker@smoke.invalid", PASSWORDS.staff);
  check(/HttpOnly/i.test(first.setCookie) && /SameSite=Strict/i.test(first.setCookie) && /Secure/i.test(first.setCookie), "production session cookie is HttpOnly, SameSite=Strict and Secure");
  const blocked = await call(first, "GET", "/api/matters");
  check(blocked.status === 403 && blocked.body.error.code === "PASSWORD_CHANGE_REQUIRED", "a CLI-issued password must be replaced before anything else (403 PASSWORD_CHANGE_REQUIRED)");
  /** Sign in with the CLI-issued password, choose an own password, and sign in again. */
  const own = `own-${randomUUID()}`;
  const ready = async (email) => {
    const issued = await login(email, PASSWORDS.staff);
    const changed = await call(issued, "POST", "/api/auth/password", { currentPassword: PASSWORDS.staff, newPassword: own });
    if (changed.status !== 200) fail(`password change for ${email}: ${changed.status} ${changed.text}`);
    return login(email, own);
  };
  const cw = await ready("caseworker@smoke.invalid");
  const rv = await ready("reviewer@smoke.invalid");
  const au = await ready("auditor@smoke.invalid");
  check((await call(cw, "GET", "/api/matters")).status === 200, "after choosing their own passwords, staff can work");
  const matter = await call(cw, "POST", "/api/matters", { title: "SYNTHETIC runtime smoke matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true });
  check(matter.status === 201, "caseworker created a matter");
  const matterId = matter.body.matter.id;
  const content = "Dear Jordan Example,\n\nYour hearing is on the 3rd. Call our office at 555-201-3344.\nThis is synthetic demonstration text.";
  const action = await call(cw, "POST", `/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "Hearing notice",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content,
    recommendationId: null,
  });
  check(action.status === 201, "caseworker drafted a client notice");
  const actionId = action.body.action.id;
  check((await call(cw, "POST", `/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status === 200, "caseworker submitted it for review");
  const early = await call(cw, "POST", `/api/actions/${actionId}/execute`, {}, { "idempotency-key": `smoke-${randomUUID()}` });
  check(early.status === 403 && early.body.decision === "DENY", "execute before review and approval is denied (403 DENY)");
  const detail = await call(rv, "GET", `/api/actions/${actionId}`);
  const fingerprints = detail.body.findings.map((f) => f.fingerprint);
  check(fingerprints.length === 1 && fingerprints[0] === "phone#1", "redaction scan found the phone number (phone#1)");
  check((await call(rv, "POST", `/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fingerprints, notes: "Office number is intended." })).status === 201, "reviewer recorded the redaction review");
  check((await call(rv, "POST", `/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate." })).status === 201, "reviewer approved revision 1");
  const executed = await call(cw, "POST", `/api/actions/${actionId}/execute`, {}, { "idempotency-key": `smoke-${randomUUID()}` });
  check(executed.status === 200 && executed.body.decision === "PERMIT", "execute after approval is permitted (200 PERMIT)");
  let status = null;
  for (let i = 0; i < 100 && status !== "delivered"; i += 1) {
    status = (await call(cw, "GET", `/api/actions/${actionId}`)).body.action.status;
    if (status !== "delivered") await new Promise((ok) => setTimeout(ok, 100));
  }
  check(status === "delivered", "the in-process dispatcher delivered the action");
  const delivered = readdirSync(join(data, "deliveries")).filter((f) => f.endsWith(".json"));
  check(delivered.length === 1, "exactly one delivery file was written by the file transport");
  const deliveredBody = JSON.parse(readFileSync(join(data, "deliveries", delivered[0]), "utf8"));
  check(JSON.stringify(deliveredBody).includes("555-201-3344"), "the delivered payload is the approved text");

  // 4. evidence export and three verifiers
  const pkgRes = await call(au, "GET", `/api/matters/${matterId}/evidence-package?mode=full`);
  check(pkgRes.status === 200, "auditor exported the evidence package");
  const pkgPath = join(work, "package.json.evidence");
  writeFileSync(pkgPath, pkgRes.text);
  const keysPath = join(work, "trusted-keys.json");
  const exported = cli(["keys", "export-trusted", "--out", keysPath]);
  check(exported.code === 0 && existsSync(keysPath), "aletheia keys export-trusted wrote the trusted keys file");
  const run = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: "utf8", env: { PATH: env.PATH } });
  const nodeVerify = run(NODE[0], [join(app, "verifier", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath], app);
  check(nodeVerify.status === 0 && /^VALID:/m.test(nodeVerify.stdout), "bundled Node verifier: VALID (exit 0)");
  const isolated = join(root, "isolated-verifier");
  mkdirSync(isolated);
  writeFileSync(join(isolated, "aletheia-verify.mjs"), verifierJsText);
  writeFileSync(join(isolated, "aletheia_verify.py"), verifierPyText);
  const standalone = run(NODE[0], [join(isolated, "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath], isolated);
  check(standalone.status === 0 && /^VALID:/m.test(standalone.stdout), "downloaded single-file verifier, run from an empty directory: VALID (exit 0)");
  const python = run("python3", ["-I", join(isolated, "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath], isolated);
  check(python.status === 0 && /^VALID:/m.test(python.stdout), "downloaded Python verifier: VALID (exit 0)");
  const tampered = pkgRes.text.replace("jordan@example.invalid", "jordan@example.invalie");
  check(tampered !== pkgRes.text, "made a one-character change to the recipient address");
  const tamperedPath = join(work, "tampered.evidence");
  writeFileSync(tamperedPath, tampered);
  const nodeTampered = run(NODE[0], [join(isolated, "aletheia-verify.mjs"), tamperedPath, "--trusted-keys", keysPath], isolated);
  const pythonTampered = run("python3", ["-I", join(isolated, "aletheia_verify.py"), tamperedPath, "--trusted-keys", keysPath], isolated);
  check(nodeTampered.status === 1 && pythonTampered.status === 1, "both verifiers reject the altered package (exit 1)");
  for (const py of ["python3.11", "python3.12", "python3.13", "python3.14"]) {
    const version = run(py, ["--version"], isolated);
    if (version.status !== 0) continue;
    const good = run(py, ["-I", join(isolated, "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath], isolated);
    const bad = run(py, ["-I", join(isolated, "aletheia_verify.py"), tamperedPath, "--trusted-keys", keysPath], isolated);
    check(good.status === 0 && /^VALID:/m.test(good.stdout) && bad.status === 1, `${version.stdout.trim()}: Python verifier accepts the package and rejects the altered one`);
  }

  // 5. shutdown, chain verification, backup
  server.kill("SIGTERM");
  const ended = await Promise.race([exited, new Promise((ok) => setTimeout(() => ok({ code: "timeout" }), 10_000))]);
  server = null;
  check(ended.code === 0, "server exited cleanly on SIGTERM (exit 0)");
  const chains = cli(["verify-chains"]);
  check(chains.code === 0 && !/INVALID/.test(chains.out), `aletheia verify-chains: all chains valid (${chains.out.trim().split("\n").length} scopes)`);
  const backupPath = join(work, "backup.db");
  const backup = cli(["backup", backupPath]);
  check(backup.code === 0 && existsSync(backupPath), "aletheia backup wrote a consistent copy");
  log("RUNTIME LAYOUT SMOKE TEST PASSED");
} catch (error) {
  log(`RUNTIME LAYOUT SMOKE TEST FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (server) server.kill("SIGKILL");
  if (outFile) writeFileSync(outFile, `${lines.join("\n")}\n`);
  rmSync(root, { recursive: true, force: true });
}
