// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// F8 (v23 Phase 3) — evidence renewal, modelled on RFC 4998 (Evidence
// Record Syntax), §§1.2 and 5, read 2026-12-01 before implementing.
//
// RFC 4998 distinguishes two renewals:
//   * Timestamp Renewal (§5): a new Archive Timestamp covers the
//     timestamp of the old one — used when a TSA key / timestamp
//     algorithm weakens or a TSA certificate nears expiry. The archived
//     data is NOT re-read.
//   * Hash-Tree Renewal (§5): a new Archive Timestamp covers all the
//     old Archive Timestamps AND the archived data objects, re-hashed
//     under a new hash algorithm — used when the hash algorithm itself
//     weakens. This starts a new Archive Timestamp Chain; the chains
//     together form the Archive Timestamp Sequence.
//
// Here a renewal is a SEPARATE record (a sidecar), never a modification
// of the package: each layer binds the exact original package bytes by
// SHA-256, links to the previous layer's hash, and carries a fresh
// RFC 3161 timestamp over the layer core. Renewal never alters and
// never re-signs the original package; the original's signatures are
// byte-identical before and after any number of renewals. A hash-tree
// renewal layer additionally carries the package's canonical hash
// recomputed under the new hash algorithm (SHA-384 or SHA-512).
//
// Verification lives in the offline verifiers (core/verify-core.js
// `verifyRenewal`, mirrored in verifier/python/aletheia_verify.py):
// a renewal timestamp counts only when its TSA key is pinned out of
// band, exactly as for pre-compromise proof under F7.
import { createHash } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";
import type { CmsTimestampToken, TimestampToken, TsaClient } from "../crypto/tsa.js";

export const RENEWAL_RECORD_FORMAT = "aletheia.evidence-renewal-record/v1";
export const RENEWAL_LAYER_FORMAT = "aletheia.evidence-renewal/v1";
export type HashAlg = "SHA-256" | "SHA-384" | "SHA-512";
export type RenewalKind = "timestamp-renewal" | "hash-tree-renewal";

export interface AlgHash { alg: HashAlg; value: string }

export interface RenewalLayerCore {
  format: typeof RENEWAL_LAYER_FORMAT;
  kind: RenewalKind;
  renewedAt: string;
  originalPackageHash: AlgHash; // SHA-256 of the exact archived package bytes
  originalCanonicalHash: AlgHash; // SHA-256 of the canonical package JSON
  previousRenewalHash: AlgHash | null; // SHA-256 of the previous layer core
  newCanonicalHash: AlgHash | null; // hash-tree renewal only: canonical hash under the new algorithm
}
export interface RenewalLayer extends RenewalLayerCore {
  timestamp: TimestampToken | CmsTimestampToken | null;
  timestampUnavailableReason: string | null;
}
export interface RenewalRecord {
  format: typeof RENEWAL_RECORD_FORMAT;
  originalPackageHash: AlgHash;
  layers: RenewalLayer[];
}

const nodeAlg = (alg: HashAlg): string => alg.toLowerCase().replace("-", "");
export function hashWithAlg(alg: HashAlg, data: string | Uint8Array): string {
  return createHash(nodeAlg(alg)).update(data).digest("hex");
}
export function layerCoreHash(layer: RenewalLayerCore): string {
  const core: RenewalLayerCore = {
    format: layer.format, kind: layer.kind, renewedAt: layer.renewedAt,
    originalPackageHash: layer.originalPackageHash, originalCanonicalHash: layer.originalCanonicalHash,
    previousRenewalHash: layer.previousRenewalHash, newCanonicalHash: layer.newCanonicalHash,
  };
  return hashWithAlg("SHA-256", canonicalize(core));
}
export function packageByteHash(bytes: string | Uint8Array): string {
  return hashWithAlg("SHA-256", bytes);
}
export function packageCanonicalHash(pkg: unknown): string {
  return hashWithAlg("SHA-256", canonicalize(pkg));
}

export interface RenewalOptions {
  tsaClient?: TsaClient | null;
  nowIso: string;
  kind: RenewalKind;
  newHashAlg?: "SHA-384" | "SHA-512";
}

async function makeLayer(pkgBytes: string, previous: RenewalLayer | null, opts: RenewalOptions): Promise<RenewalLayer> {
  const pkg = JSON.parse(pkgBytes) as unknown;
  const core: RenewalLayerCore = {
    format: RENEWAL_LAYER_FORMAT,
    kind: opts.kind,
    renewedAt: opts.nowIso,
    originalPackageHash: { alg: "SHA-256", value: packageByteHash(pkgBytes) },
    originalCanonicalHash: { alg: "SHA-256", value: packageCanonicalHash(pkg) },
    previousRenewalHash: previous ? { alg: "SHA-256", value: layerCoreHash(previous) } : null,
    newCanonicalHash: opts.kind === "hash-tree-renewal"
      ? { alg: opts.newHashAlg ?? "SHA-384", value: hashWithAlg(opts.newHashAlg ?? "SHA-384", canonicalize(pkg)) }
      : null,
  };
  if (opts.kind === "timestamp-renewal" && core.newCanonicalHash !== null) throw new Error("timestamp renewal must not re-hash the package");
  let timestamp: RenewalLayer["timestamp"] = null;
  let timestampUnavailableReason: string | null = null;
  if (opts.tsaClient) {
    const res = await opts.tsaClient.timestamp(layerCoreHash(core));
    if (res.verified && res.token) timestamp = res.token;
    else timestampUnavailableReason = `TSA_UNAVAILABLE: ${res.reason}`;
  } else {
    timestampUnavailableReason = "NO_TSA_CONFIGURED";
  }
  return { ...core, timestamp, timestampUnavailableReason };
}

/** Create a renewal record with its first layer over an UNCHANGED package. */
export async function createRenewalRecord(pkgBytes: string, opts: RenewalOptions): Promise<RenewalRecord> {
  const layer = await makeLayer(pkgBytes, null, opts);
  return { format: RENEWAL_RECORD_FORMAT, originalPackageHash: layer.originalPackageHash, layers: [layer] };
}

/** Append a renewal layer. The original package bytes must hash to the
 * record's committed original hash — a changed original is refused, so
 * a renewal can never be used to launder an altered package. */
export async function appendRenewalLayer(record: RenewalRecord, pkgBytes: string, opts: RenewalOptions): Promise<RenewalRecord> {
  if (!record || record.format !== RENEWAL_RECORD_FORMAT || !Array.isArray(record.layers) || record.layers.length === 0) {
    throw new Error("renewal record is malformed");
  }
  if (packageByteHash(pkgBytes) !== record.originalPackageHash.value) {
    throw new Error("package bytes do not match the renewal record's original package hash — refusing to renew a changed package");
  }
  const layer = await makeLayer(pkgBytes, record.layers[record.layers.length - 1]!, opts);
  return { format: RENEWAL_RECORD_FORMAT, originalPackageHash: record.originalPackageHash, layers: [...record.layers, layer] };
}
