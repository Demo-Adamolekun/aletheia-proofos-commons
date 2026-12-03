// RFC-072 — Advisor Output Grounding Check: claims bound to sources, or
// marked missing.
//
// The advisor contract carries its material factual claims as a list. Each
// claim either points at a source in the run's RFC-067 retrieval snapshot
// or carries the explicit marker "unsupported". This module runs the
// deterministic check over that list: it verifies RESOLUTION ONLY — every
// reference resolves, the referenced source is inside the snapshot, and a
// cited anchor names one of the source's recorded ranges. It never reads
// the claim's text looking for source-like phrases, never scores
// similarity, and never judges whether a source proves a claim; the
// anchor-phrase substring heuristic from the source material is rejected
// by name and has no counterpart here. The output is a Grounding Map,
// stored with the recommendation: each claim labelled bound or missing,
// with the failure named. The map stores no aggregate of any kind — no
// percentage, no score — and the release gate never reads maps.

import { openRecord, recordHash, sealRecord } from "../crypto/hash.js";
import { newId } from "../util.js";
import type { Store, TxStore } from "../db/store.js";
import type { AdvisorClaim } from "../advisor/types.js";
import type { RetrievalSnapshot } from "./retrieval-snapshots.js";

export type GroundingFailure = "unresolvable_ref" | "outside_snapshot" | "unsupported";

export interface GroundingClaimResult extends AdvisorClaim {
  claimId: string;
  verdict: "bound" | "missing";
  failure: GroundingFailure | null;
}

export interface GroundingMap {
  schema: "aletheia.grounding-map/v1";
  type: "grounding_map";
  id: string;
  mapId: string;
  tenantId: string | null;
  matterId: string;
  recommendationRef: string;
  snapshotRef: string;
  claims: GroundingClaimResult[];
  mapHash: string;
  createdAt: string;
}

export interface GroundingMapView extends GroundingMap {
  recordHash: string;
  integrityVerified: boolean;
}

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Run the deterministic grounding check. Pure: same claims + same snapshot
 * → same verdicts. Throws on a contract violation (a claim with neither a
 * source reference nor the unsupported marker), which is a defect in the
 * output, not a verdict.
 *
 * A reference names a source by its snapshot ref, optionally with an
 * anchor suffix ("<ref>#<anchorRange>"). The matter itself may also be
 * named by its reference — the identifier the advisor is actually given —
 * which resolves to the snapshot's included matter source.
 */
export function runGroundingCheck(claims: AdvisorClaim[], snapshot: RetrievalSnapshot, opts: { matterReference: string }): GroundingClaimResult[] {
  const included = new Map(snapshot.includedSources.map((s) => [s.ref, s]));
  const excludedRefs = new Set(snapshot.excludedSources.map((s) => s.ref));
  const matterSource = snapshot.includedSources.find((s) => s.ref === snapshot.matterId);
  return claims.map((claim) => {
    const claimId = newId("claim");
    if (claim.marker === "unsupported") {
      return { ...claim, claimId, verdict: "missing" as const, failure: "unsupported" as const };
    }
    if (claim.sourceRefs.length === 0) {
      throw new Error(`grounding check: claim "${claim.statement.slice(0, 60)}" has neither a source reference nor the unsupported marker (contract violation)`);
    }
    let failure: GroundingFailure | null = null;
    for (const ref of claim.sourceRefs) {
      const hashIdx = ref.indexOf("#");
      const sourcePart = hashIdx === -1 ? ref : ref.slice(0, hashIdx);
      const anchorPart = hashIdx === -1 ? null : ref.slice(hashIdx + 1);
      const source = included.get(sourcePart) ?? (sourcePart === opts.matterReference ? matterSource : undefined);
      if (!source) {
        failure = excludedRefs.has(sourcePart) ? "outside_snapshot" : "unresolvable_ref";
        break;
      }
      if (anchorPart !== null && !source.anchorRanges.includes(anchorPart)) {
        failure = "unresolvable_ref";
        break;
      }
    }
    return { ...claim, claimId, verdict: failure === null ? ("bound" as const) : ("missing" as const), failure };
  });
}

export function computeMapHash(map: Omit<GroundingMap, "mapHash"> | GroundingMap): string {
  const { mapHash: _ignored, ...rest } = map as GroundingMap;
  return recordHash(rest);
}

export function buildGroundingMap(input: {
  mapId: string;
  tenantId: string | null;
  matterId: string;
  recommendationRef: string;
  snapshotRef: string;
  results: GroundingClaimResult[];
  createdAt: string;
}): GroundingMap {
  const body: Omit<GroundingMap, "mapHash"> = {
    schema: "aletheia.grounding-map/v1",
    type: "grounding_map",
    id: input.mapId,
    mapId: input.mapId,
    tenantId: input.tenantId,
    matterId: input.matterId,
    recommendationRef: input.recommendationRef,
    snapshotRef: input.snapshotRef,
    claims: input.results,
    createdAt: input.createdAt,
  };
  return { ...body, mapHash: computeMapHash(body) };
}

const MAP_KEYS = ["schema", "type", "id", "mapId", "tenantId", "matterId", "recommendationRef", "snapshotRef", "claims", "mapHash", "createdAt"];

export function validateGroundingMap(value: unknown): { ok: boolean; errors: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, errors: ["grounding map is not an object"] };
  const m = value as GroundingMap;
  const errors: string[] = [];
  // A closed field set: an aggregate groundedness field (a percentage, a
  // score) is non-conformant by construction — the field does not exist.
  for (const key of Object.keys(m)) if (!MAP_KEYS.includes(key)) errors.push(`grounding map carries an unexpected field: ${key}`);
  if (m.type !== "grounding_map") errors.push("record type is not grounding_map");
  if (!m.mapId) errors.push("grounding map has no mapId");
  if (!m.snapshotRef) errors.push("grounding map has no snapshot reference");
  if (!Array.isArray(m.claims)) {
    errors.push("grounding map claims are malformed");
    return { ok: false, errors };
  }
  for (const c of m.claims) {
    if (c.verdict !== "bound" && c.verdict !== "missing") errors.push(`claim ${c.claimId} has an unknown verdict`);
    if (c.verdict === "bound" && c.failure !== null) errors.push(`claim ${c.claimId} is bound but names a failure`);
    if (c.verdict === "missing" && c.failure === null) errors.push(`claim ${c.claimId} is missing but names no failure`);
    if (c.marker === "unsupported" && c.sourceRefs.length > 0) errors.push(`claim ${c.claimId} carries both references and the unsupported marker`);
    if (c.marker !== "unsupported" && c.sourceRefs.length === 0) errors.push(`claim ${c.claimId} has neither a reference nor the unsupported marker (contract violation)`);
  }
  if (!HEX64.test(m.mapHash ?? "")) errors.push("grounding map hash is malformed");
  else if (computeMapHash(m) !== m.mapHash) errors.push("grounding map hash does not recompute over the recorded claims");
  return { ok: errors.length === 0, errors };
}

/** Run the check for one advisory run and persist the map, inside the caller's transaction. */
export async function checkAndStoreGroundingAsync(
  tx: TxStore,
  args: { tenantId: string | null; matterId: string; matterReference: string; recommendationId: string; snapshot: RetrievalSnapshot; claims: AdvisorClaim[]; now: string },
): Promise<GroundingMap> {
  const results = runGroundingCheck(args.claims, args.snapshot, { matterReference: args.matterReference });
  const map = buildGroundingMap({
    mapId: newId("gmap"),
    tenantId: args.tenantId,
    matterId: args.matterId,
    recommendationRef: args.recommendationId,
    snapshotRef: args.snapshot.snapshotId,
    results,
    createdAt: args.now,
  });
  const sealed = sealRecord(map);
  await tx.run(
    "INSERT INTO grounding_maps (id, matter_id, recommendation_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    map.mapId,
    args.matterId,
    args.recommendationId,
    sealed.json,
    sealed.hash,
    args.now,
  );
  return map;
}

export async function getGroundingMapForRecommendationAsync(store: Store, recommendationId: string): Promise<GroundingMapView | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM grounding_maps WHERE recommendation_id = ? ORDER BY created_at DESC, rowid DESC",
    recommendationId,
  );
  if (!row) return null;
  const { record, valid } = openRecord<GroundingMap>(row.record_json, row.record_hash);
  return { ...record, recordHash: row.record_hash, integrityVerified: valid };
}
