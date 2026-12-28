// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Jazzer.js fuzz target for the standalone verifier's evidence-package
// parser — core/verify-core.js, the exact code verifier/aletheia-verify.mjs
// runs on untrusted evidence packages. The parser is a trust boundary:
// for arbitrary bytes it must either decode and parse, or refuse with
// EvidenceJsonError. Any other exception, a hang, or unbounded memory
// growth on adversarial input is a finding.
//
// Local run (from the repository root):
//   npm install --no-save @jazzer.js/core
//   npx jazzer fuzz/verify-json.fuzz.js -- -max_total_time=60
import { EvidenceJsonError, decodeEvidenceBytes, parseEvidenceJson } from "../core/verify-core.js";

/**
 * @param {Buffer} data Fuzzer-provided input bytes.
 */
export function fuzz(data) {
  let text;
  try {
    text = decodeEvidenceBytes(data);
  } catch (err) {
    if (err instanceof EvidenceJsonError) return;
    throw err;
  }
  try {
    parseEvidenceJson(text);
  } catch (err) {
    if (err instanceof EvidenceJsonError) return;
    throw err;
  }
}
