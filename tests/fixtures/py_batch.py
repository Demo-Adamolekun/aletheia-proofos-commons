"""Batch driver used by tests/integration/cross-implementation.test.ts.

Reads a JSON array of cases from argv[1] and prints a JSON array of results computed by the
independent Python implementation in verifier/python/aletheia_verify.py.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "verifier", "python"))
import aletheia_verify as av  # noqa: E402


def run(case):
    kind = case["kind"]
    if kind == "decide":
        return av.canonicalize(av.decide(case["snapshot"], case["policy"]))
    if kind == "canon":
        try:
            return av.canonicalize(case["value"])
        except av.CanonicalizationError:
            return "ERROR"
    if kind == "scan":
        return av.canonicalize(av.scan_for_evidence(case["text"]))
    raise ValueError(kind)


with open(sys.argv[1], "r", encoding="utf-8") as f:
    cases = json.load(f)
print(json.dumps([run(c) for c in cases]))
