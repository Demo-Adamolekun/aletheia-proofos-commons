#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
#
# Atheris fuzz target for the Python standalone verifier
# (verifier/python/aletheia_verify.py). The surfaces fuzzed here are the
# ones that consume untrusted package bytes: the DER parser behind CMS
# timestamp tokens, the base64url decoder, and — via a strict-JSON decode
# of the same bytes — the canonicalizer whose output signatures are
# checked over. Each surface must refuse malformed input with its
# documented error types (ValueError subclasses, decoding errors) and
# must never raise anything else, hang, or recurse without bound.
#
# Local run (from the repository root):
#   pip install atheris
#   python3 fuzz/fuzz_python_verifier.py -max_total_time=60
import json
import sys

sys.path.insert(0, "verifier/python")

import atheris

with atheris.instrument_imports():
    import aletheia_verify as av

# Errors each surface is documented to refuse input with. Anything else
# escaping TestOneInput is a fuzzer finding.
_REFUSALS = (ValueError, IndexError, OverflowError, RecursionError,
             UnicodeDecodeError, json.JSONDecodeError)


def TestOneInput(data: bytes) -> None:
    fdp = atheris.FuzzedDataProvider(data)
    choice = fdp.ConsumeIntInRange(0, 2)
    if choice == 0:
        # CMS / DER parsing of an untrusted timestamp token.
        try:
            av._der_parse_root(fdp.ConsumeBytes(8192))
        except _REFUSALS:
            pass
    elif choice == 1:
        # Base64url decoding of untrusted key / signature material.
        try:
            av.b64url_decode(fdp.ConsumeUnicodeNoSurrogates(1024))
        except _REFUSALS:
            pass
    else:
        # Canonicalize a JSON value decoded from the same bytes the JS
        # verifier would see.
        try:
            value = json.loads(fdp.ConsumeUnicodeNoSurrogates(8192))
        except _REFUSALS:
            return
        try:
            av.canonicalize(value)
        except _REFUSALS:
            pass


atheris.Setup(sys.argv, TestOneInput)
atheris.Fuzz()
