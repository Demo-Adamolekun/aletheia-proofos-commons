// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Installs the production crypto provider into the shared
// verification seam (core/subtle.js) before any core module verifies.
// The app runs one crypto path on every platform — the
// conformance-tested mobile provider — because §50 conformance
// requires a single, differentially-tested implementation per surface;
// the harness in mobile/conformance/ is the evidence that this
// provider and platform WebCrypto agree claim-for-claim.
//
// Verification only: installing a provider changes where the
// cryptography executes, never what is verified, and nothing in this
// app authorizes anything.
//
// Outstanding integration requirement (recorded in
// mobile/docs/crypto-provider-decision.md): on runtimes without a
// WHATWG-conformant TextDecoder (Hermes), one must be installed
// before the core is imported. That polyfill decision belongs to the
// M1 device half / M4 and is not faked here.

import { setSubtleProvider } from "../../../core/subtle.js";
import { createMobileSubtle } from "../crypto/subtle-provider.mjs";

let installed = false;

export function installVerificationProvider() {
  if (installed) return;
  setSubtleProvider({ subtle: createMobileSubtle() });
  installed = true;
}
