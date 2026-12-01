#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Tests for verifier/python/merkle_log.py — the Python mirror of core/merkle-log.js.
Run: python3 -I verifier/python/test_merkle_log.py
Exit 0 only if every case passes."""
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])

from merkle_log import (  # noqa: E402
    consistency_proof,
    inclusion_proof,
    merkle_root,
    verify_consistency,
    verify_inclusion,
)


def main() -> int:
    failures = 0
    for n in range(1, 41):
        leaves = [("leaf-%d" % i).encode() for i in range(n)]
        root = merkle_root(leaves)
        for idx in range(n):
            proof = inclusion_proof(leaves, idx, n)
            if not verify_inclusion(leaves[idx], idx, n, proof, root):
                print("FAIL inclusion", n, idx)
                failures += 1
            if proof:
                tampered = list(proof)
                tampered[0] = bytes([tampered[0][0] ^ 1]) + tampered[0][1:]
                if verify_inclusion(leaves[idx], idx, n, tampered, root):
                    print("FAIL inclusion tamper not detected", n, idx)
                    failures += 1
        for first in range(1, n):
            first_root = merkle_root(leaves[:first])
            proof = consistency_proof(leaves, first, n)
            if not verify_consistency(proof, first_root, root):
                print("FAIL consistency", n, first)
                failures += 1
            tampered = {"first": proof["first"], "second": proof["second"],
                        "nodes": [dict(x) for x in proof["nodes"]]}
            tampered["nodes"][0]["hash"] = "00" * 32
            if verify_consistency(tampered, first_root, root):
                print("FAIL consistency tamper not detected", n, first)
                failures += 1
    print("merkle_log tests: %s" % ("PASS" if failures == 0 else "%d FAILURES" % failures))
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
