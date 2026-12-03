#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// generate-phase3-vectors.mjs — F7 (v23 Phase 3) conformance vectors.
//
// Generates docs/spec/vectors/f7-revocation-outcomes.json: the three
// revocation outcomes (valid / valid-before-compromise / invalid) as
// shared vectors for BOTH verifiers. All keys are TEST-ONLY, generated
// at generation time; only public keys, signatures and tokens are
// written out — private keys are never written anywhere.
//
// Run once by hand (not in CI): node scripts/generate-phase3-vectors.mjs
import { createHash, generateKeyPairSync, sign as edSign } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../core/canonical.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const b64u = (buf) => Buffer.from(buf).toString("base64url");
const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

function testKey() {
  const pair = generateKeyPairSync("ed25519");
  const raw = Buffer.from(pair.publicKey.export({ format: "jwk" }).x, "base64url");
  const fingerprint = sha256Hex(raw);
  return { priv: pair.privateKey, raw, fingerprint, keyId: `ed25519:${fingerprint.slice(0, 32)}`, publicKey: raw.toString("base64url") };
}
const meta = (k) => ({ keyId: k.keyId, alg: "Ed25519", publicKey: k.publicKey, fingerprint: k.fingerprint, status: "active", validFrom: "2026-01-01T00:00:00.000Z", validUntil: null });

const rootKey = testKey();
const workKey = testKey();
const checkpointKey = testKey();
const tsaKey = testKey();

const SIGNATURE_DOMAIN = "aletheia-proofos/v1/signature\n";
const KEYSET_DOMAIN = "aletheia-proofos/v1/keyset\n";
const REVOCATION_STATEMENT_FORMAT = "aletheia.revocation-statement/v1";

const payload = { schema: "aletheia.release-gate-evaluation/v1", evaluationId: "gev_f7_vector", decision: "deny" };
const signedAt = "2026-02-01T00:00:00.000Z";
const envelope = (() => {
  const msg = new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg: "Ed25519", keyId: workKey.keyId, payload, signedAt }));
  return { payload, signature: { alg: "Ed25519", keyId: workKey.keyId, signedAt, value: b64u(edSign(null, msg, workKey.priv)) } };
})();
const envelopeHash = sha256Hex(canonicalize(envelope));

function statement(entries, issuedAt = "2026-06-15T00:00:00.000Z") {
  const p = { schema: REVOCATION_STATEMENT_FORMAT, format: REVOCATION_STATEMENT_FORMAT, issuer: "TEST-ONLY", issuedAt, rootPublicKey: rootKey.publicKey, entries };
  const msg = new TextEncoder().encode(KEYSET_DOMAIN + canonicalize({ alg: "Ed25519", keyId: rootKey.keyId, payload: p, purpose: "keyset", signedAt: issuedAt }));
  return { format: REVOCATION_STATEMENT_FORMAT, issuer: "TEST-ONLY", issuedAt, rootFingerprint: rootKey.fingerprint, rootPublicKey: rootKey.publicKey, entries, signature: { alg: "Ed25519", keyId: rootKey.keyId, signedAt: issuedAt, value: b64u(edSign(null, msg, rootKey.priv)), purpose: "keyset" } };
}
const COMPROMISED_AFTER = "2026-06-01T00:00:00.000Z";
const revokedEntry = { keyId: workKey.keyId, compromisedAfter: COMPROMISED_AFTER, revokedAt: "2026-06-15T00:00:00.000Z", reason: "TEST-ONLY vector: key compromise" };
const legacyEntry = { keyId: workKey.keyId, compromisedAfter: null, revokedAt: "2026-06-15T00:00:00.000Z", reason: "TEST-ONLY vector: legacy revocation without compromisedAfter" };

function tsaToken(genTime) {
  const tstInfo = { version: 1, policy: "1.3.6.1.4.1.99999.1", messageImprint: { hashAlgorithm: "2.16.840.1.101.3.4.2.1", hashedMessage: envelopeHash }, serialNumber: "7", genTime, nonce: null, tsa: "TEST-ONLY TSA" };
  const sig = edSign(null, new TextEncoder().encode(canonicalize(tstInfo)), tsaKey.priv);
  return { format: "aletheia.rfc3161-timestamp/v1", tstInfo, signatureB64u: b64u(sig), tsaKeyId: tsaKey.keyId, tsaPublicKeyB64u: tsaKey.publicKey, tokenFormat: "aletheia-json-token/v1", cmsVerification: "not-supported" };
}
const tsaProof = (genTime) => ({ type: "tsa", token: tsaToken(genTime), pinnedTsaPublicKeyB64u: tsaKey.publicKey });

function checkpointProof() {
  const origin = "aletheia-proofos/transparency-log";
  const leafBytes = new TextEncoder().encode(canonicalize({ recordHash: envelopeHash, recordId: "gev_f7_vector", recordKind: "gate_evaluation" }));
  const leafHash = createHash("sha256").update(Buffer.concat([Buffer.from([0]), Buffer.from(leafBytes)])).digest();
  const text = `${origin}\n1\n${leafHash.toString("base64")}\naletheia-timestamp 2026-05-15T00:00:00.000Z\n`;
  const keyId = createHash("sha256").update(Buffer.concat([Buffer.from(origin, "utf8"), Buffer.from([0x0a, 0x01]), checkpointKey.raw])).digest().subarray(0, 4);
  const sig = edSign(null, new TextEncoder().encode(text), checkpointKey.priv);
  const note = `${text}\n— ${origin} ${Buffer.concat([keyId, sig]).toString("base64")}\n`;
  return { type: "checkpoint", checkpointNote: note, recordKind: "gate_evaluation", recordId: "gev_f7_vector", recordHash: envelopeHash, leafIndex: 0, inclusionProof: [] };
}

const cases = [
  { name: "valid-key-not-revoked", envelope, revocationStatement: statement([]), proofs: [], expected: { outcome: "valid", reason: "OK" } },
  { name: "valid-before-compromise-tsa", envelope, revocationStatement: statement([revokedEntry]), proofs: [tsaProof("2026-05-01T00:00:00.000Z")], expected: { outcome: "valid-before-compromise", reason: "VALID_BEFORE_COMPROMISE", proofIncludes: "TSA" } },
  { name: "valid-before-compromise-checkpoint", envelope, revocationStatement: statement([revokedEntry]), proofs: [checkpointProof()], expected: { outcome: "valid-before-compromise", reason: "VALID_BEFORE_COMPROMISE", proofIncludes: "checkpoint" } },
  { name: "invalid-self-asserted-signedat-only", envelope, revocationStatement: statement([revokedEntry]), proofs: [], expected: { outcome: "invalid", reason: "KEY_REVOKED_NO_PRE_COMPROMISE_PROOF" } },
  { name: "invalid-proof-after-compromise", envelope, revocationStatement: statement([revokedEntry]), proofs: [tsaProof("2026-07-01T00:00:00.000Z")], expected: { outcome: "invalid", reason: "KEY_REVOKED_NO_PRE_COMPROMISE_PROOF" } },
  { name: "invalid-legacy-entry-no-compromisedafter", envelope, revocationStatement: statement([legacyEntry]), proofs: [tsaProof("2026-05-01T00:00:00.000Z")], expected: { outcome: "invalid", reason: "KEY_REVOKED_BY_LIST" } },
  { name: "statement-tampered", envelope, revocationStatement: (() => { const s = statement([revokedEntry]); s.entries = [{ ...revokedEntry, compromisedAfter: "2027-01-01T00:00:00.000Z" }]; return s; })(), proofs: [tsaProof("2026-05-01T00:00:00.000Z")], expected: { outcome: "statement-invalid" } },
];

const out = {
  format: "aletheia.conformance-vectors/f7-revocation-outcomes/v1",
  note: "TEST-ONLY vectors for F7 (v23 Phase 3). All keys were generated for these vectors; private keys were not retained and appear nowhere. The root is a test root, not an institution root.",
  trustedKeys: { format: "aletheia.trusted-keys/v1", keys: [meta(workKey), meta(checkpointKey)] },
  rootFingerprint: rootKey.fingerprint,
  cases,
};
const path = join(root, "docs", "spec", "vectors", "f7-revocation-outcomes.json");
writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${path} (${cases.length} cases)`);
