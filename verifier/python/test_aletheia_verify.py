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

    @classmethod
    def setUpClass(cls):
        import json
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

    def _token(self, resp_name):
        with open(os.path.join(self.FIXTURES, resp_name), "rb") as f:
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





class Phase2AnchoringTests(unittest.TestCase):
    """F6 (v23 Phase 2): C2SP checkpoint anchoring, Python mirror of the
    JS verifier test. Uses the shared conformance vector generated by the
    JS implementation (docs/spec/vectors/f6-anchored-*.json): both
    verifiers must agree on it."""

    def _load(self):
        import json
        here = os.path.dirname(os.path.abspath(__file__))
        root = os.path.join(here, "..", "..")
        with open(os.path.join(root, "docs", "spec", "vectors", "f6-anchored-package.json"), encoding="utf-8") as f:
            pkg = json.load(f)
        with open(os.path.join(root, "docs", "spec", "vectors", "f6-anchored-trusted-keys.json"), encoding="utf-8") as f:
            trusted = json.load(f)
        with open(os.path.join(root, "docs", "spec", "vectors", "f6-witness-vkey.txt"), encoding="utf-8") as f:
            vkey = f.read().strip()
        return pkg, trusted, vkey

    def test_anchored_package_verifies(self):
        pkg, trusted, vkey = self._load()
        report = av.verify_package(pkg, trusted_keys=trusted, witness_vkeys=[vkey])
        anch = [c for c in report["checks"] if c["id"] == "anchoring"]
        self.assertTrue(any(c["ok"] for c in anch), anch)
        self.assertFalse(any(not c["ok"] for c in anch), anch)

    def test_rewritten_checkpoint_fails(self):
        import copy
        pkg, trusted, vkey = self._load()
        pkg = copy.deepcopy(pkg)
        # Swap in a same-size checkpoint over a forged root (history
        # rewrite published as the later checkpoint): must be caught.
        note = pkg["anchoring"]["checkpointNote"]
        lines = note.split("\n")
        lines[2] = __import__("base64").b64encode(bytes(32)).decode()
        pkg["anchoring"]["publishedCheckpoint"] = {"note": "\n".join(lines), "consistencyProof": None}
        report = av.verify_package(pkg, trusted_keys=trusted, witness_vkeys=[vkey])
        anch = [c for c in report["checks"] if c["id"] == "anchoring"]
        self.assertTrue(any(not c["ok"] for c in anch), anch)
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
        self.assertEqual(report["warningClaims"], ["revocation", "synthetic", "timestamp"])
        self.assertEqual(report["unverifiedClaims"], [])

    def test_fail_closed_legacy_flagship_fails_on_revocation_and_timestamp(self):
        import copy
        report = av.verify_package(copy.deepcopy(self.original), trusted_keys=copy.deepcopy(self.original_keys),
                                   fail_closed=True)
        self.assertFalse(report["valid"])
        self.assertTrue(report["failClosed"])
        self.assertEqual(report["unverifiedClaims"], ["revocation", "timestamp"])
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





class Phase3RevocationTests(unittest.TestCase):
    """F7 (v23 Phase 3): three revocation outcomes, Python mirror of the
    JS verifier tests, over the SAME shared conformance vectors
    (docs/spec/vectors/f7-revocation-outcomes.json). Both verifiers must
    agree on every case."""

    def _load(self):
        import json
        here = os.path.dirname(os.path.abspath(__file__))
        root = os.path.join(here, "..", "..")
        with open(os.path.join(root, "docs", "spec", "vectors", "f7-revocation-outcomes.json"), encoding="utf-8") as f:
            return json.load(f)

    def test_all_vector_outcomes(self):
        vectors = self._load()
        keys, problems = av.load_trusted_keys(vectors["trustedKeys"])
        self.assertEqual(problems, [])
        for case in vectors["cases"]:
            entries, stmt_problems = av.load_revocation_statement(case["revocationStatement"], vectors["rootFingerprint"])
            if case["expected"]["outcome"] == "statement-invalid":
                self.assertTrue(stmt_problems, case["name"])
                continue
            self.assertEqual(stmt_problems, [], case["name"])
            res = av.revocation_outcome(case["envelope"], keys, entries, case["proofs"])
            self.assertEqual(res["outcome"], case["expected"]["outcome"], "%s: got %s/%s" % (case["name"], res["outcome"], res["reason"]))
            self.assertEqual(res["reason"], case["expected"]["reason"], case["name"])
            if "proofIncludes" in case["expected"]:
                self.assertIn(case["expected"]["proofIncludes"], res.get("proof", ""), case["name"])


class Phase3RenewalTests(unittest.TestCase):
    """F8 (v23 Phase 3): renewal verification, Python mirror. The renewal
    record is built with the same shapes the JS server module emits;
    timestamps here are TEST-ONLY JSON TSA tokens signed at test time."""

    def _record(self):
        import base64, hashlib
        b64u = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
        pkg = {"format": "aletheia.evidence-package/v1", "marker": "gev_f8"}
        tsa_secret = os.urandom(32)
        tsa_pk = av.ed25519_public_from_secret(tsa_secret)
        tsa_key_id = "ed25519:" + hashlib.sha256(tsa_pk).hexdigest()[:32]
        canonical_hash = av.hash_of(pkg)

        def layer(kind, prev_hash, new_hash, gen_time):
            core = {"format": av.RENEWAL_LAYER_FORMAT, "kind": kind, "renewedAt": gen_time,
                    "originalPackageHash": {"alg": "SHA-256", "value": "ab" * 32},
                    "originalCanonicalHash": {"alg": "SHA-256", "value": canonical_hash},
                    "previousRenewalHash": ({"alg": "SHA-256", "value": prev_hash} if prev_hash else None),
                    "newCanonicalHash": new_hash}
            core_hash = av.hash_of(core)
            tst = {"version": 1, "policy": "1.3.6.1.4.1.99999.1",
                   "messageImprint": {"hashAlgorithm": av.TSA_SHA256_OID, "hashedMessage": core_hash},
                   "serialNumber": "7", "genTime": gen_time, "nonce": None, "tsa": "TEST-ONLY TSA"}
            token = {"format": "aletheia.rfc3161-timestamp/v1", "tstInfo": tst,
                     "signatureB64u": b64u(av.ed25519_sign_for_tests(tsa_secret, av.canonicalize(tst).encode())),
                     "tsaKeyId": tsa_key_id, "tsaPublicKeyB64u": b64u(tsa_pk),
                     "tokenFormat": "aletheia-json-token/v1", "cmsVerification": "not-supported"}
            return dict(core, timestamp=token, timestampUnavailableReason=None), core_hash

        sha384 = __import__("hashlib").sha384(av.canonicalize(pkg).encode()).hexdigest()
        l1, h1 = layer("timestamp-renewal", None, None, "2026-12-01T01:00:00.000Z")
        l2, _ = layer("hash-tree-renewal", h1, {"alg": "SHA-384", "value": sha384}, "2026-12-01T02:00:00.000Z")
        record = {"format": av.RENEWAL_RECORD_FORMAT, "originalPackageHash": {"alg": "SHA-256", "value": "ab" * 32}, "layers": [l1, l2]}
        return pkg, record, b64u(tsa_pk)

    def test_renewal_verifies_and_tamper_fails(self):
        import copy
        pkg, record, tsa_pk = self._record()
        res = av.verify_renewal(pkg, record, pinned_tsa_public_keys=[tsa_pk])
        self.assertTrue(res["ok"], res["checks"])
        tampered = copy.deepcopy(pkg)
        tampered["marker"] = "gev_f9"
        self.assertFalse(av.verify_renewal(tampered, record, pinned_tsa_public_keys=[tsa_pk])["ok"])
        self.assertFalse(av.verify_renewal(pkg, record, pinned_tsa_public_keys=[])["ok"])




class Phase4ProfileTests(unittest.TestCase):
    """F9 (v23 Phase 4): frozen v3 vectors, profiles, verdicts — Python
    mirror of tests/unit/phase4-f9.test.ts over the SAME files."""

    def _root(self):
        here = os.path.dirname(os.path.abspath(__file__))
        return os.path.join(here, "..", "..")

    def test_all_v3_vectors(self):
        import copy, json
        with open(os.path.join(self._root(), "docs", "spec", "vectors", "v3-conformance-vectors.json"), encoding="utf-8") as f:
            vectors = json.load(f)
        self.assertGreaterEqual(vectors["count"], 200)
        for c in vectors["cases"]:
            report = av.verify_package(copy.deepcopy(c["package"]), trusted_keys=copy.deepcopy(c["trustedKeys"]), **dict(c.get("options") or {}))
            self.assertEqual(report["valid"], c["expect"]["valid"], c["id"])
            if "errorIncludes" in c["expect"]:
                joined = " ".join(ch["id"] + " " + ch["message"] for ch in report["checks"])
                self.assertIn(c["expect"]["errorIncludes"], joined, c["id"])
            self.assertEqual(len(report["oneLineVerdict"].split("\n")), 1, c["id"])
            self.assertTrue(report["plainReport"], c["id"])

    def test_strict_demo_pass_and_plain_v2_strict_fail(self):
        import copy, json
        root = self._root()
        with open(os.path.join(root, "docs", "spec", "vectors", "f9-strict-demo.json"), encoding="utf-8") as f:
            demo = json.load(f)
        report = av.verify_package(copy.deepcopy(demo["package"]), keyset_statement=demo["keyset"], root_fingerprint=demo["rootFingerprint"],
                                    revocation_statement=demo["revocationStatement"], revocation_list=demo["revocationList"],
                                    witness_vkeys=demo["witnessVkeys"], pinned_tsa_public_keys=demo["pinnedTsaPublicKeys"],
                                    profile="strict", now_ms=demo["strictNowMs"])
        self.assertTrue(report["valid"], [c for c in report["checks"] if not c["ok"]])
        self.assertEqual(report["verdict"], "PASS")
        self.assertEqual(report["warningCount"], 0)
        with open(os.path.join(root, "evidence", "v19", "conformance", "v2-001.json"), encoding="utf-8") as f:
            plain = json.load(f)
        with open(os.path.join(root, "evidence", "v19", "conformance", "trusted-keys.json"), encoding="utf-8") as f:
            trusted = json.load(f)
        strict_plain = av.verify_package(copy.deepcopy(plain), trusted_keys=copy.deepcopy(trusted), profile="strict")
        self.assertFalse(strict_plain["valid"])
        self.assertEqual(strict_plain["verdict"], "FAIL")
        self.assertEqual(strict_plain["warningCount"], 0)
        legacy = av.verify_package(copy.deepcopy(plain), trusted_keys=copy.deepcopy(trusted), profile="legacy")
        self.assertTrue(legacy["valid"])
        self.assertEqual(legacy["verdict"], "PASS WITH WARNINGS")


if __name__ == "__main__":
    unittest.main(verbosity=2)

if __name__ == "__main__":
    unittest.main(verbosity=2)
