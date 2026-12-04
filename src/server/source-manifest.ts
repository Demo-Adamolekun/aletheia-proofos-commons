// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Source Manifest (RFC-063) — server side. The running build loads the
// committed manifest (source-manifest.json at the package root, generated
// by scripts/source-manifest.mjs and drift-checked in the test suite) and
// cites its hash in every VerificationManifest it produces, so an evidence
// package names the exact source tree that produced it. The manifest is
// an observation about the deployment, never a gate input: when no
// manifest is committed, exports simply carry no citation and the
// verifiers report the code binding as unchecked.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { computeSourceManifestHash, sourceManifestProblems } from "../../core/source-manifest.js";
import { packageRoot } from "./util.js";

export interface SourceManifestDoc {
  type: "source_manifest";
  manifestId: string;
  version: string;
  scope: { include: string[]; exclude: string[] };
  files: { path: string; sha256: string }[];
  fileCount: number;
  manifestHash: string;
  supersedesRef: string | null;
  createdAt: string;
}

let cached: SourceManifestDoc | null | undefined;

/** The committed source manifest for this build, or null when none is committed (or it is malformed). */
export function currentSourceManifest(): SourceManifestDoc | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    const path = join(packageRoot(), "source-manifest.json");
    if (existsSync(path)) {
      const doc = JSON.parse(readFileSync(path, "utf8")) as SourceManifestDoc;
      if (sourceManifestProblems(doc).length === 0) cached = doc;
    }
  } catch {
    cached = null;
  }
  return cached;
}

/** The hash exports cite, or null when this build carries no manifest. */
export function currentSourceManifestHash(): string | null {
  return currentSourceManifest()?.manifestHash ?? null;
}

/**
 * Recompute a supplied manifest document: structural problems plus the
 * recomputed hash and whether it matches the hash the document claims.
 * This is the server side of POST /api/source-manifest/verify; the
 * offline verifiers perform the same recomputation independently.
 */
export async function verifySourceManifestDoc(doc: unknown): Promise<{ problems: string[]; recomputedHash: string | null; hashMatches: boolean }> {
  const problems = sourceManifestProblems(doc);
  let recomputedHash: string | null = null;
  try {
    recomputedHash = await computeSourceManifestHash(doc);
  } catch {
    problems.push("manifest cannot be canonicalized");
  }
  const claimed = (doc as SourceManifestDoc | null)?.manifestHash;
  return { problems, recomputedHash, hashMatches: recomputedHash !== null && claimed === recomputedHash };
}
