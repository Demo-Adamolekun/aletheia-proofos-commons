"""Batch mode for whole-package differential testing.

Reads JSON lines {"doc": ..., "opts": {...}} on stdin and writes one JSON line
{"valid": bool, "errors": [check ids], "warnings": [check ids]} per input,
with the id sets sorted and de-duplicated. This is the whole-package analogue
of scripts/python-differential-driver.py (which drives only the decision /
canonical / scan primitives): it runs THIS repository's independent Python
verifier (aletheia_verify.verify_package) over complete evidence packages.

`opts` uses the Node verifier's option names (core/verify-core.js), mapped
here onto verify_package's keyword arguments:

    trustedKeys       -> trusted_keys        (parsed trusted-keys document)
    fingerprints      -> fingerprints
    allowEmbeddedKeys -> allow_embedded_keys
    replay            -> replay              (replay=False == CLI --no-replay)
    failClosed        -> fail_closed         (CLI --fail-closed)
    revocationList    -> revocation_list
    tsaRootFingerprint-> tsa_root_fingerprint
    rootFingerprint   -> root_fingerprint
    keysetStatement   -> keyset_statement

The result shape is the normalised form both sides are compared in by
scripts/whole-package-differential.mjs: the verdict is `valid`, and the code
sets are the report's check ids split by severity (error / warning). Under
fail_closed the Python verifier re-issues warnings as errors exactly like the
Node verifier, so the split is taken from the finished report.
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aletheia_verify as av  # noqa: E402


def run(job):
    doc = job["doc"]
    opts = job.get("opts") or {}
    res = av.verify_package(
        doc,
        trusted_keys=opts.get("trustedKeys"),
        fingerprints=opts.get("fingerprints"),
        allow_embedded_keys=bool(opts.get("allowEmbeddedKeys", False)),
        replay=opts.get("replay", True),
        revocation_list=opts.get("revocationList"),
        tsa_root_fingerprint=opts.get("tsaRootFingerprint"),
        keyset_statement=opts.get("keysetStatement"),
        root_fingerprint=opts.get("rootFingerprint"),
        fail_closed=bool(opts.get("failClosed", False)),
    )
    return {
        "valid": res["valid"],
        "errors": sorted({c["id"] for c in res["checks"] if c["severity"] == "error"}),
        "warnings": sorted({c["id"] for c in res["checks"] if c["severity"] == "warning"}),
    }


def main():
    for line in sys.stdin:
        if not line.strip():
            continue
        print(json.dumps(run(json.loads(line))), flush=True)


if __name__ == "__main__":
    main()
