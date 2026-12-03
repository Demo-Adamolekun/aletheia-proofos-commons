// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS — crypto provider seam for the shared verification core.
//
// The verification core (verify-core.js, cms.js) needs a WebCrypto
// SubtleCrypto implementation. Node.js 22 and current browsers provide one
// as globalThis.crypto.subtle, and that remains the default: when no
// provider has been injected, getSubtle() returns exactly what the core
// used before this seam existed, and behaviour is unchanged.
//
// Runtimes without WebCrypto (for example the Hermes JavaScript engine
// used by React Native) can inject a specification-compatible provider
// before any core module runs:
//
//   import { setSubtleProvider } from "./subtle.js";
//   setSubtleProvider({ subtle: mySubtleImplementation });
//
// The injected object is treated as an opaque SubtleCrypto: the core only
// calls digest / importKey / verify on it, exactly as it does on the
// platform implementation. Injecting a provider changes WHERE the
// cryptography executes, never WHAT is verified — the verification rules
// in verify-core.js and cms.js are untouched by this seam, and a provider
// that returns wrong results produces failed verifications, not weaker
// ones. Conformance of any non-platform provider is established by the
// shared differential harness against the specification
// (docs/EVIDENCE_FORMAT.md), not by this module.
//
// setSubtleProvider(null) restores the platform default.

/** @type {{ subtle: SubtleCrypto } | null} */
let injectedProvider = null;

/**
 * Inject a crypto provider for the shared verification core, or restore
 * the platform default by passing null. Must be called before the first
 * verification if it is called at all; the core reads the provider at
 * call time, so injecting after a verification has run is possible but
 * is a caller error the core does not attempt to police.
 *
 * @param {{ subtle: SubtleCrypto } | null} provider
 */
export function setSubtleProvider(provider) {
  if (provider !== null && (typeof provider !== "object" || provider.subtle === undefined)) {
    throw new Error("setSubtleProvider: provider must be null or an object with a subtle property");
  }
  injectedProvider = provider;
}

/**
 * The SubtleCrypto implementation the core should use right now: the
 * injected provider's subtle when one is set, otherwise the platform's
 * globalThis.crypto.subtle. Throws when neither exists: a verifier with
 * no cryptography available must fail closed with an explicit error,
 * never proceed. (cms.js catches this throw and rethrows its own coded
 * CMS_WEBCRYPTO_UNAVAILABLE error, preserving its existing contract.)
 *
 * @returns {SubtleCrypto}
 */
export function getSubtle() {
  if (injectedProvider !== null) return injectedProvider.subtle;
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) {
    throw new Error(
      "WEBCRYPTO_UNAVAILABLE: no SubtleCrypto implementation is available " +
        "(no provider injected via setSubtleProvider, and globalThis.crypto.subtle is missing)",
    );
  }
  return subtle;
}
