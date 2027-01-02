// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Source Manifest (RFC-063) — the shared, dependency-free core: the shape
// of the manifest record, its content hash, and its structural validation.
// Used by the generator script (scripts/source-manifest.mjs), the server
// (src/server/source-manifest.ts), and the offline verifier
// (core/verify-core.js); the Python verifier mirrors the same rules.
//
// The manifest lists every file in its declared scope with the file's
// SHA-256, sorted by path. Its hash is computed over the canonical form of
// {type, version, scope, files} — the fields that identify the source
// state. Identity fields (manifestId, createdAt, supersedesRef) are
// derived from or recorded alongside that hash; they are not part of it,
// so regenerating the manifest from an unchanged tree reproduces the
// identical hash. The manifest authorises nothing: it names the source,
// it does not grade it, and the release gate never reads it.

import { canonicalize } from "./canonical.js";

export const SOURCE_MANIFEST_TYPE = "source_manifest";
export const SOURCE_MANIFEST_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

/** @param {Uint8Array} bytes */
function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** @param {string} data */
export async function sha256HexUtf8(data) {
  return toHex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(data))));
}

/**
 * The hash-bearing core of a manifest document: exactly the fields the
 * manifestHash commits to, with the file list normalized (sorted by path,
 * only path + sha256 kept per entry).
 * @param {any} doc
 */
export function sourceManifestCore(doc) {
  /** @type {any[]} */
  const rawFiles = Array.isArray(doc?.files) ? doc.files : [];
  const files = rawFiles
    .map((f) => ({ path: String(f?.path ?? ""), sha256: String(f?.sha256 ?? "") }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    type: SOURCE_MANIFEST_TYPE,
    version: typeof doc?.version === "string" ? doc.version : "",
    scope: doc?.scope ?? null,
    files,
  };
}

/**
 * Recompute a manifest document's hash from its own contents.
 * @param {any} doc
 * @returns {Promise<string>} "sha256:<hex>"
 */
export async function computeSourceManifestHash(doc) {
  return `sha256:${await sha256HexUtf8(canonicalize(sourceManifestCore(doc)))}`;
}

/** The manifestId is derived from the hash: identical source, identical id. @param {string} manifestHash */
export function sourceManifestIdFor(manifestHash) {
  return `srcmanifest_${manifestHash.replace(/^sha256:/, "").slice(0, 32)}`;
}

/**
 * Structural validation of a manifest document. Returns a list of problems
 * (empty = structurally sound). Hash recomputation is separate
 * (computeSourceManifestHash) so callers can report the two distinctly.
 * @param {any} doc
 * @returns {string[]}
 */
export function sourceManifestProblems(doc) {
  const problems = [];
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return ["manifest is not an object"];
  if (doc.type !== SOURCE_MANIFEST_TYPE) problems.push("type is not source_manifest");
  if (typeof doc.version !== "string" || doc.version.length === 0) problems.push("version is missing");
  if (typeof doc.scope !== "object" || doc.scope === null || !Array.isArray(doc.scope.include) || doc.scope.include.length === 0) {
    problems.push("scope.include is missing or empty (the declared scope is part of the record)");
  }
  if (!Array.isArray(doc.files) || doc.files.length === 0) {
    problems.push("files is missing or empty");
    return problems;
  }
  const seen = new Set();
  let prev = null;
  for (const f of doc.files) {
    if (typeof f?.path !== "string" || f.path.length === 0 || f.path.startsWith("/") || f.path.includes("..")) {
      problems.push(`file entry has an invalid path: ${String(f?.path)}`);
      continue;
    }
    if (typeof f.sha256 !== "string" || !SHA256_HEX.test(f.sha256)) problems.push(`file ${f.path} has a malformed sha256`);
    if (seen.has(f.path)) problems.push(`duplicate file entry: ${f.path}`);
    seen.add(f.path);
    if (prev !== null && f.path < prev) problems.push(`files are not sorted by path (at ${f.path})`);
    prev = f.path;
  }
  if (doc.fileCount !== doc.files.length) problems.push(`fileCount ${String(doc.fileCount)} does not equal the file list length ${doc.files.length}`);
  if (typeof doc.manifestHash !== "string" || !SOURCE_MANIFEST_HASH_PATTERN.test(doc.manifestHash)) problems.push("manifestHash is missing or malformed");
  if (typeof doc.manifestId !== "string" || doc.manifestId.length === 0) problems.push("manifestId is missing");
  return problems;
}
