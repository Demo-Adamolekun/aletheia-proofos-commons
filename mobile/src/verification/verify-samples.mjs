// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// verify-samples.mjs — Phase One M4: the app's verification runner.
//
// Platform-neutral (no React Native, no Node imports): the Verify tab
// calls these functions with the bundled sample data wired in by
// samples.mjs, and the CI unit suite (tests/unit/mobile-m4-verify
// .test.ts) calls the very same functions with the same corpus files
// loaded from disk — one implementation, exercised in CI exactly as
// the app runs it, through the production mobile crypto provider
// installed into the shared seam (core/subtle.js) by
// install-provider.mjs.
//
// Everything here is verification and replay only. Nothing in this
// module — or in this app — authorizes, approves, or executes
// anything.
//
// The four tampers mirror, operation for operation, the web
// verification laboratory's (web/src/pages/Verify.tsx), which the
// repository's own tests pin against this same flagship fixture
// (tests/unit/verify-lab.test.ts): the flow manufactures no failures —
// it applies a change to a copy and reports what the verifier says.

import {
  EvidenceJsonError,
  RESULT_LIMITS,
  decodeEvidenceBytes,
  parseEvidenceJson,
  verifyPackage,
} from "../../../core/verify-core.js";

export { EvidenceJsonError, RESULT_LIMITS };

/** The bundled sample packages the Verify tab can run, with the trust
 *  material each one is verified against. Paths are relative to
 *  mobile/conformance/corpus/ — the pinned corpus is the single
 *  source; samples.mjs wires the same files into the app bundle, and
 *  the CI suite loads them from these paths. The flagship's timestamp
 *  authority is a DEMONSTRATION (test) TSA root: labelled as such at
 *  the point of use, and recorded in every report it anchors. */
export const SAMPLES = [
  {
    id: "flagship",
    packageFile: "flagship/flagship-package.json",
    trustedKeysFile: "flagship/flagship-trusted-keys.json",
    tsaManifestFile: "flagship/tsa-manifest.json",
    demonstrationTsa: true,
  },
  {
    id: "explorer-valid",
    packageFile: "explorer/valid-package.json",
    trustedKeysFile: "explorer/valid-trusted-keys.json",
    tsaManifestFile: null,
    demonstrationTsa: false,
  },
  {
    id: "explorer-tampered",
    packageFile: "explorer/tampered-package.json",
    trustedKeysFile: "explorer/valid-trusted-keys.json",
    tsaManifestFile: null,
    demonstrationTsa: false,
  },
  {
    id: "explorer-revoked",
    packageFile: "explorer/valid-package.json",
    trustedKeysFile: "explorer/revoked-trusted-keys.json",
    tsaManifestFile: null,
    demonstrationTsa: false,
  },
];

export function sampleById(id) {
  return SAMPLES.find((s) => s.id === id);
}

/** Deep copy of a parsed evidence package. Packages are strict JSON
 *  (integers only, no undefined/functions), so a JSON round-trip is an
 *  exact copy — and unlike structuredClone it exists on every
 *  JavaScript runtime this app targets. A tamper run must never
 *  mutate the bundled sample. */
export function clonePackage(pkg) {
  return JSON.parse(JSON.stringify(pkg));
}

/** Strictly decode and parse evidence-package bytes — the same entry
 *  point the command-line verifier uses. Malformed input raises
 *  EvidenceJsonError; callers surface it as a failed "format.json"
 *  result, never as a crash. This is the surface a future
 *  import-your-own-package flow lands on. */
export function parsePackageBytes(bytes) {
  return parseEvidenceJson(decodeEvidenceBytes(bytes));
}

/** Run the shared verification core on one package, exactly as the
 *  command-line verifier invokes it (deterministic replay on; strict
 *  fail-closed mode and the out-of-band TSA root pin passed through).
 *  Which crypto provider executes is the seam's business — the app
 *  installs the conformance-tested mobile provider at startup. */
export async function verifySample(pkg, { trustedKeys, tsaRootFingerprint, failClosed } = {}) {
  return verifyPackage(pkg, {
    trustedKeys,
    replay: true,
    failClosed: !!failClosed,
    ...(typeof tsaRootFingerprint === "string" && tsaRootFingerprint.length > 0
      ? { tsaRootFingerprint }
      : {}),
  });
}

/** The four tampers, mirroring the web laboratory's. `expectedCheck`
 *  is the check id the verifier reports for the change — the CI suite
 *  pins all four against the flagship fixture. */
export const TAMPERS = [
  {
    id: "character",
    expectedCheck: "contents",
    apply(pkg) {
      const hash = Object.keys(pkg.contents)[0];
      if (hash === undefined) return;
      const body = pkg.contents[hash] ?? "";
      pkg.contents[hash] = `${body.startsWith("X") ? "Y" : "X"}${body.slice(1)}`;
    },
  },
  {
    id: "signature",
    expectedCheck: "manifest.signature",
    apply(pkg) {
      const other = pkg.records.evaluations[0];
      if (other) pkg.manifest.signature.value = other.signature.value;
    },
  },
  {
    id: "drop-event",
    expectedCheck: "chain.head",
    apply(pkg) {
      pkg.records.events.splice(pkg.records.events.length - 1, 1);
    },
  },
  {
    id: "revocation-entry",
    expectedCheck: "revocation.binding",
    apply(pkg) {
      pkg.revocationList.entries = [
        {
          keyId: "ed25519:00000000000000000000000000000000",
          revokedAt: "2026-11-21T12:00:00.000Z",
          reason: "Added in the AgentCounselor verification flow",
        },
      ];
    },
  },
];

/** Apply one tamper to a deep copy of a package and return the copy.
 *  The input is never mutated. */
export function applyTamper(pkg, tamperId) {
  const tamper = TAMPERS.find((t) => t.id === tamperId);
  if (!tamper) throw new Error(`unknown tamper: ${tamperId}`);
  const copy = clonePackage(pkg);
  tamper.apply(copy);
  return copy;
}

/** The report's checks, reduced to the five distinct claims a
 *  reviewer must not conflate — signature validity, signer trust,
 *  integrity, replay, and independent anchoring are separate facts; a
 *  package can pass one and fail another. Ported from the web
 *  verification page's reduction (web/src/pages/Verify.tsx) so every
 *  surface summarises a report the same way. Returns i18n keys from
 *  the shared generated locale files; the screen renders them.
 *  (The web page additionally appends an overall row; here the
 *  screen's verdict line carries the overall result.) */
export function statusRows(report) {
  const byId = new Map();
  for (const c of report.checks) byId.set(c.id, [...(byId.get(c.id) ?? []), c]);
  const hasError = (...ids) => ids.some((id) => (byId.get(id) ?? []).some((c) => c.severity === "error"));
  const hasPass = (...ids) => ids.some((id) => (byId.get(id) ?? []).some((c) => c.severity === "info"));
  const hasWarn = (...ids) => ids.some((id) => (byId.get(id) ?? []).some((c) => c.severity === "warning"));
  const hasAny = (...ids) => ids.some((id) => byId.has(id));
  const rows = [];
  // Signature: the manifest's own signature, and every signed record's.
  if (hasError("manifest.signature", "signatures"))
    rows.push({ id: "signature", tone: "block", labelKey: "verify.statusSignature", textKey: "verify.signatureInvalid" });
  else if (hasPass("manifest.signature", "signatures"))
    rows.push({ id: "signature", tone: "pass", labelKey: "verify.statusSignature", textKey: "verify.signatureValid" });
  else rows.push({ id: "signature", tone: "neutral", labelKey: "verify.statusSignature", textKey: "verify.incomplete" });
  // Signer: trusted keys file vs the keyset embedded in the package,
  // which anyone who forged the package could have written.
  if (hasError("trust", "trust.keys"))
    rows.push({ id: "signer", tone: "block", labelKey: "verify.statusSigner", textKey: "verify.signerNotTrusted" });
  else if (report.trust === "embedded-keys-UNTRUSTED" || hasWarn("trust"))
    rows.push({ id: "signer", tone: "neutral", labelKey: "verify.statusSigner", textKey: "verify.signerNotTrusted" });
  else if (hasPass("trust.keys"))
    rows.push({ id: "signer", tone: "pass", labelKey: "verify.statusSigner", textKey: "verify.signerTrusted" });
  else rows.push({ id: "signer", tone: "neutral", labelKey: "verify.statusSigner", textKey: "verify.incomplete" });
  // Integrity: structure, manifest coverage, hashes, chain, contents.
  const integrityIds = [
    "format",
    "format.collections",
    "manifest.schema",
    "manifest.coverage",
    "manifest.entries",
    "chain",
    "chain.head",
    "contents",
    "matter.binding",
    "ledger",
    "policy",
    "attestation",
  ];
  if (hasError(...integrityIds))
    rows.push({ id: "integrity", tone: "block", labelKey: "verify.statusIntegrity", textKey: "verify.integrityFailed" });
  else if (hasPass(...integrityIds))
    rows.push({ id: "integrity", tone: "pass", labelKey: "verify.statusIntegrity", textKey: "verify.integrityValid" });
  else rows.push({ id: "integrity", tone: "neutral", labelKey: "verify.statusIntegrity", textKey: "verify.incomplete" });
  // Replay: each recorded authorization decision re-derived from its inputs.
  if (hasError("evaluations", "replays"))
    rows.push({ id: "replay", tone: "block", labelKey: "verify.statusReplay", textKey: "verify.failed" });
  else if (hasPass("evaluations"))
    rows.push({ id: "replay", tone: "pass", labelKey: "verify.statusReplay", textKey: "verify.replayOk" });
  else rows.push({ id: "replay", tone: "neutral", labelKey: "verify.statusReplay", textKey: "verify.replayNotRun" });
  // Independent anchoring: a transparency-log inclusion proof and/or a
  // timestamp whose root was pinned out of band. Warnings here mean
  // "not anchored", not "invalid".
  if (hasPass("timestamp", "transparency") && !hasWarn("timestamp", "transparency"))
    rows.push({ id: "anchoring", tone: "pass", labelKey: "verify.statusAnchoring", textKey: "verify.anchored" });
  else if (hasAny("timestamp", "transparency") || hasWarn("timestamp", "transparency"))
    rows.push({ id: "anchoring", tone: "neutral", labelKey: "verify.statusAnchoring", textKey: "verify.notAnchored" });
  else rows.push({ id: "anchoring", tone: "neutral", labelKey: "verify.statusAnchoring", textKey: "verify.notAnchored" });
  return rows;
}

/** Assemble the shareable verification report: the core report in the
 *  command-line verifier's JSON shape (report + limits), plus the
 *  facts Phase One requires on every report — the app and its
 *  version, the sample, the mode (strict state is printed, per the
 *  documented default decision), the trust material the run relied on
 *  (file names and the TSA pin, so a historical report is read against
 *  the trust material as of its run), and when it ran. */
export function buildReport({ sampleId, tamperId = null, report, failClosed, trustMaterial, appVersion, verifiedAt }) {
  return {
    ...report,
    limits: RESULT_LIMITS,
    app: { name: "AgentCounselor", version: appVersion },
    sample: sampleId,
    tamper: tamperId,
    mode: failClosed ? "strict (fail-closed)" : "ordinary (educational — some checks reported as warnings)",
    trustMaterial,
    verifiedAt,
  };
}
