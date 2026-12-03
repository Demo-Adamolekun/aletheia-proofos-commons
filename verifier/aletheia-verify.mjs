#!/usr/bin/env node
// Aletheia ProofOS v22 — offline evidence verifier (command line). Product version: see ./product-version.mjs (generated from package.json).
//
// Needs only Node.js 22 or later (tested on 22.23.5 and 24.22.3). No npm install, no network, no access to the Aletheia server.
//
//   node aletheia-verify.mjs <evidence-package.json> --trusted-keys <trusted-keys.json>
//   node aletheia-verify.mjs <evidence-package.json> --fingerprint <sha256-hex-of-public-key>
//   node aletheia-verify.mjs <evidence-package.json> --allow-embedded-keys   (consistency only; NOT authenticity)
//
// Options: --json (machine-readable report), --no-replay (skip deterministic decision replay)
//   --fail-closed: treat every warning as a failure (exit 1 / valid=false). Warnings are the
//   trust gaps the default mode tolerates for legacy packages — an unbound or missing
//   revocation list, an unpinned or self-asserted timestamp authority, a missing transparency
//   log entry or system chain, trust taken from the package itself. The synthetic-data notice
//   is a content classification, not a verification gap, and stays a warning in both modes.
//   --tsa-root-fingerprint <hex> pins the TSA root certificate (SHA-256 of the DER) out of band
//   for CMS SignedData timestamp tokens; without it a CMS token's chain is verified for internal
//   consistency only and the verifier warns that the root is unpinned.
//   --revocation-list <file> supplies a current external revocation list; it is UNIONED with
//   the embedded list (v22, D1) — it never replaces it, so a stale list cannot downgrade.
// Exit status: 0 valid, 1 invalid, 2 usage or I/O error.

import { readFileSync } from "node:fs";
import { EvidenceJsonError, RESULT_LIMITS, decodeEvidenceBytes, parseEvidenceJson, verifyPackage } from "../core/verify-core.js";
import { PRODUCT_VERSION } from "./product-version.mjs";

function usage(message) {
  if (message) process.stderr.write(`error: ${message}\n`);
  process.stderr.write(
    "usage: aletheia-verify <package.json> (--trusted-keys <file> | --fingerprint <hex> ... | --allow-embedded-keys) [--json] [--no-replay] [--fail-closed]\n",
  );
  process.exit(2);
}

const args = process.argv.slice(2);
let packagePath = null;
let trustedKeysPath = null;
const fingerprints = [];
let json = false;
let allowEmbeddedKeys = false;
let failClosed = false;
let replay = true;
let tsaRootFingerprint = null;
let revocationListPath = null;
let rootFingerprint = null;
let keysetPath = null;
const witnessVkeys = [];
let publishedCheckpointPath = null;
let revocationStatementPath = null;
let profile = "standard";
let maxRevocationAgeDays = 30;
const pinnedTsaPublicKeys = [];
const renewalPaths = [];
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === "--trusted-keys") trustedKeysPath = args[++i] ?? usage("--trusted-keys needs a file");
  else if (a === "--revocation-list") revocationListPath = args[++i] ?? usage("--revocation-list needs a file");
  else if (a === "--fingerprint") fingerprints.push(args[++i] ?? usage("--fingerprint needs a value"));
  else if (a === "--root-fingerprint") rootFingerprint = args[++i] ?? usage("--root-fingerprint needs a hex value");
  else if (a === "--keyset") keysetPath = args[++i] ?? usage("--keyset needs a file");
  else if (a === "--tsa-root-fingerprint") tsaRootFingerprint = args[++i] ?? usage("--tsa-root-fingerprint needs a hex value");
  else if (a === "--witness-vkey") witnessVkeys.push(args[++i] ?? usage("--witness-vkey needs a vkey"));
  else if (a === "--published-checkpoint") publishedCheckpointPath = args[++i] ?? usage("--published-checkpoint needs a file");
  else if (a === "--revocation-statement") revocationStatementPath = args[++i] ?? usage("--revocation-statement needs a file");
  else if (a === "--pinned-tsa-key") pinnedTsaPublicKeys.push(args[++i] ?? usage("--pinned-tsa-key needs a base64url public key"));
  else if (a === "--renewal") renewalPaths.push(args[++i] ?? usage("--renewal needs a file"));
  else if (a === "--profile") profile = args[++i] ?? usage("--profile needs strict|standard|legacy");
  else if (a === "--max-revocation-age-days") maxRevocationAgeDays = Number(args[++i] ?? usage("--max-revocation-age-days needs a number"));
  else if (a === "--json") json = true;
  else if (a === "--fail-closed") failClosed = true;
  else if (a === "--allow-embedded-keys") allowEmbeddedKeys = true;
  else if (a === "--no-replay") replay = false;
  else if (a === "--help" || a === "-h") usage();
  else if (!packagePath) packagePath = a;
  else usage(`unexpected argument ${a}`);
}
if (!packagePath) usage("no package file given");
if (trustedKeysPath && fingerprints.length > 0) usage("use either --trusted-keys or --fingerprint, not both");

let packageBytes;
let trustedKeys;
let revocationList;
let keysetStatement;
let publishedCheckpointNote;
let revocationStatement;
const renewals = [];
try {
  packageBytes = readFileSync(packagePath);
  if (trustedKeysPath) trustedKeys = parseEvidenceJson(decodeEvidenceBytes(readFileSync(trustedKeysPath)));
  if (revocationListPath) revocationList = parseEvidenceJson(decodeEvidenceBytes(readFileSync(revocationListPath)));
  if (keysetPath) keysetStatement = parseEvidenceJson(decodeEvidenceBytes(readFileSync(keysetPath)));
  if (publishedCheckpointPath) publishedCheckpointNote = readFileSync(publishedCheckpointPath, "utf8");
  if (revocationStatementPath) revocationStatement = parseEvidenceJson(decodeEvidenceBytes(readFileSync(revocationStatementPath)));
  for (const rp of renewalPaths) renewals.push(parseEvidenceJson(decodeEvidenceBytes(readFileSync(rp))));
} catch (e) {
  usage(e instanceof Error ? e.message : String(e));
}

// A package that is not strict JSON (duplicate member names, non-integer numbers, ...) is invalid:
// different JSON parsers could read different contents from it.
let pkg;
try {
  pkg = parseEvidenceJson(decodeEvidenceBytes(packageBytes));
} catch (e) {
  if (!(e instanceof EvidenceJsonError)) throw e;
  const report = { valid: false, failClosed, trust: "none", summary: {}, checks: [{ id: "format.json", ok: false, severity: "error", message: e.message }], errorCount: 1, warningCount: 0, verifiedClaims: [], unverifiedClaims: ["format.json"], warningClaims: [] };
  if (json) process.stdout.write(`${JSON.stringify({ ...report, limits: RESULT_LIMITS }, null, 2)}\n`);
  else process.stdout.write(`FAIL  format.json          ${e.message}\n\nINVALID: 1 error(s), 0 warning(s)\n`);
  process.exit(1);
}

const report = await verifyPackage(pkg, { trustedKeys, fingerprints, allowEmbeddedKeys, replay, failClosed, ...(revocationList ? { revocationList } : {}), ...(tsaRootFingerprint ? { tsaRootFingerprint } : {}), ...(rootFingerprint ? { rootFingerprint } : {}), ...(keysetStatement ? { keysetStatement } : {}), ...(witnessVkeys.length ? { witnessVkeys } : {}), ...(publishedCheckpointNote ? { publishedCheckpointNote } : {}), ...(revocationStatement ? { revocationStatement } : {}), ...(pinnedTsaPublicKeys.length ? { pinnedTsaPublicKeys } : {}), ...(renewals.length ? { renewals } : {}), profile, maxRevocationAgeDays });

if (json) {
  process.stdout.write(`${JSON.stringify({ ...report, limits: RESULT_LIMITS }, null, 2)}\n`);
} else {
  const s = report.summary;
  const line = (c) => `${c.severity === "error" ? "FAIL" : c.severity === "warning" ? "WARN" : " ok "}  ${c.id.padEnd(20)} ${c.message}`;
  process.stdout.write(`Aletheia ProofOS evidence package (verifier v${PRODUCT_VERSION})\n`);
  if (s.matterReference) process.stdout.write(`  matter     ${s.matterReference} (${s.matterId})\n  institution ${s.institution}\n  exported   ${s.generatedAt} (${s.exportMode})\n  trust      ${report.trust}\n`);
  if (failClosed) process.stdout.write(`  mode       fail-closed (warnings treated as failures)\n`);
  if (s.matterReference || failClosed) process.stdout.write(`\n`);
  for (const c of report.checks) process.stdout.write(`${line(c)}\n`);
  process.stdout.write(`\n${report.valid ? "VALID" : "INVALID"}: ${report.errorCount} error(s), ${report.warningCount} warning(s)\n`);
  process.stdout.write(`\n${RESULT_LIMITS}\n`);
  process.stdout.write(`${report.oneLineVerdict}\n${report.plainReport}\n`);
}
process.exit(report.valid ? 0 : 1);
