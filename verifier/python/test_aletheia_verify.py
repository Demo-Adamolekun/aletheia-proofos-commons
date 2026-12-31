"""Unit tests for the independent Python verifier.

Run: python3 -I verifier/python/test_aletheia_verify.py

The pure-Python Ed25519 implementation is checked against RFC 8032 test vectors and, when the
`cryptography` package is installed, against OpenSSL-backed Ed25519 on random keys and messages.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aletheia_verify as av  # noqa: E402

try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives import serialization
    HAVE_CRYPTOGRAPHY = True
except ImportError:  # pragma: no cover
    HAVE_CRYPTOGRAPHY = False
except BaseException as error:  # pragma: no cover
    # A `cryptography` build for a different Python version can fail with a pyo3 PanicException, which
    # derives from BaseException. Skip the cross-check in that case; never swallow Ctrl-C or exit.
    if isinstance(error, (KeyboardInterrupt, SystemExit)):
        raise
    HAVE_CRYPTOGRAPHY = False


class Ed25519Tests(unittest.TestCase):
    def test_rfc8032_vectors(self):
        self.assertTrue(av.self_test())

    @unittest.skipUnless(HAVE_CRYPTOGRAPHY, "cryptography package not available for this Python")
    def test_agrees_with_openssl_on_random_inputs(self):
        for i in range(40):
            sk = Ed25519PrivateKey.generate()
            raw_sk = sk.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
            raw_pk = sk.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
            msg = os.urandom(i * 7)
            sig = sk.sign(msg)
            self.assertEqual(av.ed25519_public_from_secret(raw_sk), raw_pk)
            self.assertEqual(av.ed25519_sign_for_tests(raw_sk, msg), sig, "Ed25519 is deterministic; both must produce identical signatures")
            self.assertTrue(av.ed25519_verify(raw_pk, msg, sig))
            tampered = bytearray(sig)
            tampered[i % 64] ^= 0x40
            self.assertFalse(av.ed25519_verify(raw_pk, msg, bytes(tampered)))
            self.assertFalse(av.ed25519_verify(raw_pk, msg + b"x", sig))

    def test_rejects_non_canonical_s(self):
        sk, pk, msg, sig = (bytes.fromhex(x) for x in av.RFC8032_VECTORS[0])
        s = int.from_bytes(sig[32:], "little") + av._q  # s + L is a classic malleability attempt
        forged = sig[:32] + s.to_bytes(32, "little")
        self.assertFalse(av.ed25519_verify(pk, msg, forged))


class CanonicalTests(unittest.TestCase):
    def test_key_order_is_utf16(self):
        # U+FFFF sorts after U+1F600 in UTF-16 code units (0xD83D < 0xFFFF), though not in code points.
        self.assertEqual(av.canonicalize({"￿": 1, "\U0001F600": 2}), '{"\U0001F600":2,"￿":1}')

    def test_rejects_floats_and_big_ints(self):
        with self.assertRaises(av.CanonicalizationError):
            av.canonicalize({"x": 1.5})
        with self.assertRaises(av.CanonicalizationError):
            av.canonicalize(2**53)

    def test_escaping(self):
        self.assertEqual(av.canonicalize('a"b\\c\u001f '), '"a\\"b\\\\c\\u001f "')


class ScanTests(unittest.TestCase):
    def test_categories_and_ordinals(self):
        text = "SSN 123-45-6789, call 555-201-3344 or (555) 201-3345, mail a@b.example, card 4111 1111 1111 1111, DOB: 01/02/1990"
        fps = [f["fingerprint"] for f in av.scan_for_evidence(text)]
        self.assertEqual(fps, ["ssn#1", "payment_card#1", "date_of_birth#1", "phone#1", "phone#2", "email#1"])

    def test_luhn_filters_random_digits(self):
        self.assertEqual(av.scan_for_evidence("ref 1234 5678 9012 3456"), [])

    def test_lookalike_characters_and_common_formats(self):
        for text, category in [("SSN 123456789", "ssn"), ("SSN 123\u201145\u20116789", "ssn"),
                               ("SSN \uff11\uff12\uff13-45-6789", "ssn"), ("card 4111.1111.1111.1111", "payment_card"),
                               ("born on 01/02/1990", "date_of_birth"), ("routing/acct no: 1234-5678-90", "bank_account")]:
            self.assertIn(category, [f["category"] for f in av.scan_for_evidence(text)], text)
        self.assertEqual(len(av.normalize_for_scan("a\u2013b\u00a0c")), 5)

    def test_linear_time_on_crafted_input(self):
        import time
        for text in ("account" + " " * 50000 + "x", "DOB" + " " * 50000 + "x", "a." * 25000):
            t = time.perf_counter()
            av.scan_for_evidence(text)
            self.assertLess(time.perf_counter() - t, 2.0, text[:12])


class CmsTsaTests(unittest.TestCase):
    """Native RFC 3161 CMS SignedData / X.509 verification (core/cms.js mirror).

    Uses the same real openssl-minted fixtures as tests/unit/tsa-cms.test.ts
    (tests/fixtures/tsa/). Every negative case asserts the exact reason code
    the JavaScript verifier returns, so the two implementations must agree.
    """

    FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tests", "fixtures", "tsa")

    # The .tsr binaries are NOT committed (the project's push path is
    # text-only); the committed source of truth is the base64 text next to
    # them (tests/fixtures/tsa/*.b64), which scripts/build.mjs decodes via
    # scripts/decode-tsa-fixtures.mjs on every build. Every `npm run test:*`
    # script except test:python chains a build first, so on a fresh tree
    # the binaries are absent when these tests run directly. _fixture_path
    # resolves them hermetically instead: a decoded binary that is present
    # and hash-correct is used as-is; otherwise the .b64 is decoded into a
    # per-class temp dir (never into the repo tree), with the SHA-256
    # verified either way — the same rule the build applies. The hashes
    # below mirror TSA_FIXTURE_SHA256 in scripts/decode-tsa-fixtures.mjs
    # (canonical there); keep the two in sync when a fixture is re-minted.
    TSR_SHA256 = {
        "expired.tsr": "6fa101f16eef9416ce329ce0372aeeea5e87d0f5e72cf070e120de112d302949",
        "noeku.tsr": "12ae2d207fd01ff0128c6eacecd7d591fa63d8dd2e0afcde21036cc0512cbf63",
        "tampered-content.tsr": "9643929edd2eb5581c2679e5baea678d1adb041b3b53f55a35616164dfbdca43",
        "tampered-signature.tsr": "8637e9a65bcebdf737151313836764a6bc98033f5fee28a2fcea071aa10a5a95",
        "untrusted.tsr": "63cc7e6972f3e9c5fa9c502953849ab49b55f77e2dfc4fde03e5694101fd1c94",
        "valid-ecdsa.tsr": "ff371d646e4c5410345812079778f31a058e4c444456e85af585542ce9ce6fb7",
        "valid.tsr": "fe32ec49ac6d7a760bd5f99b0afa06cf937868dd2588aaedd850f9f708a03eac",
    }

    @classmethod
    def setUpClass(cls):
        import json, shutil, tempfile
        cls._tmp = tempfile.mkdtemp(prefix="aletheia-py-tsa-")
        cls.addClassCleanup(shutil.rmtree, cls._tmp, ignore_errors=True)
        with open(os.path.join(cls.FIXTURES, "manifest.json")) as f:
            cls.manifest = json.load(f)
        cls.data_hash = cls.manifest["dataHash"]
        cls.pin = cls.manifest["fingerprints"]["rootCa"]
        cls.other_pin = cls.manifest["fingerprints"]["otherRootCa"]
        with open(os.path.join(cls.FIXTURES, "ca-cert.pem")) as f:
            pem = f.read()
        import base64, re
        b64 = re.search(r"-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----", pem).group(1)
        cls.ca_der = base64.b64decode(re.sub(r"\s+", "", b64))
        with open(os.path.join(cls.FIXTURES, "other-ca-cert.pem")) as f:
            pem = f.read()
        b64 = re.search(r"-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----", pem).group(1)
        cls.other_ca_der = base64.b64decode(re.sub(r"\s+", "", b64))

    def _fixture_path(self, name):
        import base64, hashlib, re
        expected = self.TSR_SHA256[name]
        bin_path = os.path.join(self.FIXTURES, name)
        if os.path.exists(bin_path):
            with open(bin_path, "rb") as f:
                if hashlib.sha256(f.read()).hexdigest() == expected:
                    return bin_path
            # Present but not the recorded bytes: the .b64 is authoritative
            # (the build regenerates in this case too) — fall through.
        b64_path = bin_path + ".b64"
        if not os.path.exists(b64_path):
            raise FileNotFoundError(
                "TSA fixture %s is missing and its base64 source %s is missing too. "
                "Run `npm run build` (or `node scripts/decode-tsa-fixtures.mjs`) to "
                "generate the binary TSA fixtures." % (bin_path, b64_path))
        with open(b64_path) as f:
            data = base64.b64decode(re.sub(r"\s+", "", f.read()), validate=True)
        actual = hashlib.sha256(data).hexdigest()
        if actual != expected:
            raise ValueError(
                "TSA fixture %s decoded from %s has SHA-256 %s, expected %s — the "
                ".b64 is corrupt or was edited without updating the recorded hash "
                "(see TSA_FIXTURE_SHA256 in scripts/decode-tsa-fixtures.mjs)."
                % (name, b64_path, actual, expected))
        out = os.path.join(self._tmp, name)
        with open(out, "wb") as f:
            f.write(data)
        return out

    def _token(self, resp_name):
        with open(self._fixture_path(resp_name), "rb") as f:
            resp = f.read()
        root = av._der_parse_root(resp)
        return root["children"][1]["raw"]

    def test_valid_rsa_token_pinned_and_unpinned(self):
        token = self._token("valid.tsr")
        res = av.verify_cms_timestamp_token(token, self.data_hash, pinned_root_fingerprint=self.pin,
                                            expected_nonce=int(self.manifest["nonces"]["valid"]),
                                            trusted_certs=[self.ca_der])
        self.assertTrue(res["verified"], res)
        self.assertEqual(res["reason"], "OK")
        self.assertTrue(res["pinned"])
        self.assertEqual(res["chain_length"], 2)
        self.assertEqual(res["root_fingerprint"], self.pin)
        self.assertEqual(res["signer_cert_fingerprint"], self.manifest["fingerprints"]["tsaLeaf"])
        self.assertEqual(res["tstInfo"]["messageImprint"]["hashedMessage"], self.data_hash)
        unpinned = av.verify_cms_timestamp_token(token, self.data_hash)
        self.assertTrue(unpinned["verified"], unpinned)
        self.assertFalse(unpinned["pinned"])
        self.assertEqual(unpinned["root_fingerprint"], self.pin)

    def test_valid_ecdsa_token(self):
        res = av.verify_cms_timestamp_token(self._token("valid-ecdsa.tsr"), self.data_hash,
                                            pinned_root_fingerprint=self.pin, trusted_certs=[self.ca_der])
        self.assertTrue(res["verified"], res)
        self.assertEqual(res["chain_length"], 2)
        self.assertEqual(res["signer_cert_fingerprint"], self.manifest["fingerprints"]["tsaEcdsaLeaf"])

    def test_negative_cases_with_exact_reasons(self):
        valid = self._token("valid.tsr")
        cases = [
            ("wrong hash", valid, "00" * 32, {"pinned_root_fingerprint": self.pin}, "IMPRINT_MISMATCH"),
            ("wrong nonce", valid, self.data_hash,
             {"pinned_root_fingerprint": self.pin, "expected_nonce": int(self.manifest["nonces"]["wrongNonce"])}, "NONCE_MISMATCH"),
            ("wrong policy", valid, self.data_hash,
             {"pinned_root_fingerprint": self.pin, "expected_policy": "1.2.3.4"}, "POLICY_MISMATCH"),
            ("tampered signature", self._token("tampered-signature.tsr"), self.data_hash,
             {"pinned_root_fingerprint": self.pin}, "CMS_BAD_SIGNATURE"),
            ("tampered content", self._token("tampered-content.tsr"), self.data_hash,
             {"pinned_root_fingerprint": self.pin}, "IMPRINT_MISMATCH"),
            ("expired TSA cert", self._token("expired.tsr"), self.data_hash,
             {"pinned_root_fingerprint": self.pin}, "CMS_CERT_NOT_VALID_AT_GENTIME"),
            ("untrusted chain", self._token("untrusted.tsr"), self.data_hash,
             {"pinned_root_fingerprint": self.pin}, "CMS_UNTRUSTED_CHAIN"),
            ("wrong pin", valid, self.data_hash,
             {"pinned_root_fingerprint": "00" * 32}, "CMS_UNTRUSTED_CHAIN"),
            ("no-EKU TSA cert", self._token("noeku.tsr"), self.data_hash,
             {"pinned_root_fingerprint": self.pin}, "CMS_TSA_EKU_MISSING"),
            ("truncated DER", valid[:40], self.data_hash,
             {"pinned_root_fingerprint": self.pin}, "CMS_BAD_TOKEN"),
            ("garbage bytes", b"not a cms token at all........", self.data_hash,
             {"pinned_root_fingerprint": self.pin}, "CMS_BAD_TOKEN"),
        ]
        for name, token, h, kwargs, reason in cases:
            res = av.verify_cms_timestamp_token(token, h, **kwargs)
            self.assertFalse(res["verified"], "%s: unexpectedly verified" % name)
            self.assertEqual(res["reason"], reason, "%s: got %s" % (name, res["reason"]))
        # Positive control: the untrusted token verifies against its own root.
        other = av.verify_cms_timestamp_token(self._token("untrusted.tsr"), self.data_hash,
                                              pinned_root_fingerprint=self.other_pin, trusted_certs=[self.other_ca_der])
        self.assertTrue(other["verified"], other)
        self.assertEqual(other["root_fingerprint"], self.other_pin)

    def test_v2_package_with_cms_timestamp(self):
        import copy, json
        with open(os.path.join(self.FIXTURES, "v2-package-cms.json")) as f:
            pkg = json.load(f)
        with open(os.path.join(self.FIXTURES, "v2-package-cms-trusted-keys.json")) as f:
            trusted = json.load(f)
        unpinned = av.verify_package(copy.deepcopy(pkg), trusted_keys=copy.deepcopy(trusted))
        self.assertTrue(unpinned["valid"], [c for c in unpinned["checks"] if c["severity"] == "error"])
        self.assertTrue(any(c["severity"] == "warning" and "NOT pinned out of band" in c["message"]
                            for c in unpinned["checks"]), "unpinned CMS token must warn")
        pinned = av.verify_package(copy.deepcopy(pkg), trusted_keys=copy.deepcopy(trusted),
                                   tsa_root_fingerprint=self.pin)
        self.assertTrue(pinned["valid"], [c for c in pinned["checks"] if c["severity"] == "error"])
        self.assertTrue(any(c["severity"] == "info" and c["id"] == "timestamp" and "pinned TSA root" in c["message"]
                            for c in pinned["checks"]), "pinned CMS token must pass")
        wrong_pin = av.verify_package(copy.deepcopy(pkg), trusted_keys=copy.deepcopy(trusted),
                                      tsa_root_fingerprint=self.other_pin)
        self.assertFalse(wrong_pin["valid"], "wrong out-of-band pin must reject the package")
        # Mutating the token DER must reject the package.
        bad = copy.deepcopy(pkg)
        der = bytearray(av.b64url_decode(bad["timestamp"]["tokenDerB64u"]))
        der[-10] ^= 0xFF
        import base64
        bad["timestamp"]["tokenDerB64u"] = base64.urlsafe_b64encode(bytes(der)).decode().rstrip("=")
        mutated = av.verify_package(bad, trusted_keys=copy.deepcopy(trusted), tsa_root_fingerprint=self.pin)
        self.assertFalse(mutated["valid"], "flipped token byte must reject the package")
        self.assertTrue(any(c["severity"] == "error" and c["id"] == "timestamp" for c in mutated["checks"]))

    def test_crl_parsing_and_revocation_check(self):
        """CRL parsing mirror (v21, V18-EVID-004).

        Builds a small CA + TSA leaf with `openssl` (test oracle only) in a
        temp dir, issues an empty CRL, checks the leaf is not revoked, then
        revokes the leaf, re-issues the CRL, and checks it is revoked. The
        v20 fixture leaf (no CRL DP) reports no revocation info at all.
        """
        import base64, re, subprocess, tempfile
        work = tempfile.mkdtemp(prefix="aletheia-py-crl-")
        try:
            os.makedirs(os.path.join(work, "demoCA", "newcerts"))
            def _write(path, text):
                with open(path, "w") as f:
                    f.write(text)
            _write(os.path.join(work, "demoCA", "index.txt"), "")
            _write(os.path.join(work, "demoCA", "serial"), "1000\n")
            _write(os.path.join(work, "demoCA", "crlnumber"), "1000\n")
            crl_url = "http://127.0.0.1:1/tsa.crl"
            ocsp_url = "http://127.0.0.1:1/ocsp"
            _write(os.path.join(work, "ca.cnf"),
                "[req]\ndistinguished_name = dn\nx509_extensions = v3_ca\nprompt = no\n[dn]\nCN = Aletheia Py CRL Test Root (TEST ONLY)\n"
                "O = Aletheia ProofOS Test Fixtures\nC = US\n[v3_ca]\nbasicConstraints = critical,CA:TRUE,pathlen:0\n"
                "keyUsage = critical,keyCertSign,cRLSign\nsubjectKeyIdentifier = hash\n"
                "crlDistributionPoints = URI:%s\n[ca]\ndefault_ca = myca\n[myca]\ndatabase = %s/demoCA/index.txt\n"
                "new_certs_dir = %s/demoCA/newcerts\nserial = %s/demoCA/serial\ncrlnumber = %s/demoCA/crlnumber\n"
                "certificate = %s/ca-cert.pem\nprivate_key = %s/ca-key.pem\ndefault_md = sha256\ndefault_days = 3650\n"
                "policy = pol\n[pol]\ncommonName = supplied\norganizationName = supplied\ncountryName = supplied\n"
                "[crl_ext]\nauthorityKeyIdentifier = keyid:always\n" % (crl_url, work, work, work, work, work, work))
            _write(os.path.join(work, "tsa.cnf"),
                "[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = Aletheia Py CRL Test TSA (TEST ONLY)\n"
                "O = Aletheia ProofOS Test Fixtures\nC = US\n[tsa_ext]\nbasicConstraints = critical,CA:FALSE\n"
                "keyUsage = critical,digitalSignature,nonRepudiation\nextendedKeyUsage = critical,timeStamping\n"
                "subjectKeyIdentifier = hash\nauthorityKeyIdentifier = keyid:always\n"
                "crlDistributionPoints = URI:%s\nauthorityInfoAccess = OCSP;URI:%s\n" % (crl_url, ocsp_url))
            def run(args):
                subprocess.run(["openssl"] + args, cwd=work, check=True, capture_output=True)
            run(["req", "-x509", "-newkey", "rsa:2048", "-keyout", "ca-key.pem", "-out", "ca-cert.pem",
                 "-days", "3650", "-nodes", "-config", "ca.cnf"])
            run(["req", "-newkey", "rsa:2048", "-keyout", "tsa-key.pem", "-out", "tsa.csr",
                 "-nodes", "-config", "tsa.cnf"])
            run(["ca", "-batch", "-config", "ca.cnf", "-in", "tsa.csr", "-out", "tsa-cert.pem",
                 "-extensions", "tsa_ext", "-extfile", "tsa.cnf", "-days", "3650", "-notext"])
            run(["ca", "-config", "ca.cnf", "-gencrl", "-out", "tsa.crl", "-crldays", "30"])
            def pem_der(path, kind):
                with open(path) as f:
                    pem = f.read()
                b64 = re.search(r"-----BEGIN %s-----([A-Za-z0-9+/=\s]+?)-----END %s-----" % (kind, kind), pem).group(1)
                return base64.b64decode(re.sub(r"\s+", "", b64))
            leaf_der = pem_der(os.path.join(work, "tsa-cert.pem"), "CERTIFICATE")
            leaf = av._parse_certificate(leaf_der)
            info = av._cert_revocation_info(leaf)
            self.assertEqual(info["crl_distribution_point_uris"], [crl_url])
            self.assertEqual(info["ocsp_responder_uris"], [ocsp_url])
            crl_der = pem_der(os.path.join(work, "tsa.crl"), "X509 CRL")
            crl = av._parse_crl_der(crl_der)
            self.assertEqual(crl["revoked_serials"], [])
            self.assertEqual(crl["crl_number"], "4096")
            before = av.check_crl_revocation(leaf_der, crl_der)
            self.assertTrue(before["checked"], before)
            self.assertFalse(before["revoked"], before)
            self.assertEqual(before["reason"], "CRL_OK")
            run(["ca", "-config", "ca.cnf", "-revoke", "tsa-cert.pem"])
            run(["ca", "-config", "ca.cnf", "-gencrl", "-out", "tsa.crl", "-crldays", "30"])
            crl_der2 = pem_der(os.path.join(work, "tsa.crl"), "X509 CRL")
            crl2 = av._parse_crl_der(crl_der2)
            self.assertEqual(crl2["revoked_serials"], [leaf["serial"]])
            after = av.check_crl_revocation(leaf_der, crl_der2)
            self.assertTrue(after["checked"], after)
            self.assertTrue(after["revoked"], after)
            self.assertEqual(after["reason"], "CRL_REVOKED")
            # The v20 fixture leaf carries no CRL DP and no AIA: no info.
            with open(os.path.join(self.FIXTURES, "tsa-cert.pem")) as f:
                fx_leaf = av._parse_certificate(pem_der(os.path.join(self.FIXTURES, "tsa-cert.pem"), "CERTIFICATE"))
            self.assertEqual(av._cert_revocation_info(fx_leaf),
                             {"crl_distribution_point_uris": [], "ocsp_responder_uris": []})
        finally:
            import shutil
            shutil.rmtree(work, ignore_errors=True)


class Phase1KeysetTests(unittest.TestCase):
    """F5 (v23 Phase 1): root-signed keysets and purpose separation, Python mirror."""

    def _root_and_key(self):
        root_secret = os.urandom(32)
        root_pk = av.ed25519_public_from_secret(root_secret)
        work_secret = os.urandom(32)
        work_pk = av.ed25519_public_from_secret(work_secret)
        return (root_secret, root_pk), (work_secret, work_pk)

    def _keyset(self, root, work_pk, purpose, issued="2026-12-01T00:00:00.000Z"):
        root_secret, root_pk = root
        import base64, hashlib
        b64u = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
        fp = hashlib.sha256(work_pk).hexdigest()
        entry = {"keyId": "ed25519:" + fp[:32], "publicKey": b64u(work_pk), "fingerprint": fp,
                 "alg": "Ed25519", "purpose": purpose, "status": "active",
                 "validFrom": "2026-01-01T00:00:00.000Z", "validUntil": None}
        root_fp = hashlib.sha256(root_pk).hexdigest()
        payload = {"schema": av.KEYSET_FORMAT, "format": av.KEYSET_FORMAT, "issuer": "TEST-ONLY",
                   "issuedAt": issued, "rootPublicKey": b64u(root_pk), "entries": [entry]}
        root_key_id = "ed25519:" + root_fp[:32]
        msg = (av.PURPOSE_DOMAINS["keyset"] + av.canonicalize({"alg": "Ed25519", "keyId": root_key_id, "payload": payload, "purpose": "keyset", "signedAt": issued})).encode()
        sig = av.ed25519_sign_for_tests(root_secret, msg)
        stmt = {"format": av.KEYSET_FORMAT, "issuer": "TEST-ONLY", "issuedAt": issued, "rootFingerprint": root_fp,
                "rootPublicKey": b64u(root_pk), "entries": [entry],
                "signature": {"alg": "Ed25519", "keyId": root_key_id, "signedAt": issued, "value": b64u(sig), "purpose": "keyset"}}
        return stmt, entry

    def _env(self, work, payload, signed_at="2026-06-01T00:00:00.000Z"):
        work_secret, work_pk = work
        import hashlib
        key_id = "ed25519:" + hashlib.sha256(work_pk).hexdigest()[:32]
        msg = (av.SIGNATURE_DOMAIN + av.canonicalize({"alg": "Ed25519", "keyId": key_id, "payload": payload, "signedAt": signed_at})).encode()
        import base64
        b64u = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
        return {"payload": payload, "signature": {"alg": "Ed25519", "keyId": key_id, "signedAt": signed_at, "value": b64u(av.ed25519_sign_for_tests(work_secret, msg))}}

    def test_root_certified_release_key_verifies(self):
        root, work = self._root_and_key()
        stmt, _ = self._keyset(root, work[1], "release")
        keys, problems = av.load_keyset_statement(stmt, stmt["rootFingerprint"])
        self.assertEqual(problems, [])
        ok, reason = av.verify_envelope(self._env(work, {"schema": "aletheia.verification-manifest/v2"}), keys)
        self.assertTrue(ok, reason)

    def test_uncertified_key_fails(self):
        root, work = self._root_and_key()
        stmt, _ = self._keyset(root, work[1], "release")
        keys, problems = av.load_keyset_statement(stmt, stmt["rootFingerprint"])
        self.assertEqual(problems, [])
        other_secret = os.urandom(32)
        other = (other_secret, av.ed25519_public_from_secret(other_secret))
        ok, reason = av.verify_envelope(self._env(other, {"schema": "aletheia.verification-manifest/v2"}), keys)
        self.assertFalse(ok)
        self.assertEqual(reason, "UNTRUSTED_OR_UNKNOWN_KEY")

    def test_purpose_violation_fails(self):
        root, work = self._root_and_key()
        stmt, _ = self._keyset(root, work[1], "checkpoint")
        keys, problems = av.load_keyset_statement(stmt, stmt["rootFingerprint"])
        self.assertEqual(problems, [])
        ok, reason = av.verify_envelope(self._env(work, {"schema": "aletheia.verification-manifest/v2"}), keys)
        self.assertFalse(ok)
        self.assertEqual(reason, "KEY_PURPOSE_VIOLATION")

    def test_wrong_root_pin_fails(self):
        root, work = self._root_and_key()
        stmt, _ = self._keyset(root, work[1], "release")
        keys, problems = av.load_keyset_statement(stmt, "00" * 32)
        self.assertTrue(problems)

    def test_keyset_without_root_fingerprint_is_hard_error(self):
        # WP2.9 (mirror of the JS verifier): --keyset without
        # --root-fingerprint must fail hard, like the reverse rule.
        import json, os
        root, work = self._root_and_key()
        stmt, _ = self._keyset(root, work[1], "release")
        pkg_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "evidence", "v18", "synthetic-v17-package.json")
        with open(pkg_path) as f:
            pkg = json.load(f)
        report = av.verify_package(pkg, keyset_statement=stmt)
        self.assertFalse(report["valid"])
        messages = [c["message"] for c in report["checks"] if c["id"] == "trust.keyset"]
        self.assertTrue(any("requires a --root-fingerprint" in m for m in messages), messages)


class RuleTemplateCitationTests(unittest.TestCase):
    """RFC-062 citation check — the same vectors as the JS verifier's
    tests/unit/rule-templates.test.ts, with the same problem strings."""

    HASH_A = "sha256:" + "a" * 64
    HASH_B = "sha256:" + "b" * 64
    REGS = [
        {"templateId": "template_wf", "version": "2.0.0", "canonicalHash": HASH_A, "status": "active"},
        {"templateId": "template_ts", "version": "1.1.0", "canonicalHash": HASH_B, "status": "active"},
        {"templateId": "template_pt", "version": "0.9.0", "canonicalHash": HASH_A, "status": "draft"},
        {"templateId": "template_old", "version": "1.0.0", "canonicalHash": HASH_A, "status": "superseded"},
    ]

    def cite(self, reg):
        return {"templateId": reg["templateId"], "version": reg["version"], "canonicalHash": reg["canonicalHash"]}

    def test_lifecycle_route_is_a_pure_function_of_class(self):
        self.assertEqual(av.lifecycle_route_for_class("rule_of_decision"), "rfc028")
        self.assertEqual(av.lifecycle_route_for_class("ordinary"), "rfc057")
        self.assertIsNone(av.lifecycle_route_for_class("bogus"))

    def test_full_citation_set_resolves(self):
        self.assertEqual(av.check_template_citations([self.cite(self.REGS[0]), self.cite(self.REGS[1])], self.REGS), [])

    def test_unregistered_version_is_non_conformant(self):
        problems = av.check_template_citations([{"templateId": "template_ghost", "version": "9.9.9", "canonicalHash": self.HASH_A}], self.REGS)
        self.assertEqual(problems, ["citation template_ghost@9.9.9: unregistered template version"])

    def test_draft_version_is_non_conformant(self):
        problems = av.check_template_citations([self.cite(self.REGS[2])], self.REGS)
        self.assertEqual(problems, ["citation template_pt@0.9.0: cites a draft template version"])

    def test_hash_mismatch_is_non_conformant(self):
        problems = av.check_template_citations([{"templateId": "template_ts", "version": "1.1.0", "canonicalHash": self.HASH_A}], self.REGS)
        self.assertEqual(problems, ["citation template_ts@1.1.0: canonical hash does not match the registered version"])

    def test_malformed_citation_is_non_conformant(self):
        self.assertEqual(av.check_template_citations([{"templateId": "template_ts"}], self.REGS), ["citation 0: malformed template citation"])
        self.assertEqual(av.check_template_citations(["nope"], self.REGS), ["citation 0: malformed template citation"])
        self.assertEqual(av.check_template_citations(None, self.REGS), ["citations must be an array"])

    def test_superseded_version_still_resolves(self):
        self.assertEqual(av.check_template_citations([self.cite(self.REGS[3])], self.REGS), [])


class ShadowReviewGateTests(unittest.TestCase):
    """RFC-016 gate simulation parity: the Python decide() must refuse a
    Commit on a path version with an open shadow-review escalation, and
    permit it when the review is clear and bound to the exact version —
    exactly as core/gate-decision.js does."""

    POLICY = {"actionRules": {"send_client_notice": {
        "requiredApprovals": 1, "approverRoles": ["reviewer"], "executorRoles": ["caseworker", "reviewer"],
        "approvalTtlSeconds": 72 * 3600, "consent": {"required": False, "mustCoverRecipient": False},
        "redaction": {"reviewRequired": True, "reviewerRoles": ["reviewer"], "blockingCategories": ["ssn"]},
        "allowedRecipientKinds": ["client"]}}}

    def _snapshot(self):
        return {
            "schema": "aletheia.gate-input/v1", "phase": "execute", "evaluatedAt": "2026-12-01T12:00:00.000Z",
            "requester": {"userId": "usr_cw", "active": True, "roles": ["caseworker"]},
            "matter": {"id": "mat_1", "status": "open"},
            "action": {"id": "act_1", "type": "send_client_notice", "status": "submitted", "revision": 2,
                       "payloadHash": "a" * 64, "payloadIntact": True,
                       "recipient": {"kind": "client", "name": "Client", "address": "client@example.invalid"},
                       "proposedBy": "usr_cw"},
            "policy": {"policyId": "release-policy", "version": 1, "definitionHash": "f" * 64, "active": True,
                       "integrityVerified": True, "activatedAt": "2026-11-01T00:00:00.000Z"},
            "approvals": [{"id": "apr_1", "recordHash": "1" * 64,
                           "integrity": {"recordHashValid": True, "chainEventPresent": True},
                           "actionId": "act_1", "actionRevision": 2, "payloadHash": "a" * 64,
                           "policyId": "release-policy", "policyVersion": 1, "reviewerId": "usr_rv",
                           "reviewerActive": True, "reviewerRoles": ["reviewer"], "decision": "approve",
                           "createdAt": "2026-12-01T11:00:00.000Z", "expiresAt": "2026-12-02T12:00:00.000Z", "revoked": False}],
            "consents": [],
            "redaction": {"findings": [{"category": "phone", "fingerprint": "phone#1"}],
                          "reviews": [{"id": "rdr_1", "recordHash": "2" * 64,
                                       "integrity": {"recordHashValid": True, "chainEventPresent": True},
                                       "actionId": "act_1", "actionRevision": 2, "payloadHash": "a" * 64,
                                       "reviewerId": "usr_rv", "reviewerActive": True, "reviewerRoles": ["reviewer"],
                                       "decision": "cleared", "acknowledgedFingerprints": ["phone#1"],
                                       "createdAt": "2026-12-01T11:00:00.000Z"}]},
            "execution": {"executionId": None, "status": None},
        }

    def test_no_shadow_field_replays_as_before(self):
        r = av.decide(self._snapshot(), self.POLICY)
        self.assertEqual(r["decision"], "PERMIT", r["reasons"])
        self.assertEqual(len(r["checks"]), 11)

    def test_open_escalation_refuses_commit(self):
        s = self._snapshot()
        s["shadowReview"] = {"status": "open_escalation", "pathVersion": 1, "reviewedVersion": 1}
        r = av.decide(s, self.POLICY)
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("SHADOW_REVIEW_OPEN_ESCALATION", r["reasons"])

    def test_clear_review_for_exact_version_permits(self):
        s = self._snapshot()
        s["shadowReview"] = {"status": "clear", "pathVersion": 1, "reviewedVersion": 1}
        r = av.decide(s, self.POLICY)
        self.assertEqual(r["decision"], "PERMIT", r["reasons"])

    def test_clear_review_for_superseded_version_refuses(self):
        s = self._snapshot()
        s["shadowReview"] = {"status": "clear", "pathVersion": 2, "reviewedVersion": 1}
        r = av.decide(s, self.POLICY)
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("SHADOW_REVIEW_VERSION_MISMATCH", r["reasons"])
class GateProofObjectTests(unittest.TestCase):
    """WP1 (A1/A2/A3): the conditional proof-object gate checks must agree with
    core/gate-decision.js exactly — same decisions, same reason codes, same
    check ids — including the legacy replay rule (absent field, no check)."""

    POLICY = {
        "actionRules": {
            "send_client_notice": {
                "requiredApprovals": 1,
                "approverRoles": ["reviewer"],
                "executorRoles": ["caseworker", "reviewer"],
                "approvalTtlSeconds": 72 * 3600,
                "consent": {"required": False, "mustCoverRecipient": False},
                "redaction": {"reviewRequired": True, "reviewerRoles": ["reviewer"],
                              "blockingCategories": ["ssn", "payment_card", "bank_account"]},
                "allowedRecipientKinds": ["client"],
            }
        }
    }

    def base(self):
        return {
            "schema": "aletheia.gate-input/v1",
            "phase": "execute",
            "evaluatedAt": "2026-11-20T15:00:00.000Z",
            "requester": {"userId": "usr_cw", "active": True, "roles": ["caseworker"]},
            "matter": {"id": "mat_1", "status": "open"},
            "action": {
                "id": "act_1", "type": "send_client_notice", "status": "submitted", "revision": 2,
                "payloadHash": "a" * 64, "payloadIntact": True,
                "recipient": {"kind": "client", "name": "Client", "address": "client@example.invalid"},
                "proposedBy": "usr_cw",
            },
            "policy": {"policyId": "release-policy", "version": 1, "definitionHash": "f" * 64,
                       "active": True, "integrityVerified": True, "activatedAt": "2026-11-01T00:00:00.000Z"},
            "approvals": [{
                "id": "apr_1", "recordHash": "1" * 64,
                "integrity": {"recordHashValid": True, "chainEventPresent": True},
                "actionId": "act_1", "actionRevision": 2, "payloadHash": "a" * 64,
                "policyId": "release-policy", "policyVersion": 1,
                "reviewerId": "usr_rv", "reviewerActive": True, "reviewerRoles": ["reviewer"],
                "decision": "approve", "createdAt": "2026-11-20T14:00:00.000Z",
                "expiresAt": "2026-11-21T15:00:00.000Z", "revoked": False,
            }],
            "consents": [],
            "redaction": {
                "findings": [{"category": "phone", "fingerprint": "phone#1"}],
                "reviews": [{
                    "id": "rdr_1", "recordHash": "2" * 64,
                    "integrity": {"recordHashValid": True, "chainEventPresent": True},
                    "actionId": "act_1", "actionRevision": 2, "payloadHash": "a" * 64,
                    "reviewerId": "usr_rv", "reviewerActive": True, "reviewerRoles": ["reviewer"],
                    "decision": "cleared", "acknowledgedFingerprints": ["phone#1"],
                    "createdAt": "2026-11-20T14:00:00.000Z",
                }],
            },
            "execution": {"executionId": None, "status": None},
        }

    def contradiction(self, **overrides):
        c = {
            "id": "con_1", "recordHash": "3" * 64,
            "integrity": {"recordHashValid": True, "chainEventPresent": True},
            "matterId": "mat_1", "actionId": None, "kind": "chronology_conflict",
            "materiality": "material", "status": "open", "disposition": None,
        }
        c.update(overrides)
        return c

    def disposition(self, **overrides):
        d = {
            "recordHash": "4" * 64,
            "integrity": {"recordHashValid": True, "chainEventPresent": True},
            "decidedBy": "usr_rv",
            "rationale": "The receipt timestamp governs; the letter date is a clerical error.",
            "dissentPreserved": True,
        }
        d.update(overrides)
        return d

    def decide(self, mutate):
        s = self.base()
        mutate(s)
        return av.decide(s, self.POLICY)

    def test_legacy_snapshot_replays_with_11_checks(self):
        r = self.decide(lambda s: None)
        self.assertEqual(r["decision"], "PERMIT")
        self.assertEqual([c["id"] for c in r["checks"]], av.CHECK_IDS)

    def test_empty_proof_object_fields_add_two_checks_and_permit(self):
        def m(s):
            s["contradictions"] = []
            s["manualPath"] = {"selections": []}
        r = self.decide(m)
        self.assertEqual(r["decision"], "PERMIT")
        self.assertEqual([c["id"] for c in r["checks"]], av.CHECK_IDS + ["contradictions", "manual.path"])

    def test_material_open_contradiction_denies(self):
        r = self.decide(lambda s: s.update(contradictions=[self.contradiction()]))
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("CONTRADICTION_UNDISPOSED", r["reasons"])

    def test_minor_open_contradiction_permits(self):
        r = self.decide(lambda s: s.update(contradictions=[self.contradiction(materiality="minor")]))
        self.assertEqual(r["decision"], "PERMIT")

    def test_overridden_with_rationale_and_preserved_dissent_permits(self):
        r = self.decide(lambda s: s.update(contradictions=[
            self.contradiction(status="overridden", disposition=self.disposition())]))
        self.assertEqual(r["decision"], "PERMIT")

    def test_override_without_rationale_denies(self):
        r = self.decide(lambda s: s.update(contradictions=[
            self.contradiction(status="overridden", disposition=self.disposition(rationale=""))]))
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("CONTRADICTION_OVERRIDE_INCOMPLETE", r["reasons"])

    def test_override_without_preserved_dissent_denies(self):
        r = self.decide(lambda s: s.update(contradictions=[
            self.contradiction(status="overridden", disposition=self.disposition(dissentPreserved=False))]))
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("CONTRADICTION_OVERRIDE_INCOMPLETE", r["reasons"])

    def test_disposed_status_without_disposition_record_denies(self):
        r = self.decide(lambda s: s.update(contradictions=[self.contradiction(status="resolved")]))
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("CONTRADICTION_DISPOSITION_MISSING", r["reasons"])

    def test_integrity_failure_denies_even_when_minor(self):
        r = self.decide(lambda s: s.update(contradictions=[
            self.contradiction(materiality="minor", integrity={"recordHashValid": False, "chainEventPresent": True})]))
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("CONTRADICTION_INTEGRITY_FAILURE", r["reasons"])

    def test_wrong_matter_denies(self):
        r = self.decide(lambda s: s.update(contradictions=[self.contradiction(matterId="mat_other")]))
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("CONTRADICTION_WRONG_MATTER", r["reasons"])

    def test_manual_path_with_sources_permits(self):
        def m(s):
            s["manualPath"] = {"selections": [{
                "id": "mps_1", "recordHash": "5" * 64,
                "integrity": {"recordHashValid": True, "chainEventPresent": True},
                "matterId": "mat_1", "rationale": "Advisor service unavailable; proceeding on staff review.",
                "sourceReferences": [{"kind": "document", "ref": "intake-form.pdf"}],
            }]}
        r = self.decide(m)
        self.assertEqual(r["decision"], "PERMIT")

    def test_manual_path_without_sources_denies(self):
        def m(s):
            s["manualPath"] = {"selections": [{
                "id": "mps_1", "recordHash": "5" * 64,
                "integrity": {"recordHashValid": True, "chainEventPresent": True},
                "matterId": "mat_1", "rationale": "Advisor service unavailable; proceeding on staff review.",
                "sourceReferences": [],
            }]}
        r = self.decide(m)
        self.assertEqual(r["decision"], "DENY")
        self.assertIn("MANUAL_PATH_NO_SOURCE_REFERENCES", r["reasons"])

class SourceManifestCitationTests(unittest.TestCase):
    """RFC-063: the VerificationManifest cites the Source Manifest of the
    producing code by hash. Mirror of the JS core vectors in
    tests/unit/rfc-063-source-manifest.test.ts."""

    def _load(self):
        import copy, json, os
        base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "evidence", "v18")
        with open(os.path.join(base, "synthetic-v17-package.json")) as f:
            pkg = json.load(f)
        with open(os.path.join(base, "synthetic-v17-public-keys.json")) as f:
            keys = json.load(f)
        return copy.deepcopy(pkg), keys

    def _doc(self, files, supersedes=None):
        draft = {"type": "source_manifest", "version": "22.0.0",
                 "scope": {"include": ["src/"], "exclude": []}, "files": files}
        h = av._source_manifest_hash(draft)
        return dict(draft, manifestId="srcmanifest_" + h[len("sha256:"):][:32],
                    fileCount=len(files), manifestHash=h, supersedesRef=supersedes,
                    createdAt="2026-12-02T00:00:00.000Z")

    def _checks(self, report):
        return [c for c in report["checks"] if c["id"] == "source-manifest"]

    def test_absent_citation_is_unchecked_and_malformed_is_an_error(self):
        pkg, keys = self._load()
        report = av.verify_package(pkg, trusted_keys=keys)
        corr = self._checks(report)
        self.assertEqual(len(corr), 1)
        self.assertEqual(corr[0]["severity"], "warning")
        self.assertIn("unchecked", corr[0]["message"])

        pkg2, keys2 = self._load()
        pkg2["manifest"]["payload"]["sourceManifestHash"] = "not-a-hash"
        report2 = av.verify_package(pkg2, trusted_keys=keys2)
        self.assertTrue(any(c["severity"] == "error" and "malformed" in c["message"] for c in self._checks(report2)))

    def test_supplied_manifest_must_recompute_to_the_citation(self):
        doc = self._doc([{"path": "src/a.ts", "sha256": "a" * 64}])
        pkg, keys = self._load()
        pkg["manifest"]["payload"]["sourceManifestHash"] = doc["manifestHash"]
        report = av.verify_package(pkg, trusted_keys=keys, source_manifest=doc)
        corr = self._checks(report)
        self.assertTrue(any(c["severity"] == "info" for c in corr), corr)
        self.assertFalse(any(c["severity"] == "error" for c in corr), corr)

        other = self._doc([{"path": "src/z.ts", "sha256": "f" * 64}])
        report2 = av.verify_package(pkg, trusted_keys=keys, source_manifest=other)
        self.assertTrue(any(c["severity"] == "error" for c in self._checks(report2)))

    def test_superseded_citation_verifies_with_a_warning(self):
        doc = self._doc([{"path": "src/a.ts", "sha256": "a" * 64}])
        successor = self._doc([{"path": "src/a.ts", "sha256": "d" * 64}], supersedes=doc["manifestHash"])
        pkg, keys = self._load()
        pkg["manifest"]["payload"]["sourceManifestHash"] = doc["manifestHash"]
        report = av.verify_package(pkg, trusted_keys=keys, source_manifest=successor)
        corr = self._checks(report)
        self.assertTrue(any(c["severity"] == "warning" and "supersedes" in c["message"] for c in corr), corr)
        self.assertFalse(any(c["severity"] == "error" for c in corr), corr)
class WeakKeyTrustTests(unittest.TestCase):
    """Small-order / non-canonical Ed25519 keys are refused when trust is loaded
    (mirror of the JS verifier's tests in tests/unit/v19-verify-core.test.ts).

    Under the identity key the raw verification equation reduces to R = [s]B,
    which anyone can satisfy for any message — demonstrated in
    test_identity_key_forge_is_real_at_equation_level — so the defence cannot
    sit in ed25519_verify alone: every path that turns key bytes into trusted
    keys (trusted-keys file, keyset statement entries, keyset root) refuses
    them at load. Non-canonical encodings (y >= p) are refused for the same
    reason: some crypto libraries accept them, so accepting them at load would
    let the two verifiers disagree."""

    P = 2**255 - 19

    @staticmethod
    def _encode_y(y, sign=0):
        return ((y & ((1 << 255) - 1)) | (sign << 255)).to_bytes(32, "little")

    @classmethod
    def _weak_keys(cls):
        return [
            ("identity", bytes.fromhex("0100000000000000000000000000000000000000000000000000000000000000")),
            ("identity, sign bit set", bytes.fromhex("0100000000000000000000000000000000000000000000000000000000000080")),
            ("all zero", bytes(32)),
            ("all zero, sign bit set", bytes.fromhex("0000000000000000000000000000000000000000000000000000000000000080")),
            ("order-4 point", bytes.fromhex("ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f")),
            ("order-8 point", bytes.fromhex("c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a")),
            ("order-8 point, other sign", bytes.fromhex("c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa")),
            ("order-8 point (26e8..)", bytes.fromhex("26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05")),
            ("order-8 point (26e8..), other sign", bytes.fromhex("26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85")),
            ("non-canonical identity (y = 1 + p)", cls._encode_y(1 + cls.P)),
            ("y = p", cls._encode_y(cls.P)),
        ]

    @staticmethod
    def _meta(raw):
        import base64, hashlib
        b64u = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
        fp = hashlib.sha256(raw).hexdigest()
        return {"keyId": "ed25519:" + fp[:32], "alg": "Ed25519", "publicKey": b64u(raw),
                "fingerprint": fp, "status": "active",
                "validFrom": "2026-01-01T00:00:00.000Z", "validUntil": None}

    def test_identity_key_forge_is_real_at_equation_level(self):
        # Context for the load-time refusals below: with A = identity, the
        # signature (R = [s]B, s) satisfies the verification equation for any
        # message. ed25519_verify implements the equation; trust loading is
        # where such a key is kept out.
        identity = bytes.fromhex("0100000000000000000000000000000000000000000000000000000000000000")
        s = 12345
        sig = av._compress(av._mul(s, av._G)) + s.to_bytes(32, "little")
        self.assertTrue(av.ed25519_verify(identity, b"any message at all", sig))

    def test_is_usable_public_key(self):
        genuine = av.ed25519_public_from_secret(b"weak-key-test-genuine-seed-000000")
        self.assertTrue(av.is_usable_public_key(genuine))
        for name, raw in self._weak_keys():
            self.assertFalse(av.is_usable_public_key(raw), name)
        self.assertFalse(av.is_usable_public_key(bytes(31)), "short input")

    def test_load_trusted_keys_refuses_weak_keys(self):
        genuine = av.ed25519_public_from_secret(b"weak-key-test-genuine-seed-000000")
        keys, problems = av.load_trusted_keys({"format": av.TRUSTED_KEYS_FORMAT, "keys": [self._meta(genuine)]})
        self.assertEqual(problems, [])
        self.assertEqual(len(keys), 1)
        for name, raw in self._weak_keys():
            keys, problems = av.load_trusted_keys({"format": av.TRUSTED_KEYS_FORMAT, "keys": [self._meta(raw)]})
            self.assertEqual(keys, {}, name)
            self.assertTrue(any("not a usable Ed25519 public key" in p for p in problems), (name, problems))

    def _keyset(self, root_secret, root_pk, entry_pk, issued="2026-01-01T00:00:00.000Z"):
        import base64, hashlib
        b64u = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
        fp = hashlib.sha256(entry_pk).hexdigest()
        entry = {"keyId": "ed25519:" + fp[:32], "publicKey": b64u(entry_pk), "fingerprint": fp,
                 "alg": "Ed25519", "purpose": "release", "status": "active",
                 "validFrom": "2026-01-01T00:00:00.000Z", "validUntil": None}
        root_fp = hashlib.sha256(root_pk).hexdigest()
        payload = {"schema": av.KEYSET_FORMAT, "format": av.KEYSET_FORMAT, "issuer": "TEST-ONLY",
                   "issuedAt": issued, "rootPublicKey": b64u(root_pk), "entries": [entry]}
        root_key_id = "ed25519:" + root_fp[:32]
        msg = (av.PURPOSE_DOMAINS["keyset"] + av.canonicalize({"alg": "Ed25519", "keyId": root_key_id, "payload": payload, "purpose": "keyset", "signedAt": issued})).encode()
        sig = av.ed25519_sign_for_tests(root_secret, msg)
        return {"format": av.KEYSET_FORMAT, "issuer": "TEST-ONLY", "issuedAt": issued, "rootFingerprint": root_fp,
                "rootPublicKey": b64u(root_pk), "entries": [entry],
                "signature": {"alg": "Ed25519", "keyId": root_key_id, "signedAt": issued, "value": b64u(sig), "purpose": "keyset"}}

    def test_keyset_statement_refuses_weak_entry(self):
        root_secret = b"weak-key-test-root-seed-00000000"
        root_pk = av.ed25519_public_from_secret(root_secret)
        identity = bytes.fromhex("0100000000000000000000000000000000000000000000000000000000000000")
        stmt = self._keyset(root_secret, root_pk, identity)
        keys, problems = av.load_keyset_statement(stmt, stmt["rootFingerprint"])
        self.assertEqual(keys, {})
        self.assertTrue(any("not a usable Ed25519 public key" in p for p in problems), problems)

    def test_keyset_statement_refuses_weak_root(self):
        import base64
        b64u = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
        identity = bytes.fromhex("0100000000000000000000000000000000000000000000000000000000000000")
        meta = self._meta(identity)
        stmt = {"format": av.KEYSET_FORMAT, "issuer": "TEST-ONLY", "issuedAt": "2026-01-01T00:00:00.000Z",
                "rootFingerprint": meta["fingerprint"], "rootPublicKey": meta["publicKey"], "entries": [],
                "signature": {"alg": "Ed25519", "keyId": meta["keyId"], "signedAt": "2026-01-01T00:00:00.000Z",
                              "value": b64u(bytes(64)), "purpose": "keyset"}}
        keys, problems = av.load_keyset_statement(stmt, meta["fingerprint"])
        self.assertTrue(any("keyset root key is not a usable Ed25519 public key" in p for p in problems), problems)

    def test_parse_evidence_json_refuses_duplicate_members(self):
        # Duplicate member names are refused by the strict parser every CLI
        # input (package, trusted keys, keyset statement, revocation list) is
        # read through — the Python pin for the rule the JS suite pins in
        # tests/unit/v19-verify-core.test.ts.
        with self.assertRaises(av.EvidenceJsonError):
            av.parse_evidence_json('{"a": 1, "a": 2}')
        with self.assertRaises(av.EvidenceJsonError):
            av.parse_evidence_json('{"format": "x", "keys": [{"keyId": "a", "keyId": "b"}]}')


class FlagshipBoundRevocationTests(unittest.TestCase):
    """Plan-to-10 task 17a (v23): the flagship sample re-exported with a bound
    revocation list (tests/fixtures/flagship/). The original fixture
    (tests/fixtures/tsa/v2-package-cms.json) is a v21-era export whose list is
    unbound; the re-export commits the list's digest into its signed manifest
    (revocationListHash, audit D1). Mirrors tests/unit/flagship-reexport.test.ts.
    """

    TSA_FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tests", "fixtures", "tsa")
    FLAGSHIP_FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tests", "fixtures", "flagship")

    @classmethod
    def setUpClass(cls):
        import json
        with open(os.path.join(cls.TSA_FIXTURES, "manifest.json")) as f:
            cls.pin = json.load(f)["fingerprints"]["rootCa"]
        with open(os.path.join(cls.FLAGSHIP_FIXTURES, "flagship-package.json")) as f:
            cls.pkg = json.load(f)
        with open(os.path.join(cls.FLAGSHIP_FIXTURES, "flagship-trusted-keys.json")) as f:
            cls.trusted = json.load(f)

    def test_reexport_verifies_and_revocation_is_a_verified_claim(self):
        import copy
        report = av.verify_package(copy.deepcopy(self.pkg), trusted_keys=copy.deepcopy(self.trusted),
                                   tsa_root_fingerprint=self.pin)
        self.assertTrue(report["valid"], [c for c in report["checks"] if c["severity"] == "error"])
        self.assertIn("revocation", report["verifiedClaims"])
        self.assertEqual(report["warningClaims"], ["synthetic"])

    def test_altered_embedded_list_is_rejected_with_binding_error(self):
        import copy
        bad = copy.deepcopy(self.pkg)
        bad["revocationList"] = dict(bad["revocationList"], entries=[
            {"keyId": "ed25519:00000000000000000000000000000000",
             "revokedAt": "2026-11-21T12:00:00.000Z", "reason": "altered after export"}])
        report = av.verify_package(bad, trusted_keys=copy.deepcopy(self.trusted),
                                   tsa_root_fingerprint=self.pin)
        self.assertFalse(report["valid"], "an altered revocation list must be rejected")
        self.assertTrue(any(c["severity"] == "error" and c["id"] == "revocation.binding"
                            for c in report["checks"]), "the binding error must be reported")


class FailClosedTests(unittest.TestCase):
    """Plan-to-10 task 17b (v23): fail-closed mode. Every warning the default
    mode tolerates (unbound/missing revocation list, unpinned timestamp
    authority, missing transparency entry or system chain, embedded-key
    trust) becomes an error; the synthetic-data notice stays a warning.
    Mirrors tests/unit/verify-fail-closed.test.ts.
    """

    TSA_FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tests", "fixtures", "tsa")
    FLAGSHIP_FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tests", "fixtures", "flagship")

    @classmethod
    def setUpClass(cls):
        import json
        with open(os.path.join(cls.TSA_FIXTURES, "manifest.json")) as f:
            cls.pin = json.load(f)["fingerprints"]["rootCa"]
        with open(os.path.join(cls.TSA_FIXTURES, "v2-package-cms.json")) as f:
            cls.original = json.load(f)
        with open(os.path.join(cls.TSA_FIXTURES, "v2-package-cms-trusted-keys.json")) as f:
            cls.original_keys = json.load(f)
        with open(os.path.join(cls.FLAGSHIP_FIXTURES, "flagship-package.json")) as f:
            cls.reexport = json.load(f)
        with open(os.path.join(cls.FLAGSHIP_FIXTURES, "flagship-trusted-keys.json")) as f:
            cls.reexport_keys = json.load(f)

    def test_default_mode_unchanged_for_legacy_flagship(self):
        import copy
        report = av.verify_package(copy.deepcopy(self.original), trusted_keys=copy.deepcopy(self.original_keys))
        self.assertTrue(report["valid"])
        self.assertFalse(report["failClosed"])
        self.assertEqual(report["warningClaims"], ["revocation", "synthetic", "source-manifest", "timestamp"])
        self.assertEqual(report["unverifiedClaims"], [])

    def test_fail_closed_legacy_flagship_fails_on_revocation_source_manifest_and_timestamp(self):
        import copy
        report = av.verify_package(copy.deepcopy(self.original), trusted_keys=copy.deepcopy(self.original_keys),
                                   fail_closed=True)
        self.assertFalse(report["valid"])
        self.assertTrue(report["failClosed"])
        self.assertEqual(report["unverifiedClaims"], ["revocation", "source-manifest", "timestamp"])
        self.assertEqual(report["warningClaims"], ["synthetic"],
                         "the synthetic-data notice stays a warning in fail-closed mode")

    def test_fail_closed_bound_reexport_passes_under_the_pin(self):
        import copy
        report = av.verify_package(copy.deepcopy(self.reexport), trusted_keys=copy.deepcopy(self.reexport_keys),
                                   tsa_root_fingerprint=self.pin, fail_closed=True)
        self.assertTrue(report["valid"], [c for c in report["checks"] if c["severity"] == "error"])
        unpinned = av.verify_package(copy.deepcopy(self.reexport), trusted_keys=copy.deepcopy(self.reexport_keys),
                                     fail_closed=True)
        self.assertFalse(unpinned["valid"])
        self.assertEqual(unpinned["unverifiedClaims"], ["timestamp"])

    def test_cli_exit_status_reflects_the_mode(self):
        import contextlib, io
        original_path = os.path.join(self.TSA_FIXTURES, "v2-package-cms.json")
        original_keys_path = os.path.join(self.TSA_FIXTURES, "v2-package-cms-trusted-keys.json")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(av.main([original_path, "--trusted-keys", original_keys_path, "--json"]), 0)
            self.assertEqual(av.main([original_path, "--trusted-keys", original_keys_path, "--json", "--fail-closed"]), 1)
        reexport_path = os.path.join(self.FLAGSHIP_FIXTURES, "flagship-package.json")
        reexport_keys_path = os.path.join(self.FLAGSHIP_FIXTURES, "flagship-trusted-keys.json")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(av.main([reexport_path, "--trusted-keys", reexport_keys_path, "--json",
                                      "--fail-closed", "--tsa-root-fingerprint", self.pin]), 0)


def _leaf_paths(obj, prefix=()):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from _leaf_paths(v, prefix + (k,))
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from _leaf_paths(v, prefix + (i,))
    else:
        yield prefix


def _alt_char(ch):
    if "0" <= ch <= "9":
        return "1" if ch == "0" else "0"
    if "a" <= ch <= "z":
        return "b" if ch == "a" else "a"
    if "A" <= ch <= "Z":
        return "B" if ch == "A" else "A"
    return "x"


def _tamper_leaf(doc, path):
    """Mirror of tamperLeaf in tests/fixtures/flagship/mutations.mjs: change
    the FIRST character of a string, +1 a number, negate a boolean,
    null -> 'x'. The first character is used because a last-character change
    to an unpadded base64url string can leave the decoded bytes unchanged."""
    import copy

    d = copy.deepcopy(doc)
    o = d
    for k in path[:-1]:
        o = o[k]
    v = o[path[-1]]
    if isinstance(v, str):
        o[path[-1]] = (_alt_char(v[0]) + v[1:]) if v else "x"
    elif isinstance(v, bool):
        o[path[-1]] = not v
    elif isinstance(v, (int, float)):
        o[path[-1]] = v + 1
    elif v is None:
        o[path[-1]] = "x"
    return d


class WholePackageTamperTests(unittest.TestCase):
    """Leaf-by-leaf tamper corpus for the Python verifier, mirroring
    tests/integration/whole-package-tamper.test.ts: flipping any single leaf
    value of a flagship package (except the embeddedKeyset, which is trust
    material resolved against the supplied trusted-keys anchor) must make
    verification fail under the package's trusted keys — except the
    KNOWN_UNCOVERED leaves below, which both verifiers accept BY DESIGN.
    The accepted flips must be EXACTLY the known-uncovered leaves present
    in the fixture: any other accepted flip fails the test, and a
    known-uncovered leaf that starts failing (because a verifier begins
    checking it) also fails the test, so the list cannot silently grow or
    go stale. (Two former entries — transparencyLog.leafHash and
    timestamp.tstInfo.version — were genuine gaps: the values were recorded
    but never compared. Both verifiers now compare them, so they are
    covered leaves and no longer appear in the list.)"""

    FIXTURES = (
        ("flagship", "flagship-package.json", "flagship-trusted-keys.json"),
        ("tsa", "v2-package-cms.json", "v2-package-cms-trusted-keys.json"),
    )

    # (pattern over the dot-joined leaf path, reason cited from the
    # verifier code) — mirrors KNOWN_UNCOVERED in
    # tests/integration/whole-package-tamper.test.ts.
    KNOWN_UNCOVERED = (
        (r"^timestamp\.cmsVerification(\.|$)",
         "the recorded CMS verification summary is informational only and is never trusted "
         "(aletheia_verify.py section 13b; core/verify-core.js mirrors it) — the token is "
         "verified from its DER bytes, not from this record"),
        (r"^saltedCommitments\.\d+\.(salt|hash|length)$",
         "salted commitments receive a structural check only: the committed value is not in "
         "the package by design (aletheia_verify.py section 13e; mirrored in "
         "core/verify-core.js), so a well-formed alternative salt/hash/length cannot be "
         "refuted offline"),
        (r"^timestampUnavailableReason$",
         "read only when the package carries no timestamp (section 13b); when a timestamp "
         "is present the value is never consulted, and when none is present it only feeds a "
         "warning message"),
        (r"^timestamp\.tstInfo\.tsa$",
         "a descriptive TSA name recorded alongside the token; it is outside the TSTInfo "
         "fields the verifiers compare against the token (version, policy, serial, genTime, "
         "nonce) and no trust decision reads it"),
    )

    def test_flipping_any_single_leaf_fails_verification(self):
        import json
        import re

        def known_uncovered(joined):
            for pattern, reason in self.KNOWN_UNCOVERED:
                if re.search(pattern, joined):
                    return reason
            return None

        root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tests", "fixtures")
        for sub, pkg_file, keys_file in self.FIXTURES:
            with open(os.path.join(root, sub, pkg_file)) as f:
                pkg = json.load(f)
            with open(os.path.join(root, sub, keys_file)) as f:
                trusted = json.load(f)
            baseline = av.verify_package(pkg, trusted_keys=trusted)
            self.assertTrue(baseline["valid"], "%s baseline must verify" % pkg_file)
            paths = [p for p in _leaf_paths(pkg) if p[0] != "embeddedKeyset"]
            self.assertGreater(len(paths), 200, "%s: only %d leaf paths" % (pkg_file, len(paths)))
            expected_accepted = sorted(
                ".".join(str(k) for k in p) for p in paths
                if known_uncovered(".".join(str(k) for k in p)) is not None)
            accepted = []
            for path in paths:
                report = av.verify_package(_tamper_leaf(pkg, path), trusted_keys=trusted)
                if report["valid"]:
                    accepted.append(".".join(str(k) for k in path))
            self.assertEqual(
                sorted(accepted), expected_accepted,
                "%s: accepted flips must be exactly the KNOWN_UNCOVERED leaves (%s); got: %s"
                % (pkg_file,
                   "; ".join("%s — %s" % (j, known_uncovered(j)) for j in expected_accepted),
                   ", ".join(accepted)))




class LineagePacketChainTests(unittest.TestCase):
    """RFC-074 LP-2 verifier parity: the Python chain walk runs the
    shared conformance vectors (tests/fixtures/lineage-packets/
    chain.json) and must return the recorded verdict, with the
    recorded error wording, on every case — the same fixture the
    server module and the JS offline verifier are tested against."""

    def test_shared_chain_vectors(self):
        import json

        here = os.path.dirname(os.path.abspath(__file__))
        fixture_path = os.path.join(here, "..", "..", "tests", "fixtures", "lineage-packets", "chain.json")
        with open(fixture_path, encoding="utf-8") as fh:
            fixture = json.load(fh)
        self.assertGreaterEqual(len(fixture["cases"]), 4)
        for case in fixture["cases"]:
            result = av.verify_lineage_packet_chain(case["packets"])
            self.assertEqual(result["ok"], case["expectedOk"], "%s: %s" % (case["name"], result["errors"]))
            if case["expectedErrorIncludes"] is not None:
                self.assertTrue(
                    any(case["expectedErrorIncludes"] in e for e in result["errors"]),
                    "%s: %s" % (case["name"], result["errors"]),
                )


if __name__ == "__main__":
    unittest.main(verbosity=2)
