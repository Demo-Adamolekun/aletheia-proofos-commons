#!/usr/bin/env node
// Demo key-service launcher for the v22 public demo (docs/DEMO_DEPLOYMENT.md §3 step 4).
//
// Starts the production key service (src/server/crypto/key-service.ts
// startKeyService: Pkcs11Signer over a real SoftHSM2 token) on the HOST
// against a PERSISTENT token in the given work dir, and prints the three
// values the operator copies into .env (KEY_SERVICE_URL /
// KEY_SERVICE_TOKEN / KEY_SERVICE_KEY_ID). The token is provisioned
// once (softhsm2-util --init-token + pkcs11-tool --keypairgen, Ed25519)
// and reused on later starts, so the key id — and the trusted keys the
// operator exports from it — survive a restart. The per-instance bearer
// token is generated once and kept in <work-dir>/auth-token (mode 0600);
// it is printed here so the operator can put it in .env, and is never
// written anywhere else by this launcher.
//
// BIND HOST — this is the fix for the demo-overlay flaw (round 5):
// the service binds 0.0.0.0, NOT the 127.0.0.1 library default. A
// socket bound to 127.0.0.1 refuses connections addressed to any other
// local address, and host.docker.internal resolves to the bridge
// gateway IP on Linux Docker — so the app container's fetch to a
// 127.0.0.1-bound host service was refused (ECONNREFUSED) even with
// the overlay's extra_hosts override, exactly as in CI runs #19/#20.
// Binding 0.0.0.0 is what the CI launcher opts into
// (.github/workflows/production-ci.yml, "Start the key service on the
// host" step); the bearer token is still required for every non-health
// endpoint, the port stays ephemeral, and the default in
// startKeyService stays 127.0.0.1 for host-side production use. Never
// run this launcher on a public or multi-tenant interface: the demo
// host is a single-tenant box behind the proxy in
// docs/DEMO_DEPLOYMENT.md §6. KEY_SERVICE_HOST overrides the bind
// (e.g. 127.0.0.1 if the app runs with --net-host instead of the
// bridge network).
//
// Usage:
//   KEY_SERVICE_PIN=<pin> KEY_SERVICE_SO_PIN=<so-pin> \
//     node deploy/demo-key-service.mjs /var/lib/aletheia-demo-keyservice
//   # then copy the three KEY_SERVICE_* lines it prints into .env.
// The work dir must be OUTSIDE the repo (it holds private key material
// and the bearer token — never commit it). KEY_SERVICE_SO_PIN is only
// needed on the first run (token provisioning); KEY_SERVICE_PIN is
// needed on every start. Exit on SIGTERM/SIGINT after closing the service.
//
// DEMO ONLY. A deployment holding real data provisions its token and
// starts the service by its own runbook; this launcher exists so the
// disposable demo has a working, repeatable path at all.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startKeyService } from "../dist/src/server/crypto/key-service.js";

const LIBRARY = process.env["KEY_SERVICE_LIBRARY"] ?? "/usr/lib/softhsm/libsofthsm2.so";
const KEY_LABEL = process.env["KEY_SERVICE_KEY_LABEL"] ?? "demo-key";
const TOKEN_LABEL = process.env["KEY_SERVICE_TOKEN_LABEL"] ?? "demo-key-token";
const HOST = process.env["KEY_SERVICE_HOST"] ?? "0.0.0.0";

const dir = process.argv[2];
const pin = process.env["KEY_SERVICE_PIN"];
if (!dir) {
  console.error("usage: KEY_SERVICE_PIN=<pin> node deploy/demo-key-service.mjs <work-dir>");
  process.exit(2);
}
if (!pin) {
  console.error("KEY_SERVICE_PIN is required (PIN for the SoftHSM token).");
  process.exit(2);
}

mkdirSync(join(dir, "tokens"), { recursive: true });
const confPath = join(dir, "softhsm2.conf");
writeFileSync(
  confPath,
  `directories.tokendir = ${join(dir, "tokens")}\nobjectstore.backend = file\nlog.level = ERROR\nslots.phantom = false\nslots.removable = false\n`,
);
const env = { ...process.env, SOFTHSM2_CONF: confPath };
process.env["SOFTHSM2_CONF"] = confPath;

/** Slot id of the token labelled TOKEN_LABEL, or null when no such token exists yet. */
function findSlot() {
  const out = execFileSync("softhsm2-util", ["--show-slots"], { encoding: "utf8", env });
  // "Available slots:\nSlot 593230488\n ... Label: demo-key-token ..."
  // (plus uninitialised slots with an empty Label — those never match).
  const blocks = out.split(/^Slot (\d+)\s*$/m).slice(1);
  for (let i = 0; i < blocks.length; i += 2) {
    const label = /Label:\s*(.+)/.exec(blocks[i + 1])?.[1]?.trim();
    if (label === TOKEN_LABEL) return Number(blocks[i]);
  }
  return null;
}

let slot = findSlot();
if (slot === null) {
  const soPin = process.env["KEY_SERVICE_SO_PIN"];
  if (!soPin) {
    console.error(
      `no SoftHSM token labelled "${TOKEN_LABEL}" in ${dir} yet — first run needs KEY_SERVICE_SO_PIN to provision it.`,
    );
    process.exit(2);
  }
  console.error(`provisioning SoftHSM token "${TOKEN_LABEL}" in ${dir} ...`);
  const initOut = execFileSync(
    "softhsm2-util",
    ["--init-token", "--slot", "0", "--label", TOKEN_LABEL, "--pin", pin, "--so-pin", soPin],
    { encoding: "utf8", env },
  );
  const slotMatch = /slot (\d+)/.exec(initOut);
  if (!slotMatch) throw new Error(`could not parse slot id from softhsm2-util output: ${initOut}`);
  slot = Number(slotMatch[1]);
  execFileSync(
    "pkcs11-tool",
    ["--module", LIBRARY, "--slot", String(slot), "--login", "--pin", pin, "--keypairgen", "--key-type", "EC:edwards25519", "--usage-sign", "--label", KEY_LABEL, "--id", "01"],
    { encoding: "utf8", env, stdio: "pipe" },
  );
  console.error(`token provisioned on slot ${slot} with key "${KEY_LABEL}".`);
} else {
  console.error(`reusing SoftHSM token "${TOKEN_LABEL}" on slot ${slot}.`);
}

// Per-instance bearer token: generated once, persisted 0600, reused on restart
// so KEY_SERVICE_TOKEN in .env keeps working across restarts.
const tokenPath = join(dir, "auth-token");
let authToken;
if (existsSync(tokenPath)) {
  authToken = readFileSync(tokenPath, "utf8").trim();
} else {
  authToken = randomBytes(32).toString("base64url");
  writeFileSync(tokenPath, `${authToken}\n`, { mode: 0o600 });
}

const service = await startKeyService({
  libraryPath: LIBRARY,
  slot,
  pin,
  keyLabel: KEY_LABEL,
  providerModulePath: join(process.cwd(), "dist", "src", "server", "crypto", "pkcs11-cli-provider.js"),
  authToken,
  // 0.0.0.0, not the 127.0.0.1 default: the app container reaches the
  // host service as host.docker.internal (the bridge gateway IP), and a
  // 127.0.0.1-bound socket refuses that address. See the header comment.
  host: HOST,
});

const containerUrl = service.url.replace("127.0.0.1", "host.docker.internal");
process.stdout.write(
  `# Copy these three lines into .env (docs/DEMO_DEPLOYMENT.md §3 step 1):\n` +
    `KEY_SERVICE_URL=${containerUrl}\n` +
    `KEY_SERVICE_TOKEN=${authToken}\n` +
    `KEY_SERVICE_KEY_ID=${service.keyId}\n` +
    `# Health check from the host: curl -fsS ${service.url}/health\n`,
);
console.error(`key service up: ${service.url} (container: ${containerUrl}) keyId=${service.keyId} bind=${HOST}`);

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  try {
    await service.close();
  } catch {
    // Best effort on shutdown.
  }
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
// Keep running until killed.
await new Promise(() => {});
