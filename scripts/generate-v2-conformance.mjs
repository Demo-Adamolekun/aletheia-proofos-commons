// Aletheia ProofOS v19 — evidence format v2 conformance corpus generator.
//
// Builds 100 signed v2 packages (50 positive, 50 negative) from the v17/v18
// synthetic v1 package (evidence/v18/synthetic-v17-package.json) and verifies
// each with BOTH offline verifiers (see scripts/run-v2-conformance.mjs).
//
// How a base package is built (all with fresh, synthetic-only keys):
//   * a fresh Ed25519 institution keypair re-signs every envelope and the
//     v2 manifest (same v1 signature domain; only the manifest schema changes);
//   * the manifest envelope hash is appended as a leaf to a fresh Merkle log
//     (core/merkle-log.js) with a signed tree head and an inclusion proof;
//   * the manifest envelope hash is timestamped by the local test TSA
//     (src/server/crypto/tsa.ts startTestTsaServer + TsaClient);
//   * a signed (empty) revocation list, a 3-event signed system chain, salted
//     commitments and (for some vectors) a migration checkpoint over the
//     first 3 matter events are attached.
// Negative vectors mutate exactly one thing in a valid base package.
//
// Usage: node scripts/generate-v2-conformance.mjs [--out evidence/v19/conformance]
// Requires the TypeScript build first (npm run build) for the TSA modules.

import { createHash, generateKeyPairSync, sign as edSign } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../core/canonical.js";
import { inclusionProof, merkleRoot, toHex } from "../core/merkle-log.js";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const outDir = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : join(root, "evidence", "v19", "conformance");
const SIGNATURE_DOMAIN = "aletheia-proofos/v1/signature\n";
const NOW = "2026-11-21T12:00:00.000Z";
const VALID_FROM = "2026-11-01T00:00:00.000Z";

const sha256Hex = (d) => createHash("sha256").update(d).digest("hex");
const sha256Bytes = (d) => new Uint8Array(createHash("sha256").update(d).digest());
const clone = (v) => JSON.parse(JSON.stringify(v));

function keyMeta(pair, validFrom) {
  const raw = Buffer.from(String(pair.publicKey.export({ format: "jwk" }).x), "base64url");
  const fp = sha256Hex(raw);
  return { keyId: `ed25519:${fp.slice(0, 32)}`, alg: "Ed25519", publicKey: raw.toString("base64url"), fingerprint: fp, status: "active", validFrom, validUntil: null, revokedAt: null, revocationReason: null };
}

function signEnvelope(pair, meta, payload, signedAt) {
  const message = new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg: "Ed25519", keyId: meta.keyId, payload, signedAt }));
  const sig = edSign(null, message, pair.privateKey);
  return { payload, signature: { alg: "Ed25519", keyId: meta.keyId, signedAt, value: sig.toString("base64url") } };
}

function eventHash(e) {
  return sha256Hex(canonicalize({ scope: e.scope, seq: e.seq, eventId: e.eventId, type: e.type, occurredAt: e.occurredAt, actor: e.actor, payloadHash: e.payloadHash, subjectHash: e.subjectHash, prevHash: e.prevHash }));
}

const { startTestTsaServer, TsaClient } = await import("../dist/src/server/crypto/tsa.js");

async function main() {
  mkdirSync(outDir, { recursive: true });
  const template = JSON.parse(readFileSync(join(root, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
  const pair = generateKeyPairSync("ed25519");
  const meta = keyMeta(pair, VALID_FROM);
  const trustedKeys = { format: "aletheia.trusted-keys/v1", issuer: "Test Legal Aid (synthetic)", generatedAt: NOW, keys: [meta] };
  writeFileSync(join(outDir, "trusted-keys.json"), `${JSON.stringify(trustedKeys, null, 2)}\n`);

  const tsa = await startTestTsaServer();
  const tsaClient = new TsaClient({ url: tsa.url, tsaPublicKeyB64u: tsa.tsaPublicKeyB64u });

  function systemChain(n) {
    const events = [];
    let prev = null;
    for (let i = 1; i <= n; i += 1) {
      const payload = { op: `system-op-${i}` };
      const e = {
        scope: "system", seq: i, eventId: `evt_sys_${String(i).padStart(2, "0")}`, type: "system.test",
        occurredAt: NOW, actor: { kind: "system", userId: null },
        payload, payloadHash: sha256Hex(canonicalize(payload)), subjectHash: null, prevHash: prev, eventHash: "",
      };
      e.eventHash = eventHash(e);
      events.push(e);
      prev = e.eventHash;
    }
    const attestations = {};
    for (const e of events) {
      attestations[String(e.seq)] = signEnvelope(pair, meta, { schema: "aletheia.system-event-attestation/v1", scope: "system", seq: e.seq, eventId: e.eventId, eventHash: e.eventHash }, e.occurredAt);
    }
    return { events, attestations };
  }

  function saltedCommitment(value, saltHex) {
    const salt = Buffer.from(saltHex, "hex");
    const bytes = new TextEncoder().encode(canonicalize(value));
    const hash = createHash("sha256").update(salt).update(new Uint8Array([0])).update(bytes).digest("hex");
    return { alg: "sha256-salted-v1", salt: salt.toString("base64url"), hash, length: bytes.length };
  }

  function revocationList(entries, issuedAt = NOW) {
    const payload = { schema: "aletheia.key-revocation-list/v1", format: "aletheia.key-revocation-list/v1", issuer: "Test Legal Aid (synthetic)", issuedAt, entries };
    const env = signEnvelope(pair, meta, payload, issuedAt);
    return { format: "aletheia.key-revocation-list/v1", issuer: "Test Legal Aid (synthetic)", issuedAt, entries, signature: env.signature };
  }

  function checkpoint(count) {
    const legacyEvents = template.records.events.slice(0, count);
    const last = legacyEvents[legacyEvents.length - 1];
    const legacyHead = { seq: last.seq, eventHash: last.eventHash };
    const payload = {
      schema: "aletheia.migration-checkpoint/v1", scope: `matter:${template.manifest.payload.matterId}`,
      legacyEventCount: count, legacyHead,
      checkpointHash: sha256Hex(canonicalize({ scope: `matter:${template.manifest.payload.matterId}`, legacyHead, legacyEventCount: count })),
      note: "This checkpoint records the observed head of a legacy (pre-signature) event chain at migration time. It does NOT re-sign that history and does NOT attest individual legacy events.",
      createdAt: NOW, createdBy: "test-admin",
    };
    return signEnvelope(pair, meta, payload, NOW);
  }

  async function buildBase(opts = {}) {
    const {
      treeSize = 4, withTimestamp = true, withCheckpoint = false, systemEvents = 3,
      commitments = 1, hashesOnly = false, revocationEntries = [],
    } = opts;
    const pkg = clone(template);
    // Re-sign every envelope with the fresh key. Re-signing changes envelope
    // hashes, so three things must be repaired afterwards, in order:
    //   (1) cross-references inside payloads (receipts/replays/ledger name
    //       evaluation/receipt envelope hashes),
    //   (2) event subjectHashes that attest envelopes, and the hash chain
    //       itself (an event's hash covers its subjectHash),
    //   (3) the manifest (entries + chainHead), signed last.
    const envelopeCollections = ["evaluations", "exportReceipts", "replayVerifications", "ledgerRecords"];
    // Original envelope hashes, recorded BEFORE any payload is touched: the
    // matter events attest these hashes, so the repair map must key on them.
    const origHashes = {};
    for (const c of envelopeCollections) origHashes[c] = pkg.records[c].map((env) => sha256Hex(canonicalize(env)));
    const oldToNewHash = new Map();
    const resign = (collection, index) => {
      const env = pkg.records[collection][index];
      const reSigned = signEnvelope(pair, meta, env.payload, env.signature.signedAt);
      pkg.records[collection][index] = reSigned;
      oldToNewHash.set(origHashes[collection][index], sha256Hex(canonicalize(reSigned)));
      return reSigned;
    };
    // Evaluations first: receipts/replays/ledger reference their envelope hashes.
    for (let i = 0; i < pkg.records.evaluations.length; i += 1) resign("evaluations", i);
    const evalHash = (oldEnvHash) => oldToNewHash.get(oldEnvHash) ?? oldEnvHash;
    for (const rc of pkg.records.exportReceipts) {
      rc.payload.authorization.envelopeHash = evalHash(rc.payload.authorization.envelopeHash);
      rc.payload.dispatchAuthorization.envelopeHash = evalHash(rc.payload.dispatchAuthorization.envelopeHash);
    }
    for (const rp of pkg.records.replayVerifications) {
      rp.payload.evaluationEnvelopeHash = evalHash(rp.payload.evaluationEnvelopeHash);
    }
    for (const led of pkg.records.ledgerRecords) {
      for (const ref of led.payload.evaluations ?? []) ref.envelopeHash = evalHash(ref.envelopeHash);
      for (const ref of led.payload.exportReceipts ?? []) ref.envelopeHash = evalHash(ref.envelopeHash);
    }
    for (const c of ["exportReceipts", "replayVerifications", "ledgerRecords"]) {
      for (let i = 0; i < pkg.records[c].length; i += 1) resign(c, i);
    }
    // (2) Repair event subjectHashes and recompute the chain.
    for (const e of pkg.records.events) {
      if (e.subjectHash && oldToNewHash.has(e.subjectHash)) e.subjectHash = oldToNewHash.get(e.subjectHash);
    }
    let prev = null;
    for (const e of pkg.records.events) {
      e.prevHash = prev;
      e.eventHash = eventHash(e);
      prev = e.eventHash;
    }
    const manifestPayload = { ...pkg.manifest.payload, schema: "aletheia.verification-manifest/v2", formatVersion: 2 };
    const lastEvent = pkg.records.events[pkg.records.events.length - 1];
    manifestPayload.chainHead = { scope: `matter:${manifestPayload.matterId}`, seq: lastEvent.seq, eventHash: lastEvent.eventHash };
    if (hashesOnly) {
      manifestPayload.exportMode = "hashes-only";
      manifestPayload.contentHashes = [];
      pkg.contents = {};
    }
    // Re-signing the envelopes changed their hashes, so the manifest entries
    // must be recomputed from the actual items (same collection order as export.ts).
    const itemId = (collection, item) => {
      if (collection === "events") return String(item.eventId);
      const field = { evaluations: "evaluationId", exportReceipts: "receiptId", replayVerifications: "replayId", ledgerRecords: "ledgerRecordId" }[collection];
      if (field) return String(item.payload[field]);
      if (collection === "policyVersions") return `${item.policyId}@${item.version}`;
      if (collection === "actionRevisions") return `${item.actionId}#${item.revision}`;
      return String(item.id);
    };
    const allCollections = ["matterCreation", "recommendations", "actionRevisions", "approvals", "approvalRevocations", "consents", "consentRevocations", "redactionReviews", "policyVersions", "evaluations", "exportReceipts", "replayVerifications", "ledgerRecords", "events"];
    manifestPayload.entries = [];
    for (const collection of allCollections) {
      for (const item of pkg.records[collection] ?? []) {
        manifestPayload.entries.push({ collection, id: itemId(collection, item), sha256: sha256Hex(canonicalize(item)) });
      }
    }
    pkg.manifest = signEnvelope(pair, meta, manifestPayload, pkg.manifest.signature.signedAt);
    const manifestHash = sha256Hex(canonicalize(pkg.manifest));
    // Merkle log: dummy leaves + the manifest leaf at a deterministic position.
    const leaves = [];
    for (let i = 0; i < treeSize - 1; i += 1) leaves.push(new TextEncoder().encode(`dummy-leaf-${i}`));
    const leafIndex = treeSize - 1;
    leaves.push(new TextEncoder().encode(manifestHash));
    const root = toHex(merkleRoot(leaves, sha256Bytes));
    const sthPayload = { schema: "aletheia.transparency-sth/v1", treeSize, rootHash: root, timestamp: NOW };
    const sthEnv = signEnvelope(pair, meta, sthPayload, NOW);
    const sth = { ...sthPayload, signature: sthEnv.signature };
    const proof = inclusionProof(leaves, sha256Bytes, leafIndex, treeSize).map((h) => toHex(h));
    // Timestamp via the real test TSA client/server.
    let timestamp = null;
    let timestampUnavailableReason = "NO_TSA_CONFIGURED";
    if (withTimestamp) {
      const res = await tsaClient.timestamp(manifestHash);
      if (res.verified && res.token) {
        timestamp = res.token;
        timestampUnavailableReason = null;
      } else {
        timestampUnavailableReason = res.reason;
      }
    }
    const v2 = {
      format: "aletheia.evidence-package/v2",
      notice: pkg.notice,
      manifest: pkg.manifest,
      records: pkg.records,
      contents: pkg.contents,
      embeddedKeyset: { ...trustedKeys },
      transparencyLog: { leafIndex, leafHash: sha256Hex(new TextEncoder().encode(manifestHash)), sth, inclusionProof: proof },
      timestamp,
      timestampUnavailableReason,
      revocationList: revocationList(revocationEntries),
      systemChain: systemChain(systemEvents),
      migrationCheckpoint: withCheckpoint ? checkpoint(3) : null,
      saltedCommitments: Array.from({ length: commitments }, (_, i) =>
        saltedCommitment(`short-value-${i}`, sha256Hex(`salt-${i}`).slice(0, 64))),
    };
    return v2;
  }

  const index = [];
  let n = 0;
  const writeVector = (pkg, expected, kind, description) => {
    n += 1;
    const id = `v2-${String(n).padStart(3, "0")}`;
    writeFileSync(join(outDir, `${id}.json`), `${JSON.stringify(pkg, null, 2)}\n`);
    index.push({ id, file: `${id}.json`, expected, kind, description });
  };

  // ---- 50 positives: vary log size, timestamp, checkpoint, system events, commitments, export mode.
  const positiveSpecs = [];
  for (const treeSize of [1, 2, 3, 4, 5, 7, 8, 9, 13]) positiveSpecs.push({ treeSize, description: `valid, transparency log treeSize ${treeSize}` });
  for (const systemEvents of [0, 1, 2, 3, 5]) positiveSpecs.push({ systemEvents, description: `valid, ${systemEvents} system event(s)` });
  for (const commitments of [0, 1, 2, 3]) positiveSpecs.push({ commitments, description: `valid, ${commitments} salted commitment(s)` });
  positiveSpecs.push({ withTimestamp: false, description: "valid, no TSA timestamp (explicit reason)" });
  positiveSpecs.push({ withCheckpoint: true, description: "valid, migration checkpoint over first 3 matter events" });
  positiveSpecs.push({ withCheckpoint: true, withTimestamp: false, description: "valid, checkpoint, no timestamp" });
  positiveSpecs.push({ hashesOnly: true, description: "valid, hashes-only export mode" });
  positiveSpecs.push({ hashesOnly: true, withCheckpoint: true, description: "valid, hashes-only with checkpoint" });
  positiveSpecs.push({ treeSize: 6, systemEvents: 0, commitments: 0, withTimestamp: false, description: "valid, minimal v2 sections" });
  positiveSpecs.push({ treeSize: 16, systemEvents: 4, commitments: 2, withCheckpoint: true, description: "valid, all v2 sections populated" });
  while (positiveSpecs.length < 50) positiveSpecs.push({ treeSize: 4 + (positiveSpecs.length % 5), description: `valid, standard v2 package (variant ${positiveSpecs.length + 1})` });
  for (const spec of positiveSpecs.slice(0, 50)) {
    const { description, ...opts } = spec;
    writeVector(await buildBase(opts), "valid", "positive", description);
  }

  // Helpers: re-sign a mutated payload so the named defect — not a stale
  // signature — is what the verifier rejects.
  const resignManifest = (p) => {
    p.manifest = signEnvelope(pair, meta, p.manifest.payload, p.manifest.signature.signedAt);
  };
  const resignEnvelope = (p, collection, index) => {
    const env = p.records[collection][index];
    p.records[collection][index] = signEnvelope(pair, meta, env.payload, env.signature.signedAt);
  };
  const resignCheckpoint = (p) => {
    p.migrationCheckpoint = signEnvelope(pair, meta, p.migrationCheckpoint.payload, p.migrationCheckpoint.signature.signedAt);
  };
  const resignSystemAttestation = (p, seq) => {
    const att = p.systemChain.attestations[String(seq)];
    p.systemChain.attestations[String(seq)] = signEnvelope(pair, meta, att.payload, att.signature.signedAt);
  };
  // ---- 50 negatives: exactly one break each, from a valid base package.
  const base = await buildBase({ treeSize: 4, withCheckpoint: true });
  const mutations = [
    ["tampered action revision text", (p) => { p.records.actionRevisions[0].title = "TAMPERED"; }],
    ["tampered event payload", (p) => { p.records.events[2].payload.record = { tampered: true }; }],
    ["broken chain link (prevHash)", (p) => { p.records.events[3].prevHash = "00".repeat(32); }],
    ["broken chain sequence", (p) => { p.records.events[1].seq = 99; }],
    ["bad manifest signature", (p) => { p.manifest.signature.value = flipB64u(p.manifest.signature.value); }],
    ["bad evaluation signature", (p) => { p.records.evaluations[0].signature.value = flipB64u(p.records.evaluations[0].signature.value); }],
    ["bad receipt signature", (p) => { p.records.exportReceipts[0].signature.value = flipB64u(p.records.exportReceipts[0].signature.value); }],
    ["manifest signed by unknown key", (p) => { p.manifest.signature.keyId = "ed25519:00000000000000000000000000000000"; }],
    ["manifest signedAt outside validity", (p) => { p.manifest.signature.signedAt = "2020-01-01T00:00:00.000Z"; }],
    ["notice text changed", (p) => { p.notice = "Verify however you like."; }],
    ["extra top-level member", (p) => { p.extraMember = 1; }],
    ["wrong format string", (p) => { p.format = "aletheia.evidence-package/v3"; }],
    ["v1 manifest schema in v2 package", (p) => { p.manifest.payload.schema = "aletheia.verification-manifest/v1"; resignManifest(p); }],
    ["duplicate manifest entry", (p) => { p.manifest.payload.entries.push(p.manifest.payload.entries[0]); resignManifest(p); }],
    ["missing manifest entry", (p) => { p.manifest.payload.entries.pop(); resignManifest(p); }],
    ["manifest entry hash wrong", (p) => { p.manifest.payload.entries[0].sha256 = "00".repeat(32); resignManifest(p); }],
    ["content hash mismatch", (p) => { const k = Object.keys(p.contents)[0]; p.contents[k] = "tampered document"; }],
    ["extra unlisted content", (p) => { p.contents["aa".repeat(32)] = "extra"; }],
    ["revoked signing key (revocation list)", (p) => { p.revocationList = revocationList([{ keyId: meta.keyId, revokedAt: NOW, reason: "test compromise" }]); }],
    ["revocation list bad signature", (p) => { p.revocationList.signature.value = flipB64u(p.revocationList.signature.value); }],
    ["revocation list malformed (no entries)", (p) => { delete p.revocationList.entries; }],
    ["bad STH signature", (p) => { p.transparencyLog.sth.signature.value = flipB64u(p.transparencyLog.sth.signature.value); }],
    ["STH rootHash wrong", (p) => { p.transparencyLog.sth.rootHash = "00".repeat(32); }],
    ["inclusion proof sibling flipped", (p) => { if (p.transparencyLog.inclusionProof.length) p.transparencyLog.inclusionProof[0] = flipHex(p.transparencyLog.inclusionProof[0]); }],
    ["inclusion proof leaf index wrong", (p) => { p.transparencyLog.leafIndex = 0; }],
    ["inclusion proof empty", (p) => { p.transparencyLog.inclusionProof = []; }],
    ["transparency log treeSize wrong", (p) => { p.transparencyLog.sth.treeSize = 99; }],
    ["timestamp imprint mismatch", (p) => { p.timestamp.tstInfo.messageImprint.hashedMessage = "00".repeat(32); }],
    ["timestamp bad signature", (p) => { p.timestamp.signatureB64u = flipB64u(p.timestamp.signatureB64u); }],
    ["timestamp genTime garbage", (p) => { p.timestamp.tstInfo.genTime = "not-a-time"; }],
    ["timestamp wrong hash algorithm", (p) => { p.timestamp.tstInfo.messageImprint.hashAlgorithm = "1.2.3.4"; }],
    ["timestamp missing with no reason", (p) => { p.timestamp = null; p.timestampUnavailableReason = null; }],
    ["timestamp missing with empty reason", (p) => { p.timestamp = null; p.timestampUnavailableReason = ""; }],
    ["system event payload tampered", (p) => { p.systemChain.events[0].payload.op = "tampered"; }],
    ["system event hash link broken", (p) => { p.systemChain.events[1].prevHash = "00".repeat(32); }],
    ["system attestation removed", (p) => { delete p.systemChain.attestations["1"]; }],
    ["system attestation bad signature", (p) => { p.systemChain.attestations["1"].signature.value = flipB64u(p.systemChain.attestations["1"].signature.value); }],
    ["system attestation wrong schema", (p) => { p.systemChain.attestations["1"].payload.schema = "aletheia.matter-event-attestation/v1"; resignSystemAttestation(p, 1); }],
    ["system event scope changed", (p) => { p.systemChain.events[0].scope = "matter:x"; }],
    ["checkpoint bad signature", (p) => { p.migrationCheckpoint.signature.value = flipB64u(p.migrationCheckpoint.signature.value); }],
    ["checkpoint hash mismatch", (p) => { p.migrationCheckpoint.payload.checkpointHash = "00".repeat(32); resignCheckpoint(p); }],
    ["checkpoint note changed", (p) => { p.migrationCheckpoint.payload.note = "We re-signed the history."; resignCheckpoint(p); }],
    ["checkpoint head mismatch", (p) => { p.migrationCheckpoint.payload.legacyHead.eventHash = "00".repeat(32); resignCheckpoint(p); }],
    ["checkpoint event count mismatch", (p) => { p.migrationCheckpoint.payload.legacyEventCount = 9; resignCheckpoint(p); }],
    ["salted commitment bad salt", (p) => { p.saltedCommitments[0].salt = "short"; }],
    ["salted commitment bad hash", (p) => { p.saltedCommitments[0].hash = "zz".repeat(32); }],
    ["saltedCommitments not an array", (p) => { p.saltedCommitments = {}; }],
    ["systemChain malformed", (p) => { p.systemChain = { events: "nope" }; }],
    ["evaluation replay mismatch (decision changed)", (p) => { p.records.evaluations[0].payload.decision = "DENY"; resignEnvelope(p, "evaluations", 0); }],
  ];
  mutations.push(["matter binding broken (record for another matter)", (p) => { p.records.approvals[0].matterId = "mat_00000000000000000000000000000000"; }]);
  for (const [description, mutate] of mutations.slice(0, 50)) {
    const pkg = clone(base);
    mutate(pkg);
    writeVector(pkg, "invalid", "negative", description);
  }

  writeFileSync(join(outDir, "index.json"), `${JSON.stringify({ generatedAt: NOW, trustedKeys: "trusted-keys.json", vectors: index }, null, 2)}\n`);
  await tsa.close();
  console.log(`wrote ${index.length} vectors (${index.filter((v) => v.expected === "valid").length} valid, ${index.filter((v) => v.expected === "invalid").length} invalid) to ${outDir}`);
}

function flipB64u(s) {
  const first = s[0] === "A" ? "B" : "A";
  return first + s.slice(1);
}
function flipHex(s) {
  return (s[0] === "0" ? "1" : "0") + s.slice(1);
}

await main();
