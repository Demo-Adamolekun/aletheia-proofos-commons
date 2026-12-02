#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// generate-phase4-vectors.mjs — F9 (v23 Phase 4) conformance vectors.
// Generates docs/spec/vectors/v3-conformance-vectors.json (200+ cases:
// every Phase 1-3 case family + structural/signature mutations of the
// v19 v2 corpus) and docs/spec/vectors/f9-strict-demo.json (a demo
// export that PASSes the strict profile under a TEST-ONLY root).
// All keys are TEST-ONLY, generated at generation time; private keys
// are never written anywhere. Run once by hand (not in CI).
import { createHash, generateKeyPairSync, sign as edSign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../core/canonical.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const sha256Hex = (d) => createHash("sha256").update(d).digest("hex");
const clone = (o) => JSON.parse(JSON.stringify(o));

const base = read("evidence/v19/conformance/v2-001.json");
const trusted = read("evidence/v19/conformance/trusted-keys.json");
const cases = [];
const add = (id, description, pkg, opts, expect) => cases.push({ id, description, package: pkg, trustedKeys: trusted, options: opts ?? {}, expect });

// Positive: the unmodified v19 v2 corpus verifies under standard + legacy.
for (let n = 1; n <= 10; n += 1) {
  const name = `v2-${String(n).padStart(3, "0")}`;
  let pkg; try { pkg = read(`evidence/v19/conformance/${name}.json`); } catch { continue; }
  add(`positive-${name}-standard`, `unmodified ${name} verifies (standard)`, pkg, {}, { valid: true });
  add(`positive-${name}-legacy`, `unmodified ${name} verifies (legacy, warnings name what it lacks)`, pkg, { profile: "legacy" }, { valid: true });
}

// Envelope locations in v2-001.
function envelopes(pkg) {
  const out = [["manifest", pkg.manifest]];
  for (const [coll, items] of Object.entries(pkg.records)) {
    if (!Array.isArray(items)) continue;
    items.forEach((it, i) => { if (it && it.signature && it.payload) out.push([`${coll}[${i}]`, it]); });
  }
  return out;
}
const envs = envelopes(base);
const flip = (v) => (v[0] === "A" ? "B" : "A") + v.slice(1);
const mutations = [
  ["sig-tampered", (e) => { e.signature.value = flip(e.signature.value); }, null],
  ["payload-tampered", (e) => { e.payload.__tampered = "x"; }, null],
  ["unknown-key", (e) => { e.signature.keyId = "ed25519:00000000000000000000000000000000"; }, "UNTRUSTED_OR_UNKNOWN_KEY"],
  ["bad-alg", (e) => { e.signature.alg = "Ed448"; }, "UNSUPPORTED_ALGORITHM"],
  ["purpose-violation", (e) => { e.signature.purpose = "checkpoint"; }, "KEY_PURPOSE_VIOLATION"],
  ["signedat-moved", (e) => { e.signature.signedAt = "2036-01-01T00:00:00.000Z"; }, null],
];
for (const [loc] of envs) {
  for (const [mname, fn, code] of mutations) {
    const pkg = clone(base);
    const target = envelopes(pkg).find(([l]) => l === loc)[1];
    fn(target);
    add(`mut-${loc}-${mname}`, `${loc}: ${mname} must fail`, pkg, {}, { valid: false, ...(code ? { errorIncludes: code } : {}) });
  }
}
// Structural mutations on v2-001.
const structural = [
  ["format-wrong", (p) => { p.format = "aletheia.evidence-package/v9"; }],
  ["extra-member", (p) => { p.extraMember = 1; }],
  ["manifest-missing", (p) => { delete p.manifest; }],
  ["collection-missing-evaluations", (p) => { delete p.records.evaluations; }],
  ["collection-missing-events", (p) => { delete p.records.events; }],
  ["event-hash-tampered", (p) => { p.records.events[0].eventHash = "0".repeat(64); }],
  ["event-prevhash-tampered", (p) => { if (p.records.events[1]) p.records.events[1].prevHash = "0".repeat(64); }],
  ["notice-edited", (p) => { p.notice = "edited notice"; }],
  ["contents-tampered", (p) => { const k = Object.keys(p.contents ?? {})[0]; if (k) p.contents[k] = { tampered: true }; }],
];
for (const [name, fn] of structural) { const pkg = clone(base); fn(pkg); add(`struct-${name}`, `structural: ${name} must fail`, pkg, {}, { valid: false }); }
// Repeat signature tampering across more corpus packages to widen coverage.
for (let n = 2; n <= 10; n += 1) {
  const name = `v2-${String(n).padStart(3, "0")}`;
  let pkg0; try { pkg0 = read(`evidence/v19/conformance/${name}.json`); } catch { continue; }
  for (const [loc] of envelopes(pkg0)) {
    for (const [mname, fn, code] of [mutations[0], mutations[2], mutations[4]]) {
      const pkg = clone(pkg0);
      fn(envelopes(pkg).find(([l]) => l === loc)[1]);
      add(`mut-${name}-${loc}-${mname}`, `${name} ${loc}: ${mname} must fail`, pkg, {}, { valid: false, ...(code ? { errorIncludes: code } : {}) });
    }
  }
}
// Collection-removal + chain mutations across the whole corpus.
for (let n = 1; n <= 10; n += 1) {
  const name = `v2-${String(n).padStart(3, "0")}`;
  let pkg0; try { pkg0 = read(`evidence/v19/conformance/${name}.json`); } catch { continue; }
  for (const coll of Object.keys(pkg0.records)) {
    const pkg = clone(pkg0); delete pkg.records[coll];
    add(`struct-${name}-missing-${coll}`, `${name}: records.${coll} removed must fail`, pkg, {}, { valid: false });
  }
  const pkg = clone(pkg0);
  if (Array.isArray(pkg.records.events) && pkg.records.events[0]) pkg.records.events[0].payloadHash = "0".repeat(64);
  add(`chain-${name}-payloadhash`, `${name}: first event payloadHash tampered must fail`, pkg, {}, { valid: false });
}
// Profile cases.
add("profile-strict-on-plain-v2", "strict on a plain v2 package must FAIL (not warn)", clone(base), { profile: "strict" }, { valid: false, errorIncludes: "profile.strict" });
add("profile-standard-on-v2", "standard on v2-001 verifies", clone(base), { profile: "standard" }, { valid: true });

// ---- Strict demo: f6 anchored package + TEST-ONLY root keyset + fresh revocation statement.
function testKey() {
  const pair = generateKeyPairSync("ed25519");
  const raw = Buffer.from(pair.publicKey.export({ format: "jwk" }).x, "base64url");
  const fingerprint = sha256Hex(raw);
  return { priv: pair.privateKey, fingerprint, keyId: `ed25519:${fingerprint.slice(0, 32)}`, publicKey: raw.toString("base64url") };
}
const rootKey = testKey();
const nowIso = new Date().toISOString();
const f6pkg = read("docs/spec/vectors/f6-anchored-package.json");
const demoPkg = clone(base);
demoPkg.anchoring = f6pkg.anchoring;
const demoExternalRevocationList = demoPkg.revocationList ?? null;
delete demoPkg.revocationList;
const f6keys = read("docs/spec/vectors/f6-anchored-trusted-keys.json");
const mergedKeys = [...trusted.keys];
for (const k of f6keys.keys) if (!mergedKeys.some((m) => m.keyId === k.keyId)) mergedKeys.push(k);
const witnessVkey = readFileSync(join(root, "docs/spec/vectors/f6-witness-vkey.txt"), "utf8").trim();
const tsaPublicKey = demoPkg.timestamp?.tsaPublicKeyB64u ?? null;
const KEYSET_DOMAIN = "aletheia-proofos/v1/keyset\n";
const entries = mergedKeys.map((k) => { const e = { keyId: k.keyId, alg: "Ed25519", publicKey: k.publicKey, fingerprint: k.fingerprint, status: k.status ?? "active", validFrom: k.validFrom, validUntil: k.validUntil ?? null }; const purp = k.keyId === "ed25519:ff1cea153766999791d8b3dff681eb76" ? null : (k.purpose ?? "release"); if (purp) e.purpose = purp; return e; });
const ksPayload = { schema: "aletheia.keyset-statement/v1", format: "aletheia.keyset-statement/v1", issuer: "TEST-ONLY Phase 4 demo root", issuedAt: nowIso, rootPublicKey: rootKey.publicKey, entries };
const ksMsg = new TextEncoder().encode(KEYSET_DOMAIN + canonicalize({ alg: "Ed25519", keyId: rootKey.keyId, payload: ksPayload, purpose: "keyset", signedAt: nowIso }));
const keyset = { format: "aletheia.keyset-statement/v1", issuer: ksPayload.issuer, issuedAt: nowIso, rootFingerprint: rootKey.fingerprint, rootPublicKey: rootKey.publicKey, entries, signature: { alg: "Ed25519", keyId: rootKey.keyId, signedAt: nowIso, value: Buffer.from(edSign(null, ksMsg, rootKey.priv)).toString("base64url"), purpose: "keyset" } };
const rsPayload = { schema: "aletheia.revocation-statement/v1", format: "aletheia.revocation-statement/v1", issuer: "TEST-ONLY Phase 4 demo root", issuedAt: nowIso, rootPublicKey: rootKey.publicKey, entries: [] };
const rsMsg = new TextEncoder().encode(KEYSET_DOMAIN + canonicalize({ alg: "Ed25519", keyId: rootKey.keyId, payload: rsPayload, purpose: "keyset", signedAt: nowIso }));
const revocationStatement = { format: "aletheia.revocation-statement/v1", issuer: rsPayload.issuer, issuedAt: nowIso, rootFingerprint: rootKey.fingerprint, rootPublicKey: rootKey.publicKey, entries: [], signature: { alg: "Ed25519", keyId: rootKey.keyId, signedAt: nowIso, value: Buffer.from(edSign(null, rsMsg, rootKey.priv)).toString("base64url"), purpose: "keyset" } };
const demo = { format: "aletheia.phase4-strict-demo/v1", note: "TEST-ONLY demo export for the F9 strict profile. Root is a test root generated at generation time; private key not retained. NOT a real institution root.", generatedAt: nowIso, package: demoPkg, keyset, revocationStatement, rootFingerprint: rootKey.fingerprint, strictNowMs: Date.parse(nowIso) + 1000, witnessVkeys: [witnessVkey], pinnedTsaPublicKeys: tsaPublicKey ? [tsaPublicKey] : [], revocationList: demoExternalRevocationList };
writeFileSync(join(root, "docs/spec/vectors/f9-strict-demo.json"), JSON.stringify(demo, null, 2) + "\n");

const out = { format: "aletheia.conformance-vectors/v3/v1", status: "FROZEN 2026-12-01 (F9, v23 Phase 4)", note: "TEST-ONLY vectors. Base packages are the synthetic v19 v2 corpus; mutations are deterministic. No private keys are included or retained.", generatedAt: nowIso, count: cases.length, cases };
const text = JSON.stringify(out, null, 2) + "\n";
writeFileSync(join(root, "docs/spec/vectors/v3-conformance-vectors.json"), text);
writeFileSync(join(root, "docs/spec/vectors/v3-conformance-vectors.sha256"), `${sha256Hex(text)}  v3-conformance-vectors.json\n`);
console.log(`vectors: ${cases.length}; strict demo root (test-only): ${rootKey.fingerprint}`);
