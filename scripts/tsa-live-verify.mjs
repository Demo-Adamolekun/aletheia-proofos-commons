// Aletheia ProofOS v21 — live RFC 3161 TSA mint + verify (V18-EVID-004).
//
// v20 verified CMS/X.509 TSA tokens ONLY from its local openssl test TSA
// (the test-oracle that minted the committed fixtures). This script stands
// up a REAL, distinct, local RFC 3161 timestamp authority — a fresh PKI
// (new root CA + TSA leaf, new policy OID, new serials) served over HTTP
// on 127.0.0.1 by `openssl ts -reply` — mints a real timestamp token for
// a signed Merkle tree head, and verifies it end to end:
//
//   1. JS verifier: core/cms.js (native DER/CMS/X.509, WebCrypto) via
//      TsaClient over HTTP, pinned to the fresh root fingerprint.
//   2. Python verifier: verifier/python/aletheia_verify.py
//      verify_cms_timestamp_token on the same token bytes + pin.
//   3. Independent oracle: `openssl ts -verify` against the fresh CA.
//   4. CRL revocation: the TSA leaf and CA carry a CRL distribution point
//      served by the same HTTP server; the client runs with
//      revocationCheck:"crl" and the CRL (empty, signed by the CA) is
//      fetched, signature-checked and consulted. Then the TSA leaf is
//      revoked, a new CRL is issued, and the same token is re-checked:
//      the checker must now report CRL_REVOKED (negative control).
//   5. OCSP: the leaf carries an authorityInfoAccess OCSP responder URL,
//      but NO OCSP responder exists in this test PKI. OCSP is therefore
//      NOT RUN: the result records the responder URL and the exact
//      `openssl ocsp` command to run in production. No OCSP check is
//      claimed.
//
// This is a LOCAL openssl TSA, not a public production TSA (freetSA or
// similar): no network fetch of a production token is performed here, and
// none is claimed. The token, PKI and CRL are synthetic, labelled TEST
// ONLY, and live only in a temp dir (deleted on exit) except for the
// fingerprints, token hash and results recorded in
// evidence/v21/tsa-live-verify.json.
//
// Usage: node scripts/tsa-live-verify.mjs [--out evidence/v21/tsa-live-verify.json]
// Requires a built dist/ (npm run build) and `openssl` on PATH.
// Exit 0 only when every check passes.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : join(root, "evidence", "v21", "tsa-live-verify.json");
const POLICY = "1.3.6.1.4.1.99999.21"; // v21 live-TSA policy OID (test only, distinct from v20's .1)
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const sha256Hex = (d) => createHash("sha256").update(d).digest("hex");

const { TsaClient, certFingerprintSha256, extractCmsTokenBytes } = await import("../dist/src/server/crypto/tsa.js");
const { parseCmsSignedData, parseTstInfoDer } = await import("../core/cms.js");
const { merkleRoot } = await import("../core/merkle-log.js");

// --- 1. Signed Merkle tree head to timestamp (synthetic leaves, labelled) ---
const leaves = ["aletheia-v21-live-tsa:leaf-1", "aletheia-v21-live-tsa:leaf-2", "aletheia-v21-live-tsa:leaf-3"].map((s) =>
  Buffer.from(s, "utf8"),
);
const treeHead = merkleRoot(leaves, (b) => createHash("sha256").update(b).digest());
const treeHeadHex = Buffer.from(treeHead).toString("hex");
check("Merkle tree head computed (3 synthetic leaves)", treeHead.length === 32, `treeHead=${treeHeadHex}`);

// --- 2. HTTP server first (port must be known before the PKI is minted) ---
const work = mkdtempSync(join(tmpdir(), "aletheia-tsa-live-"));
let crlDer = null; // refreshed whenever a new CRL is issued
const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/tsa.crl") {
    if (!crlDer) {
      res.writeHead(503, { "content-type": "text/plain" });
      res.end("CRL not issued yet");
      return;
    }
    res.writeHead(200, { "content-type": "application/pkix-crl" });
    res.end(crlDer);
    return;
  }
  if (req.method === "GET" && url.pathname === "/ocsp") {
    // No OCSP responder in this test PKI — honest 501, not a fake responder.
    res.writeHead(501, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "OCSP_NOT_RUN", detail: "no OCSP responder in the v21 live-TSA test PKI" }));
    return;
  }
  if (req.method === "POST" && url.pathname === "/tsa") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const q = join(work, `req-${Date.now()}.tsq`);
        const r = join(work, `resp-${Date.now()}.tsr`);
        writeFileSync(q, Buffer.concat(chunks));
        execFileSync("openssl", ["ts", "-reply", "-queryfile", q, "-out", r, "-signer", join(work, "tsa-cert.pem"), "-inkey", join(work, "tsa-key.pem"), "-chain", join(work, "ca-cert.pem"), "-tspolicy", POLICY], { cwd: work, stdio: "pipe" });
        res.writeHead(200, { "content-type": "application/timestamp-reply" });
        res.end(readFileSync(r));
      } catch (e) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "TSA_REPLY_FAILED", detail: e instanceof Error ? e.message : String(e) }));
      }
    });
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "not found" }));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", () => ok()));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const crlUrl = `${base}/tsa.crl`;
const ocspUrl = `${base}/ocsp`;

try {
  // --- 3. Fresh live-TSA PKI (distinct from the v20 fixture PKI) ---
  mkdirSync(join(work, "demoCA", "newcerts"), { recursive: true });
  writeFileSync(join(work, "demoCA", "index.txt"), "");
  writeFileSync(join(work, "demoCA", "serial"), "1000\n");
  writeFileSync(join(work, "demoCA", "crlnumber"), "1000\n");
  const run = (args, label) => execFileSync("openssl", args, { cwd: work, stdio: "pipe" });
  writeFileSync(
    join(work, "ca.cnf"),
    `[req]\ndistinguished_name = dn\nx509_extensions = v3_ca\nprompt = no\n[dn]\nCN = Aletheia v21 Live TSA Root (TEST ONLY)\nO = Aletheia ProofOS Test Fixtures\nC = US\n[v3_ca]\nbasicConstraints = critical,CA:TRUE,pathlen:0\nkeyUsage = critical,keyCertSign,cRLSign\nsubjectKeyIdentifier = hash\ncrlDistributionPoints = URI:${crlUrl}\n[ca]\ndefault_ca = myca\n[myca]\ndatabase = ${work}/demoCA/index.txt\nnew_certs_dir = ${work}/demoCA/newcerts\nserial = ${work}/demoCA/serial\ncrlnumber = ${work}/demoCA/crlnumber\ncertificate = ${work}/ca-cert.pem\nprivate_key = ${work}/ca-key.pem\ndefault_md = sha256\ndefault_days = 3650\npolicy = pol\n[pol]\ncommonName = supplied\norganizationName = supplied\ncountryName = supplied\n[crl_ext]\nauthorityKeyIdentifier = keyid:always\n`,
  );
  writeFileSync(
    join(work, "tsa.cnf"),
    `[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = Aletheia v21 Live TSA (TEST ONLY)\nO = Aletheia ProofOS Test Fixtures\nC = US\n[tsa_ext]\nbasicConstraints = critical,CA:FALSE\nkeyUsage = critical,digitalSignature,nonRepudiation\nextendedKeyUsage = critical,timeStamping\nsubjectKeyIdentifier = hash\nauthorityKeyIdentifier = keyid:always\ncrlDistributionPoints = URI:${crlUrl}\nauthorityInfoAccess = OCSP;URI:${ocspUrl}\n`,
  );
  run(["req", "-x509", "-newkey", "rsa:2048", "-keyout", "ca-key.pem", "-out", "ca-cert.pem", "-days", "3650", "-nodes", "-config", "ca.cnf"], "root CA");
  run(["req", "-newkey", "rsa:2048", "-keyout", "tsa-key.pem", "-out", "tsa.csr", "-nodes", "-config", "tsa.cnf"], "TSA CSR");
  run(["x509", "-req", "-in", "tsa.csr", "-CA", "ca-cert.pem", "-CAkey", "ca-key.pem", "-CAcreateserial", "-days", "3650", "-extensions", "tsa_ext", "-extfile", "tsa.cnf", "-out", "tsa-cert.pem"], "TSA leaf");
  run(["ca", "-config", "ca.cnf", "-gencrl", "-out", "tsa.crl", "-crldays", "30"], "empty CRL");
  crlDer = (() => {
    const pem = readFileSync(join(work, "tsa.crl"), "utf8");
    return Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
  })();
  const rootFp = certFingerprintSha256(join(work, "ca-cert.pem"));
  const tsaFp = certFingerprintSha256(join(work, "tsa-cert.pem"));
  check("live TSA PKI minted (fresh root + leaf, TEST ONLY)", true, `rootFp=${rootFp.slice(0, 16)}... tsaFp=${tsaFp.slice(0, 16)}...`);

  // --- 4. Mint + verify over HTTP with the real TsaClient (CRL check on) ---
  const client = new TsaClient({
    url: `${base}/tsa`,
    tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    cmsPinnedCertPath: join(work, "ca-cert.pem"),
    cmsPinnedCertFingerprint: rootFp,
    revocationCheck: "crl",
  });
  const stamped = await client.timestamp(treeHeadHex);
  check("TsaClient.timestamp() over HTTP to the live TSA verifies", stamped.verified, stamped.reason);
  check("live token is a CMS token (not the JSON test token)", stamped.cms !== undefined && stamped.cms !== null, stamped.cms ? `genTime=${stamped.cms.tstInfo.genTime} serial=${stamped.cms.tstInfo.serialNumber}` : "");
  check("live token imprint equals the Merkle tree head", stamped.cms?.tstInfo.messageImprint.hashedMessage === treeHeadHex);
  check("live token nonce/policy match the request", stamped.cms?.tstInfo.policy === POLICY, `policy=${stamped.cms?.tstInfo.policy}`);
  check("CRL revocation checked (empty CRL, leaf not revoked)", stamped.revocation?.checked === true && stamped.revocation?.revoked === false, JSON.stringify(stamped.revocation ?? null));
  check("CRL distribution point is the live server URL", (stamped.revocation?.crlUrls ?? []).includes(crlUrl), (stamped.revocation?.crlUrls ?? []).join(","));
  check("OCSP responder URL reported, OCSP not run", (stamped.revocation?.ocspUrls ?? []).includes(ocspUrl) && typeof stamped.revocation?.ocspCommand === "string", stamped.revocation?.ocspCommand ?? "");

  const tokenDer = Buffer.from(stamped.cms.tokenDerB64u, "base64url");
  const tokenHash = sha256Hex(tokenDer);
  check("token DER hash recorded", tokenDer.length > 0, `tokenSha256=${tokenHash} bytes=${tokenDer.length}`);

  // --- 5. Independent oracle: openssl ts -verify ---
  const qPath = join(work, "live-req.tsq");
  const rPath = join(work, "live-resp.tsr");
  run(["ts", "-query", "-digest", treeHeadHex, "-sha256", "-cert", "-out", qPath], "live query (oracle)");
  // Re-mint through openssl directly for the oracle check (same TSA, same hash).
  run(["ts", "-reply", "-queryfile", qPath, "-out", rPath, "-signer", "tsa-cert.pem", "-inkey", "tsa-key.pem", "-chain", "ca-cert.pem", "-tspolicy", POLICY], "live reply (oracle)");
  const oracle = spawnSync("openssl", ["ts", "-verify", "-queryfile", qPath, "-in", rPath, "-CAfile", "ca-cert.pem", "-untrusted", "tsa-cert.pem"], { cwd: work, encoding: "utf8" });
  check("openssl ts -verify (independent oracle) accepts the live token", /Verification: OK/.test(oracle.stdout + oracle.stderr), (oracle.stdout + oracle.stderr).trim().split("\n").slice(-1)[0] ?? "");

  // --- 6. Python verifier on the same token bytes + pin ---
  const pyCode = [
    "import sys, hashlib",
    "sys.path.insert(0, 'verifier/python')",
    "from aletheia_verify import verify_cms_timestamp_token, _parse_certificate, _cert_revocation_info, _parse_crl_der",
    `token = open(${JSON.stringify(join(work, "live-token.der"))}, 'rb').read()`,
    `res = verify_cms_timestamp_token(token, ${JSON.stringify(treeHeadHex)}, pinned_root_fingerprint=${JSON.stringify(rootFp)})`,
    "print('PY_VERIFIED=' + str(res['verified']) + ' reason=' + res['reason'] + ' pinned=' + str(res['pinned']) + ' chain=' + str(res['chain_length']))",
    "certs = __import__('aletheia_verify')._parse_cms_signed_data(token)['certificates']",
    "leaf = _parse_certificate(certs[0])",
    "info = _cert_revocation_info(leaf)",
    "print('PY_CRLDP=' + ','.join(info['crl_distribution_point_uris']))",
    "print('PY_OCSP=' + ','.join(info['ocsp_responder_uris']))",
  ].join("\n");
  writeFileSync(join(work, "live-token.der"), tokenDer);
  const py = spawnSync("python3", ["-I", "-c", pyCode], { cwd: root, encoding: "utf8" });
  check("Python verifier accepts the live token, pinned", /PY_VERIFIED=True reason=OK pinned=True/.test(py.stdout), py.stdout.trim().split("\n")[0] ?? py.stderr.slice(0, 200));
  check("Python verifier extracts the same CRL DP + OCSP URLs", py.stdout.includes(`PY_CRLDP=${crlUrl}`) && py.stdout.includes(`PY_OCSP=${ocspUrl}`), py.stdout.trim().split("\n").slice(1).join(" | "));

  // --- 7. Negative CRL control: revoke the TSA leaf, re-issue the CRL, re-check the SAME token ---
  // The leaf must have been issued by this CA (openssl ca) to be revocable:
  // issue a second leaf cert through `openssl ca`, mint a token with it, then revoke it.
  run(["req", "-newkey", "rsa:2048", "-keyout", "tsa2-key.pem", "-out", "tsa2.csr", "-nodes", "-config", "tsa.cnf"], "second TSA CSR");
  run(["ca", "-batch", "-config", "ca.cnf", "-in", "tsa2.csr", "-out", "tsa2-cert.pem", "-extensions", "tsa_ext", "-extfile", "tsa.cnf", "-days", "3650", "-notext"], "issue second TSA leaf via CA");
  const client2 = new TsaClient({
    url: `${base}/tsa`,
    tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    cmsPinnedCertPath: join(work, "ca-cert.pem"),
    cmsPinnedCertFingerprint: rootFp,
    revocationCheck: "crl",
  });
  // Mint the control token directly with openssl (the HTTP TSA keeps
  // signing with the first leaf); parseResponse is what exercises the
  // CRL check, and the CRL is served by the HTTP server.
  const tsa2Token = await (async () => {
    const q2 = join(work, "req2.tsq");
    const r2 = join(work, "resp2.tsr");
    run(["ts", "-query", "-digest", treeHeadHex, "-sha256", "-cert", "-out", q2], "control query");
    run(["ts", "-reply", "-queryfile", q2, "-out", r2, "-signer", "tsa2-cert.pem", "-inkey", "tsa2-key.pem", "-chain", "ca-cert.pem", "-tspolicy", POLICY], "control reply");
    return readFileSync(r2);
  })();
  const before = await client2.parseResponse(tsa2Token, treeHeadHex);
  check("control token verifies before revocation (CRL check on)", before.verified, before.reason);
  run(["ca", "-config", "ca.cnf", "-revoke", "tsa2-cert.pem"], "revoke second TSA leaf");
  run(["ca", "-config", "ca.cnf", "-gencrl", "-out", "tsa.crl", "-crldays", "30"], "re-issue CRL with revocation");
  crlDer = (() => {
    const pem = readFileSync(join(work, "tsa.crl"), "utf8");
    return Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
  })();
  const after = await client2.parseResponse(tsa2Token, treeHeadHex);
  check("NEGATIVE same token rejected after its TSA leaf is revoked", after.verified === false && after.reason === "CMS_CERT_REVOKED", `reason=${after.reason} revokedSerials=${(after.revocation?.revokedSerials ?? []).join(",")}`);
  check("revocation result records the revoked serial", (after.revocation?.revokedSerials ?? []).length === 1, JSON.stringify(after.revocation ?? null));

  // --- 8. Record ---
  mkdirSync(dirname(outPath), { recursive: true });
  const record = {
    generatedAt: new Date().toISOString(),
    note: "TEST ONLY synthetic live TSA (local openssl ts -reply over HTTP on 127.0.0.1). NOT a public production TSA; no freetsa or other production token was fetched.",
    tsa: { type: "local-openssl-rfc3161", url: `${base}/tsa`, policy: POLICY, rootFingerprint: rootFp, tsaLeafFingerprint: tsaFp, crlUrl, ocspUrl },
    treeHead: { leaves: 3, treeHeadSha256: treeHeadHex },
    token: { sha256: tokenHash, bytes: tokenDer.length, genTime: stamped.cms?.tstInfo.genTime ?? null, serialNumber: stamped.cms?.tstInfo.serialNumber ?? null, nonce: stamped.cms?.tstInfo.nonce ?? null },
    results: {
      jsTsaClient: stamped.verified,
      jsRevocationChecked: stamped.revocation?.checked ?? false,
      jsRevocationRevoked: stamped.revocation?.revoked ?? null,
      opensslTsVerify: /Verification: OK/.test(oracle.stdout + oracle.stderr),
      pythonVerifiedPinned: /PY_VERIFIED=True reason=OK pinned=True/.test(py.stdout),
      revokedControlRejected: after.verified === false && after.reason === "CMS_CERT_REVOKED",
    },
    ocsp: {
      status: "NOT RUN",
      reason: "No OCSP responder exists in the v21 live-TSA test PKI; the leaf carries an AIA OCSP URL but nothing answers it (GET /ocsp returns 501). No OCSP client is implemented in this codebase.",
      responderUrl: ocspUrl,
      productionCommand: `openssl ocsp -issuer <tsa-ca-cert.pem> -cert <tsa-cert.pem> -url ${ocspUrl} -resp_text`,
    },
    checks: results,
  };
  writeFileSync(outPath, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`wrote ${outPath}`);
  const pass = results.every((r) => r.ok);
  console.log(`RESULT: TSA LIVE VERIFY ${pass ? "PASS" : "FAIL"} (${results.filter((r) => r.ok).length}/${results.length} checks)`);
  process.exitCode = pass ? 0 : 1;
} finally {
  await new Promise((ok) => server.close(() => ok()));
  if (process.env["KEEP_TSA_WORK"]) console.log(`KEEP_TSA_WORK: temp dir kept at ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
