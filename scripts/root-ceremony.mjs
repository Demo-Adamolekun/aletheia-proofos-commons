#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// Root ceremony tooling (F5, v23 Phase 1) — see docs/runbooks/root-ceremony.md.
//
// Modes:
//   --check --library <pkcs11.so> [--slot N]
//       Verify the token BEFORE any key is generated: runs pkcs11-tool
//       --list-slots and --list-mechanisms (when pkcs11-tool is installed)
//       and reports whether CKM_EDDSA / Ed25519 appears. Do NOT assume a
//       token model supports Ed25519 — this check is the evidence.
//   --pkcs11 --library <pkcs11.so> --key-label <label> [--slot N]
//            --trusted-keys <file> --purpose release|checkpoint|keyset --out <file>
//       Sign a keyset statement with the root key ON the token (via the
//       Pkcs11Signer provider). The root private key never leaves the token.
//   --test-mode --trusted-keys <file> --purpose <p> --out <file>
//       TEST-ONLY: generates an ephemeral root in memory, signs, and writes
//       a statement whose issuer is prefixed TEST-ONLY. Never use for a
//       real institution root.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { Pkcs11Signer } from "../dist/src/server/crypto/signer.js";
import { TestRootSigner, entryFor, signKeysetStatement } from "../dist/src/server/crypto/keyset.js";

const args = process.argv.slice(2);
const arg = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

if (args.includes("--check")) {
  const lib = arg("--library");
  if (!lib) { console.error("usage: root-ceremony.mjs --check --library <pkcs11 library path>"); process.exit(2); }
  let tool = null;
  try { tool = execFileSync("which", ["pkcs11-tool"], { encoding: "utf8" }).trim(); } catch { /* not installed */ }
  if (!tool) { console.log("CHECK INCONCLUSIVE: pkcs11-tool (OpenSC) is not installed; install OpenSC, then re-run this check. Do not proceed with the ceremony."); process.exit(1); }
  const slots = execFileSync(tool, ["--module", lib, "--list-slots"], { encoding: "utf8" });
  console.log(slots);
  const slot = arg("--slot");
  const mechs = execFileSync(tool, ["--module", lib, "--list-mechanisms", ...(slot ? ["--slot", slot] : [])], { encoding: "utf8" });
  console.log(mechs);
  const ok = /EDDSA|Ed25519/i.test(mechs);
  console.log(ok ? "CHECK PASS: the token lists an EdDSA/Ed25519 mechanism." : "CHECK FAIL: no EdDSA/Ed25519 mechanism listed — this token cannot hold the Ed25519 root. Do not proceed.");
  process.exit(ok ? 0 : 1);
}

const trustedPath = arg("--trusted-keys"); const out = arg("--out");
const purpose = arg("--purpose") ?? "release";
if (!trustedPath || !out) { console.error("usage: root-ceremony.mjs (--pkcs11 --library <lib> --key-label <label> | --test-mode) --trusted-keys <file> [--purpose release|checkpoint|keyset] --out <file>"); process.exit(2); }
const trusted = JSON.parse(readFileSync(trustedPath, "utf8"));
const entries = trusted.keys.filter((k) => k.status === "active").map((k) => entryFor(k, purpose));
const now = new Date().toISOString();
let statement; let testOnly = false;
if (args.includes("--test-mode")) {
  testOnly = true;
  statement = signKeysetStatement(new TestRootSigner(), { issuer: "TEST-ONLY — generated at test time, not a real institution root", issuedAt: now, entries });
} else if (args.includes("--pkcs11")) {
  const lib = arg("--library"); const label = arg("--key-label") ?? "aletheia-root";
  const root = new Pkcs11Signer({ libraryPath: lib, slot: arg("--slot") ?? undefined, keyLabel: label, pin: process.env["ALETHEIA_ROOT_PIN"] ?? undefined });
  if (!(await root.initialize(arg("--provider") ?? undefined))) { console.error("Root PKCS#11 signer unavailable — run --check first (docs/runbooks/root-ceremony.md step 1)."); process.exit(1); }
  statement = signKeysetStatement(root, { issuer: arg("--issuer") ?? "institution root", issuedAt: now, entries });
} else { console.error("choose --pkcs11 or --test-mode"); process.exit(2); }
writeFileSync(out, `${JSON.stringify(statement, null, 2)}\n`);
console.log(`${testOnly ? "TEST-ONLY " : ""}keyset statement written to ${out}`);
console.log(`Root fingerprint: ${statement.rootFingerprint}`);
console.log("Publish this fingerprint in at least two independent places (docs/KEYS.md).");
