// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// samples.mjs — the app-side wiring of the bundled sample packages.
//
// The sample bytes are the pinned conformance corpus
// (mobile/conformance/corpus/): the same files the conformance
// harness SHA-256-verifies on every CI run, bundled by Metro as JSON
// modules — one source, no second copy to drift. Which samples exist
// and which trust material each is verified against is defined once,
// in verify-samples.mjs (SAMPLES); this module only supplies the
// bundled data for those descriptors.
//
// Every load returns fresh deep copies: a tamper run mutates its
// copy, never the bundled sample.
//
// The flagship's TSA root fingerprint is read from the corpus's
// tsa-manifest.json (fingerprints.rootCa) — the DEMONSTRATION/test
// TSA PKI's root, labelled DEMONSTRATION at the point of use. It is a
// test anchor, never a production trust anchor.

import flagshipPackage from "../../conformance/corpus/flagship/flagship-package.json";
import flagshipTrustedKeys from "../../conformance/corpus/flagship/flagship-trusted-keys.json";
import flagshipTsaManifest from "../../conformance/corpus/flagship/tsa-manifest.json";
import explorerRevokedTrustedKeys from "../../conformance/corpus/explorer/revoked-trusted-keys.json";
import explorerTamperedPackage from "../../conformance/corpus/explorer/tampered-package.json";
import explorerValidPackage from "../../conformance/corpus/explorer/valid-package.json";
import explorerValidTrustedKeys from "../../conformance/corpus/explorer/valid-trusted-keys.json";
import { clonePackage } from "./verify-samples.mjs";

const DATA = {
  flagship: {
    pkg: flagshipPackage,
    trustedKeys: flagshipTrustedKeys,
    tsaRootFingerprint: flagshipTsaManifest.fingerprints.rootCa,
  },
  "explorer-valid": {
    pkg: explorerValidPackage,
    trustedKeys: explorerValidTrustedKeys,
    tsaRootFingerprint: undefined,
  },
  "explorer-tampered": {
    pkg: explorerTamperedPackage,
    trustedKeys: explorerValidTrustedKeys,
    tsaRootFingerprint: undefined,
  },
  "explorer-revoked": {
    pkg: explorerValidPackage,
    trustedKeys: explorerRevokedTrustedKeys,
    tsaRootFingerprint: undefined,
  },
};

/** Load one bundled sample (see SAMPLES in verify-samples.mjs) with
 *  its trust material: `{ pkg, trustedKeys, tsaRootFingerprint }`,
 *  freshly deep-copied on every call. */
export function loadSample(id) {
  const d = DATA[id];
  if (!d) throw new Error(`unknown sample: ${id}`);
  return {
    pkg: clonePackage(d.pkg),
    trustedKeys: clonePackage(d.trustedKeys),
    tsaRootFingerprint: d.tsaRootFingerprint,
  };
}
