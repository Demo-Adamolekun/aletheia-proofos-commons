// Offline verifier branches (v21 testing slice, V18-TEST-001): the
// verify-core paths that the conformance corpus and the existing unit
// tests never exercise — JSON-parser edges, manifest/content/chain
// negative paths, the v20 consistency-proof fold, envelope-encryption
// attestation shape, and every CMS-timestamp error branch in §13b.
//
// No server, no database, no network. Fixtures are the shipped synthetic
// conformance vectors (evidence/v19/conformance/v2-002.json) and the local
// test-TSA CMS package (tests/fixtures/tsa/v2-package-cms.json).
//
// NOT covered here (recorded, not hidden): the verifyEnvelope catch at
// core/verify-core.js ~392 (ed25519Verify returns false instead of
// throwing for every malformed input tried, so the catch is defensive
// only), and the replay-verification payload-mismatch branch (§12) — no
// shipped vector carries a replayVerification to mutate.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../../core/canonical.js";
import {
  parseEvidenceJson,
  EvidenceJsonError,
  sha256Hex,
  verifyPackage,
} from "../../core/verify-core.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/, node and bun). */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const repoRoot = findRoot();
const v2Pkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v19", "conformance", "v2-002.json"), "utf8"));
const v2Keys = JSON.parse(readFileSync(join(repoRoot, "evidence", "v19", "conformance", "trusted-keys.json"), "utf8"));
const cmsPkg = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "tsa", "v2-package-cms.json"), "utf8"));
const cmsKeys = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "tsa", "v2-package-cms-trusted-keys.json"), "utf8"));
const tsaManifest = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "tsa", "manifest.json"), "utf8"));
const OTHER_PIN: string = tsaManifest.fingerprints.otherRootCa;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

async function failingChecks(pkg: unknown, opts: Record<string, unknown> = {}) {
  const r = await verifyPackage(pkg as never, { trustedKeys: v2Keys, ...opts });
  return r.checks.filter((c) => !c.ok);
}

test("verify-core: parseEvidenceJson empty object and separator error", () => {
  assert.deepEqual(parseEvidenceJson("{}"), {});
  assert.deepEqual(parseEvidenceJson("[]"), []);
  assert.throws(() => parseEvidenceJson('{"a":1 "b":2}'), (e: unknown) => e instanceof EvidenceJsonError && /expected ',' or '}'/.test(e.message));
  assert.throws(() => parseEvidenceJson('{"a":}'), EvidenceJsonError);
});

test("verify-core: verifyPackage(null) fails closed with a verifier.exception check", async () => {
  const r = await verifyPackage(null as never, { trustedKeys: v2Keys });
  assert.equal(r.valid, false);
  assert.ok(r.checks.some((c) => c.id === "verifier.exception" && !c.ok));
});

test("verify-core: manifest coverage — non-canonical item, unlisted item, missing listed item", async () => {
  // Non-canonical: a record field that JSON.parse turns into Infinity.
  const nonCanonical = clone(v2Pkg);
  (nonCanonical.records.events[0] as Record<string, unknown>)["seq"] = 1e999;
  assert.ok(JSON.stringify(nonCanonical.records.events[0]).includes("null"), "Infinity serializes as null; canonicalize must still refuse it");
  const nc = await failingChecks(nonCanonical);
  assert.ok(nc.some((c) => c.id === "manifest.coverage" && /not canonical JSON/.test(c.message)));

  // Unlisted: an extra approval with a fresh id is not in the manifest.
  const extra = clone(v2Pkg);
  const approval = clone(extra.records.approvals[0]) as Record<string, unknown>;
  approval["id"] = "apr_synthetic_extra";
  extra.records.approvals.push(approval);
  const ex = await failingChecks(extra);
  assert.ok(ex.some((c) => c.id === "manifest.coverage" && /not listed in the manifest/.test(c.message)));

  // Listed but absent: drop an item the manifest names.
  const dropped = clone(v2Pkg);
  const missingId = (dropped.records.approvals[0] as Record<string, unknown>)["id"];
  dropped.records.approvals = [];
  const dr = await failingChecks(dropped);
  assert.ok(dr.some((c) => c.id === "manifest.coverage" && /does not contain it/.test(c.message) && c.message.includes(String(missingId).split("/").pop() ?? "")));
});

test("verify-core: contents — listed but missing, unlisted present, full export missing a document", async () => {
  const missing = clone(v2Pkg);
  const listedHash = (missing.manifest.payload as Record<string, unknown>)["contentHashes"] as string[];
  assert.ok(Array.isArray(listedHash) && listedHash.length >= 1);
  delete missing.contents[listedHash[0] as string];
  const m = await failingChecks(missing);
  assert.ok(m.some((c) => c.id === "contents" && /listed but missing/.test(c.message)));

  const unlisted = clone(v2Pkg);
  unlisted.contents["a".repeat(64)] = "synthetic body that is not listed";
  const u = await failingChecks(unlisted);
  assert.ok(u.some((c) => c.id === "contents" && /not listed in the manifest/.test(c.message)));

  // Full export: drop a revision's payload hash from the manifest's list.
  const full = clone(v2Pkg);
  const payload = full.manifest.payload as Record<string, unknown>;
  assert.equal(payload["exportMode"], "full");
  const revHash = (full.records.actionRevisions[0] as Record<string, unknown>)["payloadHash"] as string;
  payload["contentHashes"] = (payload["contentHashes"] as string[]).filter((h) => h !== revHash);
  const f = await failingChecks(full);
  assert.ok(f.some((c) => c.id === "contents" && /full export is missing the document/.test(c.message)));
});

test("verify-core: chain — payload mismatch and eventHash mismatch are distinct errors", async () => {
  const payloadBad = clone(v2Pkg);
  (payloadBad.records.events[0] as Record<string, unknown>)["payload"] = { tampered: true };
  const p = await failingChecks(payloadBad);
  assert.ok(p.some((c) => c.id === "chain" && /payload does not match payloadHash/.test(c.message)));

  const hashBad = clone(v2Pkg);
  (hashBad.records.events[0] as Record<string, unknown>)["eventHash"] = "0".repeat(64);
  const h = await failingChecks(hashBad);
  assert.ok(h.some((c) => c.id === "chain" && /eventHash mismatch/.test(c.message)));
  assert.ok(!h.some((c) => c.id === "chain" && /payload does not match/.test(c.message)), "payload itself is untouched, so only the hash check fails");
});

test("verify-core: consistency proof — valid proof passes, bad roots/sizes/nodes fail", async () => {
  const tl = v2Pkg.transparencyLog;
  assert.equal(tl.sth.treeSize, 2, "v2-002 has a two-leaf log, so first=1/second=2 is valid");
  assert.equal(tl.leafIndex, 1);
  // The inclusion proof's only sibling IS the subtree root of leaf 0, so
  // it is also the first root for first=1. Leaf 1's subtree root is
  // sha256(0x00 || utf8(manifestEnvelopeHash)).
  const manifestEnvelopeHash = await sha256Hex(canonicalize(v2Pkg.manifest));
  const leafInput = new Uint8Array(new TextEncoder().encode(manifestEnvelopeHash).length + 1);
  leafInput[0] = 0x00;
  leafInput.set(new TextEncoder().encode(manifestEnvelopeHash), 1);
  const leaf1Root = await sha256Hex(leafInput);
  const firstRoot = tl.inclusionProof[0] as string;
  const goodCp = {
    first: 1,
    second: 2,
    firstRootHash: firstRoot,
    nodes: [
      { start: 0, size: 1, hash: firstRoot },
      { start: 1, size: 1, hash: leaf1Root },
    ],
  };
  const good = clone(v2Pkg);
  good.transparencyLog.consistencyProof = goodCp;
  const ok = await verifyPackage(good, { trustedKeys: v2Keys });
  assert.equal(ok.valid, true, JSON.stringify(ok.checks.filter((c) => !c.ok)));
  assert.ok(ok.checks.some((c) => c.id === "transparency" && c.ok));

  const cases: { name: string; cp: unknown; pattern: RegExp }[] = [
    { name: "wrong first root", cp: { ...goodCp, firstRootHash: "0".repeat(64) }, pattern: /does not fold to the claimed roots/ },
    { name: "invalid sizes (first 0)", cp: { ...goodCp, first: 0 }, pattern: /sizes are invalid/ },
    { name: "second past the tree head", cp: { ...goodCp, second: 3 }, pattern: /sizes are invalid/ },
    { name: "nodes do not partition", cp: { ...goodCp, nodes: [{ start: 0, size: 2, hash: tl.sth.rootHash }] }, pattern: /do not partition the tree/ },
    { name: "malformed (empty nodes)", cp: { ...goodCp, nodes: [] }, pattern: /is malformed/ },
    { name: "malformed (bad hash)", cp: { ...goodCp, nodes: [{ start: 0, size: 1, hash: "zz" }, { start: 1, size: 1, hash: leaf1Root }] }, pattern: /do not partition the tree/ },
  ];
  for (const c of cases) {
    const bad = clone(v2Pkg);
    bad.transparencyLog.consistencyProof = c.cp;
    const r = await verifyPackage(bad, { trustedKeys: v2Keys });
    assert.equal(r.valid, false, c.name);
    assert.ok(
      r.checks.some((x) => x.id === "transparency" && !x.ok && c.pattern.test(x.message)),
      `${c.name}: expected ${c.pattern}, got ${JSON.stringify(r.checks.filter((x) => !x.ok))}`,
    );
  }
});

test("verify-core: envelope-encryption attestation — well-formed passes, malformed fails", async () => {
  const b64 = (n: number) => Buffer.alloc(n, 7).toString("base64url");
  const goodItem = {
    id: "totp:usr_test",
    envelope: {
      format: "aletheia.totp-secret-envelope/v1",
      kekId: "kek:0123456789abcdef",
      dekWrapped: b64(32),
      wrapIv: b64(12),
      wrapTag: b64(16),
      iv: b64(12),
      tag: b64(16),
      ciphertext: b64(24),
    },
  };
  const goodEe = { format: "aletheia.envelope-encryption/v1", kekId: "kek:0123456789abcdef", alg: "AES-256-GCM", items: [goodItem] };
  const good = clone(v2Pkg);
  good.envelopeEncryption = goodEe;
  const ok = await verifyPackage(good, { trustedKeys: v2Keys });
  assert.equal(ok.valid, true, JSON.stringify(ok.checks.filter((c) => !c.ok)));
  assert.ok(ok.checks.some((c) => c.id === "envelope-encryption" && c.ok));

  const malformed: { name: string; ee: unknown }[] = [
    { name: "bad format", ee: { ...goodEe, format: "nope" } },
    { name: "bad kekId", ee: { ...goodEe, kekId: "kek:xyz" } },
    { name: "bad alg", ee: { ...goodEe, alg: "AES-128-GCM" } },
    { name: "items not an array", ee: { ...goodEe, items: {} } },
    { name: "short wrapped DEK", ee: { ...goodEe, items: [{ ...goodItem, envelope: { ...goodItem.envelope, dekWrapped: b64(16) } }] } },
    { name: "empty ciphertext", ee: { ...goodEe, items: [{ ...goodItem, envelope: { ...goodItem.envelope, ciphertext: "" } }] } },
    { name: "undecodable b64 (length 1 mod 4)", ee: { ...goodEe, items: [{ ...goodItem, envelope: { ...goodItem.envelope, wrapIv: "A" } }] } },
    { name: "wrong kekId on the item", ee: { ...goodEe, items: [{ ...goodItem, envelope: { ...goodItem.envelope, kekId: "kek:fedcba9876543210" } }] } },
  ];
  for (const m of malformed) {
    const bad = clone(v2Pkg);
    bad.envelopeEncryption = m.ee;
    const r = await verifyPackage(bad, { trustedKeys: v2Keys });
    assert.equal(r.valid, false, m.name);
    assert.ok(r.checks.some((c) => c.id === "envelope-encryption" && !c.ok), `${m.name}: expected an envelope-encryption error`);
  }
});

test("verify-core: CMS timestamp — every §13b error branch rejects with its message", async () => {
  const base = await verifyPackage(clone(cmsPkg), { trustedKeys: cmsKeys });
  assert.equal(base.valid, true, JSON.stringify(base.checks.filter((c) => !c.ok)));
  assert.ok(base.checks.some((c) => c.id === "timestamp" && c.ok));

  const mutations: { name: string; mutate: (p: Record<string, any>) => void; pattern: RegExp }[] = [
    { name: "unknown format", mutate: (p) => { p.timestamp.format = "bogus-format"; }, pattern: /unknown format/ },
    { name: "imprint mismatch", mutate: (p) => { p.timestamp.tstInfo.messageImprint.hashedMessage = "0".repeat(64); }, pattern: /imprint does not match/ },
    { name: "hash algorithm mismatch", mutate: (p) => { p.timestamp.tstInfo.messageImprint.hashAlgorithm = "1.3.14.3.2.26"; }, pattern: /unsupported hash algorithm/ },
    { name: "genTime does not parse", mutate: (p) => { p.timestamp.tstInfo.genTime = "not-a-date"; }, pattern: /genTime does not parse/ },
    { name: "fingerprint missing", mutate: (p) => { delete p.timestamp.tsaCertFingerprint; }, pattern: /does not name the pinned TSA certificate fingerprint/ },
    { name: "token DER missing", mutate: (p) => { delete p.timestamp.tokenDerB64u; }, pattern: /carries no tokenDerB64u/ },
    { name: "recorded policy differs from the token", mutate: (p) => { p.timestamp.tstInfo.policy = "1.2.3.4"; }, pattern: /TSTInfo does not match/ },
    { name: "recorded serial differs from the token", mutate: (p) => { p.timestamp.tstInfo.serialNumber = "999"; }, pattern: /TSTInfo does not match/ },
    { name: "chain root differs from the recorded fingerprint", mutate: (p) => { p.timestamp.tsaCertFingerprint = "0".repeat(64); }, pattern: /chain root does not match/ },
    {
      name: "token DER flipped (bad signature)",
      mutate: (p) => {
        const raw = Buffer.from(p.timestamp.tokenDerB64u as string, "base64url");
        raw[raw.length - 1] = (raw[raw.length - 1] as number) ^ 0x01;
        p.timestamp.tokenDerB64u = raw.toString("base64url");
      },
      pattern: /failed verification|could not run|imprint does not match/,
    },
  ];
  for (const m of mutations) {
    const pkg = clone(cmsPkg) as Record<string, any>;
    m.mutate(pkg);
    const r = await verifyPackage(pkg, { trustedKeys: cmsKeys });
    assert.equal(r.valid, false, m.name);
    assert.ok(
      r.checks.some((c) => c.id === "timestamp" && !c.ok && m.pattern.test(c.message)),
      `${m.name}: expected ${m.pattern}, got ${JSON.stringify(r.checks.filter((c) => !c.ok))}`,
    );
  }

  // Out-of-band pin mismatch is an option, not a package mutation.
  const pinned = await verifyPackage(clone(cmsPkg), { trustedKeys: cmsKeys, tsaRootFingerprint: OTHER_PIN });
  assert.equal(pinned.valid, false);
  assert.ok(pinned.checks.some((c) => c.id === "timestamp" && !c.ok && /does not match the pinned TSA root fingerprint/.test(c.message)));
});
