# SPDX-License-Identifier: MPL-2.0
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
# Whole-package differential driver (F9): reads JSONL cases
# {"package": ..., "trustedKeys": ...} on stdin, writes one JSON line
# per case: {"valid": bool, "errors": [sorted failing check ids]}.
import json
import sys

sys.path.insert(0, "verifier/python")
import aletheia_verify as av  # noqa: E402

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    case = json.loads(line)
    report = av.verify_package(case["package"], trusted_keys=case.get("trustedKeys"))
    errors = sorted({c["id"] for c in report["checks"] if not c["ok"]})
    print(json.dumps({"valid": report["valid"], "errors": errors}))
