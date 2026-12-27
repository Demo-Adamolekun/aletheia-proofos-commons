// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Jazzer.js fuzz target for the two pure transforms every verification
// applies to a parsed evidence package: canonicalization (the byte form
// signatures are checked over) and the Source Manifest problem check
// (RFC-063). For any value the strict parser accepts, canonicalize must
// either produce canonical bytes or refuse with CanonicalizationError,
// and sourceManifestProblems must return a list — neither may throw
// anything else on adversarial structure (deep nesting, duplicate-shaped
// objects, exotic keys).
//
// Local run (from the repository root):
//   npm install --no-save @jazzer.js/core
//   npx jazzer fuzz/canonical-manifest.fuzz.js -- -max_total_time=60
import { CanonicalizationError, canonicalize } from "../core/canonical.js";
import { sourceManifestProblems } from "../core/source-manifest.js";
import { EvidenceJsonError, decodeEvidenceBytes, parseEvidenceJson } from "../core/verify-core.js";

/**
 * @param {Buffer} data Fuzzer-provided input bytes.
 */
export function fuzz(data) {
  let value;
  try {
    value = parseEvidenceJson(decodeEvidenceBytes(data));
  } catch (err) {
    if (err instanceof EvidenceJsonError) return;
    throw err;
  }
  try {
    canonicalize(value);
  } catch (err) {
    if (err instanceof CanonicalizationError) return;
    throw err;
  }
  const problems = sourceManifestProblems(value);
  if (!Array.isArray(problems)) {
    throw new Error("sourceManifestProblems did not return a list");
  }
}
