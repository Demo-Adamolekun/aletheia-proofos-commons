// Aletheia ProofOS v21 — CRL revocation checking for CMS timestamp tokens (V18-EVID-004).
//
// The TSA PKI here is built fresh in a temp dir with `openssl` (test
// oracle only, same justification as tests/fixtures/tsa/): a root CA and
// a TSA leaf that carry a CRL distribution point + an OCSP responder URL.
// A token is minted with `openssl ts -reply`; the CRL is served over
// HTTP by a local server in this test. Proven here:
//
//   * certRevocationInfo extracts the CRL DP + OCSP URLs from the leaf
//     (JS and Python agree);
//   * parseCrlDer lists revoked serials (JS and Python agree);
//   * checkChainRevocation fetches the CRL, verifies its signature
//     against the CA, and reports the leaf not revoked — then, after the
//     leaf is revoked with `openssl ca -revoke` and a fresh CRL is
//     issued, the SAME token is reported revoked, and TsaClient with
//     revocationCheck:"crl" rejects it with CMS_CERT_REVOKED;
//   * a token whose chain carries no CRL distribution point (the v20
//     valid.tsr fixture) reports checked:false / NO_CRL_DP instead of a
//     false "not revoked", and still verifies with revocation off;
//   * OCSP is NOT checked: the responder URL is reported with the exact
//     openssl ocsp command, and no OCSP request is made.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { certRevocationInfo, parseCertificate, parseCrlDer } from "../../core/cms.js";
import { TsaClient, certFingerprintSha256, checkChainRevocation, extractCmsTokenBytes } from "../../src/server/crypto/tsa.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/). Avoids importing app.js, which pulls the whole server graph. */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();
const FX = join(ROOT, "tests", "fixtures", "tsa");
const POLICY = "1.3.6.1.4.1.99999.21";

function pemDer(pemText: string): Buffer {
  const m = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----/.exec(pemText);
  if (!m) throw new Error("no certificate in PEM text");
  return Buffer.from(m[1]!.replace(/\s+/g, ""), "base64");
}

function crlPemToDer(pemText: string): Buffer {
  const m = /-----BEGIN X509 CRL-----([A-Za-z0-9+/=\s]+?)-----END X509 CRL-----/.exec(pemText);
  if (!m) throw new Error("no CRL in PEM text");
  return Buffer.from(m[1]!.replace(/\s+/g, ""), "base64");
}

test("CRL revocation: leaf not revoked, then revoked — JS and Python agree", async () => {
  const work = mkdtempSync(join(tmpdir(), "aletheia-tsa-crl-"));
  let crlDer: Buffer | null = null;
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/tsa.crl" && crlDer) {
      res.writeHead(200, { "content-type": "application/pkix-crl" });
      res.end(crlDer);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const port = (server.address() as { port: number }).port;
  const crlUrl = `http://127.0.0.1:${port}/tsa.crl`;
  const ocspUrl = `http://127.0.0.1:${port}/ocsp`;
  try {
    mkdirSync(join(work, "demoCA", "newcerts"), { recursive: true });
    writeFileSync(join(work, "demoCA", "index.txt"), "");
    writeFileSync(join(work, "demoCA", "serial"), "1000\n");
    writeFileSync(join(work, "demoCA", "crlnumber"), "1000\n");
    const run = (args: string[]) => execFileSync("openssl", args, { cwd: work, stdio: "pipe" });
    writeFileSync(
      join(work, "ca.cnf"),
      `[req]\ndistinguished_name = dn\nx509_extensions = v3_ca\nprompt = no\n[dn]\nCN = Aletheia CRL Test Root (TEST ONLY)\nO = Aletheia ProofOS Test Fixtures\nC = US\n[v3_ca]\nbasicConstraints = critical,CA:TRUE,pathlen:0\nkeyUsage = critical,keyCertSign,cRLSign\nsubjectKeyIdentifier = hash\ncrlDistributionPoints = URI:${crlUrl}\n[ca]\ndefault_ca = myca\n[myca]\ndatabase = ${work}/demoCA/index.txt\nnew_certs_dir = ${work}/demoCA/newcerts\nserial = ${work}/demoCA/serial\ncrlnumber = ${work}/demoCA/crlnumber\ncertificate = ${work}/ca-cert.pem\nprivate_key = ${work}/ca-key.pem\ndefault_md = sha256\ndefault_days = 3650\npolicy = pol\n[pol]\ncommonName = supplied\norganizationName = supplied\ncountryName = supplied\n[crl_ext]\nauthorityKeyIdentifier = keyid:always\n`,
    );
    writeFileSync(
      join(work, "tsa.cnf"),
      `[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = Aletheia CRL Test TSA (TEST ONLY)\nO = Aletheia ProofOS Test Fixtures\nC = US\n[tsa_ext]\nbasicConstraints = critical,CA:FALSE\nkeyUsage = critical,digitalSignature,nonRepudiation\nextendedKeyUsage = critical,timeStamping\nsubjectKeyIdentifier = hash\nauthorityKeyIdentifier = keyid:always\ncrlDistributionPoints = URI:${crlUrl}\nauthorityInfoAccess = OCSP;URI:${ocspUrl}\n`,
    );
    run(["req", "-x509", "-newkey", "rsa:2048", "-keyout", "ca-key.pem", "-out", "ca-cert.pem", "-days", "3650", "-nodes", "-config", "ca.cnf"]);
    run(["req", "-newkey", "rsa:2048", "-keyout", "tsa-key.pem", "-out", "tsa.csr", "-nodes", "-config", "tsa.cnf"]);
    run(["ca", "-batch", "-config", "ca.cnf", "-in", "tsa.csr", "-out", "tsa-cert.pem", "-extensions", "tsa_ext", "-extfile", "tsa.cnf", "-days", "3650", "-notext"]);
    run(["ca", "-config", "ca.cnf", "-gencrl", "-out", "tsa.crl", "-crldays", "30"]);
    crlDer = crlPemToDer(readFileSync(join(work, "tsa.crl"), "utf8"));

    const rootFp = certFingerprintSha256(join(work, "ca-cert.pem"));
    const leafCert = parseCertificate(new Uint8Array(pemDer(readFileSync(join(work, "tsa-cert.pem"), "utf8"))));
    const info = certRevocationInfo(leafCert);
    assert.deepEqual(info.crlDistributionPointUris, [crlUrl]);
    assert.deepEqual(info.ocspResponderUris, [ocspUrl]);

    const emptyCrl = parseCrlDer(new Uint8Array(crlDer));
    assert.deepEqual(emptyCrl.revokedSerials, []);
    assert.equal(emptyCrl.crlNumber, "4096");

    const hash = createHash("sha256").update("aletheia-v21-crl-test").digest("hex");
    run(["ts", "-query", "-digest", hash, "-sha256", "-cert", "-out", "req.tsq"]);
    run(["ts", "-reply", "-queryfile", "req.tsq", "-out", "resp.tsr", "-signer", "tsa-cert.pem", "-inkey", "tsa-key.pem", "-chain", "ca-cert.pem", "-tspolicy", POLICY]);
    const respDer = readFileSync(join(work, "resp.tsr"));
    const tokenDer = extractCmsTokenBytes(respDer);

    const before = await checkChainRevocation(tokenDer);
    assert.equal(before.checked, true, JSON.stringify(before));
    assert.equal(before.revoked, false);
    assert.equal(before.reason, "CRL_OK");
    assert.equal(before.crlsFetched, 1);
    assert.deepEqual(before.crlUrls, [crlUrl]);
    assert.deepEqual(before.ocspUrls, [ocspUrl]);
    assert.match(before.ocspCommand ?? "", /openssl ocsp .* -url /);

    // Python mirror on the same CRL bytes + leaf cert (DER files on disk).
    writeFileSync(join(work, "leaf.der"), pemDer(readFileSync(join(work, "tsa-cert.pem"), "utf8")));
    writeFileSync(join(work, "crl.der"), crlDer);
    const pyCode = [
      "import sys",
      "sys.path.insert(0, 'verifier/python')",
      "from aletheia_verify import _parse_certificate, _cert_revocation_info, _parse_crl_der, check_crl_revocation",
      `leaf = _parse_certificate(open(${JSON.stringify(join(work, "leaf.der"))}, 'rb').read())`,
      "info = _cert_revocation_info(leaf)",
      "print('PY_INFO=' + repr(info))",
      `crl = _parse_crl_der(open(${JSON.stringify(join(work, "crl.der"))}, 'rb').read())`,
      "print('PY_CRL_SERIALS=' + repr(crl['revoked_serials']))",
      `chk = check_crl_revocation(open(${JSON.stringify(join(work, "leaf.der"))}, 'rb').read(), open(${JSON.stringify(join(work, "crl.der"))}, 'rb').read())`,
      "print('PY_CHECK=' + repr(chk))",
    ].join("\n");
    const pyBefore = spawnSync("python3", ["-I", "-c", pyCode], { cwd: ROOT, encoding: "utf8" });
    assert.equal(pyBefore.status, 0, pyBefore.stderr);
    assert.ok(pyBefore.stdout.includes(`'crl_distribution_point_uris': ['${crlUrl}']`), pyBefore.stdout);
    assert.ok(pyBefore.stdout.includes(`'ocsp_responder_uris': ['${ocspUrl}']`), pyBefore.stdout);
    assert.ok(pyBefore.stdout.includes("PY_CRL_SERIALS=[]"), pyBefore.stdout);

    // TsaClient with revocationCheck:"crl" verifies the token now.
    const client = new TsaClient({
      url: `http://127.0.0.1:${port}/tsa`,
      tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      cmsPinnedCertPath: join(work, "ca-cert.pem"),
      cmsPinnedCertFingerprint: rootFp,
      revocationCheck: "crl",
    });
    const okRes = await client.parseResponse(respDer, hash);
    assert.equal(okRes.verified, true, okRes.reason);
    assert.equal(okRes.revocation?.checked, true);
    assert.equal(okRes.revocation?.revoked, false);

    // Revoke the leaf, re-issue the CRL, re-check the SAME token.
    run(["ca", "-config", "ca.cnf", "-revoke", "tsa-cert.pem"]);
    run(["ca", "-config", "ca.cnf", "-gencrl", "-out", "tsa.crl", "-crldays", "30"]);
    crlDer = crlPemToDer(readFileSync(join(work, "tsa.crl"), "utf8"));
    writeFileSync(join(work, "crl.der"), crlDer);
    const revokedCrl = parseCrlDer(new Uint8Array(crlDer));
    assert.deepEqual(revokedCrl.revokedSerials, [leafCert.serial]);
    const after = await checkChainRevocation(tokenDer);
    assert.equal(after.checked, true);
    assert.equal(after.revoked, true);
    assert.equal(after.reason, "CRL_REVOKED");
    assert.deepEqual(after.revokedSerials, [leafCert.serial]);
    const badRes = await client.parseResponse(respDer, hash);
    assert.equal(badRes.verified, false);
    assert.equal(badRes.reason, "CMS_CERT_REVOKED");
    assert.deepEqual(badRes.revocation?.revokedSerials, [leafCert.serial]);

    // Python mirror agrees the leaf is revoked after the CRL is re-issued.
    const pyAfter = spawnSync("python3", ["-I", "-c", pyCode], { cwd: ROOT, encoding: "utf8" });
    assert.equal(pyAfter.status, 0, pyAfter.stderr);
    assert.ok(pyAfter.stdout.includes(`PY_CRL_SERIALS=['${leafCert.serial}']`), pyAfter.stdout);
    assert.ok(pyAfter.stdout.includes("'checked': True, 'revoked': True"), pyAfter.stdout);
  } finally {
    await new Promise<void>((ok) => server.close(() => ok()));
    rmSync(work, { recursive: true, force: true });
  }
});

test("no CRL distribution point: revocation NOT checked (not a false negative)", async () => {
  const manifest = JSON.parse(readFileSync(join(FX, "manifest.json"), "utf8")) as { dataHash: string; fingerprints: { rootCa: string } };
  const tokenDer = extractCmsTokenBytes(readFileSync(join(FX, "valid.tsr")));
  const res = await checkChainRevocation(tokenDer);
  assert.equal(res.checked, false);
  assert.equal(res.reason, "NO_CRL_DP");
  assert.deepEqual(res.crlUrls, []);
  assert.deepEqual(res.ocspUrls, []);
  // The token itself still verifies with revocation off (v20 behaviour preserved).
  const client = new TsaClient({
    url: "http://127.0.0.1:1/tsa",
    tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    cmsPinnedCertPath: join(FX, "ca-cert.pem"),
    cmsPinnedCertFingerprint: manifest.fingerprints.rootCa,
  });
  const ok = await client.parseResponse(readFileSync(join(FX, "valid.tsr")), manifest.dataHash);
  assert.equal(ok.verified, true, ok.reason);
  // And with revocationCheck:"crl" it verifies too, but records NOT checked.
  const checking = new TsaClient({
    url: "http://127.0.0.1:1/tsa",
    tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    cmsPinnedCertPath: join(FX, "ca-cert.pem"),
    cmsPinnedCertFingerprint: manifest.fingerprints.rootCa,
    revocationCheck: "crl",
  });
  const checked = await checking.parseResponse(readFileSync(join(FX, "valid.tsr")), manifest.dataHash);
  assert.equal(checked.verified, true, checked.reason);
  assert.equal(checked.revocation?.checked, false);
  assert.equal(checked.revocation?.reason, "NO_CRL_DP");
});
