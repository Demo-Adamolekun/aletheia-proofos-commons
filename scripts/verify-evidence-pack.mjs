// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// verify-evidence-pack.mjs — the INDEPENDENT verifier for an Evaluator
// Evidence Pack (evidence-pack/1.0, CB-01 acceptance criterion (a)).
//
//   node scripts/verify-evidence-pack.mjs <pack.zip> [--root <repo>]
//
// This script deliberately shares no code with the export path
// (src/server/evidence-pack.ts): it carries its own ZIP reader, its own
// reference classifier, and its own canonicalisation, mirroring the
// repository's dual-verifier pattern (JS core + Python verifier for
// per-matter packages). It checks:
//
//   1. the archive parses and contains exactly the files the manifest
//      lists, plus manifest.json itself;
//   2. every manifest SHA-256 and byte count matches the bundled bytes,
//      and packHash recomputes from the file list;
//   3. register/claims_register.json and limitations.md are byte-exact
//      against the checkout's register of record and limitations text;
//   4. re-deriving from the register of record: the manifest's proposed
//      section is exactly the register's Proposed claims, the evidence
//      section is every other claim, and for every claim at Implemented
//      or above, each evidence reference that resolves to a file in the
//      checkout is bundled as an artefact whose hash equals the file in
//      the checkout — i.e. every evidence link resolves.
//
// Exit 0 = the pack verifies. Exit 1 = problems, listed on stderr.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const zipPath = args.find((a) => !a.startsWith("--"));
const rootFlag = args.indexOf("--root");
const root = rootFlag >= 0 ? args[rootFlag + 1] : join(dirname(fileURLToPath(import.meta.url)), "..");
if (!zipPath) {
  console.error("usage: node scripts/verify-evidence-pack.mjs <pack.zip> [--root <repo>]");
  process.exit(2);
}

const problems = [];
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

// --- own ZIP reader (stored entries only, the format the pack uses) ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(data) {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("no end-of-central-directory record");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("corrupt central directory");
    if (buf.readUInt16LE(p + 10) !== 0) throw new Error("unsupported compression method");
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const data = buf.subarray(dataStart, dataStart + size);
    if (crc32(data) !== buf.readUInt32LE(p + 16)) throw new Error(`crc mismatch for ${name}`);
    entries.set(name, Buffer.from(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// --- own canonical JSON (sorted keys) for the packHash recompute ---
function stable(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(value[k])}`)
    .join(",")}}`;
}

// --- own reference classifier (same rules as the register's usage) ---
const RANK = {
  Proposed: 0,
  Designed: 1,
  Implemented: 2,
  "Internally tested": 3,
  Deployed: 4,
  "Externally reproduced": 5,
  "Independently evaluated": 6,
  "Institutionally adopted": 7,
  "Commercially validated": 8,
};
const EXT = /\.(md|markdown|ts|tsx|js|mjs|cjs|json|html|css|yml|yaml|toml|py|sql|txt|xml|sh|png|svg)$/i;
function resolveFile(token) {
  if (token.includes("..")) return null;
  const candidates = [token];
  if (token.endsWith(".js")) candidates.push(`${token.slice(0, -3)}.ts`, `${token.slice(0, -3)}.mjs`);
  for (const c of candidates) {
    const abs = join(root, c);
    if (existsSync(abs) && statSync(abs).isFile()) return c;
  }
  return null;
}
function filesIn(raw) {
  const found = new Set();
  for (const token of raw.split(/[\s,;()\[\]{}"'<>|]+/)) {
    const clean = token.replace(/[.:]+$/, "");
    if (!clean || clean.includes("://") || !/^[A-Za-z0-9._~/-]+$/.test(clean)) continue;
    if (!clean.includes("/") && !EXT.test(clean)) continue;
    const resolved = resolveFile(clean);
    if (resolved) found.add(resolved);
  }
  return found;
}

// --- run the checks ---
let entries;
try {
  entries = readZip(readFileSync(zipPath));
} catch (err) {
  console.error(`FAIL: cannot read archive: ${err.message}`);
  process.exit(1);
}
const manifestRaw = entries.get("manifest.json");
if (!manifestRaw) {
  console.error("FAIL: manifest.json missing from archive");
  process.exit(1);
}
const manifest = JSON.parse(manifestRaw.toString("utf8"));
if (manifest.schema !== "evidence-pack/1.0") problems.push(`manifest schema is ${manifest.schema}, expected evidence-pack/1.0`);

const listed = new Map(manifest.files.map((f) => [f.path, f]));
for (const name of entries.keys()) {
  if (name !== "manifest.json" && !listed.has(name)) problems.push(`archive contains unlisted file ${name}`);
}
for (const [path, f] of listed) {
  const data = entries.get(path);
  if (!data) {
    problems.push(`manifest lists ${path} but the archive does not contain it`);
    continue;
  }
  if (data.length !== f.bytes) problems.push(`${path}: manifest bytes ${f.bytes} != actual ${data.length}`);
  if (sha256(data) !== f.sha256) problems.push(`${path}: sha256 mismatch`);
}
const recomputed = sha256(Buffer.from(stable(manifest.files.map((f) => [f.path, f.sha256])), "utf8"));
if (recomputed !== manifest.packHash) problems.push("packHash does not recompute from the file list");

const registerBytes = readFileSync(join(root, "evidence", "claims_register.json"));
const packRegister = entries.get("register/claims_register.json");
if (!packRegister || !packRegister.equals(registerBytes)) problems.push("register/claims_register.json is not byte-exact against the register of record");
const limitationsBytes = readFileSync(join(root, "docs", "LIMITATIONS.md"));
const packLimitations = entries.get("limitations.md");
if (!packLimitations || !packLimitations.equals(limitationsBytes)) problems.push("limitations.md is not byte-exact against docs/LIMITATIONS.md");

const register = JSON.parse(registerBytes.toString("utf8"));
const proposedIds = register.claims.filter((c) => c.status === "Proposed").map((c) => c.id).sort();
const evidenceIds = register.claims.filter((c) => c.status !== "Proposed").map((c) => c.id).sort();
if (stable([...manifest.sections.proposed].sort()) !== stable(proposedIds)) problems.push("manifest proposed section is not exactly the register's Proposed claims");
if (stable([...manifest.sections.evidence].sort()) !== stable(evidenceIds)) problems.push("manifest evidence section is not exactly the register's non-Proposed claims");
if (manifest.register.claimCount !== register.claims.length) problems.push("manifest claimCount disagrees with the register");

let artefactCount = 0;
for (const claim of register.claims) {
  if ((RANK[claim.status] ?? -1) < RANK.Implemented) continue;
  const raws = [claim.source_location, claim.implementation_location, claim.test_location, claim.demonstration_location, ...(claim.evidence_location ?? [])].filter(Boolean);
  const expected = new Set();
  for (const raw of raws) for (const f of filesIn(raw)) expected.add(f);
  for (const repoPath of expected) {
    const packPath = `artefacts/${repoPath}`;
    const f = listed.get(packPath);
    if (!f) {
      problems.push(`${claim.id}: evidence reference ${repoPath} resolves in the checkout but is not bundled`);
      continue;
    }
    artefactCount += 1;
    if (f.sha256 !== sha256(readFileSync(join(root, repoPath)))) problems.push(`${claim.id}: artefact ${packPath} hash differs from the checkout file`);
  }
}

if (problems.length > 0) {
  for (const p of problems) console.error(`FAIL: ${p}`);
  process.exit(1);
}
console.log(
  `EVIDENCE PACK OK: ${manifest.files.length} files verified (${artefactCount} artefact references resolved), ` +
    `${manifest.register.claimCount} claims (${manifest.sections.evidence.length} evidence, ${manifest.sections.proposed.length} proposed), packHash ${manifest.packHash.slice(0, 12)}…`,
);
