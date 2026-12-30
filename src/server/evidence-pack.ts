// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Evaluator Evidence Export Pack (CB-01) — evidence-pack/1.0.
//
// One action produces a complete, self-contained evidence package from
// live system state, so an independent evaluator can run the Verdict
// Tests without staff assistance. The pack is generated at invocation
// time from the claims register of record (evidence/claims_register.json)
// and the repository tree the server is running from — nothing in it is
// hand-assembled (FR-1). It contains (FR-2):
//
//   manifest.json                 the evidence-pack/1.0 manifest below
//   README.md                      what this pack is and how to verify it
//   register/claims_register.json  the register of record, byte-exact
//   register/extract.json          the register extract (see sections)
//   limitations.md                 the current limitations text
//                                  (docs/LIMITATIONS.md, byte-exact)
//   artefacts/<repo path>          the verification artefacts for every
//                                  claim at Implemented or above: each
//                                  evidence reference that resolves to a
//                                  file in the repository, byte-exact
//
// The extract carries two clearly labelled sections (FR-3): "evidence"
// holds every claim whose status is not Proposed; "proposed" holds the
// Proposed claims, for which no evidence is asserted, in a separate
// section. Artefacts are bundled only for claims at Implemented or above.
//
// The export is reproducible (FR-4): the manifest and the archive are
// pure functions of the register and the tree — no wall-clock timestamps
// anywhere (the ZIP writer uses a fixed DOS epoch date), entries sorted,
// hashes over the exact bytes included. Two exports from unchanged state
// produce identical manifests and identical archives.
//
// No Brightfield naming is authored by this module (FR-5): the pack's
// prose is written without it, and register text is carried verbatim
// from the register of record, whose Brightfield mentions are the ones
// existing approved public copy already carries.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { packageRoot } from "./util.js";
import { currentSourceManifest } from "./source-manifest.js";
import { buildZip } from "./zip.js";

export const EVIDENCE_PACK_SCHEMA = "evidence-pack/1.0";

/** Status order from the register taxonomy; artefacts bundle at Implemented+. */
const STATUS_RANK: Readonly<Record<string, number>> = Object.freeze({
  Proposed: 0,
  Designed: 1,
  Implemented: 2,
  "Internally tested": 3,
  Deployed: 4,
  "Externally reproduced": 5,
  "Independently evaluated": 6,
  "Institutionally adopted": 7,
  "Commercially validated": 8,
});
const ARTEFACT_MIN_RANK: number = STATUS_RANK["Implemented"] ?? 2;

export interface RegisterClaim {
  id: string;
  claim: string;
  surface: string;
  source_location: string | null;
  status: string;
  legacy_status: string | null;
  verified_live: boolean | null;
  implementation_location: string | null;
  test_location: string | null;
  demonstration_location: string | null;
  evidence_location: string[] | null;
  known_limitations: string | null;
  [key: string]: unknown;
}

export interface ClaimsRegister {
  register: string;
  version: string;
  baseline_commit: string;
  counts_by_status: Record<string, number>;
  claims: RegisterClaim[];
}

export interface PackReference {
  raw: string;
  kind: "file" | "external" | "reference";
  /** Repo-relative path, when kind is "file". */
  path?: string;
  /** Pack path of the bundled artefact, when bundled for this claim. */
  artefact?: string;
  url?: string;
}

export interface PackClaimEntry {
  id: string;
  claim: string;
  status: string;
  legacyStatus: string | null;
  surface: string;
  verifiedLive: boolean | null;
  knownLimitations: string | null;
  references: PackReference[];
}

export interface PackFileEntry {
  path: string;
  sha256: string;
  bytes: number;
  kind: "readme" | "register" | "extract" | "limitations" | "artefact";
  /** For artefacts: the claims (at Implemented or above) citing this file. */
  claims?: string[];
}

export interface EvidencePackManifest {
  schema: typeof EVIDENCE_PACK_SCHEMA;
  pack: "evaluator-evidence-pack";
  register: {
    name: string;
    version: string;
    baselineCommit: string;
    claimCount: number;
    countsByStatus: Record<string, number>;
  };
  sourceManifest: { manifestId: string; manifestHash: string } | null;
  sections: { evidence: string[]; proposed: string[] };
  files: PackFileEntry[];
  packHash: string;
}

export interface BuiltEvidencePack {
  manifest: EvidencePackManifest;
  zip: Buffer;
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

/** JSON with recursively sorted object keys — the pack's canonical form. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function stablePretty(value: unknown): string {
  return `${JSON.stringify(JSON.parse(stableStringify(value)), null, 2)}\n`;
}

const PATH_TOKEN = /^[A-Za-z0-9._~/-]+$/;
const PATH_EXT = /\.(md|markdown|ts|tsx|js|mjs|cjs|json|html|css|yml|yaml|toml|py|sql|txt|xml|sh|png|svg)$/i;

/**
 * Resolve a candidate token to a repo-relative file path, or null.
 * Register references cite built output in places (e.g. "core/foo.js"
 * for the TypeScript source "core/foo.ts"), so a ".js" token that does
 * not resolve directly is retried against its source extensions.
 */
function resolveRepoFile(root: string, token: string): string | null {
  if (token.includes("..")) return null;
  const candidates = [token];
  if (token.endsWith(".js")) {
    candidates.push(`${token.slice(0, -3)}.ts`, `${token.slice(0, -3)}.mjs`);
  }
  for (const candidate of candidates) {
    const abs = join(root, candidate);
    if (existsSync(abs) && statSync(abs).isFile()) return candidate;
  }
  return null;
}

/**
 * Classify one register location string. A string may carry several
 * references ("a.md; b.md (main @ dc39821)"): every file that resolves
 * and every URL is emitted; a string with neither becomes a single
 * verbatim "reference" entry — carried, never silently dropped.
 */
export function classifyReference(root: string, raw: string): PackReference[] {
  const out: PackReference[] = [];
  const seen = new Set<string>();
  const urls = raw.match(/https?:\/\/[^\s,;()\[\]"'<>]+/g) ?? [];
  for (const url of urls) {
    if (!seen.has(url)) {
      seen.add(url);
      out.push({ raw, kind: "external", url });
    }
  }
  for (const token of raw.split(/[\s,;()\[\]{}"'<>|]+/)) {
    const clean = token.replace(/[.:]+$/, "");
    if (!clean || clean.includes("://") || !PATH_TOKEN.test(clean)) continue;
    if (!clean.includes("/") && !PATH_EXT.test(clean)) continue;
    const resolved = resolveRepoFile(root, clean);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      out.push({ raw, kind: "file", path: resolved });
    }
  }
  if (out.length === 0) out.push({ raw, kind: "reference" });
  return out;
}

function claimReferences(root: string, claim: RegisterClaim): PackReference[] {
  const raws: string[] = [];
  if (claim.source_location) raws.push(claim.source_location);
  if (claim.implementation_location) raws.push(claim.implementation_location);
  if (claim.test_location) raws.push(claim.test_location);
  if (Array.isArray(claim.evidence_location)) raws.push(...claim.evidence_location);
  if (claim.demonstration_location) raws.push(claim.demonstration_location);
  const out: PackReference[] = [];
  const seen = new Set<string>();
  for (const raw of raws) {
    for (const ref of classifyReference(root, raw)) {
      const key = `${ref.kind}:${ref.path ?? ref.url ?? ref.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(ref);
      }
    }
  }
  return out;
}

const PACK_README = `# Evaluator Evidence Pack — Aletheia ProofOS Commons

This pack was generated from live system state at invocation time by the
running Aletheia ProofOS Commons server (Evaluator Evidence Export,
CB-01). Nothing in it was assembled by hand.

## Contents

- \`manifest.json\` — the evidence-pack/1.0 manifest: every file in this
  pack (except the manifest itself) with its SHA-256 hash and size, the
  claims register's name, version and counts, and \`packHash\`, the
  SHA-256 of the manifest's file list. The manifest names the source
  manifest of the build that produced the pack, when the build carries
  one.
- \`register/claims_register.json\` — the claims register of record,
  byte-exact as read from the running system.
- \`register/extract.json\` — the register extract. Its "evidence"
  section lists every claim whose status is not Proposed, with the
  claim's evidence references classified as bundled files, external
  links, or verbatim references. Its "proposed" section lists the
  Proposed claims separately: no evidence is asserted for a Proposed
  claim, and no artefacts are bundled for one.
- \`limitations.md\` — the project's current limitations text,
  byte-exact.
- \`artefacts/\` — the verification artefacts for every claim at
  Implemented or above: each evidence reference that resolves to a file
  in the repository, byte-exact, at its repository path.

## Verifying this pack

From a checkout of the repository:

    node scripts/verify-evidence-pack.mjs <path-to-this-pack.zip>

The verifier is independent of the export code: it re-checks every
manifest hash against the bundled bytes, confirms the pack contains
exactly the files the manifest lists, and re-derives from the register
of record which artefacts the pack must contain. Or check any single
file by hand: its SHA-256 must equal the \`sha256\` recorded for its
path in \`manifest.json\`.

## Reproducibility

Two exports from unchanged system state produce identical manifests
and identical archives: the pack contains no wall-clock timestamps,
and its contents are a pure function of the register and the source
tree the server is running from.
`;

/** Build the pack (manifest + deterministic zip) from live system state. */
export function buildEvidencePack(root: string = packageRoot()): BuiltEvidencePack {
  const registerPath = join(root, "evidence", "claims_register.json");
  const registerBytes = readFileSync(registerPath);
  const register = JSON.parse(registerBytes.toString("utf8")) as ClaimsRegister;
  const limitationsBytes = readFileSync(join(root, "docs", "LIMITATIONS.md"));

  const evidenceEntries: PackClaimEntry[] = [];
  const proposedEntries: PackClaimEntry[] = [];
  const artefactClaims = new Map<string, string[]>(); // repo path -> claim ids

  for (const claim of register.claims) {
    const references = claimReferences(root, claim);
    const rank = STATUS_RANK[claim.status] ?? -1;
    const entry: PackClaimEntry = {
      id: claim.id,
      claim: claim.claim,
      status: claim.status,
      legacyStatus: claim.legacy_status,
      surface: claim.surface,
      verifiedLive: claim.verified_live,
      knownLimitations: claim.known_limitations,
      references,
    };
    if (claim.status === "Proposed") {
      proposedEntries.push(entry);
      continue;
    }
    evidenceEntries.push(entry);
    if (rank >= ARTEFACT_MIN_RANK) {
      for (const ref of references) {
        if (ref.kind !== "file" || !ref.path) continue;
        ref.artefact = `artefacts/${ref.path}`;
        const ids = artefactClaims.get(ref.path) ?? [];
        if (!ids.includes(claim.id)) ids.push(claim.id);
        artefactClaims.set(ref.path, ids);
      }
    }
  }

  const extract = {
    schema: EVIDENCE_PACK_SCHEMA,
    extractOf: register.register,
    sections: {
      evidence: {
        label: "Evidence — claims at every status except Proposed. Artefacts are bundled for claims at Implemented or above.",
        claims: evidenceEntries,
      },
      proposed: {
        label: "Proposed claims — no evidence is asserted for these claims and no artefacts are bundled for them.",
        claims: proposedEntries,
      },
    },
  };

  const contents = new Map<string, { data: Buffer; kind: PackFileEntry["kind"]; claims?: string[] }>();
  contents.set("README.md", { data: Buffer.from(PACK_README, "utf8"), kind: "readme" });
  contents.set("register/claims_register.json", { data: registerBytes, kind: "register" });
  contents.set("register/extract.json", { data: Buffer.from(stablePretty(extract), "utf8"), kind: "extract" });
  contents.set("limitations.md", { data: limitationsBytes, kind: "limitations" });
  for (const repoPath of [...artefactClaims.keys()].sort()) {
    contents.set(`artefacts/${repoPath}`, {
      data: readFileSync(join(root, repoPath)),
      kind: "artefact",
      claims: artefactClaims.get(repoPath),
    });
  }

  const files: PackFileEntry[] = [...contents.entries()]
    .map(([path, c]) => {
      const entry: PackFileEntry = { path, sha256: sha256(c.data), bytes: c.data.length, kind: c.kind };
      if (c.claims) entry.claims = c.claims;
      return entry;
    })
    .sort((a, b) => (a.path < b.path ? -1 : 1));

  const counts: Record<string, number> = {};
  for (const claim of register.claims) counts[claim.status] = (counts[claim.status] ?? 0) + 1;
  const sourceManifest = currentSourceManifest();
  const packHash = sha256(Buffer.from(stableStringify(files.map((f) => [f.path, f.sha256])), "utf8"));

  const manifest: EvidencePackManifest = {
    schema: EVIDENCE_PACK_SCHEMA,
    pack: "evaluator-evidence-pack",
    register: {
      name: register.register,
      version: register.version,
      baselineCommit: register.baseline_commit,
      claimCount: register.claims.length,
      countsByStatus: counts,
    },
    sourceManifest: sourceManifest ? { manifestId: sourceManifest.manifestId, manifestHash: sourceManifest.manifestHash } : null,
    sections: {
      evidence: evidenceEntries.map((c) => c.id),
      proposed: proposedEntries.map((c) => c.id),
    },
    files,
    packHash,
  };

  const zipEntries = files.map((f) => ({ name: f.path, data: contents.get(f.path)!.data }));
  zipEntries.push({ name: "manifest.json", data: Buffer.from(stablePretty(manifest), "utf8") });
  return { manifest, zip: buildZip(zipEntries) };
}

/** The manifest alone, built from live system state (console preview). */
export function buildEvidencePackManifest(root: string = packageRoot()): EvidencePackManifest {
  return buildEvidencePack(root).manifest;
}
