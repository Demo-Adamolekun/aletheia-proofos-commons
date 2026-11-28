// Aletheia ProofOS v20 — CMS timestamp conformance corpus generator.
//
// Builds a small v2 conformance corpus in evidence/v20/conformance/ in
// which the timestamp is a REAL RFC 3161 CMS SignedData token (not the JSON
// test token): each base package is a v19 conformance package whose manifest
// envelope hash is timestamped by a freshly generated test TSA, and each
// negative vector mutates exactly one thing in the timestamp record.
//
// The test TSA is generated fresh on every run with `openssl` (test-oracle
// only, at generation time — the same justification as
// tests/fixtures/tsa/): a synthetic root CA + TSA leaf with critical
// timeStamping EKU, both TEST ONLY and discarded after the run except for
// the root fingerprint recorded in index.json. Nothing in the repository
// runtime depends on openssl or on this script.
//
// Usage: node scripts/generate-v20-cms-conformance.mjs [--out evidence/v20/conformance]
// Requires the TypeScript build first (npm run build) for envelopeHash and
// the CMS parser, and `openssl` on PATH.
// Run the corpus with: node scripts/run-v2-conformance.mjs --dir evidence/v20/conformance

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const outDir = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : join(root, "evidence", "v20", "conformance");
const POLICY = "1.3.6.1.4.1.99999.1";
const NOW = new Date().toISOString();

const { envelopeHash } = await import("../dist/src/server/crypto/signing.js");
const { parseCmsSignedData, parseDer, parseTstInfoDer } = await import("../core/cms.js");

const clone = (v) => JSON.parse(JSON.stringify(v));
const sha256Hex = (d) => createHash("sha256").update(d).digest("hex");

function pemDer(pemText) {
  const m = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----/.exec(pemText);
  if (!m) throw new Error("no certificate in PEM text");
  return Buffer.from(m[1].replace(/\s+/g, ""), "base64");
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "aletheia-cms-conf-"));
  try {
    // Fresh synthetic test TSA (discarded after the run).
    writeFileSync(join(work, "ca.cnf"), `[req]\ndistinguished_name = dn\nx509_extensions = v3_ca\nprompt = no\n[dn]\nCN = Aletheia CMS Conformance Test CA (TEST ONLY)\nO = Aletheia ProofOS Test Fixtures\nC = US\n[v3_ca]\nbasicConstraints = critical,CA:TRUE,pathlen:0\nkeyUsage = critical,keyCertSign,cRLSign\nsubjectKeyIdentifier = hash\n`);
    writeFileSync(join(work, "tsa.cnf"), `[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = Aletheia CMS Conformance Test TSA (TEST ONLY)\nO = Aletheia ProofOS Test Fixtures\nC = US\n[tsa_ext]\nbasicConstraints = critical,CA:FALSE\nkeyUsage = critical,digitalSignature,nonRepudiation\nextendedKeyUsage = critical,timeStamping\nsubjectKeyIdentifier = hash\nauthorityKeyIdentifier = keyid:always\n`);
    const run = (args) => execFileSync("openssl", args, { cwd: work, stdio: "pipe" });
    run(["req", "-x509", "-newkey", "rsa:2048", "-keyout", "ca-key.pem", "-out", "ca-cert.pem", "-days", "3650", "-nodes", "-config", "ca.cnf"]);
    run(["req", "-newkey", "rsa:2048", "-keyout", "tsa-key.pem", "-out", "tsa.csr", "-nodes", "-config", "tsa.cnf"]);
    run(["x509", "-req", "-in", "tsa.csr", "-CA", "ca-cert.pem", "-CAkey", "ca-key.pem", "-CAcreateserial", "-days", "3650", "-extensions", "tsa_ext", "-extfile", "tsa.cnf", "-out", "tsa-cert.pem"]);
    const rootFp = sha256Hex(pemDer(readFileSync(join(work, "ca-cert.pem"), "utf8")));

    // Mint a CMS token over `hash` with the fresh test TSA; return the token DER.
    const mint = (hash, tag) => {
      const reqPath = join(work, `${tag}-req.tsq`);
      const respPath = join(work, `${tag}-resp.tsr`);
      run(["ts", "-query", "-digest", hash, "-sha256", "-cert", "-out", reqPath]);
      run(["ts", "-reply", "-queryfile", reqPath, "-out", respPath, "-signer", "tsa-cert.pem", "-inkey", "tsa-key.pem", "-chain", "ca-cert.pem", "-tspolicy", POLICY]);
      const resp = readFileSync(respPath);
      const respRoot = parseDer(new Uint8Array(resp), 0).node;
      return Buffer.from(respRoot.children[1].raw);
    };

    const buildBase = (templateFile, tag) => {
      const pkg = JSON.parse(readFileSync(join(root, "evidence", "v19", "conformance", templateFile), "utf8"));
      const manifestHash = envelopeHash(pkg.manifest);
      const tokenDer = mint(manifestHash, tag);
      const cms = parseCmsSignedData(new Uint8Array(tokenDer));
      const tst = parseTstInfoDer(new Uint8Array(cms.eContent));
      pkg.timestamp = {
        format: "aletheia.rfc3161-timestamp/v1",
        tstInfo: tst,
        tokenFormat: "aletheia-cms-token/v1",
        cmsVerification: "verified-native",
        tsaCertFingerprint: rootFp,
        tokenDerB64u: tokenDer.toString("base64url"),
      };
      pkg.timestampUnavailableReason = null;
      return pkg;
    };

    const index = [];
    let n = 0;
    const writeVector = (pkg, expected, kind, description) => {
      n += 1;
      const id = `cms-${String(n).padStart(3, "0")}`;
      writeFileSync(join(outDir, `${id}.json`), `${JSON.stringify(pkg, null, 2)}\n`);
      index.push({ id, file: `${id}.json`, expected, kind, description });
    };

    const base1 = buildBase("v2-001.json", "base1");
    const base2 = buildBase("v2-002.json", "base2");
    // A token minted over an unrelated hash (not any package's manifest):
    // placing it in a package must fail the imprint check. (Note: v2-001
    // and v2-002 share the same manifest envelope hash — their manifests
    // differ only in the transparency log — so base2's token is genuinely
    // valid for base1 and cannot serve as the "another package" negative.)
    const unrelatedHash = sha256Hex("cms-conformance-unrelated-hash");
    const unrelatedTokenDer = mint(unrelatedHash, "unrelated");
    const unrelatedCms = parseCmsSignedData(new Uint8Array(unrelatedTokenDer));
    const unrelatedTst = parseTstInfoDer(new Uint8Array(unrelatedCms.eContent));
    const unrelatedRecord = {
      format: "aletheia.rfc3161-timestamp/v1",
      tstInfo: unrelatedTst,
      tokenFormat: "aletheia-cms-token/v1",
      cmsVerification: "verified-native",
      tsaCertFingerprint: rootFp,
      tokenDerB64u: unrelatedTokenDer.toString("base64url"),
    };
    writeVector(base1, "valid", "positive", "valid, real CMS timestamp (RSA test TSA, unpinned)");
    writeVector(base2, "valid", "positive", "valid, real CMS timestamp over a second package (unpinned)");
    const relabelled = clone(base1);
    relabelled.timestamp.cmsVerification = "verified-externally";
    writeVector(relabelled, "valid", "positive", "valid, cmsVerification label changed (label is informational only)");

    const tokenDer1 = Buffer.from(base1.timestamp.tokenDerB64u, "base64url");
    const mutations = [
      ["CMS token byte flipped", (p) => { const b = Buffer.from(p.timestamp.tokenDerB64u, "base64url"); b[b.length - 10] ^= 0xff; p.timestamp.tokenDerB64u = b.toString("base64url"); }],
      ["CMS token genTime changed", (p) => { p.timestamp.tstInfo.genTime = "2026-11-22T00:00:00.000Z"; }],
      ["CMS token nonce changed", (p) => { p.timestamp.tstInfo.nonce = "1"; }],
      ["CMS token serial changed", (p) => { p.timestamp.tstInfo.serialNumber = "999999"; }],
      ["CMS token policy changed", (p) => { p.timestamp.tstInfo.policy = "1.2.3.4"; }],
      ["CMS token imprint changed", (p) => { p.timestamp.tstInfo.messageImprint.hashedMessage = "00".repeat(32); }],
      ["CMS token fingerprint changed", (p) => { p.timestamp.tsaCertFingerprint = "00".repeat(32); }],
      ["CMS token DER removed", (p) => { delete p.timestamp.tokenDerB64u; }],
      ["CMS token for another package", (p) => { p.timestamp = clone(unrelatedRecord); }],
      ["CMS token relabelled as JSON token", (p) => { p.timestamp.tokenFormat = "aletheia-json-token/v1"; }],
    ];
    for (const [description, mutate] of mutations) {
      const pkg = clone(base1);
      mutate(pkg);
      writeVector(pkg, "invalid", "negative", description);
    }

    copyFileSync(join(root, "evidence", "v19", "conformance", "trusted-keys.json"), join(outDir, "trusted-keys.json"));
    writeFileSync(join(outDir, "index.json"), `${JSON.stringify({ generatedAt: NOW, trustedKeys: "trusted-keys.json", tsaRootFingerprint: rootFp, tsaNote: "TEST ONLY root CA generated fresh for this corpus; verify pinned positives with --tsa-root-fingerprint <tsaRootFingerprint>", vectors: index }, null, 2)}\n`);
    console.log(`wrote ${index.length} vectors (${index.filter((v) => v.expected === "valid").length} valid, ${index.filter((v) => v.expected === "invalid").length} invalid) to ${outDir}`);
    console.log(`test TSA root fingerprint: ${rootFp}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await main();
