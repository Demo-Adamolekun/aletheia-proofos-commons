#!/usr/bin/env python3
"""Tamper with a downloaded Aletheia evidence package so verification must fail.

Usage:
    python3 tamper-evidence.py <package.json> <tampered.json>

The script reads an evidence package, changes one signed fact inside it
(the first evaluation's recorded decision, or, if there is none, the first
consent's subject name), and writes the result. The output is still valid
JSON — only the signed content has changed — so a verifier must report the
package as invalid (signature / integrity failure), not as unreadable.

This is the tamper-detection demonstration for the licensing scenario
(examples/licensing-decision/README.md, step 13). It never touches the
original file: it writes a new file. All input is treated as untrusted data;
nothing here is executed and no network access is used.

Exit codes: 0 tampered copy written; 2 usage error; 1 the package has no
mutable signed fact to change (nothing tampered).
"""

import json
import sys


def tamper(pkg: dict) -> str:
    """Change one signed fact. Returns a description of what changed."""
    records = pkg.get("records")
    if not isinstance(records, dict):
        raise ValueError("package has no records object")

    evaluations = records.get("evaluations")
    if isinstance(evaluations, list) and evaluations:
        first = evaluations[0]
        if isinstance(first, dict) and isinstance(first.get("payload"), dict):
            payload = first["payload"]
            old = payload.get("decision")
            new = "DENY" if old == "PERMIT" else "PERMIT"
            payload["decision"] = new
            return f"evaluation {payload.get('evaluationId', '?')}: decision {old!r} -> {new!r}"

    consents = records.get("consents")
    if isinstance(consents, list) and consents:
        first = consents[0]
        if isinstance(first, dict):
            old = first.get("subjectName")
            first["subjectName"] = "Tampered Name (not the original subject)"
            return f"consent {first.get('id', '?')}: subjectName {old!r} -> 'Tampered Name (not the original subject)'"

    raise ValueError("package has no evaluation or consent to tamper with")


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[1] in ("-h", "--help"):
        print(__doc__.strip().split("\n\n")[0])
        print()
        print("Usage:")
        print(f"    python3 {argv[0]} <package.json> <tampered.json>")
        return 0
    if len(argv) != 3:
        print(f"usage: {argv[0]} <package.json> <tampered.json>", file=sys.stderr)
        return 2
    src, dst = argv[1], argv[2]
    if src == dst:
        print("refusing to overwrite the input file; choose a different output path", file=sys.stderr)
        return 2
    with open(src, "r", encoding="utf-8") as f:
        pkg = json.load(f)
    try:
        what = tamper(pkg)
    except ValueError as e:
        print(f"nothing tampered: {e}", file=sys.stderr)
        return 1
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(pkg, f, indent=2)
        f.write("\n")
    print(f"tampered: {what}")
    print(f"wrote {dst} (original {src} untouched)")
    print("Verify the tampered copy on the Verify page: it must report Not valid.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
